/**
 * Repack worker — owns the per-filter-change rebuild of:
 *   - the packed instance buffer (GPU upload payload)
 *   - the SoA cull AABB mirror
 *   - the spatial grid CSR
 *   - the `eidByPackIndex` lookup
 *
 * All of these read from SharedArrayBuffer-backed component arrays. The
 * worker holds the same `Float32Array` / `Uint8Array` / `Uint32Array`
 * views as main thread — there is *no postMessage data copy*. The only
 * thing crossing the wire is a small command payload (filter state +
 * the kind-tag eid list, which is itself a SAB view per the bitecs
 * `query(world, components, asBuffer)` contract).
 *
 * The worker doesn't touch bitecs's world: world-mutating ops
 * (`addEntity` / `addComponent`) must stay on the main thread per the
 * bitecs multithreading docs. We only consume eid lists.
 *
 * Lifecycle:
 *   1. main posts `INIT` with every SAB ref + grid layout
 *   2. main posts `REPACK { filter, kindEids?, selectionCount }`
 *   3. worker writes packed/cull/eidByPackIndex/grid then posts `DONE { drawCount, ms }`
 */

import { INSTANCE_FLOATS } from '../render/rect-pipeline';

const SELECTED_FLOAT_OFFSET = 9;

interface RepackBuffers {
  shapeCount: number;
  // Source data (write-index keyed) — fed by seed + ops on main thread.
  instanceData: Float32Array;
  srcCx: Float32Array;
  srcCy: Float32Array;
  srcHw: Float32Array;
  srcHh: Float32Array;
  paletteByEntity: Uint8Array;
  eidByIndex: Uint32Array;
  indexByEid: Uint32Array;
  selectedFlag: Uint8Array;
  // Component-array refs — needed by data ops (TINT/ROUND/etc.).
  fillR: Float32Array;
  fillG: Float32Array;
  fillB: Float32Array;
  cornerRadius: Float32Array;
  transformX: Float32Array;
  transformY: Float32Array;
  transformW: Float32Array;
  transformH: Float32Array;
  // Output (pack-index keyed) — main thread reads after DONE.
  packed: Float32Array;
  cullCx: Float32Array;
  cullCy: Float32Array;
  cullHw: Float32Array;
  cullHh: Float32Array;
  eidByPackIndex: Uint32Array;
  /** Reverse map: eid → pack slot, or -1 if not in current visible set. */
  packIndexByEid: Int32Array;
  // Grid CSR + scratch.
  cellStart: Uint32Array;
  items: Uint32Array;
  writeOffset: Uint32Array;
}

interface GridLayout {
  cols: number;
  rows: number;
  cellWidth: number;
  cellHeight: number;
  worldMinX: number;
  worldMinY: number;
}

type InitMessage = {
  type: 'INIT';
  buffers: RepackBuffers;
  grid: GridLayout;
};

type RepackMessage = {
  type: 'REPACK';
  filter: { kind: number | null; palette: number | null };
  /**
   * SAB-backed Uint32Array of eids when `filter.kind !== null`, returned by
   * `query(world, [kindTag], asBuffer)` on the main thread. `null` when the
   * filter is unconstrained on kind.
   */
  kindEids: Uint32Array | null;
  selectionCount: number;
};

/**
 * Bulk-op messages — `selectedEids` is a SAB-backed `Uint32Array` returned by
 * `query(world, [Selected], asBuffer)` on the main thread. The worker iterates
 * the eid list and mutates the SAB-backed component arrays + `instanceData`
 * in place. No bitecs tag changes (those must stay on the main thread).
 */
type TintMessage = {
  type: 'TINT';
  selectedEids: Uint32Array;
  r: number;
  g: number;
  b: number;
};
type RoundMessage = { type: 'ROUND'; selectedEids: Uint32Array };
type SharpenMessage = { type: 'SHARPEN'; selectedEids: Uint32Array };
type ScatterMessage = { type: 'SCATTER'; selectedEids: Uint32Array };

type WorkerMessage =
  | InitMessage
  | RepackMessage
  | TintMessage
  | RoundMessage
  | SharpenMessage
  | ScatterMessage;

let buffers: RepackBuffers | undefined;
let grid: (GridLayout & { maxExtent: number }) | undefined;

