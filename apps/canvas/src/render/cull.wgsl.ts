/**
 * GPU-side viewport cull. One compute thread per packed instance reads its
 * `posSize`, AABB-tests against the camera viewport, and writes
 * `visibleIndex[i] = i` when visible, sentinel `0xffffffff` otherwise.
 *
 * Why this shape and NOT atomic-compaction:
 *   `atomicAdd` would let us pack visible indices into the front of the
 *   buffer and `drawIndirect` only that many — but the slot assignment is
 *   non-deterministic across threads. With premultiplied alpha blending,
 *   non-deterministic draw order means translucent overlaps flicker frame
 *   to frame. Keeping `visibleIndex[i] = i` (sentinel for invisibles)
 *   preserves the original pack-order, so blending is stable.
 *
 * The render pass calls `drawIndirect(indirect, 0)` with
 * `instanceCount = drawCount` (uploaded each frame via writeBuffer). The
 * vertex shader skips sentinel entries by collapsing them off-screen.
 *
 * A separate `visibleCount` atomic counter is bumped per visible instance —
 * the HUD `visible` counter reads it via `mapAsync`. No correctness
 * dependency on it, just statistics.
 */
export const CULL_WGSL = /* wgsl */ `
struct Instance {
  posSize: vec4<f32>,
  color:   vec4<f32>,
  params:  vec4<f32>,
};

struct Viewport {
  // (minX, maxX, minY, maxY)
  bounds: vec4<f32>,
  totalInstances: u32,
  _pad0: u32, _pad1: u32, _pad2: u32,
};

@group(0) @binding(0) var<storage, read>       instances:     array<Instance>;
@group(0) @binding(1) var<storage, read_write> visibleIndex:  array<u32>;
@group(0) @binding(2) var<storage, read_write> visibleCount:  atomic<u32>;
@group(0) @binding(3) var<uniform>             viewport:      Viewport;

const SENTINEL: u32 = 0xffffffffu;

@compute @workgroup_size(64)
fn cull(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = gid.x;
  if (i >= viewport.totalInstances) { return; }

  let posSize = instances[i].posSize;
  let cx = posSize.x;
  let cy = posSize.y;
  let hw = posSize.z;
  let hh = posSize.w;

  let bounds = viewport.bounds;
  let visible =
    cx + hw >= bounds.x &&
    cx - hw <= bounds.y &&
    cy + hh >= bounds.z &&
    cy - hh <= bounds.w;

  visibleIndex[i] = select(SENTINEL, i, visible);
  if (visible) {
    atomicAdd(&visibleCount, 1u);
  }
}

@compute @workgroup_size(1)
fn reset() {
  atomicStore(&visibleCount, 0u);
}
`;
