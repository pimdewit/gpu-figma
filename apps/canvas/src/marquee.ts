import { clientToWorld, type Camera2D } from './render/camera';
import type { WorldRect } from './selection';

/**
 * Shift+drag marquee. While dragging, a DOM rectangle follows the cursor
 * over the canvas — purely visual, no GPU. On release the screen rect is
 * mapped to world space and handed to `onCommit`.
 *
 * Plain drag still pans (the pan handler in `input.ts` checks `shiftKey`
 * and bails when the marquee path is active).
 */

export interface MarqueeBinding {
  dispose(): void;
}

export interface MarqueeOptions {
  canvas: HTMLCanvasElement;
  camera: Camera2D;
  /** Called on pointerup with the world-space rect + shift-additive flag. */
  onCommit: (rect: WorldRect, additive: boolean) => void;
  /** Called when Escape is pressed. */
  onClear: () => void;
}

export function bindMarquee(options: MarqueeOptions): MarqueeBinding {
  const { canvas, camera, onCommit, onClear } = options;

  const box = document.createElement('div');
  box.id = 'marquee';
  box.style.display = 'none';
  document.body.appendChild(box);

  let active = false;
  let startClientX = 0;
  let startClientY = 0;
  let additive = false;

  function onPointerDown(event: PointerEvent): void {
    if (!event.shiftKey) return;
    if (event.button !== 0) return;
    event.stopPropagation();
    event.preventDefault();
    active = true;
    additive = event.metaKey || event.ctrlKey;
    startClientX = event.clientX;
    startClientY = event.clientY;
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      /* synthetic events in tests may not support capture */
    }
    drawBox(event.clientX, event.clientY);
    box.style.display = 'block';
  }

  function onPointerMove(event: PointerEvent): void {
    if (!active) return;
    drawBox(event.clientX, event.clientY);
  }

  function onPointerUp(event: PointerEvent): void {
    if (!active) return;
    active = false;
    try {
      canvas.releasePointerCapture(event.pointerId);
    } catch {
      /* see onPointerDown */
    }
    box.style.display = 'none';

    const rect = clientRectToWorld(startClientX, startClientY, event.clientX, event.clientY);
    onCommit(rect, additive);
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Escape') onClear();
  }

  function drawBox(currentX: number, currentY: number): void {
    const left = Math.min(startClientX, currentX);
    const top = Math.min(startClientY, currentY);
    const width = Math.abs(currentX - startClientX);
    const height = Math.abs(currentY - startClientY);
    box.style.left = `${left}px`;
    box.style.top = `${top}px`;
    box.style.inlineSize = `${width}px`;
    box.style.blockSize = `${height}px`;
  }

  function clientRectToWorld(ax: number, ay: number, bx: number, by: number): WorldRect {
    const a = clientToWorld(camera, canvas, Math.min(ax, bx), Math.min(ay, by));
    const b = clientToWorld(camera, canvas, Math.max(ax, bx), Math.max(ay, by));
    return { minX: a.x, minY: a.y, maxX: b.x, maxY: b.y };
  }

  // Capture phase so we win the race with input.ts's pan handler.
  canvas.addEventListener('pointerdown', onPointerDown, { capture: true });
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  window.addEventListener('keydown', onKeyDown);

  return {
    dispose(): void {
      canvas.removeEventListener('pointerdown', onPointerDown, { capture: true });
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
      window.removeEventListener('keydown', onKeyDown);
      box.remove();
    }
  };
}