self.onmessage = (event: MessageEvent<WorkerMessage>) => {
  const data = event.data;
  if (data.type === 'INIT') {
    buffers = data.buffers;
    grid = { ...data.grid, maxExtent: 0 };
    self.postMessage({ type: 'INIT_DONE' });
    return;
  }
  if (!buffers || !grid) {
    throw new Error(`repack worker received ${data.type} before INIT`);
  }

  if (data.type === 'REPACK') {
    const start = performance.now();
    const drawCount = repack(buffers, data, grid);
    rebuildGrid(buffers, drawCount, grid);
    const ms = performance.now() - start;
    self.postMessage({ type: 'DONE', drawCount, ms, maxExtent: grid.maxExtent });
    return;
  }

  const start = performance.now();
  let result: { touched: number; minPacked: number; maxPacked: number };
  switch (data.type) {
    case 'TINT':
      result = doTint(buffers, data.selectedEids, data.r, data.g, data.b);
      break;
    case 'ROUND':
      result = doRound(buffers, data.selectedEids);
      break;
    case 'SHARPEN':
      result = doSharpen(buffers, data.selectedEids);
      break;
    case 'SCATTER':
      result = doScatter(buffers, data.selectedEids);
      break;
  }
  const ms = performance.now() - start;
  self.postMessage({
    type: 'OP_DONE',
    op: data.type,
    touched: result.touched,
    minPacked: result.minPacked,
    maxPacked: result.maxPacked,
    ms
  });
};

/**
 * Color/radius ops write *three* places per shape so no repack is needed:
 *   1. component array (Fill.r/g/b, Corner.radius) — source of truth for queries
 *   2. instanceData[writeIdx]                       — source for the next full repack
 *   3. packed[packIdx]   (only when packIdx ≥ 0)    — what the GPU draws now
 *
 * The returned `minPacked` / `maxPacked` lets main upload only the touched
 * pack-index range via a single `writeBuffer` call instead of the full 48 MB.
 */
interface OpReturn {
  touched: number;
  minPacked: number;
  maxPacked: number;
}

function doTint(
  b: RepackBuffers,
  eids: Uint32Array,
  r: number,
  g: number,
  bChan: number
): OpReturn {
  const len = eids.length;
  const { fillR, fillG, fillB, indexByEid, instanceData, packed, packIndexByEid } = b;
  let minPacked = -1;
  let maxPacked = -1;
  for (let i = 0; i < len; i++) {
    const eid = eids[i];
    fillR[eid] = r;
    fillG[eid] = g;
    fillB[eid] = bChan;
    const writeIdx = indexByEid[eid];
    const sBase = writeIdx * INSTANCE_FLOATS;
    instanceData[sBase + 4] = r;
    instanceData[sBase + 5] = g;
    instanceData[sBase + 6] = bChan;
    const packIdx = packIndexByEid[eid];
    if (packIdx >= 0) {
      const pBase = packIdx * INSTANCE_FLOATS;
      packed[pBase + 4] = r;
      packed[pBase + 5] = g;
      packed[pBase + 6] = bChan;
      if (minPacked < 0 || packIdx < minPacked) minPacked = packIdx;
      if (packIdx > maxPacked) maxPacked = packIdx;
    }
  }
  return { touched: len, minPacked, maxPacked };
}

function doRound(b: RepackBuffers, eids: Uint32Array): OpReturn {
  const len = eids.length;
  const { cornerRadius, transformW, transformH, indexByEid, instanceData, packed, packIndexByEid } = b;
  let minPacked = -1;
  let maxPacked = -1;
  for (let i = 0; i < len; i++) {
    const eid = eids[i];
    const r = Math.min(transformW[eid], transformH[eid]) * 0.5;
    cornerRadius[eid] = r;
    const writeIdx = indexByEid[eid];
    instanceData[writeIdx * INSTANCE_FLOATS + 8] = r;
    const packIdx = packIndexByEid[eid];
    if (packIdx >= 0) {
      packed[packIdx * INSTANCE_FLOATS + 8] = r;
      if (minPacked < 0 || packIdx < minPacked) minPacked = packIdx;
      if (packIdx > maxPacked) maxPacked = packIdx;
    }
  }
  return { touched: len, minPacked, maxPacked };
}

function doSharpen(b: RepackBuffers, eids: Uint32Array): OpReturn {
  const len = eids.length;
  const { cornerRadius, indexByEid, instanceData, packed, packIndexByEid } = b;
  let minPacked = -1;
  let maxPacked = -1;
  for (let i = 0; i < len; i++) {
    const eid = eids[i];
    cornerRadius[eid] = 0;
    const writeIdx = indexByEid[eid];
    instanceData[writeIdx * INSTANCE_FLOATS + 8] = 0;
    const packIdx = packIndexByEid[eid];
    if (packIdx >= 0) {
      packed[packIdx * INSTANCE_FLOATS + 8] = 0;
      if (minPacked < 0 || packIdx < minPacked) minPacked = packIdx;
      if (packIdx > maxPacked) maxPacked = packIdx;
    }
  }
  return { touched: len, minPacked, maxPacked };
}

/**
 * Scatter mutates position → cull SoA + grid become invalid, so this op
 * does NOT do the packed-write fast path. Main triggers a full repack
 * after the worker reports done.
 */
