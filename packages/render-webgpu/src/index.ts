/**
 * Minimal instanced-rect WebGPU renderer — the SHARED draw path for the
 * SoA-vs-AoS benchmark twins. Purpose-built and deliberately tiny: both
 * `apps/bench-soa` and `apps/bench-aos` render through this exact code, so
 * the only thing that can differ between them is the CPU-side data layout.
 *
 * Per instance: 8 floats — posSize (cx, cy, halfW, halfH) + color (r,g,b,a).
 * No culling, no textures, no selection: this is a benchmark substrate, not
 * the hero app (that's `apps/canvas`, which keeps its own richer pipeline).
 */

/** Floats per instance in the storage buffer. Both strategies must match. */
export const INSTANCE_FLOATS = 8;
const INSTANCE_BYTES = INSTANCE_FLOATS * 4;

// Sprite renderer (textured + rotated + animation frames) lives alongside.
export { createSpriteRenderer, SPRITE_FLOATS } from './sprite';
export type { SpriteRenderer, SpriteSheet } from './sprite';

// 3D instanced-mesh renderer (city demo) + minimal mat4 math.
export { createSceneRenderer, mat4 } from './mesh';
export type { SceneRenderer, SceneModel, MeshData, Mat4 } from './mesh';

const SHADER = /* wgsl */ `
struct Camera { tx: f32, ty: f32, sx: f32, sy: f32 };
@group(0) @binding(0) var<uniform> cam: Camera;

struct Inst { cx: f32, cy: f32, hw: f32, hh: f32, r: f32, g: f32, b: f32, a: f32 };
@group(0) @binding(1) var<storage, read> insts: array<Inst>;

struct VOut { @builtin(position) pos: vec4f, @location(0) color: vec4f };

@vertex
fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VOut {
  var corners = array<vec2f, 6>(
    vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0),
    vec2f(-1.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0)
  );
  let inst = insts[ii];
  let c = corners[vi];
  let world = vec2f(inst.cx + c.x * inst.hw, inst.cy + c.y * inst.hh);
  let ndc = vec2f((world.x - cam.tx) * cam.sx, (world.y - cam.ty) * cam.sy);
  var out: VOut;
  out.pos = vec4f(ndc, 0.0, 1.0);
  out.color = vec4f(inst.r, inst.g, inst.b, inst.a);
  return out;
}

@fragment
fn fs(in: VOut) -> @location(0) vec4f {
  // Premultiplied — matches the one/one-minus-src-alpha blend below.
  return vec4f(in.color.rgb * in.color.a, in.color.a);
}
`;

export interface Renderer {
  readonly device: GPUDevice;
  readonly capacity: number;
  /** Sync canvas backing store to its CSS box × DPR. Returns current px size. */
  resize(): { width: number; height: number };
  /** Upload the camera vec4 (tx, ty, scaleX, scaleY). */
  writeCamera(tx: number, ty: number, sx: number, sy: number): void;
  /** Replace a prefix of the instance buffer. `floats.length % INSTANCE_FLOATS === 0`. */
  writeInstances(floats: Float32Array, offsetInstances: number): void;
  /** Encode + submit one frame drawing `drawCount` instances. */
  frame(drawCount: number, clear: GPUColor): void;
}

export async function createRenderer(
  canvas: HTMLCanvasElement,
  capacity: number
): Promise<Renderer> {
  if (!navigator.gpu) throw new Error('WebGPU not available (navigator.gpu undefined).');
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new Error('No WebGPU adapter.');
  const device = await adapter.requestDevice();

  const context = canvas.getContext('webgpu');
  if (!context) throw new Error('Failed to get a WebGPU canvas context.');
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: 'opaque' });

  const cameraUbo = device.createBuffer({
    size: 16,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    label: 'bench-camera'
  });

  const instanceBuffer = device.createBuffer({
    size: capacity * INSTANCE_BYTES,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    label: 'bench-instances'
  });

  const bgl = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'uniform' } },
      { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } }
    ]
  });
  const bindGroup = device.createBindGroup({
    layout: bgl,
    entries: [
      { binding: 0, resource: { buffer: cameraUbo } },
      { binding: 1, resource: { buffer: instanceBuffer } }
    ]
  });

  const module = device.createShaderModule({ code: SHADER });
  const pipeline = device.createRenderPipeline({
    layout: device.createPipelineLayout({ bindGroupLayouts: [bgl] }),
    vertex: { module, entryPoint: 'vs' },
    fragment: {
      module,
      entryPoint: 'fs',
      targets: [
        {
          format,
          blend: {
            color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
            alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }
          }
        }
      ]
    },
    primitive: { topology: 'triangle-list', cullMode: 'none' }
  });

  const camScratch = new Float32Array(4);

  return {
    device,
    capacity,
    resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = Math.max(1, Math.round(canvas.clientWidth * dpr));
      const height = Math.max(1, Math.round(canvas.clientHeight * dpr));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      return { width, height };
    },
    writeCamera(tx, ty, sx, sy) {
      camScratch[0] = tx;
      camScratch[1] = ty;
      camScratch[2] = sx;
      camScratch[3] = sy;
      device.queue.writeBuffer(cameraUbo, 0, camScratch.buffer);
    },
    writeInstances(floats, offsetInstances) {
      device.queue.writeBuffer(
        instanceBuffer,
        offsetInstances * INSTANCE_BYTES,
        floats.buffer,
        floats.byteOffset,
        floats.byteLength
      );
    },
    frame(drawCount, clear) {
      const encoder = device.createCommandEncoder();
      const pass = encoder.beginRenderPass({
        colorAttachments: [
          {
            view: context.getCurrentTexture().createView(),
            clearValue: clear,
            loadOp: 'clear',
            storeOp: 'store'
          }
        ]
      });
      if (drawCount > 0) {
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, bindGroup);
        pass.draw(6, drawCount);
      }
      pass.end();
      device.queue.submit([encoder.finish()]);
    }
  };
}
