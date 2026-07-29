/**
 * Render-on-demand scheduler. The canvas is a document, not a game — there's
 * no animation. Every frame that paints the same pixels as the previous
 * frame is wasted CPU + driver work + a compositor wake-up.
 *
 * The scheduler holds a `dirty` flag and queues at most one rAF at a time.
 * When idle, **no rAF is scheduled at all** — JS thread sleeps, compositor
 * sleeps, machine stays cool. State-mutating call sites (`input`,
 * `marquee`, filter chips, ops, texture apply, resize) call `markDirty()`,
 * which schedules a single rAF; that rAF clears the flag and renders.
 */

export interface FrameScheduler {
  /** Mark the world as needing a repaint. Idempotent within a frame. */
  markDirty(): void;
  /** Cancel any pending frame and prevent further scheduling. */
  dispose(): void;
}

export function createFrameScheduler(
  render: (now: number) => void
): FrameScheduler {
  let dirty = true;
  let scheduled = false;
  let rafId = 0;
  let disposed = false;

  function step(now: number): void {
    scheduled = false;
    rafId = 0;
    if (disposed || !dirty) return;
    dirty = false;
    render(now);
  }

  function markDirty(): void {
    if (disposed) return;
    dirty = true;
    if (!scheduled) {
      scheduled = true;
      rafId = requestAnimationFrame(step);
    }
  }

  // NB: we do NOT call `markDirty()` here. The caller wires everything
  // up first (camera, pipeline, worker), then calls `markDirty()`
  // explicitly to schedule the first paint. Otherwise the boot rAF could
  // fire before later `const`s are initialised — TDZ.

  return {
    markDirty,
    dispose(): void {
      disposed = true;
      if (rafId) cancelAnimationFrame(rafId);
    }
  };
}
