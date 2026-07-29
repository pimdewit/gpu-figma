import type { Camera2D } from './render/camera';

/**
 * Pan via primary-button drag, zoom via wheel zoomed-to-cursor.
 * Mutates the camera in place. Every mutation calls `markDirty` so the
 * scheduler queues exactly one rAF per input event. Returns a `dispose()`
 * to remove listeners.
 */
export function bindCanvasInput(
  canvas: HTMLCanvasElement,
  camera: Camera2D,
  markDirty: () => void
): () => void {
  const MIN_ZOOM = 0.01;
  const MAX_ZOOM = 32;

  let dragging = false;
  let lastClientX = 0;
  let lastClientY = 0;

  function onPointerDown(event: PointerEvent): void {
    if (event.button !== 0 && event.button !== 1) return;
    // Shift+drag is the marquee gesture; let `marquee.ts` own that path.
    if (event.shiftKey && event.button === 0) return;
    dragging = true;
    lastClientX = event.clientX;
    lastClientY = event.clientY;
    canvas.setPointerCapture(event.pointerId);
    canvas.style.cursor = 'grabbing';
  }

  function onPointerMove(event: PointerEvent): void {
    if (!dragging) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const dx = (event.clientX - lastClientX) * dpr;
    const dy = (event.clientY - lastClientY) * dpr;
    lastClientX = event.clientX;
    lastClientY = event.clientY;
    // Screen-space drag → world delta: pixels / zoom.
    camera.tx -= dx / camera.zoom;
    camera.ty -= dy / camera.zoom;
    markDirty();
  }

  function onPointerUp(event: PointerEvent): void {
    if (!dragging) return;
    dragging = false;
    canvas.releasePointerCapture(event.pointerId);
    canvas.style.cursor = '';
  }

  function onWheel(event: WheelEvent): void {
    event.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    // Cursor position in backbuffer pixels relative to viewport centre.
    const cx = (event.clientX - rect.left - rect.width / 2) * dpr;
    const cy = (event.clientY - rect.top - rect.height / 2) * dpr;
    // World point under cursor (pre-zoom).
    const worldX = camera.tx + cx / camera.zoom;
    const worldY = camera.ty + cy / camera.zoom;

    const factor = Math.exp(-event.deltaY * 0.0015);
    const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, camera.zoom * factor));
    camera.zoom = next;

    // Re-anchor so the same world point stays under the cursor.
    camera.tx = worldX - cx / camera.zoom;
    camera.ty = worldY - cy / camera.zoom;
    markDirty();
  }

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.style.cursor = 'grab';

  return () => {
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerup', onPointerUp);
    canvas.removeEventListener('pointercancel', onPointerUp);
    canvas.removeEventListener('wheel', onWheel);
    canvas.style.cursor = '';
  };
}
