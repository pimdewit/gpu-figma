import { addComponents, addEntity, f32Shared, u32Shared, u8Shared, type World } from '@gpu-figma/core';
import { INSTANCE_FLOATS } from '../render/rect-pipeline';
import {
  Cluster,
  COMPONENT_CAPACITY,
  Corner,
  Fill,
  KIND_TAG_BY_INDEX,
  SHAPE_CAPACITY,
  Transform2D,
  Visible
} from './components';

/**
 * Seed a deterministic million-rect scene. Two passes per shape:
 *   1. bitecs side — addEntity + addComponents so queries find the shape.
 *   2. SoA write — component arrays AND the GPU instance scratch in lockstep.
 *
 * The instance scratch is the same memory the pipeline uploads — no marshal
 * pass. That's the load-bearing claim: ECS layout *is* GPU layout.
 *
 * Layout: shapes are grouped into ~200 "artboard clusters" laid out in a
 * grid. Inside each cluster, shapes form a loose mock-UI mosaic. This reads
 * as a multiverse of Figma files rather than chaotic confetti.
 */

const CLUSTER_COUNT = 256;
const CLUSTER_GRID = 16; // 16 × 16 → 256 clusters
const CLUSTER_W = 1600;
const CLUSTER_H = 1100;
const CLUSTER_GAP = 240;

const PALETTES: readonly (readonly [number, number])[] = [
  [220, 1], // blue
  [340, 0.55], // pink
  [25, 0.55], // orange
  [150, 0.45], // teal
  [275, 0.5], // purple
  [55, 0.6], // amber
  [0, 0.5], // red
  [195, 0.5] // cyan
];

/**
 * Kind index per shape (eid → 0..3). Eid-indexed; same shape as the
 * bitecs component arrays.
 */
export type KindIndex = Uint8Array;

export interface SeedResult {
  shapeCount: number;
  /**
   * Packed instance data for the rect pipeline — `shapeCount × INSTANCE_FLOATS`
   * floats, densely indexed by *seed write index* (0..shapeCount-1), not
   * eid. Use `eidByIndex` / `indexByEid` to translate.
   */
  instanceData: Float32Array;
  /**
   * SoA AABB mirror, write-index-keyed (same indexing as `instanceData`).
   * Four contiguous typed arrays so viewport-cull walks at peak cache
   * bandwidth — beats reading stride-12 from `instanceData` by ~4×. Ops
   * that mutate position (e.g. scatter) MUST update these in lockstep.
   */
  srcCx: Float32Array;
  srcCy: Float32Array;
  srcHw: Float32Array;
  srcHh: Float32Array;
  /** Per-shape kind index (0..3). Eid-indexed. */
  kindByEntity: KindIndex;
  /** Per-shape palette index (0..7). Eid-indexed. */
  paletteByEntity: Uint8Array;
  /** `eidByIndex[written]` = entity ID at that pack-buffer slot. */
  eidByIndex: Uint32Array;
  /** `indexByEid[eid]` = pack-buffer slot for that entity. */
  indexByEid: Uint32Array;
  /** AABB of the populated world, used to centre the initial camera. */
  worldBounds: { minX: number; minY: number; maxX: number; maxY: number };
}

/** Deterministic PRNG so the scene reproduces across reloads. */
function mulberry32(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** HSL → linear-ish RGB. Saturation/lightness fixed per palette. */
function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let rgb: [number, number, number];
  if (h < 60) rgb = [c, x, 0];
  else if (h < 120) rgb = [x, c, 0];
  else if (h < 180) rgb = [0, c, x];
  else if (h < 240) rgb = [0, x, c];
  else if (h < 300) rgb = [x, 0, c];
  else rgb = [c, 0, x];
  return [rgb[0] + m, rgb[1] + m, rgb[2] + m];
}

