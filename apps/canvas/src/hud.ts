/**
 * DOM overlay — shapes / visible / fps / zoom. Updated from the render loop
 * via simple text replacement; the elements are cached at boot.
 */

export interface Hud {
  setTotal(value: number): void;
  setMatched(value: number): void;
  setVisible(value: number): void;
  setSelected(value: number): void;
  setFrameMs(value: number): void;
  setZoom(value: number): void;
}

const formatter = new Intl.NumberFormat('en-US');

export function createHud(): Hud {
  const total = document.getElementById('hud-total') as HTMLSpanElement | null;
  const matched = document.getElementById('hud-matched') as HTMLSpanElement | null;
  const visible = document.getElementById('hud-visible') as HTMLSpanElement | null;
  const selected = document.getElementById('hud-selected') as HTMLSpanElement | null;
  const frame = document.getElementById('hud-frame') as HTMLSpanElement | null;
  const zoom = document.getElementById('hud-zoom') as HTMLSpanElement | null;

  return {
    setTotal(value) {
      if (total) total.textContent = formatter.format(value);
    },
    setMatched(value) {
      if (matched) matched.textContent = formatter.format(value);
    },
    setVisible(value) {
      if (visible) visible.textContent = formatter.format(value);
    },
    setSelected(value) {
      if (selected) selected.textContent = formatter.format(value);
    },
    setFrameMs(value) {
      if (frame) frame.textContent = `${value.toFixed(2)} ms`;
    },
    setZoom(value) {
      if (zoom) zoom.textContent = `${value.toFixed(2)}×`;
    }
  };
}
