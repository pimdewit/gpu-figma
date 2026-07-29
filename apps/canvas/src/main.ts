import './style.css';
import { asBuffer, createWorld, f32Shared, i32Shared, query, u32Shared } from '@gpu-figma/core';
import { COMPONENT_CAPACITY, Corner, Fill, KIND_TAG_BY_INDEX, Transform2D } from './ecs/components';
import { viewportAabb } from './render/camera';
import { seedScene } from './ecs/seed';
import { createFilter, type FilterState } from './filter';
import RepackWorker from './worker/repack.worker?worker';
import {
  createWorkerPool,
  pickPoolSize,
  type OpExtras,
  type OpType
} from './worker-pool';
import { mountFilterPanel } from './filter-ui';
import { createHud } from './hud';
import { bindCanvasInput } from './input';
import { bindMarquee } from './marquee';
import { applyTextureSelected, clearTextureSelected } from './ops';
import { mountOpsPanel } from './ops-ui';
import { clientToWorld, createCamera, writeCameraUbo } from './render/camera';
import { bindClickSelect } from './click-select';
import { createRenderDevice } from './render/device';
import { createRectPipeline, INSTANCE_FLOATS } from './render/rect-pipeline';
import { createFrameScheduler } from './scheduler';
import { clearSelection, createSelection, selectAtPoint, selectInRect } from './selection';
import { createSpatialGrid } from './spatial-grid';
import { createAtlas, TEXTURE_SIZE } from './textures';
import { mountTexturesPanel } from './textures-ui';

const TOTAL_SHAPES = 1_048_576;
/**
 * Lower bound for the 1 M-iteration viewport cull (HUD "visible" counter).
 * Even when the camera is being dragged at the display rate, we don't want
 * to walk a million entries 120 times a second.
 */
const VISIBLE_SAMPLE_INTERVAL_MS = 150;