export function seedScene(world: World, totalShapes: number): SeedResult {
  if (totalShapes > SHAPE_CAPACITY) {
    throw new RangeError(
      `seedScene: totalShapes ${totalShapes} exceeds SHAPE_CAPACITY ${SHAPE_CAPACITY}`
    );
  }

  const rand = mulberry32(0xfeedf00d);
  const perCluster = Math.ceil(totalShapes / CLUSTER_COUNT);
  // Every buffer is SAB-backed — the worker that rebuilds them sees the
  // same memory, no postMessage copy.
  const instanceData = f32Shared(totalShapes * INSTANCE_FLOATS);
  const srcCx = f32Shared(totalShapes);
  const srcCy = f32Shared(totalShapes);
  const srcHw = f32Shared(totalShapes);
  const srcHh = f32Shared(totalShapes);
  const kindByEntity = u8Shared(COMPONENT_CAPACITY);
  const paletteByEntity = u8Shared(COMPONENT_CAPACITY);
  const eidByIndex = u32Shared(totalShapes);
  const indexByEid = u32Shared(COMPONENT_CAPACITY);

  const stride = CLUSTER_W + CLUSTER_GAP;
  const strideY = CLUSTER_H + CLUSTER_GAP;
  const halfGridX = (CLUSTER_GRID * stride) / 2;
  const halfGridY = (CLUSTER_GRID * strideY) / 2;

  let written = 0;

  for (let clusterIndex = 0; clusterIndex < CLUSTER_COUNT && written < totalShapes; clusterIndex++) {
    const gx = clusterIndex % CLUSTER_GRID;
    const gy = (clusterIndex / CLUSTER_GRID) | 0;
    const clusterX = gx * stride - halfGridX + CLUSTER_W / 2;
    const clusterY = gy * strideY - halfGridY + CLUSTER_H / 2;

    const palette = PALETTES[clusterIndex % PALETTES.length];
    const baseHue = palette[0];
    const baseSat = palette[1];

    const paletteIndex = clusterIndex % PALETTES.length;

    for (let i = 0; i < perCluster && written < totalShapes; i++, written++) {
      const eid = addEntity(world);
      addComponents(world, eid, Transform2D, Fill, Corner, Cluster, Visible);

      // Loose mock-UI layout: most shapes are wide thin bars (cards/rows),
      // a minority are tall (sidebars), a minority are tiny squares (icons).
      const r0 = rand();
      let w: number;
      let h: number;
      let kindIndex: number;
      if (r0 < 0.08) {
        // sidebar
        w = 80 + rand() * 60;
        h = 200 + rand() * 600;
        kindIndex = 2;
      } else if (r0 < 0.18) {
        // icon
        w = 16 + rand() * 24;
        h = w;
        kindIndex = 0;
      } else if (r0 < 0.32) {
        // card
        w = 180 + rand() * 220;
        h = 120 + rand() * 180;
        kindIndex = 1;
      } else {
        // text row / bar
        w = 60 + rand() * 360;
        h = 14 + rand() * 28;
        kindIndex = 3;
      }
      addComponents(world, eid, KIND_TAG_BY_INDEX[kindIndex]);
      kindByEntity[eid] = kindIndex;
      paletteByEntity[eid] = paletteIndex;
      eidByIndex[written] = eid;
      indexByEid[eid] = written;

      const x = clusterX + (rand() - 0.5) * (CLUSTER_W - w);
      const y = clusterY + (rand() - 0.5) * (CLUSTER_H - h);
      const radius = rand() < 0.6 ? 2 + rand() * 6 : 0;

      const hue = (baseHue + (rand() - 0.5) * 40 + 360) % 360;
      const lightness = 0.55 + (rand() - 0.5) * 0.25;
      const [cr, cg, cb] = hslToRgb(hue, baseSat, lightness);
      const alpha = 0.85 + rand() * 0.15;

      // SoA writes — both ECS arrays and instance scratch in one pass.
      Transform2D.x[eid] = x;
      Transform2D.y[eid] = y;
      Transform2D.w[eid] = w;
      Transform2D.h[eid] = h;
      Fill.r[eid] = cr;
      Fill.g[eid] = cg;
      Fill.b[eid] = cb;
      Fill.a[eid] = alpha;
      Corner.radius[eid] = radius;
      Cluster.id[eid] = clusterIndex;

      const base = written * INSTANCE_FLOATS;
      const halfW = w * 0.5;
      const halfH = h * 0.5;
      // posSize
      instanceData[base + 0] = x;
      instanceData[base + 1] = y;
      instanceData[base + 2] = halfW;
      instanceData[base + 3] = halfH;
      // SoA AABB mirror — kept in lockstep with instanceData's posSize.
      srcCx[written] = x;
      srcCy[written] = y;
      srcHw[written] = halfW;
      srcHh[written] = halfH;
      // color (premultiplied by alpha happens in shader, store straight here)
      instanceData[base + 4] = cr;
      instanceData[base + 5] = cg;
      instanceData[base + 6] = cb;
      instanceData[base + 7] = alpha;
      // params: (radius, selected=0, layerIndex=-1 sentinel, reserved)
      instanceData[base + 8] = radius;
      instanceData[base + 9] = 0;
      instanceData[base + 10] = -1;
      instanceData[base + 11] = 0;
    }
  }

  return {
    shapeCount: written,
    instanceData,
    srcCx,
    srcCy,
    srcHw,
    srcHh,
    kindByEntity,
    paletteByEntity,
    eidByIndex,
    indexByEid,
    worldBounds: {
      minX: -halfGridX,
      minY: -halfGridY,
      maxX: halfGridX,
      maxY: halfGridY
    }
  };
}

/** Palette labels for the filter UI — index aligned with `PALETTES`. */
export const PALETTE_LABELS: readonly string[] = [
  'Blue',
  'Pink',
  'Orange',
  'Teal',
  'Purple',
  'Amber',
  'Red',
  'Cyan'
];

/** Palette swatch colours for the chips, picked from the same HSL recipe. */
export function paletteSwatchCss(index: number): string {
  const palette = PALETTES[index % PALETTES.length];
  return `hsl(${palette[0]} ${Math.round(palette[1] * 100)}% 62%)`;
}
