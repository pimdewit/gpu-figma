import { addComponent, hasComponent, removeComponent, type World } from '@gpu-figma/core';
import { NO_TEXTURE_LAYER, Textured, TexturedFill } from './ecs/components';
import { INSTANCE_FLOATS } from './render/rect-pipeline';

/**
 * Main-thread bulk ops. Most bulk ops (tint/round/scatter/…) run on the
 * worker pool — see `repack.worker.ts`. The ops here mutate bitecs tag
 * membership (`addComponent` / `removeComponent`), and the bitecs world is
 * not thread-safe per the multithreading docs, so they stay on main.
 *
 * Selection has no bitecs tag — it lives in the SAB `selectedFlag` byte
 * array (see `selection.ts`). Callers walk the flags into an eid list
 * (`selectedEidsForWorker` in `main.ts`) and pass it in; a
 * `query(world, [Selected])` would return nothing.
 *
 * Each op writes the component array (source of truth) and mirrors into the
 * write-indexed `instanceData` so the follow-up repack uploads the new
 * values. Each returns entities touched + wall-clock so the UI can surface
 * "you just mutated N shapes in X ms".
 */

export interface OpsContext {
  world: World;
  shapeCount: number;
  /** Densely-packed instance data, indexed by pack slot. */
  instanceData: Float32Array;
  /** `indexByEid[eid]` = pack slot. */
  indexByEid: Uint32Array;
  /**
   * Source SoA AABB mirror — kept in lockstep with `instanceData`'s posSize
   * so the per-frame viewport cull walks contiguous arrays. Ops that mutate
   * position OR size must update these.
   */
  srcCx: Float32Array;
  srcCy: Float32Array;
  srcHw: Float32Array;
  srcHh: Float32Array;
}

export interface OpResult {
  touched: number;
  ms: number;
}

function timeOp(work: () => number): OpResult {
  const t0 = performance.now();
  const touched = work();
  const ms = performance.now() - t0;
  return { touched, ms };
}

/**
 * Assign atlas `layerIndex` to every shape in `eids`; adds the `Textured` tag.
 */
export function applyTextureSelected(ctx: OpsContext, eids: Uint32Array, layerIndex: number): OpResult {
  return timeOp(() => {
    for (const eid of eids) {
      if (!hasComponent(ctx.world, eid, Textured)) addComponent(ctx.world, eid, Textured);
      TexturedFill.layerIndex[eid] = layerIndex;
      const base = ctx.indexByEid[eid] * INSTANCE_FLOATS;
      ctx.instanceData[base + 10] = layerIndex;
    }
    return eids.length;
  });
}

/** Remove `Textured` from every shape in `eids`; resets layer to the sentinel. */
export function clearTextureSelected(ctx: OpsContext, eids: Uint32Array): OpResult {
  return timeOp(() => {
    for (const eid of eids) {
      if (hasComponent(ctx.world, eid, Textured)) removeComponent(ctx.world, eid, Textured);
      TexturedFill.layerIndex[eid] = 0;
      const base = ctx.indexByEid[eid] * INSTANCE_FLOATS;
      ctx.instanceData[base + 10] = NO_TEXTURE_LAYER;
    }
    return eids.length;
  });
}
