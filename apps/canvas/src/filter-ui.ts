import { KIND_LABEL_BY_INDEX } from './ecs/components';
import { PALETTE_LABELS, paletteSwatchCss } from './ecs/seed';
import type { FilterState } from './filter';

/**
 * Filter panel — KIND row + PALETTE row, chip per option. Click toggles.
 * Both rows include an "All" chip that clears the constraint for that axis.
 * The two axes AND-compose; the panel reflects the live `FilterState` via
 * `.active` class.
 *
 * The panel mounts as a sibling of the canvas (top-right). It owns its
 * own DOM and unsubscribes via the returned `dispose()`.
 */
export interface FilterPanel {
  setActive(state: FilterState): void;
  dispose(): void;
}

export interface FilterPanelOptions {
  state: FilterState;
  onChange: (state: FilterState) => void;
}

export function mountFilterPanel(parent: HTMLElement, options: FilterPanelOptions): FilterPanel {
  const root = document.createElement('aside');
  root.id = 'filters';

  // KIND row.
  const kindRow = makeRow('Kind');
  const kindChips: HTMLButtonElement[] = [];
  kindChips.push(
    makeChip(kindRow.body, 'All', () => {
      options.state.kind = null;
      options.onChange(options.state);
    })
  );
  for (let i = 0; i < KIND_LABEL_BY_INDEX.length; i++) {
    const label = KIND_LABEL_BY_INDEX[i];
    const kindIndex = i;
    kindChips.push(
      makeChip(kindRow.body, label, () => {
        options.state.kind = options.state.kind === kindIndex ? null : kindIndex;
        options.onChange(options.state);
      })
    );
  }

  // PALETTE row.
  const paletteRow = makeRow('Palette');
  const paletteChips: HTMLButtonElement[] = [];
  paletteChips.push(
    makeChip(paletteRow.body, 'All', () => {
      options.state.palette = null;
      options.onChange(options.state);
    })
  );
  for (let i = 0; i < PALETTE_LABELS.length; i++) {
    const label = PALETTE_LABELS[i];
    const paletteIndex = i;
    const chip = makeChip(paletteRow.body, label, () => {
      options.state.palette = options.state.palette === paletteIndex ? null : paletteIndex;
      options.onChange(options.state);
    });
    const swatch = document.createElement('span');
    swatch.className = 'swatch';
    swatch.style.background = paletteSwatchCss(paletteIndex);
    chip.prepend(swatch);
    paletteChips.push(chip);
  }

  root.appendChild(kindRow.row);
  root.appendChild(paletteRow.row);
  parent.appendChild(root);

  function setActive(state: FilterState): void {
    for (let i = 0; i < kindChips.length; i++) {
      const matches = i === 0 ? state.kind === null : state.kind === i - 1;
      kindChips[i].classList.toggle('active', matches);
    }
    for (let i = 0; i < paletteChips.length; i++) {
      const matches = i === 0 ? state.palette === null : state.palette === i - 1;
      paletteChips[i].classList.toggle('active', matches);
    }
  }

  setActive(options.state);

  function dispose(): void {
    root.remove();
  }

  return { setActive, dispose };
}

function makeRow(label: string): { row: HTMLDivElement; body: HTMLDivElement } {
  const row = document.createElement('div');
  row.className = 'filter-row';
  const head = document.createElement('span');
  head.className = 'filter-label';
  head.textContent = label;
  const body = document.createElement('div');
  body.className = 'filter-chips';
  row.appendChild(head);
  row.appendChild(body);
  return { row, body };
}

function makeChip(parent: HTMLElement, label: string, onClick: () => void): HTMLButtonElement {
  const chip = document.createElement('button');
  chip.type = 'button';
  chip.className = 'chip';
  chip.textContent = label;
  chip.addEventListener('click', onClick);
  parent.appendChild(chip);
  return chip;
}
