/**
 * WebGPU bootstrap. Returns a device + configured canvas context, sized to
 * the canvas's CSS box × devicePixelRatio. Caller drives resize via
 * `resize()` — we don't install a ResizeObserver here so input controllers
 * stay in charge of their own viewport invalidation.
 */

export interface RenderDevice {
  readonly device: GPUDevice;
  readonly context: GPUCanvasContext;
  readonly format: GPUTextureFormat;
  readonly canvas: HTMLCanvasElement;
  /** Resize the backing canvas to its CSS box × dpr; clamps to 1. */
  resize(): { width: number; height: number; changed: boolean };
  /** Backbuffer dimensions in physical pixels. */
  readonly width: number;
  readonly height: number;
}

export async function createRenderDevice(canvas: HTMLCanvasElement): Promise<RenderDevice> {
  if (!navigator.gpu) {
    throw new Error('WebGPU not available in this browser.');
  }
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) throw new Error('No WebGPU adapter available.');
  const device = await adapter.requestDevice();

  const context = canvas.getContext('webgpu');
  if (!context) throw new Error('canvas.getContext("webgpu") returned null.');

  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: 'premultiplied' });

  let width = 1;
  let height = 1;

  function resize(): { width: number; height: number; changed: boolean } {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssWidth = Math.max(1, canvas.clientWidth);
    const cssHeight = Math.max(1, canvas.clientHeight);
    const w = Math.max(1, Math.floor(cssWidth * dpr));
    const h = Math.max(1, Math.floor(cssHeight * dpr));
    const changed = w !== width || h !== height;
    if (changed) {
      width = w;
      height = h;
      canvas.width = w;
      canvas.height = h;
    }
    return { width, height, changed };
  }

  resize();

  return {
    device,
    context,
    format,
    canvas,
    resize,
    get width() {
      return width;
    },
    get height() {
      return height;
    }
  };
}
