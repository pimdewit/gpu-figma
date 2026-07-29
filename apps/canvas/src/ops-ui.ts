/**
 * Bulk-ops toolbar. Bottom-centre of the viewport, hidden when the
 * selection is empty. Each button reports timing back via the floating
 * "toast" line so the user sees the wall-clock cost of mutating N
 * entities at once — the load-bearing pitch.
 *
 * The Tint button opens a popover with preset swatches + a native colour
 * picker — see `mountTintPopover`. Selecting any colour applies it via
 * the TINT op and closes the popover.
 */
import type { OpResult } from './ops';

/** RGB triplet, components in 0..1. */
export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export interface OpsHandlers {
  tint: (rgb: Rgb) => Promise<OpResult>;
  round: () => Promise<OpResult>;
  sharpen: () => Promise<OpResult>;
  scatter: () => Promise<OpResult>;
  clear: () => void;
}

export interface OpsPanel {
  setSelectionCount(value: number): void;
  dispose(): void;
}

interface PlainButtonSpec {
  label: string;
  run?: () => Promise<OpResult>;
  /** Optional plain action — no timing line, no number. */
  action?: () => void;
  cssVariant?: string;
}

/** Eight presets — generous coverage of the colour wheel + neutral. */
const TINT_PRESETS: readonly Rgb[] = [
  rgbFromHex('#c084fc'), // purple (default accent)
  rgbFromHex('#3b82f6'), // blue
  rgbFromHex('#06b6d4'), // cyan
  rgbFromHex('#22c55e'), // green
  rgbFromHex('#eab308'), // amber
  rgbFromHex('#f97316'), // orange
  rgbFromHex('#ef4444'), // red
  rgbFromHex('#ec4899')  // pink
];

const numberFormatter = new Intl.NumberFormat('en-US');

export function mountOpsPanel(parent: HTMLElement, handlers: OpsHandlers): OpsPanel {
  const root = document.createElement('aside');
  root.id = 'ops';
  root.dataset.empty = 'true';

  const header = document.createElement('div');
  header.className = 'ops-head';
  header.textContent = 'selection · 0';
  root.appendChild(header);

  const toast = document.createElement('div');
  toast.className = 'ops-toast';
  root.appendChild(toast);

  const row = document.createElement('div');
  row.className = 'ops-row';
  root.appendChild(row);

  /** Last colour picked — both the Tint button swatch and the picker remember it. */
  let activeColor: Rgb = TINT_PRESETS[0];

  // ---------- Tint button (with popover) ----------

  const tintButton = document.createElement('button');
  tintButton.type = 'button';
  tintButton.className = 'ops-btn ops-btn-tint';
  const tintSwatch = document.createElement('span');
  tintSwatch.className = 'swatch';
  tintSwatch.style.background = rgbToHex(activeColor);
  tintButton.appendChild(tintSwatch);
  const tintLabel = document.createElement('span');
  tintLabel.textContent = 'Tint';
  tintButton.appendChild(tintLabel);
  row.appendChild(tintButton);

  const popover = mountTintPopover(root, {
    initial: activeColor,
    presets: TINT_PRESETS,
    onPick: async (rgb) => {
      activeColor = rgb;
      tintSwatch.style.background = rgbToHex(rgb);
      tintButton.disabled = true;
      try {
        const { touched, ms } = await handlers.tint(rgb);
        showToast(
          `tint · ${numberFormatter.format(touched)} shapes in ${ms.toFixed(1)} ms (worker)`
        );
      } finally {
        tintButton.disabled = false;
      }
    }
  });
  tintButton.addEventListener('click', (event) => {
    event.stopPropagation();
    popover.toggle(tintButton);
  });

  // ---------- Other ops buttons ----------

  const specs: PlainButtonSpec[] = [
    { label: 'Round',     run: handlers.round },
    { label: 'Sharp',     run: handlers.sharpen },
    { label: 'Scatter',   run: handlers.scatter },
    { label: 'Clear',     action: handlers.clear, cssVariant: 'ghost' }
  ];

  for (const spec of specs) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'ops-btn';
    if (spec.cssVariant) button.classList.add(`ops-btn-${spec.cssVariant}`);
    const label = document.createElement('span');
    label.textContent = spec.label;
    button.appendChild(label);
    button.addEventListener('click', async () => {
      if (spec.run) {
        button.disabled = true;
        try {
          const { touched, ms } = await spec.run();
          showToast(
            `${spec.label.toLowerCase()} · ${numberFormatter.format(touched)} shapes in ${ms.toFixed(1)} ms (worker)`
          );
        } finally {
          button.disabled = false;
        }
      } else if (spec.action) {
        spec.action();
      }
    });
    row.appendChild(button);
  }

  function showToast(text: string): void {
    toast.textContent = text;
    toast.dataset.visible = 'true';
    window.setTimeout(() => {
      toast.dataset.visible = 'false';
    }, 1800);
  }

  parent.appendChild(root);

  function setSelectionCount(value: number): void {
    root.dataset.empty = value === 0 ? 'true' : 'false';
    header.textContent = `selection · ${numberFormatter.format(value)}`;
    if (value === 0) popover.close();
  }

  function dispose(): void {
    popover.dispose();
    root.remove();
  }

  return { setSelectionCount, dispose };
}