async function main(): Promise<void> {
  const canvas = document.getElementById('stage') as HTMLCanvasElement | null;
  if (!canvas) throw new Error('Missing #stage canvas.');

  const renderDevice = await createRenderDevice(canvas);
  const atlas = await createAtlas(renderDevice.device);
  const pipeline = createRectPipeline(renderDevice, TOTAL_SHAPES, atlas.texture, atlas.sampler);

  const world = createWorld();
  const seedStart = performance.now();
  const seed = seedScene(world, TOTAL_SHAPES);
  const seedMs = performance.now() - seedStart;
  console.info(
    `[figma-ecs] seeded ${seed.shapeCount.toLocaleString()} shapes in ${seedMs.toFixed(0)} ms`
  );

  // Packed visible buffer — at most `shapeCount` instances. Reused across
  // filter changes; the pipeline reads only the first `drawCount` instances.
  // SAB-backed so the repack worker (next step) can write it directly.
  const packed = f32Shared(seed.shapeCount * INSTANCE_FLOATS);
  // SoA cull-AABB mirror, pack-index keyed — populated by repack so the
  // per-frame viewport count walks four contiguous arrays. ~4× faster than
  // walking the stride-12 packed buffer (cache-line utilisation).
  const cullCx = f32Shared(seed.shapeCount);
  const cullCy = f32Shared(seed.shapeCount);
  const cullHw = f32Shared(seed.shapeCount);
  const cullHh = f32Shared(seed.shapeCount);
  /** Pack-index → eid lookup, populated alongside cull SoA during repack. */
  const eidByPackIndex = u32Shared(seed.shapeCount);
  /**
   * Reverse map: eid → pack slot, or -1 if the entity isn't in the current
   * visible set. Worker ops use this to write `packed[]` directly so a
   * tint/round mutation needs no repack — just a small partial GPU upload
   * over the touched pack-index range.
   */
  const packIndexByEid = i32Shared(COMPONENT_CAPACITY);
  packIndexByEid.fill(-1);
  /**
   * Spatial grid covering the visible pack-indexed set. Rebuilt by
   * `repack`. 32×32 cells over the cluster world; typical cell holds
   * ~1 k items, and a typical marquee or zoomed viewport hits 1–9 cells.
   * Drops `selectInRect` and the viewport-cull counter from O(N) to O(K).
   */
  const spatialGrid = createSpatialGrid({
    cols: 32,
    rows: 32,
    worldMinX: seed.worldBounds.minX,
    worldMinY: seed.worldBounds.minY,
    worldMaxX: seed.worldBounds.maxX,
    worldMaxY: seed.worldBounds.maxY,
    capacity: seed.shapeCount
  });
  let drawCount = 0;

  const filter = createFilter();
  const selection = createSelection(COMPONENT_CAPACITY);

  const scheduler = createFrameScheduler(renderFrame);
  const markDirty = scheduler.markDirty;

  /**
   * Worker pool. All N workers receive the same SAB references at INIT —
   * the SABs are shared by reference, not copied. Repacks stay on worker 0
   * (spatial-grid CSR rebuild doesn't trivially parallelise); bulk ops fan
   * out — `selectedEids` is partitioned via `Uint32Array.subarray()` and
   * each worker iterates a disjoint slice, writing to disjoint regions of
   * the shared component arrays. Lockless because the slices don't overlap.
   */
  const pool = createWorkerPool(RepackWorker, pickPoolSize());
  console.info(`[figma-ecs] worker pool size: ${pool.size}`);
  await pool.init({
    buffers: {
      shapeCount: seed.shapeCount,
      instanceData: seed.instanceData,
      srcCx: seed.srcCx,
      srcCy: seed.srcCy,
      srcHw: seed.srcHw,
      srcHh: seed.srcHh,
      paletteByEntity: seed.paletteByEntity,
      eidByIndex: seed.eidByIndex,
      indexByEid: seed.indexByEid,
      selectedFlag: selection.selectedFlag,
      fillR: Fill.r,
      fillG: Fill.g,
      fillB: Fill.b,
      cornerRadius: Corner.radius,
      transformX: Transform2D.x,
      transformY: Transform2D.y,
      transformW: Transform2D.w,
      transformH: Transform2D.h,
      packed,
      cullCx,
      cullCy,
      cullHw,
      cullHh,
      eidByPackIndex,
      packIndexByEid,
      cellStart: spatialGrid.cellStart,
      items: spatialGrid.items,
      writeOffset: spatialGrid.writeOffset
    },
    grid: {
      cols: spatialGrid.cols,
      rows: spatialGrid.rows,
      cellWidth: spatialGrid.cellWidth,
      cellHeight: spatialGrid.cellHeight,
      worldMinX: spatialGrid.worldMinX,
      worldMinY: spatialGrid.worldMinY
    }
  });

  /**
   * Serialised work chain — every worker task (repacks AND ops) awaits the
   * previous one. The worker processes one request at a time; queueing here
   * makes the API fire-and-forget for callers without collisions.
   */
  let workChain: Promise<unknown> = Promise.resolve();

  function repack(state: FilterState): Promise<void> {
    const next = workChain.then(() => doRepack(state));
    workChain = next;
    return next;
  }

  type OpResult = { touched: number; ms: number; minPacked: number; maxPacked: number };

  /**
   * Color / radius ops — workers write `packed[]` directly. Workers fan
   * out via `pool.runOp`; the reduced `[minPacked, maxPacked]` range
   * drives a single partial GPU upload. No repack needed because filter
   * membership / positions / sizes don't change.
   */
  async function runFastOp<K extends OpType>(
    op: K,
    selectedEids: Uint32Array,
    extras: OpExtras[K]
  ): Promise<OpResult> {
    const next = workChain.then(() => pool.runOp(op, selectedEids, extras));
    workChain = next;
    const result = await next;
    if (result.minPacked >= 0) {
      const start = result.minPacked * INSTANCE_FLOATS;
      const end = (result.maxPacked + 1) * INSTANCE_FLOATS;
      pipeline.writeInstances(packed.subarray(start, end), result.minPacked);
      markDirty();
    }
    return result;
  }

  /**
   * Position-changing ops — `cullCx/Cy` and the spatial grid go invalid,
   * so we run a full repack afterwards (it also re-uploads packed).
   */
  async function runOpThenRepack<K extends OpType>(
    op: K,
    selectedEids: Uint32Array,
    extras: OpExtras[K]
  ): Promise<OpResult> {
    const next = workChain.then(() => pool.runOp(op, selectedEids, extras));
    workChain = next;
    const result = await next;
    await repack(filter);
    return result;
  }

  async function doRepack(state: FilterState): Promise<void> {
    const t0 = performance.now();
    // Run the bitecs query on the main thread (the world owns its own
    // state); ship the SAB-backed result to the worker for the pack loop.
    let kindEids: Uint32Array | null = null;
    if (state.kind !== null) {
      const tag = KIND_TAG_BY_INDEX[state.kind];
      kindEids = query(world, [tag], asBuffer) as Uint32Array;
    }
    const done = await pool.runRepack({
      filter: state,
      kindEids,
      selectionCount: selection.count
    });
    drawCount = done.drawCount;
    spatialGrid.maxExtent = done.maxExtent;
    if (drawCount > 0) {
      pipeline.writeInstances(packed.subarray(0, drawCount * INSTANCE_FLOATS), 0);
    }
    // Sync the eid map to the GPU so the render shader can look up
    // selection state per visible instance (vertex shader reads
    // `selectedFlag[eidByPackIndex[realIdx]]`).
    pipeline.writeEidByPackIndex(eidByPackIndex);
    hud.setMatched(drawCount);
    hud.setSelected(selection.count);
    opsPanel?.setSelectionCount(selection.count);
    console.info(
      `[figma-ecs] repack(worker): matched=${drawCount.toLocaleString()} in ${done.ms.toFixed(1)} ms (round-trip ${(performance.now() - t0).toFixed(1)} ms)`
    );
    markDirty();
  }

  function applyFilter(state: FilterState): void {
    panel.setActive(state);
    repack(state);
  }

  const camera = createCamera();
  const worldWidth = seed.worldBounds.maxX - seed.worldBounds.minX;
  const worldHeight = seed.worldBounds.maxY - seed.worldBounds.minY;
  camera.tx = (seed.worldBounds.minX + seed.worldBounds.maxX) * 0.5;
  camera.ty = (seed.worldBounds.minY + seed.worldBounds.maxY) * 0.5;
  camera.zoom = Math.min(
    renderDevice.width / worldWidth,
    renderDevice.height / worldHeight
  );

  bindCanvasInput(canvas, camera, markDirty);

  // Repaint on canvas size change. ResizeObserver fires on the element box,
  // so we get both window resize and any CSS-driven sizing.
  const resizeObserver = new ResizeObserver(() => markDirty());
  resizeObserver.observe(canvas);

  const hud = createHud();
  hud.setTotal(seed.shapeCount);
  hud.setSelected(0);

  const panel = mountFilterPanel(document.body, {
    state: filter,
    onChange: applyFilter
  });

  /**
   * Texture ops still run on the main thread — they mutate bitecs tag
   * membership (`addComponent` / `removeComponent` for `Textured`), and
   * bitecs world state is not thread-safe per the multithreading docs.
   */
  const opsCtx = {
    world,
    shapeCount: seed.shapeCount,
    instanceData: seed.instanceData,
    indexByEid: seed.indexByEid,
    srcCx: seed.srcCx,
    srcCy: seed.srcCy,
    srcHw: seed.srcHw,
    srcHh: seed.srcHh
  };

  /**
   * Walk the SAB selection flag and pack the selected eids into a fresh
   * SAB-backed Uint32Array. ~2 ms for 1 M flags — well under the bitecs
   * `addComponent` cost it replaced. The result is shared by reference
   * across the worker boundary.
   */
  function selectedEidsForWorker(): Uint32Array {
    const flags = selection.selectedFlag;
    const count = selection.count;
    const eids = new Uint32Array(new SharedArrayBuffer(count * 4));
    let written = 0;
    for (let eid = 0; eid < flags.length; eid++) {
      if (flags[eid] === 1) eids[written++] = eid;
    }
    return eids;
  }

  const opsPanel = mountOpsPanel(document.body, {
    tint(rgb) {
      return runFastOp('TINT', selectedEidsForWorker(), rgb);
    },
    round() {
      return runFastOp('ROUND', selectedEidsForWorker(), {});
    },
    sharpen() {
      return runFastOp('SHARPEN', selectedEidsForWorker(), {});
    },
    scatter() {
      return runOpThenRepack('SCATTER', selectedEidsForWorker(), {});
    },
    clear() {
      if (selection.count === 0) return;
      clearSelection(selection);
      pipeline.writeSelectedFlag(selection.selectedFlag);
      hud.setSelected(0);
      opsPanel?.setSelectionCount(0);
      markDirty();
    }
  });
  opsPanel.setSelectionCount(0);

  mountTexturesPanel(document.body, atlas, {
    onApply(layerIndex) {
      if (selection.count === 0) return;
      const result = applyTextureSelected(opsCtx, selectedEidsForWorker(), layerIndex);
      repack(filter);
      console.info(
        `[figma-ecs] texture(${layerIndex}) → ${result.touched.toLocaleString()} shapes in ${result.ms.toFixed(1)} ms`
      );
    },
    onClearTexture() {
      if (selection.count === 0) return;
      const result = clearTextureSelected(opsCtx, selectedEidsForWorker());
      repack(filter);
      console.info(
        `[figma-ecs] untexture → ${result.touched.toLocaleString()} shapes in ${result.ms.toFixed(1)} ms`
      );
    },
    async onUpload(files) {
      for (const file of files) {
        try {
          const bitmap = await createImageBitmap(file, {
            resizeWidth: TEXTURE_SIZE,
            resizeHeight: TEXTURE_SIZE,
            resizeQuality: 'high'
          });
          atlas.uploadBitmap(bitmap, file.name);
          bitmap.close();
        } catch (error) {
          console.error('[figma-ecs] image upload failed:', file.name, error);
        }
      }
    }
  });

  bindClickSelect(canvas, (clientX, clientY, additive) => {
    const point = clientToWorld(camera, canvas, clientX, clientY);
    const hitEid = selectAtPoint(
      selection,
      { grid: spatialGrid, cullCx, cullCy, cullHw, cullHh, eidByPackIndex },
      point.x,
      point.y,
      additive
    );
    pipeline.writeSelectedFlag(selection.selectedFlag);
    hud.setSelected(selection.count);
    opsPanel?.setSelectionCount(selection.count);
    markDirty();
    if (hitEid >= 0) {
      console.info(`[figma-ecs] click: eid=${hitEid}, selected=${selection.count.toLocaleString()}`);
    }
  });

  bindMarquee({
    canvas,
    camera,
    onCommit(rect, additive) {
      const t0 = performance.now();
      const added = selectInRect(
        selection,
        {
          grid: spatialGrid,
          cullCx,
          cullCy,
          cullHw,
          cullHh,
          eidByPackIndex
        },
        rect,
        additive
      );
      // Render shader reads selection live from the GPU mirror — sync &
      // markDirty. No repack needed: positions / filter / sizes unchanged.
      pipeline.writeSelectedFlag(selection.selectedFlag);
      const ms = performance.now() - t0;
      console.info(`[figma-ecs] marquee: +${added.toLocaleString()} selected in ${ms.toFixed(2)} ms`);
      hud.setSelected(selection.count);
      opsPanel?.setSelectionCount(selection.count);
      markDirty();
    },
    onClear() {
      if (selection.count === 0) return;
      clearSelection(selection);
      pipeline.writeSelectedFlag(selection.selectedFlag);
      hud.setSelected(0);
      opsPanel?.setSelectionCount(0);
      markDirty();
    }
  });

  // Initial pack — no filter, all shapes drawn.
  applyFilter(filter);
  // Boot frame — everything is wired, request the first paint.
  markDirty();

  const cameraUbo = new Float32Array(4);
  const viewportAabbBuf = new Float32Array(4);
  let lastVisibleSampleAt = 0;

  /**
   * One paint. Called by the scheduler only when something marked the world
   * dirty — never on a fixed timer. While idle, this function does not run
   * and no rAF is scheduled.
   *
   * Pipeline:
   *   1. upload camera + viewport UBOs
   *   2. compute pass — atomic reset, then dispatch cull workgroups; the
   *      shader emits visible pack-indices and the indirect-draw count
   *   3. render pass — `drawIndirect`; vertex shader skips off-screen rects
   *      because the count is bound by what compute wrote
   */
  function renderFrame(now: number): void {
    const tStart = performance.now();
    renderDevice.resize();

    writeCameraUbo(camera, renderDevice.width, renderDevice.height, cameraUbo);
    pipeline.writeCameraUbo(cameraUbo);

    // Viewport AABB in world space → compute cull UBO.
    const aabb = viewportAabb(camera, renderDevice.width, renderDevice.height);
    viewportAabbBuf[0] = aabb.minX;
    viewportAabbBuf[1] = aabb.maxX;
    viewportAabbBuf[2] = aabb.minY;
    viewportAabbBuf[3] = aabb.maxY;
    pipeline.writeViewport(viewportAabbBuf, drawCount);

    const view = renderDevice.context.getCurrentTexture().createView();
    pipeline.encodeFrame(view, { r: 0.06, g: 0.07, b: 0.09, a: 1 }, drawCount);

    // Async visible-count readback. The GPU cull just ran; copy its
    // `instanceCount` slot into the staging buffer and `mapAsync` it.
    // The HUD reads the count one frame later — imperceptible.
    if (now - lastVisibleSampleAt > VISIBLE_SAMPLE_INTERVAL_MS) {
      lastVisibleSampleAt = now;
      const readback = pipeline.readVisibleCount();
      if (readback) {
        void readback.then((count) => hud.setVisible(count));
      }
    }
    hud.setZoom(camera.zoom);
    hud.setFrameMs(performance.now() - tStart);
  }
}

main().catch((error) => {
  console.error('[figma-ecs] boot failed:', error);
  const body = document.body;
  const message = document.createElement('pre');
  message.style.color = '#f88';
  message.style.padding = '2rem';
  message.style.fontFamily = 'ui-monospace, monospace';
  message.textContent = `WebGPU boot failed:\n\n${error instanceof Error ? error.message : String(error)}`;
  body.appendChild(message);
});
