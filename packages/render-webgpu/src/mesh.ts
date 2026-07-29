/**
 * Minimal 3D instanced-mesh renderer (WebGPU). Companion to the 2D rect/sprite
 * renderers in this package — used by the city demo. Data-oriented by design:
 * geometry is uploaded once per model; per-instance state is a flat buffer of
 * mat4 model matrices (16 floats each), so a model with 10k instances is ONE
 * instanced draw fed straight from an SoA-friendly Float32Array.
 *
 * Perspective camera, depth buffer, a single directional light (lambert), and
 * one shared texture atlas (Kenney's colormap) for every model.
 */

// ---------------------------------------------------------------- mat4 (column-major)

export type Mat4 = Float32Array;

export const mat4 = {
  create(): Mat4 {
    const m = new Float32Array(16);
    m[0] = m[5] = m[10] = m[15] = 1;
    return m;
  },
  perspective(out: Mat4, fovY: number, aspect: number, near: number, far: number): Mat4 {
    // WebGPU clip space: z ∈ [0, 1].
    const f = 1 / Math.tan(fovY / 2);
    out.fill(0);
    out[0] = f / aspect;
    out[5] = f;
    out[11] = -1;
    out[10] = far / (near - far);
    out[14] = (far * near) / (near - far);
    return out;
  },
  lookAt(out: Mat4, eye: Vec3, center: Vec3, up: Vec3): Mat4 {
    const z = norm(sub(eye, center));
    const x = norm(cross(up, z));
    const y = cross(z, x);
    out[0] = x[0]; out[1] = y[0]; out[2] = z[0]; out[3] = 0;
    out[4] = x[1]; out[5] = y[1]; out[6] = z[1]; out[7] = 0;
    out[8] = x[2]; out[9] = y[2]; out[10] = z[2]; out[11] = 0;
    out[12] = -dot(x, eye); out[13] = -dot(y, eye); out[14] = -dot(z, eye); out[15] = 1;
    return out;
  },
  multiply(out: Mat4, a: Mat4, b: Mat4): Mat4 {
    for (let c = 0; c < 4; c++) {
      const b0 = b[c * 4], b1 = b[c * 4 + 1], b2 = b[c * 4 + 2], b3 = b[c * 4 + 3];
      out[c * 4 + 0] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
      out[c * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
      out[c * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
      out[c * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
    }
    return out;
  },
  /** Compose translate · rotateY · uniformScale directly into `out`. */
  modelYRS(out: Mat4, tx: number, ty: number, tz: number, rotY: number, scale: number): Mat4 {
    const c = Math.cos(rotY) * scale;
    const s = Math.sin(rotY) * scale;
    out[0] = c; out[1] = 0; out[2] = -s; out[3] = 0;
    out[4] = 0; out[5] = scale; out[6] = 0; out[7] = 0;
    out[8] = s; out[9] = 0; out[10] = c; out[11] = 0;
    out[12] = tx; out[13] = ty; out[14] = tz; out[15] = 1;
    return out;
  }
};

type Vec3 = readonly [number, number, number];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0]
];
const norm = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

// ---------------------------------------------------------------- renderer

export interface MeshData {
  positions: Float32Array; // vec3
  normals: Float32Array; // vec3
  uvs: Float32Array; // vec2
  indices: Uint32Array;
}

export interface SceneModel {
  /** Upload `count` instance matrices (count × 16 floats, column-major). */
  setInstances(matrices: Float32Array, count: number): void;
}

export interface SceneRenderer {
  readonly device: GPUDevice;
  addModel(mesh: MeshData, capacity: number): SceneModel;
  /** Sync canvas + depth buffer to the CSS box × DPR. Returns px size. */
  resize(): { width: number; height: number };
  /** viewProj: 16 floats. lightDir: world direction TO the light. ambient ∈ [0,1]. */
  setCamera(viewProj: Float32Array, lightDir: Vec3, ambient: number): void;
  render(clear: GPUColor): void;
}

const SHADER = /* wgsl */ `
struct Camera { viewProj: mat4x4f, light: vec4f }; // light.xyz = dir to light, light.w = ambient
@group(0) @binding(0) var<uniform> cam: Camera;
@group(0) @binding(1) var atlas: texture_2d<f32>;
@group(0) @binding(2) var samp: sampler;
@group(1) @binding(0) var<storage, read> models: array<mat4x4f>;

struct VOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) shade: f32 };

@vertex
fn vs(@location(0) position: vec3f, @location(1) normal: vec3f, @location(2) uv: vec2f,
      @builtin(instance_index) ii: u32) -> VOut {
  let model = models[ii];
  let world = model * vec4f(position, 1.0);
  let n = normalize((model * vec4f(normal, 0.0)).xyz);
  let diffuse = max(dot(n, normalize(cam.light.xyz)), 0.0);
  var out: VOut;
  out.pos = cam.viewProj * world;
  out.uv = uv;
  out.shade = cam.light.w + (1.0 - cam.light.w) * diffuse;
  return out;
}

@fragment
fn fs(in: VOut) -> @location(0) vec4f {
  let c = textureSample(atlas, samp, in.uv);
  return vec4f(c.rgb * in.shade, 1.0);
}
`;

const DEPTH_FORMAT: GPUTextureFormat = 'depth24plus';

export async function createSceneRenderer(
  canvas: HTMLCanvasElement,
  atlas: ImageBitmap | HTMLCanvasElement
): Promise<SceneRenderer> {
  if (!navigator.gpu) throw new Error('WebGPU not available.');
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new Error('No WebGPU adapter.');
  const device = await adapter.requestDevice();
  const context = canvas.getContext('webgpu');
  if (!context) throw new Error('No WebGPU canvas context.');
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: 'opaque' });

  const cameraUbo = device.createBuffer({
    size: 80, // mat4 (64) + vec4 (16)
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
  });

  const atlasTex = device.createTexture({
    size: [
      'width' in atlas ? atlas.width : (atlas as HTMLCanvasElement).width,
      'height' in atlas ? atlas.height : (atlas as HTMLCanvasElement).height
    ],
    format: 'rgba8unorm',
    usage:
      GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT
  });
  device.queue.copyExternalImageToTexture({ source: atlas }, { texture: atlasTex }, [
    atlasTex.width,
    atlasTex.height
  ]);
  const sampler = device.createSampler({ magFilter: 'nearest', minFilter: 'nearest' });

  const sharedBgl = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'uniform' } },
      { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
      { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'non-filtering' } }
    ]
  });
  const instanceBgl = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } }
    ]
  });
  const sharedBg = device.createBindGroup({
    layout: sharedBgl,
    entries: [
      { binding: 0, resource: { buffer: cameraUbo } },
      { binding: 1, resource: atlasTex.createView() },
      { binding: 2, resource: sampler }
    ]
  });

  const module = device.createShaderModule({ code: SHADER });
  const pipeline = device.createRenderPipeline({
    layout: device.createPipelineLayout({ bindGroupLayouts: [sharedBgl, instanceBgl] }),
    vertex: {
      module,
      entryPoint: 'vs',
      buffers: [
        { arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] },
        { arrayStride: 12, attributes: [{ shaderLocation: 1, offset: 0, format: 'float32x3' }] },
        { arrayStride: 8, attributes: [{ shaderLocation: 2, offset: 0, format: 'float32x2' }] }
      ]
    },
    fragment: { module, entryPoint: 'fs', targets: [{ format }] },
    primitive: { topology: 'triangle-list', cullMode: 'back', frontFace: 'ccw' },
    depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: true, depthCompare: 'less' }
  });

  interface Model {
    positions: GPUBuffer;
    normals: GPUBuffer;
    uvs: GPUBuffer;
    indices: GPUBuffer;
    indexCount: number;
    instanceBuf: GPUBuffer;
    instanceBg: GPUBindGroup;
    instanceCount: number;
  }
  const modelsList: Model[] = [];

  function makeVertexBuffer(data: Float32Array): GPUBuffer {
    const buf = device.createBuffer({
      size: data.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST
    });
    device.queue.writeBuffer(buf, 0, data.buffer, data.byteOffset, data.byteLength);
    return buf;
  }

  let depth: GPUTexture | null = null;
  let depthW = 0;
  let depthH = 0;

  return {
    device,
    addModel(mesh, capacity) {
      const indexBuf = device.createBuffer({
        size: mesh.indices.byteLength,
        usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST
      });
      device.queue.writeBuffer(indexBuf, 0, mesh.indices.buffer, mesh.indices.byteOffset, mesh.indices.byteLength);
      const instanceBuf = device.createBuffer({
        size: capacity * 64,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
      });
      const model: Model = {
        positions: makeVertexBuffer(mesh.positions),
        normals: makeVertexBuffer(mesh.normals),
        uvs: makeVertexBuffer(mesh.uvs),
        indices: indexBuf,
        indexCount: mesh.indices.length,
        instanceBuf,
        instanceBg: device.createBindGroup({
          layout: instanceBgl,
          entries: [{ binding: 0, resource: { buffer: instanceBuf } }]
        }),
        instanceCount: 0
      };
      modelsList.push(model);
      return {
        setInstances(matrices, count) {
          device.queue.writeBuffer(instanceBuf, 0, matrices.buffer, matrices.byteOffset, count * 64);
          model.instanceCount = count;
        }
      };
    },
    resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = Math.max(1, Math.round(canvas.clientWidth * dpr));
      const height = Math.max(1, Math.round(canvas.clientHeight * dpr));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      if (!depth || depthW !== width || depthH !== height) {
        depth?.destroy();
        depth = device.createTexture({
          size: [width, height],
          format: DEPTH_FORMAT,
          usage: GPUTextureUsage.RENDER_ATTACHMENT
        });
        depthW = width;
        depthH = height;
      }
      return { width, height };
    },
    setCamera(viewProj, lightDir, ambient) {
      const buf = new Float32Array(20);
      buf.set(viewProj.subarray(0, 16), 0);
      buf[16] = lightDir[0];
      buf[17] = lightDir[1];
      buf[18] = lightDir[2];
      buf[19] = ambient;
      device.queue.writeBuffer(cameraUbo, 0, buf.buffer);
    },
    render(clear) {
      if (!depth) return;
      const encoder = device.createCommandEncoder();
      const pass = encoder.beginRenderPass({
        colorAttachments: [
          {
            view: context.getCurrentTexture().createView(),
            clearValue: clear,
            loadOp: 'clear',
            storeOp: 'store'
          }
        ],
        depthStencilAttachment: {
          view: depth.createView(),
          depthClearValue: 1,
          depthLoadOp: 'clear',
          depthStoreOp: 'store'
        }
      });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, sharedBg);
      for (const m of modelsList) {
        if (m.instanceCount === 0) continue;
        pass.setVertexBuffer(0, m.positions);
        pass.setVertexBuffer(1, m.normals);
        pass.setVertexBuffer(2, m.uvs);
        pass.setIndexBuffer(m.indices, 'uint32');
        pass.setBindGroup(1, m.instanceBg);
        pass.drawIndexed(m.indexCount, m.instanceCount);
      }
      pass.end();
      device.queue.submit([encoder.finish()]);
    }
  };
}
