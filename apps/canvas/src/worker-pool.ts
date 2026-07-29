/**
 * Worker pool — N copies of `repack.worker.ts`, all initialised with the
 * same SAB references. Repacks stay single-worker (the spatial-grid CSR
 * build doesn't trivially parallelise), but bulk ops fan out:
 * `selectedEids` is sliced via `Uint32Array.subarray()` so each worker
 * iterates a disjoint range of eids. The slices share the same backing
 * `SharedArrayBuffer`, so the fan-out is zero-copy.
 *
 * Pattern follows the bitecs multithreading doc verbatim — partitioned
 * lockless dispatch over a SAB-backed `Uint32Array`.
 */

import type { FilterState } from './filter';

/** Result shape echoed back by every worker for an op. */
export interface OpReply {
  touched: number;
  minPacked: number;
  maxPacked: number;
  ms: number;
}

/** Result shape echoed back by worker 0 for a repack. */
export interface RepackReply {
  drawCount: number;
  ms: number;
  maxExtent: number;
}

/** Init payload — same bag every worker receives. */
export interface InitPayload {
  buffers: Record<string, unknown>;
  grid: Record<string, unknown>;
}

/** Per-op parameters that ride alongside the eid slice. */
export type OpType = 'TINT' | 'ROUND' | 'SHARPEN' | 'SCATTER';
export interface OpExtras {
  TINT: { r: number; g: number; b: number };
  ROUND: Record<string, never>;
  SHARPEN: Record<string, never>;
  SCATTER: Record<string, never>;
}

interface WorkerHandle {
  worker: Worker;
  resolver: ((data: unknown) => void) | null;
}

export interface WorkerPool {
  readonly size: number;
  init(payload: InitPayload): Promise<void>;
  /**
   * Run a repack on worker 0. Grid rebuild is not partitioned.
   */
  runRepack(message: {
    filter: FilterState;
    kindEids: Uint32Array | null;
    selectionCount: number;
  }): Promise<RepackReply>;
  /**
   * Partition `selectedEids` across the pool and run the op in parallel.
   * Reduces per-worker `{touched, minPacked, maxPacked}` into a global
   * result.
   */
  runOp<K extends OpType>(
    op: K,
    selectedEids: Uint32Array,
    extras: OpExtras[K]
  ): Promise<OpReply>;
  dispose(): void;
}

/**
 * Below this selection size, parallelism is pure overhead. Single-worker
 * dispatch wins because each `postMessage` round-trip is ~10–30 µs and
 * the inner loop on 5 k entities takes <0.5 ms.
 */
const PARALLEL_THRESHOLD = 10_000;

/** Floor on the per-worker slice when parallel-dispatching. */
const MIN_SLICE_SIZE = 5_000;

export function createWorkerPool(
  WorkerCtor: new () => Worker,
  size: number
): WorkerPool {
  const handles: WorkerHandle[] = Array.from({ length: size }, () => {
    const worker = new WorkerCtor();
    const handle: WorkerHandle = { worker, resolver: null };
    worker.onmessage = (event: MessageEvent) => {
      const r = handle.resolver;
      handle.resolver = null;
      r?.(event.data);
    };
    return handle;
  });

  function request(handle: WorkerHandle, message: unknown): Promise<unknown> {
    return new Promise((resolve) => {
      if (handle.resolver) {
        throw new Error('worker-pool: request issued while previous in-flight');
      }
      handle.resolver = resolve;
      handle.worker.postMessage(message);
    });
  }

  async function init(payload: InitPayload): Promise<void> {
    await Promise.all(
      handles.map((handle) => request(handle, { type: 'INIT', ...payload }))
    );
  }

  async function runRepack(message: {
    filter: FilterState;
    kindEids: Uint32Array | null;
    selectionCount: number;
  }): Promise<RepackReply> {
    const data = (await request(handles[0], { type: 'REPACK', ...message })) as RepackReply;
    return data;
  }

  function partition(eids: Uint32Array, workerCount: number): Uint32Array[] {
    const base = Math.floor(eids.length / workerCount);
    const remainder = eids.length % workerCount;
    const slices: Uint32Array[] = [];
    let offset = 0;
    for (let i = 0; i < workerCount; i++) {
      const sliceLen = base + (i < remainder ? 1 : 0);
      slices.push(eids.subarray(offset, offset + sliceLen));
      offset += sliceLen;
    }
    return slices;
  }

  async function runOp<K extends OpType>(
    op: K,
    selectedEids: Uint32Array,
    extras: OpExtras[K]
  ): Promise<OpReply> {
    if (selectedEids.length === 0) {
      return { touched: 0, minPacked: -1, maxPacked: -1, ms: 0 };
    }

    const workersWanted =
      selectedEids.length < PARALLEL_THRESHOLD
        ? 1
        : Math.min(size, Math.max(1, Math.floor(selectedEids.length / MIN_SLICE_SIZE)));

    const slices = partition(selectedEids, workersWanted);
    const replies = (await Promise.all(
      slices.map((slice, i) =>
        request(handles[i], { type: op, selectedEids: slice, ...extras })
      )
    )) as OpReply[];

    // Reduce per-worker results. ms = wall-clock of the slowest worker (they
    // ran in parallel). minPacked / maxPacked merge to a global range.
    let touched = 0;
    let minPacked = -1;
    let maxPacked = -1;
    let ms = 0;
    for (const r of replies) {
      touched += r.touched;
      if (r.minPacked >= 0 && (minPacked < 0 || r.minPacked < minPacked)) {
        minPacked = r.minPacked;
      }
      if (r.maxPacked > maxPacked) maxPacked = r.maxPacked;
      if (r.ms > ms) ms = r.ms;
    }
    return { touched, minPacked, maxPacked, ms };
  }

  function dispose(): void {
    for (const handle of handles) handle.worker.terminate();
  }

  return {
    size,
    init,
    runRepack,
    runOp,
    dispose
  };
}

/**
 * Default pool size — leave one core for the main thread + the
 * compositor, cap at 4 to keep the postMessage fan-out cheap. Tunable
 * via the constant if a different machine profile is in scope.
 */
export function pickPoolSize(): number {
  const cores = (navigator.hardwareConcurrency ?? 4) | 0;
  return Math.max(1, Math.min(4, cores - 1));
}
