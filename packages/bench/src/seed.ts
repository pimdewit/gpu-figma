/**
 * Deterministic scene generator shared by both benchmark twins. Produces the
 * canonical *base* data as one flat Float32Array of NODE_FIELDS per shape.
 *
 * A node is deliberately FAT — like a real Figma node, it carries ~two dozen
 * properties, but animation only moves a handful (position + its orbit offset).
 * That asymmetry is the whole point: SoA reads only the columns it needs and
 * skips the rest; AoS drags every field of every object through cache because
 * they share cache lines. Both strategies build from this identical base.
 *
 * Field layout (index → meaning):
 *    0 x          1 y           2 orbitX    3 orbitY    (read: base pos + orbit)
 *    4 halfWidth  5 halfHeight  6 r  7 g  8 b  9 a       (read: size + colour)
 *   10..23  rotation, opacity, skewX, skewY, strokeW, strokeAlign, shadowX,
 *           shadowY, shadowBlur, blend, constraintX, constraintY, layout, z
 *           — a real node's other properties. Allocated + stored, never read
 *           in the hot loop. The villain pays for them anyway.
 */

export interface SeededScene {
  count: number;
  /** count × NODE_FIELDS floats. */
  base: Float32Array;
  world: { minX: number; minY: number; maxX: number; maxY: number };
}

/** Floats per node. First 10 are animated; the rest are dead weight (on purpose). */
export const NODE_FIELDS = 24;
/** How many leading fields the per-frame pack actually reads. */
export const READ_FIELDS = 10;

/** Orbit radius in world units — visible motion. Baked into orbitX/orbitY at seed time. */
const AMP = 36;

const CLUSTER_GRID = 16;
const CLUSTER_W = 1600;
const CLUSTER_H = 1100;
const CLUSTER_GAP = 240;

const PALETTES: readonly (readonly [number, number])[] = [
  [220, 1],
  [340, 0.55],
  [25, 0.55],
  [150, 0.45],
  [275, 0.5],
  [55, 0.6],
  [0, 0.5],
  [195, 0.5]
];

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

export function seedScene(count: number): SeededScene {
  const rand = mulberry32(0xfeedf00d);
  const base = new Float32Array(count * NODE_FIELDS);

  const clusterCount = CLUSTER_GRID * CLUSTER_GRID;
  const perCluster = Math.ceil(count / clusterCount);
  const stride = CLUSTER_W + CLUSTER_GAP;
  const strideY = CLUSTER_H + CLUSTER_GAP;
  const halfGridX = (CLUSTER_GRID * stride) / 2;
  const halfGridY = (CLUSTER_GRID * strideY) / 2;

  let written = 0;
  for (let ci = 0; ci < clusterCount && written < count; ci++) {
    const gx = ci % CLUSTER_GRID;
    const gy = (ci / CLUSTER_GRID) | 0;
    const clusterX = gx * stride - halfGridX + CLUSTER_W / 2;
    const clusterY = gy * strideY - halfGridY + CLUSTER_H / 2;
    const palette = PALETTES[ci % PALETTES.length];
    const baseHue = palette[0];
    const baseSat = palette[1];

    for (let i = 0; i < perCluster && written < count; i++, written++) {
      const r0 = rand();
      let w: number;
      let h: number;
      if (r0 < 0.08) {
        w = 80 + rand() * 60;
        h = 200 + rand() * 600;
      } else if (r0 < 0.18) {
        w = 16 + rand() * 24;
        h = w;
      } else if (r0 < 0.32) {
        w = 180 + rand() * 220;
        h = 120 + rand() * 180;
      } else {
        w = 60 + rand() * 360;
        h = 14 + rand() * 28;
      }
      const x = clusterX + (rand() - 0.5) * (CLUSTER_W - w);
      const y = clusterY + (rand() - 0.5) * (CLUSTER_H - h);
      const hue = (baseHue + (rand() - 0.5) * 40 + 360) % 360;
      const lightness = 0.55 + (rand() - 0.5) * 0.25;
      const [r, g, b] = hslToRgb(hue, baseSat, lightness);
      const alpha = 0.85 + rand() * 0.15;

      const nodeBase = written * NODE_FIELDS;
      base[nodeBase + 0] = x;
      base[nodeBase + 1] = y;
      base[nodeBase + 2] = (rand() - 0.5) * 2 * AMP; // orbitX — orbit offset
      base[nodeBase + 3] = (rand() - 0.5) * 2 * AMP; // orbitY
      base[nodeBase + 4] = w * 0.5; // halfWidth
      base[nodeBase + 5] = h * 0.5; // halfHeight
      base[nodeBase + 6] = r;
      base[nodeBase + 7] = g;
      base[nodeBase + 8] = b;
      base[nodeBase + 9] = alpha;
      // 10..23 — the node's other (unread) properties. Plausible values so the
      // representation is realistic; never touched by the pack loop.
      for (let field = READ_FIELDS; field < NODE_FIELDS; field++) base[nodeBase + field] = rand();
    }
  }

  return {
    count: written,
    base,
    world: { minX: -halfGridX, minY: -halfGridY, maxX: halfGridX, maxY: halfGridY }
  };
}