function doScatter(b: RepackBuffers, eids: Uint32Array): OpReturn {
  const len = eids.length;
  const { transformX, transformY, indexByEid, instanceData, srcCx, srcCy } = b;
  for (let i = 0; i < len; i++) {
    const eid = eids[i];
    const dx = (Math.random() - 0.5) * 300;
    const dy = (Math.random() - 0.5) * 300;
    const x = transformX[eid] + dx;
    const y = transformY[eid] + dy;
    transformX[eid] = x;
    transformY[eid] = y;
    const writeIdx = indexByEid[eid];
    const base = writeIdx * INSTANCE_FLOATS;
    instanceData[base + 0] = x;
    instanceData[base + 1] = y;
    srcCx[writeIdx] = x;
    srcCy[writeIdx] = y;
  }
  return { touched: len, minPacked: -1, maxPacked: -1 };
}

function repack(b: RepackBuffers, msg: RepackMessage, _grid: GridLayout): number {
  const {
    instanceData,
    srcCx,
    srcCy,
    srcHw,
    srcHh,
    paletteByEntity,
    eidByIndex,
    indexByEid,
    selectedFlag,
    packed,
    cullCx,
    cullCy,
    cullHw,
    cullHh,
    eidByPackIndex,
    packIndexByEid
  } = b;
  const filter = msg.filter;
  // Wipe the eid → pack reverse map; new mapping fills below. Ops on entities
  // that aren't repacked into the visible set this round skip the packed
  // write (they keep their `instanceData` + component updates, so the next
  // repack picks them up).
  packIndexByEid.fill(-1);
  let written = 0;

  if (msg.kindEids !== null) {
    const eids = msg.kindEids;
    const len = eids.length;
    for (let i = 0; i < len; i++) {
      const eid = eids[i];
      if (filter.palette !== null && paletteByEntity[eid] !== filter.palette) continue;
      const sourceIndex = indexByEid[eid];
      copyInstance(instanceData, sourceIndex, packed, written, selectedFlag[eid]);
      cullCx[written] = srcCx[sourceIndex];
      cullCy[written] = srcCy[sourceIndex];
      cullHw[written] = srcHw[sourceIndex];
      cullHh[written] = srcHh[sourceIndex];
      eidByPackIndex[written] = eid;
      packIndexByEid[eid] = written;
      written++;
    }
  } else if (filter.palette !== null) {
    for (let i = 0; i < b.shapeCount; i++) {
      const eid = eidByIndex[i];
      if (paletteByEntity[eid] !== filter.palette) continue;
      copyInstance(instanceData, i, packed, written, selectedFlag[eid]);
      cullCx[written] = srcCx[i];
      cullCy[written] = srcCy[i];
      cullHw[written] = srcHw[i];
      cullHh[written] = srcHh[i];
      eidByPackIndex[written] = eid;
      packIndexByEid[eid] = written;
      written++;
    }
  } else {
    packed.set(instanceData.subarray(0, b.shapeCount * INSTANCE_FLOATS));
    written = b.shapeCount;
    if (msg.selectionCount > 0) {
      for (let i = 0; i < b.shapeCount; i++) {
        const eid = eidByIndex[i];
        packed[i * INSTANCE_FLOATS + SELECTED_FLOAT_OFFSET] = selectedFlag[eid];
      }
    }
    cullCx.set(srcCx.subarray(0, b.shapeCount));
    cullCy.set(srcCy.subarray(0, b.shapeCount));
    cullHw.set(srcHw.subarray(0, b.shapeCount));
    cullHh.set(srcHh.subarray(0, b.shapeCount));
    eidByPackIndex.set(eidByIndex.subarray(0, b.shapeCount));
    // For the no-filter path, pack-index == write-index, so the reverse
    // map is `packIndexByEid[eidByIndex[i]] = i`.
    for (let i = 0; i < b.shapeCount; i++) {
      packIndexByEid[eidByIndex[i]] = i;
    }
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

function rebuildGrid(
  b: RepackBuffers,
  count: number,
  gridState: GridLayout & { maxExtent: number }
): void {
  const { cellStart, items, writeOffset, cullCx, cullCy, cullHw, cullHh } = b;
  const cols = gridState.cols;
  const rows = gridState.rows;
  const cellWidth = gridState.cellWidth;
  const cellHeight = gridState.cellHeight;
  const worldMinX = gridState.worldMinX;
  const worldMinY = gridState.worldMinY;
  const numCells = cols * rows;

  cellStart.fill(0);
  let maxHw = 0;
  let maxHh = 0;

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

  let acc = 0;
  for (let c = 0; c <= numCells; c++) {
    const here = cellStart[c];
    cellStart[c] = acc;
    acc += here;
  }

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

  gridState.maxExtent = Math.max(maxHw, maxHh);
}
