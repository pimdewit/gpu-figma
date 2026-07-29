/**
 * Instanced sprite renderer — textured, rotated, animation-frame-indexed quads.
 * Companion to the rect renderer in ./index.ts (left untouched for the bench).
 *
 * Per instance: 8 floats — cx, cy, halfW, halfH, angle (rad), frame (atlas cell
 * index), alpha, _. The atlas is a sprite sheet of cols×rows frames; the vertex
 * shader picks the frame's sub-rectangle and rotates the quad to `angle`.
 */

export const SPRITE_FLOATS = 8;
const SPRITE_BYTES = SPRITE_FLOATS * 4;

export interface SpriteSheet {
  source: ImageBitmap | HTMLCanvasElement | OffscreenCanvas;
  width: number;
  height: number;
  cols: number;
  rows: number;
}

const SHADER = /* wgsl */ `
struct Camera { tx: f32, ty: f32, sx: f32, sy: f32 };
@group(0) @binding(0) var<uniform> cam: Camera;

struct Inst { cx: f32, cy: f32, hw: f32, hh: f32, angle: f32, frame: f32, alpha: f32, pad: f32 };
@group(0) @binding(1) var<storage, read> insts: array<Inst>;

struct Sheet { cols: f32, rows: f32, p0: f32, p1: f32 };
@group(0) @binding(2) var<uniform> sheet: Sheet;
@group(0) @binding(3) var tex: texture_2d<f32>;
@group(0) @binding(4) var samp: sampler;

struct VOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) alpha: f32 };

@vertex
fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VOut {
  var corners = array<vec2f, 6>(
    vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0),
    vec2f(-1.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0)
  );
  // uv per corner: top of the sprite (y=+1) maps to v=0 (top of the frame).
  var uvs = array<vec2f, 6>(
    vec2f(0.0, 1.0), vec2f(1.0, 1.0), vec2f(0.0, 0.0),
    vec2f(0.0, 0.0), vec2f(1.0, 1.0), vec2f(1.0, 0.0)
  );
  let inst = insts[ii];
  let c = corners[vi];
  let ca = cos(inst.angle);
  let sa = sin(inst.angle);
  let lx = c.x * inst.hw;
  let ly = c.y * inst.hh;
  let rx = lx * ca - ly * sa;
  let ry = lx * sa + ly * ca;
  let world = vec2f(inst.cx + rx, inst.cy + ry);
  let ndc = vec2f((world.x - cam.tx) * cam.sx, (world.y - cam.ty) * cam.sy);

  let f = floor(inst.frame);
  let col = f - floor(f / sheet.cols) * sheet.cols;
  let row = floor(f / sheet.cols);
  let uv = (uvs[vi] + vec2f(col, row)) / vec2f(sheet.cols, sheet.rows);

  var out: VOut;
  out.pos = vec4f(ndc, 0.0, 1.0);
  out.uv = uv;
  out.alpha = inst.alpha;
  return out;
}

@fragment
fn fs(in: VOut) -> @location(0) vec4f {
  let t = textureSample(tex, samp, in.uv);
  let a = t.a * in.alpha;
  if (a < 0.01) { discard; }
  return vec4f(t.rgb * a, a); // premultiplied
}
`;

export interface SpriteRenderer {
  readonly device: GPUDevice;
  readonly capacity: number;
  resize(): { width: number; height: number };
  writeCamera(tx: number, ty: number, sx: number, sy: number): void;
  writeInstances(floats: Float32Array, offsetInstances: number): void;
  frame(drawCount: number, clear: GPUColor): void;
}

export async function createSpriteRenderer(
  canvas: HTMLCanvasElement,
  capacity: number,
  sheet: SpriteSheet
): Promise<SpriteRenderer> {
  if (!navigator.gpu) throw new Error('WebGPU not available.');
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new Error('No WebGPU adapter.');
  const device = await adapter.requestDevice();

  const context = canvas.getContext('webgpu');
  if (!context) throw new Error('No WebGPU canvas context.');
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: 'opaque' });

  const cameraUbo = device.createBuffer({
    size: 16,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
  });
  const sheetUbo = device.createBuffer({
    size: 16,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
  });
  device.queue.writeBuffer(sheetUbo, 0, new Float32Array([sheet.cols, sheet.rows, 0, 0]));

  const instanceBuffer = device.createBuffer({
    size: capacity * SPRITE_BYTES,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
  });

  const texture = device.createTexture({
    size: [sheet.width, sheet.height],
    format: 'rgba8unorm',
    usage:
      GPUTextureUsage.TEXTURE_BINDING |
      GPUTextureUsage.COPY_DST |
      GPUTextureUsage.RENDER_ATTACHMENT
  });
  device.queue.copyExternalImageToTexture(
    { source: sheet.source },
    { texture },
    [sheet.width, sheet.height]
  );
  // Nearest sampling: keeps pixel art crisp and avoids bleeding between
  // neighbouring atlas frames at their shared edges.
  const sampler = device.createSampler({ magFilter: 'nearest', minFilter: 'nearest' });

  const bgl = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'uniform' } },
      { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
      { binding: 2, visibility: GPUShaderStage.VERTEX, buffer: { type: 'uniform' } },
      { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
      { binding: 4, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'non-filtering' } }
    ]
  });
  const bindGroup = device.createBindGroup({
    layout: bgl,
    entries: [
      { binding: 0, resource: { buffer: cameraUbo } },
      { binding: 1, resource: { buffer: instanceBuffer } },
      { binding: 2, resource: { buffer: sheetUbo } },
      { binding: 3, resource: texture.createView() },
      { binding: 4, resource: sampler }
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
        offsetInstances * SPRITE_BYTES,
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
