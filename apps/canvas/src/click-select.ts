/**
 * Click-to-select. A "click" is a primary-button pointerdown/up pair that
 * moved less than `CLICK_SLOP_PX` — anything longer is a pan and belongs to
 * `input.ts`. Shift+down is the marquee gesture (`marquee.ts`) and is
 * ignored here. Cmd/Ctrl makes the click additive (toggle), mirroring the
 * marquee's additive modifier.
 *
 * This binding never captures or stops propagation — the pan handler runs
 * in parallel and a sub-slop drag pans the camera by an imperceptible
 * amount, which keeps both gestures simple.
 */

export interface ClickSelectBinding {
  dispose(): void;
}

const CLICK_SLOP_PX = 4;

export function bindClickSelect(
  canvas: HTMLCanvasElement,
  onClick: (clientX: number, clientY: number, additive: boolean) => void
): ClickSelectBinding {
  let armed = false;
  let downClientX = 0;
  let downClientY = 0;

  function onPointerDown(event: PointerEvent): void {
    if (event.button !== 0 || event.shiftKey) {
      armed = false;
      return;
    }
    armed = true;
    downClientX = event.clientX;
    downClientY = event.clientY;
  }

  function onPointerUp(event: PointerEvent): void {
    if (!armed) return;
    armed = false;
    const dx = event.clientX - downClientX;
    const dy = event.clientY - downClientY;
    if (dx * dx + dy * dy > CLICK_SLOP_PX * CLICK_SLOP_PX) return;
    onClick(event.clientX, event.clientY, event.metaKey || event.ctrlKey);
  }

  function onPointerCancel(): void {
    armed = false;
  }

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerCancel);

  return {
    dispose(): void {
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerCancel);
    }
  };
}
