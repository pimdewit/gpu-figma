import { u32Shared } from '@gpu-figma/core';

/**
 * 2D uniform spatial grid stored as CSR (compressed sparse rows).
 *
 *   cellStart[c]                = start offset into `items` for cell c
 *   cellStart[c + 1]            = end offset (so cell c spans
 *                                  items[cellStart[c]..cellStart[c+1]))
 *   items[cellStart[c]..]       = pack-indices of shapes whose CENTRE
 *                                  falls inside cell c
 *
 * Two Uint32Arrays, both cache-friendly to walk. Per-query work scales with
 * the cells that intersect the query AABB, not with total shape count —
 * `selectInRect` and the HUD viewport count drop from O(N) to O(K).
 *
 * Shapes are stored under their **centre cell** only. Boundary shapes can
 * have AABBs that extend into neighbouring cells, so queries pad the cell
 * range by `maxExtent` (the largest half-width seen at rebuild time).
 *
 * Rebuilt by the filter pipeline alongside the SoA cull AABB — same
 * trigger, same data, three additional passes (~10 ms for 1 M items).
 */

export interface SpatialGrid {
  readonly cols: number;
  readonly rows: number;
  readonly cellWidth: number;
  readonly cellHeight: number;
  readonly worldMinX: number;
  readonly worldMinY: number;
  /** Largest half-extent (`max(hw, hh)`) seen at last rebuild. Used to pad queries. */
  maxExtent: number;
  /** Length `cols × rows + 1`. CSR start offsets. */
  cellStart: Uint32Array;
  /** Length = total items. Pack-indices densely packed by cell. */
  items: Uint32Array;
  /** Scratch — shared with the worker so the worker can rebuild in-place. */
  writeOffset: Uint32Array;
  /**
   * Rebuild over the visible pack-indexed SoA AABB arrays. Walks `count`
   * shapes three times — count, prefix sum, fill.
   */
  rebuild(
    cullCx: Float32Array,
    cullCy: Float32Array,
    cullHw: Float32Array,
    cullHh: Float32Array,
    count: number
  ): void;
}

export interface SpatialGridOptions {
  cols: number;
  rows: number;
  worldMinX: number;
  worldMinY: number;
  worldMaxX: number;
  worldMaxY: number;
  /** Max items that will ever be inserted; sizes `items`. */
  capacity: number;
}

export function createSpatialGrid(options: SpatialGridOptions): SpatialGrid {
  const cols = options.cols;
  const rows = options.rows;
  const numCells = cols * rows;
  const cellWidth = (options.worldMaxX - options.worldMinX) / cols;
  const cellHeight = (options.worldMaxY - options.worldMinY) / rows;
  const worldMinX = options.worldMinX;
  const worldMinY = options.worldMinY;

  // SAB-backed so the rebuild can run on a worker thread without copies.
  // `cellStart` length is numCells + 1 so cell c's range is
  // [cellStart[c], cellStart[c+1]) without a special-case for the last cell.
  const cellStart = u32Shared(numCells + 1);
  const items = u32Shared(options.capacity);
  // Scratch reused per rebuild to track the per-cell write offset.
  const writeOffset = u32Shared(numCells);

  function rebuild(
    cullCx: Float32Array,
    cullCy: Float32Array,
    cullHw: Float32Array,
    cullHh: Float32Array,
    count: number
  ): void {
    cellStart.fill(0);
    let maxHw = 0;
    let maxHh = 0;

    // Pass 1: count per cell + track max extent. Writes to cellStart[c+1]
    // so the prefix-sum pass below turns it into start offsets in place.
    for (let i = 0; i < count; i++) {
      const cx = cullCx[i];
      const cy = cullCy[i];
      let gx = ((cx - worldMinX) / cellWidth) | 0;
      let gy = ((cy - worldMinY) / cellHeight) | 0;
      if (gx < 0) gx = 0;
      else if (gx >= cols) gx = cols - 1;
      if (gy < 0) gy = 0;
      else if (gy >= rows) gy = rows - 1;
      const cell = gy * cols + gx;
      cellStart[cell + 1]++;
      const hw = cullHw[i];
      const hh = cullHh[i];
      if (hw > maxHw) maxHw = hw;
      if (hh > maxHh) maxHh = hh;
    }

    // Pass 2: prefix sum → cellStart[c] now holds the start offset for cell c.
    let acc = 0;
    for (let c = 0; c <= numCells; c++) {
      const here = cellStart[c];
      cellStart[c] = acc;
      acc += here;
    }

    // Pass 3: fill. `writeOffset` tracks the current write cursor per cell.
    writeOffset.set(cellStart.subarray(0, numCells));
    for (let i = 0; i < count; i++) {
      const cx = cullCx[i];
      const cy = cullCy[i];
      let gx = ((cx - worldMinX) / cellWidth) | 0;
      let gy = ((cy - worldMinY) / cellHeight) | 0;
      if (gx < 0) gx = 0;
      else if (gx >= cols) gx = cols - 1;
      if (gy < 0) gy = 0;
      else if (gy >= rows) gy = rows - 1;
      const cell = gy * cols + gx;
      items[writeOffset[cell]++] = i;
    }

    grid.maxExtent = Math.max(maxHw, maxHh);
  }

  const grid: SpatialGrid = {
    cols,
    rows,
    cellWidth,
    cellHeight,
    worldMinX,
    worldMinY,
    maxExtent: 0,
    cellStart,
    items,
    writeOffset,
    rebuild
  };

  return grid;
}

/**
 * Cell index range for a world-space AABB. Pads by `grid.maxExtent` so we
 * catch boundary shapes whose centre is in a neighbouring cell but whose
 * AABB intrudes into the query.
 *
 * Result is inclusive on both ends. `gxMin > gxMax` means the query is
 * fully outside the grid; callers should skip in that case.
 */
export function gridCellRange(
  grid: SpatialGrid,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number
): { gxMin: number; gxMax: number; gyMin: number; gyMax: number } {
  const padX = grid.maxExtent / grid.cellWidth;
  const padY = grid.maxExtent / grid.cellHeight;
  const fxMin = (minX - grid.worldMinX) / grid.cellWidth - padX;
  const fxMax = (maxX - grid.worldMinX) / grid.cellWidth + padX;
  const fyMin = (minY - grid.worldMinY) / grid.cellHeight - padY;
  const fyMax = (maxY - grid.worldMinY) / grid.cellHeight + padY;
  const gxMin = Math.max(0, Math.floor(fxMin));
  const gxMax = Math.min(grid.cols - 1, Math.floor(fxMax));
  const gyMin = Math.max(0, Math.floor(fyMin));
  const gyMax = Math.min(grid.rows - 1, Math.floor(fyMax));
  return { gxMin, gxMax, gyMin, gyMax };
}
