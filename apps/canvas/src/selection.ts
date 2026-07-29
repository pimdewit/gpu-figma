import { u8Shared } from '@gpu-figma/core';
import { gridCellRange, type SpatialGrid } from './spatial-grid';

/**
 * Selection is a single SAB-backed `Uint8Array` keyed by entity ID — one
 * byte per entity, 1 = selected, 0 = unselected. No bitecs tag, no parallel
 * truth: the byte IS the source of truth and the worker / GPU read the same
 * memory.
 *
 * Dropping the `Selected` tag removes the ~15 ms `addComponent`/`removeComponent`
 * cost that used to dominate marquee selection on large sets. The shader
 * reads selection state by looking up `selectedFlag[eid]` per visible
 * instance (via `eidByPackIndex`) instead of through a pre-baked
 * `params.y` slot in the packed buffer.
 */
export interface SelectionState {
  selectedFlag: Uint8Array;
  count: number;
}

export interface SelectionContext {
  /** Spatial grid covering the current pack-indexed visible set. */
  grid: SpatialGrid;
  /** Pack-indexed cull SoA AABB — same data the grid was built over. */
  cullCx: Float32Array;
  cullCy: Float32Array;
  cullHw: Float32Array;
  cullHh: Float32Array;
  /** `eidByPackIndex[packIndex]` = entity ID at that grid slot. */
  eidByPackIndex: Uint32Array;
}

/** World rect, inclusive. Used for marquee hit-tests. */
export interface WorldRect {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** `capacity` must equal the eid-indexed component-array capacity. */
export function createSelection(capacity: number): SelectionState {
  return { selectedFlag: u8Shared(capacity), count: 0 };
}

/** Zero the entire selection flag. ~1 ms for 1 M bytes. */
export function clearSelection(state: SelectionState): void {
  if (state.count === 0) return;
  state.selectedFlag.fill(0);
  state.count = 0;
}

/**
 * Set the selected bit for every visible entity inside `rect`. The active
 * filter is implicit — `cull*` arrays only contain visible pack-indexed
 * shapes, so the walk naturally scopes to "what's on screen right now".
 * Walks only the grid cells the marquee intersects — typically 1–9 of
 * 1024 — making this O(K) instead of O(N).
 *
 * When `additive` is false, `clearSelection` is called first.
 */
/**
 * Single-shape pick at a world-space point. Walks the grid cells around the
 * point (padded by `maxExtent`, same as `selectInRect`), tests the point
 * against each candidate AABB, and keeps the hit with the **highest pack
 * index** — pack order is draw order, so that's the shape rendered on top.
 *
 * Hit-test is the AABB, not the rounded-rect SDF — a click in the corner
 * notch of a heavily-rounded shape still counts. Fine at this density.
 *
 * Semantics:
 *   - hit, `additive` false → selection becomes exactly that shape
 *   - hit, `additive` true  → toggle that shape in/out of the selection
 *   - miss, `additive` false → clear (click empty space deselects)
 *   - miss, `additive` true  → no-op
 *
 * Returns the eid of the hit shape, or -1 on miss.
 */
export function selectAtPoint(
  state: SelectionState,
  ctx: SelectionContext,
  x: number,
  y: number,
  additive: boolean
): number {
  const { grid, cullCx, cullCy, cullHw, cullHh, eidByPackIndex } = ctx;
  const { gxMin, gxMax, gyMin, gyMax } = gridCellRange(grid, x, y, x, y);

  let topPackIndex = -1;
  if (gxMin <= gxMax && gyMin <= gyMax) {
    const cellStart = grid.cellStart;
    const items = grid.items;
    const cols = grid.cols;
    for (let gy = gyMin; gy <= gyMax; gy++) {
      const rowBase = gy * cols;
      for (let gx = gxMin; gx <= gxMax; gx++) {
        const cell = rowBase + gx;
        const start = cellStart[cell];
        const end = cellStart[cell + 1];
        for (let k = start; k < end; k++) {
          const packIndex = items[k];
          if (packIndex <= topPackIndex) continue;
          if (Math.abs(x - cullCx[packIndex]) > cullHw[packIndex]) continue;
          if (Math.abs(y - cullCy[packIndex]) > cullHh[packIndex]) continue;
          topPackIndex = packIndex;
        }
      }
    }
  }

  if (topPackIndex < 0) {
    if (!additive) clearSelection(state);
    return -1;
  }

  const eid = eidByPackIndex[topPackIndex];
  const flags = state.selectedFlag;
  if (additive) {
    if (flags[eid] === 0) {
      flags[eid] = 1;
      state.count++;
    } else {
      flags[eid] = 0;
      state.count--;
    }
  } else {
    clearSelection(state);
    flags[eid] = 1;
    state.count = 1;
  }
  return eid;
}

export function selectInRect(
  state: SelectionState,
  ctx: SelectionContext,
  rect: WorldRect,
  additive: boolean
): number {
  if (!additive) clearSelection(state);

  const { grid, cullCx, cullCy, cullHw, cullHh, eidByPackIndex } = ctx;
  const { gxMin, gxMax, gyMin, gyMax } = gridCellRange(
    grid,
    rect.minX,
    rect.minY,
    rect.maxX,
    rect.maxY
  );
  if (gxMin > gxMax || gyMin > gyMax) return 0;

  const cellStart = grid.cellStart;
  const items = grid.items;
  const cols = grid.cols;
  const flags = state.selectedFlag;
  let added = 0;

  for (let gy = gyMin; gy <= gyMax; gy++) {
    const rowBase = gy * cols;
    for (let gx = gxMin; gx <= gxMax; gx++) {
      const cell = rowBase + gx;
      const start = cellStart[cell];
      const end = cellStart[cell + 1];
      for (let k = start; k < end; k++) {
        const packIndex = items[k];
        const cx = cullCx[packIndex];
        const cy = cullCy[packIndex];
        const hw = cullHw[packIndex];
        const hh = cullHh[packIndex];
        if (cx + hw < rect.minX) continue;
        if (cx - hw > rect.maxX) continue;
        if (cy + hh < rect.minY) continue;
        if (cy - hh > rect.maxY) continue;
        const eid = eidByPackIndex[packIndex];
        if (flags[eid] === 0) {
          flags[eid] = 1;
          state.count++;
          added++;
        }
      }
    }
  }
  return added;
}
