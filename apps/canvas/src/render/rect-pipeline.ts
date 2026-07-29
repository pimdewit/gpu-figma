import { CULL_WGSL } from './cull.wgsl';
import type { RenderDevice } from './device';
import { RECT_WGSL } from './rect.wgsl';

/**
 * Per-instance layout — three vec4s, 48 bytes:
 *   floats 0..3  posSize  (cx, cy, halfW, halfH)
 *   floats 4..7  color    (r, g, b, a)
 *   floats 8..11 params   (cornerRadius, selected, layerIndex, _)
 * `layerIndex` is an i32 encoded as f32 — values < 0 mean "no texture".
 * Matches WGSL `struct Instance` exactly so we can write component data
 * into the GPU buffer with zero marshalling.
 */
export const INSTANCE_FLOATS = 12;
export const INSTANCE_BYTES = INSTANCE_FLOATS * 4;
/** Indirect-draw payload: [vertexCount, instanceCount, firstVertex, firstInstance]. */
const INDIRECT_BYTES = 16;

export interface RectPipeline {
  /**
   * Encode + submit one paint. Owns the command encoder lifecycle, the
   * compute cull pass, the render pass, and the queue submit. Callers
   * only hand in the swap-chain view + clear colour.
   */
  encodeFrame(view: GPUTextureView, clearColor: GPUColor, drawCount: number): void;
  /** Upload eid-by-pack-index map after a repack. SAB-source, GPU-mirror. */
  writeEidByPackIndex(data: Uint32Array): void;
  /**
   * Upload the selection flag mirror. `data` is the SAB Uint8Array; we
   * widen each byte to u32 on the way to the GPU so WGSL gets a friendly
   * `array<u32>`. ~1 ms for 1 M.
   */
  writeSelectedFlag(data: Uint8Array): void;
  /** Upload the camera vec4 to the camera UBO. */
  writeCameraUbo(data: Float32Array): void;
  /**
   * Upload the viewport AABB + total-instance count read by the compute
   * cull. Layout: vec4 bounds (minX, maxX, minY, maxY), u32 totalInstances + 3 u32 pad.
   */
  writeViewport(data: Float32Array, totalInstances: number): void;
  /**
   * Replace (a prefix of) the per-instance storage buffer. `offsetInstances`
   * is in *instances* (not bytes); `floats.length` must be a multiple of
   * INSTANCE_FLOATS.
   */
  writeInstances(floats: Float32Array, offsetInstances: number): void;
  /** Total capacity of the per-instance storage buffer, in instances. */
  readonly capacity: number;
  /**
   * Async readback of the indirect buffer's `instanceCount` slot — i.e. the
   * actual count of GPU-visible instances from the last cull pass. Returns
   * null if a readback is already in flight (don't await; just poll).
   */
  readVisibleCount(): Promise<number> | null;
  dispose(): void;
}

