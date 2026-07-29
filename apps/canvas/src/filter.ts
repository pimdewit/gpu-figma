import { query, type World } from '@gpu-figma/core';
import { KIND_TAG_BY_INDEX } from './ecs/components';
import { INSTANCE_FLOATS } from './render/rect-pipeline';

/** Index in the instance struct of the selected flag (params.y). */
const SELECTED_FLOAT_OFFSET = 9;

/**
 * Active filter — both axes optional. `null` on an axis means "no constraint".
 * Constraints AND-compose: a `kind=Card, palette=Blue` filter matches blue
 * cards only.
 */
export interface FilterState {
  kind: number | null;
  palette: number | null;
}

export function createFilter(): FilterState {
  return { kind: null, palette: null };
}

/**
 * Walk the active matching set and pack a tightly-bound instance buffer.
 * Two paths:
 *   - kind constraint set → bitecs `query()` on that kind tag, then narrow
 *     by palette if needed
 *   - kind unconstrained → sequential walk, narrow by palette if needed
 *
 * Either way the per-shape work is O(matching) — the kind path skips the
 * 75 % of entities that aren't of that kind for free. That's the ECS
 * pitch: queries do the index work for you.
 *
 * Returns the count of packed instances. `packed` is reused frame-to-frame
 * — the pipeline reads only the first `count × INSTANCE_FLOATS` floats.
 */
export interface FilterInputs {
  shapeCount: number;
  /** Densely packed instance data, indexed by seed-write index. */
  instanceData: Float32Array;
  /** Eid-indexed palette table. */
  paletteByEntity: Uint8Array;
  /** `eidByIndex[written]` = eid at that pack slot. */
  eidByIndex: Uint32Array;
  /** `indexByEid[eid]` = pack slot for that eid. */
  indexByEid: Uint32Array;
  /** Eid-indexed selection flag. */
  selectedFlag: Uint8Array;
  /** Live count — informs whether the no-filter path needs to overlay bits. */
  selectionCount: number;
  /** Source SoA AABB (write-index keyed, kept in lockstep with ops). */
  srcCx: Float32Array;
  srcCy: Float32Array;
  srcHw: Float32Array;
  srcHh: Float32Array;
  /**
   * Cull output SoA AABB (pack-index keyed). Filled by `rebuildVisible` so
   * the per-frame `countViewportInstances` walks four contiguous arrays at
   * peak cache bandwidth instead of stride-12 in the packed buffer.
   */
  cullCx: Float32Array;
  cullCy: Float32Array;
  cullHw: Float32Array;
  cullHh: Float32Array;
  /**
   * `eidByPackIndex[packIndex]` = eid at that pack slot. Required by the
   * spatial-grid-based `selectInRect` so a cell hit can flip the right
   * entity's `Selected` tag.
   */
  eidByPackIndex: Uint32Array;
}

export function rebuildVisible(
  world: World,
  filter: FilterState,
  inputs: FilterInputs,
  packed: Float32Array
): number {
  const {
    instanceData,
    paletteByEntity,
    eidByIndex,
    indexByEid,
    selectedFlag,
    srcCx,
    srcCy,
    srcHw,
    srcHh,
    cullCx,
    cullCy,
    cullHw,
    cullHh,
    eidByPackIndex
  } = inputs;
  let written = 0;

  if (filter.kind !== null) {
    const tag = KIND_TAG_BY_INDEX[filter.kind];
    const eids = query(world, [tag]);
    for (const eid of eids) {
      if (filter.palette !== null && paletteByEntity[eid] !== filter.palette) continue;
      const sourceIndex = indexByEid[eid];
      copyInstance(instanceData, sourceIndex, packed, written, selectedFlag[eid]);
      cullCx[written] = srcCx[sourceIndex];
      cullCy[written] = srcCy[sourceIndex];
      cullHw[written] = srcHw[sourceIndex];
      cullHh[written] = srcHh[sourceIndex];
      eidByPackIndex[written] = eid;
      written++;
    }
  } else if (filter.palette !== null) {
    for (let i = 0; i < inputs.shapeCount; i++) {
      const eid = eidByIndex[i];
      if (paletteByEntity[eid] !== filter.palette) continue;
      copyInstance(instanceData, i, packed, written, selectedFlag[eid]);
      cullCx[written] = srcCx[i];
      cullCy[written] = srcCy[i];
      cullHw[written] = srcHw[i];
      cullHh[written] = srcHh[i];
      eidByPackIndex[written] = eid;
      written++;
    }
  } else {
    // No filter — packed === instanceData prefix. Memcpy, then overlay
    // selected bits only if there's anything selected.
    packed.set(instanceData.subarray(0, inputs.shapeCount * INSTANCE_FLOATS), 0);
    written = inputs.shapeCount;
    if (inputs.selectionCount > 0) {
      for (let i = 0; i < inputs.shapeCount; i++) {
        const eid = eidByIndex[i];
        packed[i * INSTANCE_FLOATS + SELECTED_FLOAT_OFFSET] = selectedFlag[eid];
      }
    }
    // SoA cull mirror — straight typed-array memcpy of all four.
    cullCx.set(srcCx.subarray(0, inputs.shapeCount));
    cullCy.set(srcCy.subarray(0, inputs.shapeCount));
    cullHw.set(srcHw.subarray(0, inputs.shapeCount));
    cullHh.set(srcHh.subarray(0, inputs.shapeCount));
    // No filter → pack-index === write-index, so eidByPackIndex is just
    // eidByIndex.
    eidByPackIndex.set(eidByIndex.subarray(0, inputs.shapeCount));
  }

  return written;
}

function copyInstance(
  source: Float32Array,
  sourceIndex: number,
  target: Float32Array,
  targetIndex: number,
  selected: number
): void {
  const sBase = sourceIndex * INSTANCE_FLOATS;
  const tBase = targetIndex * INSTANCE_FLOATS;
  for (let i = 0; i < INSTANCE_FLOATS; i++) {
    target[tBase + i] = source[sBase + i];
  }
  target[tBase + SELECTED_FLOAT_OFFSET] = selected;
}
