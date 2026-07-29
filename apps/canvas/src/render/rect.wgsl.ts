/**
 * Instanced rounded-rect shader. One quad per instance, six vertices via
 * `@builtin(vertex_index)`. Per-instance data lives in a storage buffer —
 * exactly the ECS component layout, no marshalling step.
 */
export const RECT_WGSL = /* wgsl */ `
struct Camera {
  // (scaleX, scaleY, offsetX, offsetY) — world * scale + offset = clip.xy
  worldToClip: vec4<f32>,
};

struct Instance {
  // (cx, cy, halfW, halfH) — center + half-extents in world units
  posSize: vec4<f32>,
  // (r, g, b, a) — straight, premultiplied in fs
  color:   vec4<f32>,
  // (cornerRadius, selected, layerIndex, _) — layerIndex < 0 → no texture
  params:  vec4<f32>,
};

@group(0) @binding(0) var<uniform>            camera:         Camera;
@group(0) @binding(1) var<storage, read>      instances:      array<Instance>;
@group(0) @binding(2) var                     atlas:          texture_2d_array<f32>;
@group(0) @binding(3) var                     atlasSampler:   sampler;
@group(0) @binding(4) var<storage, read>      visibleIndex:   array<u32>;
@group(0) @binding(5) var<storage, read>      eidByPackIndex: array<u32>;
@group(0) @binding(6) var<storage, read>      selectedFlag:   array<u32>;

struct VsOut {
  @builtin(position) position:   vec4<f32>,
  @location(0)       local:      vec2<f32>,   // local coord, world units
  @location(1)       halfSize:   vec2<f32>,
  @location(2)       radius:     f32,
  @location(3)       color:      vec4<f32>,
  @location(4)       selected:   f32,
  @location(5)       uv:         vec2<f32>,
  @location(6) @interpolate(flat) layerIndex: i32,
};

// Six vertices forming two CCW triangles for a quad in [-1, 1]^2.
const QUAD_CORNERS = array<vec2<f32>, 6>(
  vec2<f32>(-1.0, -1.0),
  vec2<f32>( 1.0, -1.0),
  vec2<f32>( 1.0,  1.0),
  vec2<f32>(-1.0, -1.0),
  vec2<f32>( 1.0,  1.0),
  vec2<f32>(-1.0,  1.0),
);

@vertex
fn vs(
  @builtin(vertex_index)   vid: u32,
  @builtin(instance_index) iid: u32,
) -> VsOut {
  // iid walks 0..drawCount-1. visibleIndex[iid] is either iid (when the
  // compute cull marked the instance visible) or a sentinel (when not).
  // Collapse sentinel-marked instances to a position outside clip space
  // — the rasterizer drops the triangles for free.
  let realIdx = visibleIndex[iid];
  if (realIdx == 0xffffffffu) {
    var out: VsOut;
    out.position = vec4<f32>(2.0, 2.0, 2.0, 1.0);
    return out;
  }
  let inst = instances[realIdx];
  let corner = QUAD_CORNERS[vid];
  let halfSize = inst.posSize.zw;
  let local = corner * halfSize;
  let world = inst.posSize.xy + local;

  let clipXY = world * camera.worldToClip.xy + camera.worldToClip.zw;

  var out: VsOut;
  out.position = vec4<f32>(clipXY, 0.0, 1.0);
  out.local = local;
  out.halfSize = halfSize;
  out.radius = inst.params.x;
  out.color = inst.color;
  // Selection is read live from the SAB-backed selectedFlag mirror, not
  // baked into params.y at repack time. Marquee / clear update the flag
  // and the next frame reflects it without any pack-buffer rewrite.
  // The buffer is u8-per-eid packed into u32 words — extract the byte
  // from the surrounding word to avoid a u8→u32 widening pass on upload.
  let eid = eidByPackIndex[realIdx];
  let word = selectedFlag[eid >> 2u];
  let byte = (word >> ((eid & 3u) * 8u)) & 0xffu;
  out.selected = select(0.0, 1.0, byte != 0u);
  // Quad corners are [-1, 1]^2 — map to [0, 1]^2 for texture sampling.
  out.uv = corner * vec2<f32>(0.5, 0.5) + vec2<f32>(0.5, 0.5);
  out.layerIndex = i32(inst.params.z);
  return out;
}

fn sd_round_box(p: vec2<f32>, b: vec2<f32>, r: f32) -> f32 {
  let q = abs(p) - b + vec2<f32>(r);
  return min(max(q.x, q.y), 0.0) + length(max(q, vec2<f32>(0.0))) - r;
}

// Accent ring colour for selected shapes. Matches the chip "active" hue.
const ACCENT: vec3<f32> = vec3<f32>(0.78, 0.46, 1.0);

@fragment
fn fs(in: VsOut) -> @location(0) vec4<f32> {
  let r = min(in.radius, min(in.halfSize.x, in.halfSize.y));
  let d = sd_round_box(in.local, in.halfSize, r);
  let aa = max(fwidth(d), 1e-4);
  let fillCoverage = 1.0 - smoothstep(-aa, aa, d);
  var rgb = in.color.rgb;
  // Sample the atlas unconditionally so derivatives are uniform; gate
  // the *use* via select(). Layer index clamped to 0 when no texture.
  let safeLayer = max(in.layerIndex, 0);
  let sampled = textureSample(atlas, atlasSampler, in.uv, safeLayer);
  rgb = select(rgb, rgb * sampled.rgb, in.layerIndex >= 0);
  var alpha = in.color.a * fillCoverage;
  if (in.selected > 0.5) {
    // Inner SDF ring just inside the silhouette. Width scales with screen
    // pixels so it stays visible at any zoom.
    let stroke = max(aa * 6.0, 1.5);
    let ringD = abs(d + stroke * 0.5) - stroke * 0.5;
    let ringCoverage = clamp(1.0 - smoothstep(-aa, aa, ringD), 0.0, 1.0);
    rgb = mix(rgb, ACCENT, ringCoverage);
    alpha = max(alpha, ringCoverage);
  }
  return vec4<f32>(rgb * alpha, alpha);
}
`;
