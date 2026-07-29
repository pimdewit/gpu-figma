/**
 * 2D orthographic camera. World units are pixels at zoom=1. `tx`/`ty` are
 * the world-space coordinate that maps to the viewport's centre. Zoom
 * scales world → screen uniformly. Y-down (Figma convention) — flipped
 * once in the shader.
 *
 * The camera UBO packs the world→clip transform as four floats:
 *   (scaleX, scaleY, offsetX, offsetY)
 * The shader does: `clip = world * scale + offset`, with Y flipped via
 * negative scaleY. Cheaper than a mat4 and exactly captures pan/zoom.
 */

export interface Camera2D {
  /** World-space coordinate at the viewport centre. */
  tx: number;
  ty: number;
  /** World pixels → screen pixels. zoom=1 means 1 world unit = 1 css pixel. */
  zoom: number;
}

export function createCamera(): Camera2D {
  return { tx: 0, ty: 0, zoom: 1 };
}

/**
 * Fill `out` with the four floats the shader expects. `viewportW`/`H` are
 * the backbuffer size in physical pixels — the shader operates in clip
 * space so it needs px-per-clip conversion.
 */
export function writeCameraUbo(
  camera: Camera2D,
  viewportW: number,
  viewportH: number,
  out: Float32Array
): void {
  const sx = (2 * camera.zoom) / viewportW;
  const sy = (-2 * camera.zoom) / viewportH; // flip Y
  out[0] = sx;
  out[1] = sy;
  out[2] = -camera.tx * sx;
  out[3] = -camera.ty * sy;
}

/**
 * Client (CSS pixel) coordinates → world space. Inverse of the camera
 * transform: client → backbuffer pixels relative to viewport centre, then
 * pixels / zoom + camera centre. DPR is clamped to 2 to match the
 * backbuffer sizing in `device.ts`.
 */
export function clientToWorld(
  camera: Camera2D,
  canvas: HTMLCanvasElement,
  clientX: number,
  clientY: number
): { x: number; y: number } {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const px = (clientX - rect.left - rect.width / 2) * dpr;
  const py = (clientY - rect.top - rect.height / 2) * dpr;
  return {
    x: camera.tx + px / camera.zoom,
    y: camera.ty + py / camera.zoom
  };
}

/**
 * Viewport AABB in world space. Used for CPU culling + the "visible"
 * counter on the HUD.
 */
export function viewportAabb(
  camera: Camera2D,
  viewportW: number,
  viewportH: number
): { minX: number; minY: number; maxX: number; maxY: number } {
  const halfW = viewportW / (2 * camera.zoom);
  const halfH = viewportH / (2 * camera.zoom);
  return {
    minX: camera.tx - halfW,
    minY: camera.ty - halfH,
    maxX: camera.tx + halfW,
    maxY: camera.ty + halfH
  };
}