export function createRectPipeline(
  renderDevice: RenderDevice,
  maxInstances: number,
  atlasTexture: GPUTexture,
  atlasSampler: GPUSampler
): RectPipeline {
  const { device, format } = renderDevice;

  const cameraUbo = device.createBuffer({
    size: 16, // one vec4
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    label: 'rect-camera-ubo'
  });

  // Viewport UBO for the cull compute: vec4 bounds (16 B) + u32 total + 3 u32 pad (16 B).
  const viewportUbo = device.createBuffer({
    size: 32,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    label: 'rect-viewport-ubo'
  });

  const instanceBuffer = device.createBuffer({
    size: maxInstances * INSTANCE_BYTES,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    label: 'rect-instance-storage'
  });

  // Output of the cull compute — pack-indices of visible instances.
  const visibleIndexBuffer = device.createBuffer({
    size: maxInstances * 4,
    usage: GPUBufferUsage.STORAGE,
    label: 'rect-visible-index'
  });

  // GPU mirror of the SAB `eidByPackIndex` — vertex shader needs eid per
  // visible instance so it can look up the selection bit.
  const eidByPackIndexBuffer = device.createBuffer({
    size: maxInstances * 4,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    label: 'rect-eid-by-pack-index'
  });

  // GPU mirror of the SAB selection flag. The SAB is u8-per-eid; we upload
  // the raw bytes (rounded to a 4-byte boundary) and the shader extracts
  // the byte from the surrounding u32 — no widening pass on the CPU.
  const selectedFlagBufferSize = Math.ceil((maxInstances + 16) / 4) * 4;
  const selectedFlagBuffer = device.createBuffer({
    size: selectedFlagBufferSize,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    label: 'rect-selected-flag'
  });

  // Indirect draw args: [vertexCount=6, instanceCount=drawCount, firstVertex=0, firstInstance=0].
  // `instanceCount` is written by CPU each frame — drawCount is the total
  // packed-visible-after-filter, the compute cull only marks individual
  // instances visible/sentinel within that fixed dispatch count.
  const indirectBuffer = device.createBuffer({
    size: INDIRECT_BYTES,
    usage: GPUBufferUsage.INDIRECT | GPUBufferUsage.COPY_DST,
    label: 'rect-indirect'
  });

  // Separate atomic counter the cull compute writes — HUD reads via mapAsync.
  const visibleCountBuffer = device.createBuffer({
    size: 4,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
    label: 'rect-visible-count'
  });

  // Staging for HUD visible-count readback.
  const readbackBuffer = device.createBuffer({
    size: 4,
    usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    label: 'rect-visible-count-readback'
  });
  let readbackInFlight = false;

  // ---------- render bind group ----------

  const renderBgl = device.createBindGroupLayout({
    label: 'rect-render-bgl',
    entries: [
      { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'uniform' } },
      { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
      {
        binding: 2,
        visibility: GPUShaderStage.FRAGMENT,
        texture: { sampleType: 'float', viewDimension: '2d-array' }
      },
      { binding: 3, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
      { binding: 4, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
      { binding: 5, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
      { binding: 6, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } }
    ]
  });

  const atlasView = atlasTexture.createView({ dimension: '2d-array' });

  const renderBindGroup = device.createBindGroup({
    label: 'rect-render-bg',
    layout: renderBgl,
    entries: [
      { binding: 0, resource: { buffer: cameraUbo } },
      { binding: 1, resource: { buffer: instanceBuffer } },
      { binding: 2, resource: atlasView },
      { binding: 3, resource: atlasSampler },
      { binding: 4, resource: { buffer: visibleIndexBuffer } },
      { binding: 5, resource: { buffer: eidByPackIndexBuffer } },
      { binding: 6, resource: { buffer: selectedFlagBuffer } }
    ]
  });

  // ---------- compute bind group ----------

  const computeBgl = device.createBindGroupLayout({
    label: 'rect-cull-bgl',
    entries: [
      { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
      { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } }
    ]
  });

  const computeBindGroup = device.createBindGroup({
    label: 'rect-cull-bg',
    layout: computeBgl,
    entries: [
      { binding: 0, resource: { buffer: instanceBuffer } },
      { binding: 1, resource: { buffer: visibleIndexBuffer } },
      { binding: 2, resource: { buffer: visibleCountBuffer } },
      { binding: 3, resource: { buffer: viewportUbo } }
    ]
  });

  // ---------- pipelines ----------

  const renderModule = device.createShaderModule({ label: 'rect', code: RECT_WGSL });
  const cullModule = device.createShaderModule({ label: 'rect-cull', code: CULL_WGSL });

  const renderPipelineLayout = device.createPipelineLayout({
    label: 'rect-render-pl',
    bindGroupLayouts: [renderBgl]
  });

  const renderPipeline = device.createRenderPipeline({
    label: 'rect-pipeline',
    layout: renderPipelineLayout,
    vertex: { module: renderModule, entryPoint: 'vs' },
    fragment: {
      module: renderModule,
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

  const computePipelineLayout = device.createPipelineLayout({
    label: 'rect-cull-pl',
    bindGroupLayouts: [computeBgl]
  });

  const cullPipeline = device.createComputePipeline({
    label: 'rect-cull',
    layout: computePipelineLayout,
    compute: { module: cullModule, entryPoint: 'cull' }
  });

  const resetPipeline = device.createComputePipeline({
    label: 'rect-cull-reset',
    layout: computePipelineLayout,
    compute: { module: cullModule, entryPoint: 'reset' }
  });

  // Static indirect args except `instanceCount` (slot 1), which is written
  // each frame with the current drawCount.
  const indirectScratch = new Uint32Array([6, 0, 0, 0]);
  device.queue.writeBuffer(indirectBuffer, 0, indirectScratch.buffer);

  function encodeFrame(view: GPUTextureView, clearColor: GPUColor, drawCount: number): void {
    // Sync indirect.instanceCount = drawCount. Tiny write, every frame.
    indirectScratch[1] = drawCount;
    device.queue.writeBuffer(indirectBuffer, 0, indirectScratch.buffer);

    const encoder = device.createCommandEncoder({ label: 'frame' });
    // Compute cull MUST be encoded before any render pass opens — a single
    // encoder cannot interleave compute and render passes.
    if (drawCount > 0) {
      const computePass = encoder.beginComputePass({ label: 'cull' });
      computePass.setPipeline(resetPipeline);
      computePass.setBindGroup(0, computeBindGroup);
      computePass.dispatchWorkgroups(1);
      computePass.setPipeline(cullPipeline);
      computePass.setBindGroup(0, computeBindGroup);
      computePass.dispatchWorkgroups(Math.ceil(drawCount / 64));
      computePass.end();
    }
    const renderPass = encoder.beginRenderPass({
      label: 'main',
      colorAttachments: [{ view, clearValue: clearColor, loadOp: 'clear', storeOp: 'store' }]
    });
    renderPass.setPipeline(renderPipeline);
    renderPass.setBindGroup(0, renderBindGroup);
    renderPass.drawIndirect(indirectBuffer, 0);
    renderPass.end();
    device.queue.submit([encoder.finish()]);
  }

  function writeCameraUbo(data: Float32Array): void {
    device.queue.writeBuffer(cameraUbo, 0, data.buffer, data.byteOffset, 16);
  }

  function writeViewport(data: Float32Array, totalInstances: number): void {
    // Pack bounds (4 floats) + totalInstances (u32) + 3 pad.
    const buf = new ArrayBuffer(32);
    const f = new Float32Array(buf, 0, 4);
    const u = new Uint32Array(buf, 16, 4);
    f.set(data);
    u[0] = totalInstances;
    device.queue.writeBuffer(viewportUbo, 0, buf);
  }

  function writeEidByPackIndex(data: Uint32Array): void {
    device.queue.writeBuffer(eidByPackIndexBuffer, 0, data.buffer, data.byteOffset, data.byteLength);
  }

  function writeSelectedFlag(data: Uint8Array): void {
    // Round writeBuffer size down to a 4-byte boundary; WebGPU requires
    // multiple-of-4 byte counts.
    const len = data.length - (data.length & 3);
    device.queue.writeBuffer(selectedFlagBuffer, 0, data.buffer, data.byteOffset, len);
  }

  function writeInstances(floats: Float32Array, offsetInstances: number): void {
    const byteOffset = offsetInstances * INSTANCE_BYTES;
    device.queue.writeBuffer(
      instanceBuffer,
      byteOffset,
      floats.buffer,
      floats.byteOffset,
      floats.byteLength
    );
  }

  /**
   * Kicks a copy-back of the indirect buffer's `instanceCount` slot into a
   * staging buffer, then `mapAsync`s. Resolves with the count. Returns
   * `null` when a previous readback hasn't resolved — caller should skip
   * and try next frame.
   */
  function readVisibleCount(): Promise<number> | null {
    if (readbackInFlight) return null;
    readbackInFlight = true;
    const encoder = device.createCommandEncoder({ label: 'readback-copy' });
    encoder.copyBufferToBuffer(visibleCountBuffer, 0, readbackBuffer, 0, 4);
    device.queue.submit([encoder.finish()]);
    return readbackBuffer
      .mapAsync(GPUMapMode.READ)
      .then(() => {
        const count = new Uint32Array(readbackBuffer.getMappedRange())[0] ?? 0;
        readbackBuffer.unmap();
        readbackInFlight = false;
        return count;
      });
  }

  function dispose(): void {
    cameraUbo.destroy();
    viewportUbo.destroy();
    instanceBuffer.destroy();
    visibleIndexBuffer.destroy();
    eidByPackIndexBuffer.destroy();
    selectedFlagBuffer.destroy();
    indirectBuffer.destroy();
    visibleCountBuffer.destroy();
    readbackBuffer.destroy();
  }

  return {
    encodeFrame,
    writeCameraUbo,
    writeViewport,
    writeInstances,
    writeEidByPackIndex,
    writeSelectedFlag,
    readVisibleCount,
    get capacity() {
      return maxInstances;
    },
    dispose
  };
}
