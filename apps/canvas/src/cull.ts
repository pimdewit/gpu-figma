import type { Camera2D } from './render/camera';
import { viewportAabb } from './render/camera';

/**
 * Count instances whose AABB intersects the camera viewport. Walks four
 * contiguous Float32Arrays in lockstep — every cache line is 100 % useful,
 * the hardware prefetcher gets perfect signal. ~0.4–0.5 ms for 1 M items
 * on a modern laptop; was ~2 ms when walking the stride-12 packed buffer
 * because three quarters of every cache line was render-only payload.
 *
 * The four arrays are populated by `rebuildVisible` in lockstep with the
 * packed instance buffer, so `cullCx[i]` matches the i-th packed instance.
 */
export function countViewportInstances(
  camera: Camera2D,
  viewportW: number,
  viewportH: number,
  cullCx: Float32Array,
  cullCy: Float32Array,
  cullHw: Float32Array,
  cullHh: Float32Array,
  count: number
): number {
  const a = viewportAabb(camera, viewportW, viewportH);
  const minX = a.minX;
  const maxX = a.maxX;
  const minY = a.minY;
  const maxY = a.maxY;
  let n = 0;
  for (let i = 0; i < count; i++) {
    const cx = cullCx[i];
    const cy = cullCy[i];
    const hw = cullHw[i];
    const hh = cullHh[i];
    if (cx + hw < minX) continue;
    if (cx - hw > maxX) continue;
    if (cy + hh < minY) continue;
    if (cy - hh > maxY) continue;
    n++;
  }
  return n;
}