// ---------------- tint popover ----------------

interface TintPopover {
  toggle(anchor: HTMLElement): void;
  close(): void;
  dispose(): void;
}

interface TintPopoverOptions {
  initial: Rgb;
  presets: readonly Rgb[];
  onPick: (rgb: Rgb) => void;
}

function mountTintPopover(parent: HTMLElement, options: TintPopoverOptions): TintPopover {
  const root = document.createElement('div');
  root.className = 'tint-popover';
  root.dataset.open = 'false';

  const grid = document.createElement('div');
  grid.className = 'tint-grid';
  root.appendChild(grid);

  for (const preset of options.presets) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'tint-chip';
    chip.style.background = rgbToHex(preset);
    chip.title = rgbToHex(preset);
    chip.addEventListener('click', (event) => {
      event.stopPropagation();
      options.onPick(preset);
      close();
    });
    grid.appendChild(chip);
  }

  const customRow = document.createElement('label');
  customRow.className = 'tint-custom';
  const customLabel = document.createElement('span');
  customLabel.textContent = 'Custom';
  const customInput = document.createElement('input');
  customInput.type = 'color';
  customInput.value = rgbToHex(options.initial);
  customInput.addEventListener('input', (event) => {
    event.stopPropagation();
    options.onPick(rgbFromHex(customInput.value));
  });
  customInput.addEventListener('change', (event) => {
    event.stopPropagation();
    close();
  });
  customRow.appendChild(customLabel);
  customRow.appendChild(customInput);
  root.appendChild(customRow);

  parent.appendChild(root);

  function onDocumentClick(event: MouseEvent): void {
    if (root.dataset.open !== 'true') return;
    if (root.contains(event.target as Node)) return;
    close();
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Escape' && root.dataset.open === 'true') close();
  }

  document.addEventListener('mousedown', onDocumentClick);
  document.addEventListener('keydown', onKeyDown);

  function toggle(_anchor: HTMLElement): void {
    root.dataset.open = root.dataset.open === 'true' ? 'false' : 'true';
  }

  function close(): void {
    root.dataset.open = 'false';
  }

  function dispose(): void {
    document.removeEventListener('mousedown', onDocumentClick);
    document.removeEventListener('keydown', onKeyDown);
    root.remove();
  }

  return { toggle, close, dispose };
}

// ---------------- colour helpers ----------------

export function rgbFromHex(hex: string): Rgb {
  // Accept '#rrggbb' or 'rrggbb'.
  const stripped = hex.startsWith('#') ? hex.slice(1) : hex;
  const num = parseInt(stripped, 16);
  return {
    r: ((num >> 16) & 0xff) / 255,
    g: ((num >> 8) & 0xff) / 255,
    b: (num & 0xff) / 255
  };
}

export function rgbToHex(rgb: Rgb): string {
  const toByte = (component: number): string =>
    Math.round(Math.max(0, Math.min(1, component)) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toByte(rgb.r)}${toByte(rgb.g)}${toByte(rgb.b)}`;
}
