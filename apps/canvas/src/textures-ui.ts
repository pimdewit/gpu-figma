/**
 * Textures panel — always-visible aside listing every atlas layer as a
 * thumbnail chip. Clicking a chip applies that layer's texture to the
 * current selection. A drop-zone overlay listens on `window` so dropping
 * an image *anywhere* on the page kicks off an upload — no precise
 * targeting required.
 *
 * UI state is driven by the atlas's subscribe callback — whenever
 * `uploadBitmap` succeeds, this panel re-renders its grid.
 */
import type { TextureAtlas, TextureEntry } from './textures';

export interface TexturesPanelHandlers {
  /** Called with a layer index when the user clicks a thumbnail. */
  onApply: (layerIndex: number) => void;
  /** Called with one or more files (drag-drop or picker). */
  onUpload: (files: readonly File[]) => Promise<void>;
  /** Called when the "untexture" chip is clicked. */
  onClearTexture: () => void;
}

export interface TexturesPanel {
  dispose(): void;
}

export function mountTexturesPanel(
  parent: HTMLElement,
  atlas: TextureAtlas,
  handlers: TexturesPanelHandlers
): TexturesPanel {
  const root = document.createElement('aside');
  root.id = 'textures';

  const header = document.createElement('div');
  header.className = 'textures-head';
  header.innerHTML = `<span>Textures</span><span class="textures-count" id="textures-count"></span>`;
  root.appendChild(header);

  const grid = document.createElement('div');
  grid.className = 'textures-grid';
  root.appendChild(grid);

  const hint = document.createElement('div');
  hint.className = 'textures-hint';
  hint.textContent = 'Drop an image anywhere to add a texture';
  root.appendChild(hint);

  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = 'image/*';
  fileInput.multiple = true;
  fileInput.style.display = 'none';
  fileInput.addEventListener('change', () => {
    const files = Array.from(fileInput.files ?? []);
    if (files.length > 0) void handlers.onUpload(files);
    fileInput.value = '';
  });
  root.appendChild(fileInput);

  // Drop-zone overlay covers the whole window. We hide it by default;
  // dragenter on window reveals it, dragleave/drop hides it.
  const dropOverlay = document.createElement('div');
  dropOverlay.id = 'drop-overlay';
  dropOverlay.innerHTML = '<div class="drop-card"><strong>Drop image</strong><span>becomes a new texture</span></div>';
  document.body.appendChild(dropOverlay);

  let dragCounter = 0;

  function showOverlay(): void {
    dropOverlay.dataset.visible = 'true';
  }
  function hideOverlay(): void {
    dropOverlay.dataset.visible = 'false';
  }

  function onDragEnter(event: DragEvent): void {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    dragCounter++;
    showOverlay();
  }
  function onDragOver(event: DragEvent): void {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  }
  function onDragLeave(event: DragEvent): void {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    dragCounter = Math.max(0, dragCounter - 1);
    if (dragCounter === 0) hideOverlay();
  }
  function onDrop(event: DragEvent): void {
    event.preventDefault();
    dragCounter = 0;
    hideOverlay();
    const files = event.dataTransfer?.files ? Array.from(event.dataTransfer.files) : [];
    const images = files.filter((file) => file.type.startsWith('image/'));
    if (images.length > 0) void handlers.onUpload(images);
  }

  window.addEventListener('dragenter', onDragEnter);
  window.addEventListener('dragover', onDragOver);
  window.addEventListener('dragleave', onDragLeave);
  window.addEventListener('drop', onDrop);

  function render(): void {
    grid.replaceChildren();
    const entries = atlas.entries;
    const count = document.getElementById('textures-count');
    if (count) count.textContent = `${entries.length} / ${atlas.capacity}`;
    for (const entry of entries) {
      grid.appendChild(makeChip(entry, handlers.onApply));
    }
    // Add a "+" upload tile if there's room.
    if (entries.length < atlas.capacity) {
      const add = document.createElement('button');
      add.type = 'button';
      add.className = 'tex-chip tex-chip-add';
      add.title = 'Upload image';
      add.textContent = '+';
      add.addEventListener('click', () => fileInput.click());
      grid.appendChild(add);
    }
    // "Untexture" chip — last so it doesn't disrupt the grid flow.
    const untex = document.createElement('button');
    untex.type = 'button';
    untex.className = 'tex-chip tex-chip-clear';
    untex.title = 'Remove texture from selected';
    untex.textContent = '×';
    untex.addEventListener('click', () => handlers.onClearTexture());
    grid.appendChild(untex);
  }

  const unsubscribe = atlas.subscribe(render);
  render();
  parent.appendChild(root);

  function dispose(): void {
    unsubscribe();
    root.remove();
    dropOverlay.remove();
    window.removeEventListener('dragenter', onDragEnter);
    window.removeEventListener('dragover', onDragOver);
    window.removeEventListener('dragleave', onDragLeave);
    window.removeEventListener('drop', onDrop);
  }

  return { dispose };
}

function makeChip(entry: TextureEntry, onApply: (layerIndex: number) => void): HTMLElement {
  const chip = document.createElement('button');
  chip.type = 'button';
  chip.className = 'tex-chip';
  chip.title = entry.label;
  chip.dataset.kind = entry.kind;
  const img = document.createElement('img');
  img.src = entry.thumbnailUrl;
  img.alt = entry.label;
  chip.appendChild(img);
  chip.addEventListener('click', () => onApply(entry.layer));
  return chip;
}
