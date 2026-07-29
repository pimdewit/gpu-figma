/**
 * Texture atlas — a single GPU 2D *array* texture holding every texture
 * any shape can sample. Per-instance `layerIndex` (encoded in `params.z`
 * of the rect pipeline) selects which layer the fragment shader samples.
 * One draw call paints 1 M shapes across N different textures.
 *
 * Each layer is `TEXTURE_SIZE × TEXTURE_SIZE` RGBA8. Uploaded images are
 * resized to that during `createImageBitmap`, then `copyExternalImageToTexture`
 * lands them in the next free layer. The aspect ratio of the source is lost
 * (it stretches to fit the rect anyway), which is the usual trade-off for
 * uniform array textures vs a sparse atlas.
 *
 * Procedural defaults seed layers 0..N so the demo has textures available
 * before any user upload.
 */

export const TEXTURE_SIZE = 256;
export const ATLAS_CAPACITY = 32;

export interface TextureEntry {
  /** GPU array-texture layer. */
  layer: number;
  label: string;
  /** Data URL for `<img>` thumbnails in the UI. */
  thumbnailUrl: string;
  kind: 'procedural' | 'uploaded';
}

export interface TextureAtlas {
  texture: GPUTexture;
  sampler: GPUSampler;
  readonly capacity: number;
  readonly entries: readonly TextureEntry[];
  /** Upload a bitmap to the next free layer; returns the entry. */
  uploadBitmap(bitmap: ImageBitmap, label: string): TextureEntry | undefined;
  /** Subscribe to changes (new uploads). Returns dispose. */
  subscribe(callback: () => void): () => void;
  dispose(): void;
}

export async function createAtlas(device: GPUDevice): Promise<TextureAtlas> {
  const texture = device.createTexture({
    label: 'texture-atlas',
    size: { width: TEXTURE_SIZE, height: TEXTURE_SIZE, depthOrArrayLayers: ATLAS_CAPACITY },
    format: 'rgba8unorm',
    usage:
      GPUTextureUsage.TEXTURE_BINDING |
      GPUTextureUsage.COPY_DST |
      GPUTextureUsage.RENDER_ATTACHMENT, // required for copyExternalImageToTexture
    dimension: '2d'
  });

  const sampler = device.createSampler({
    label: 'texture-atlas-sampler',
    magFilter: 'linear',
    minFilter: 'linear',
    addressModeU: 'repeat',
    addressModeV: 'repeat'
  });

  const entries: TextureEntry[] = [];
  const listeners = new Set<() => void>();

  function emit(): void {
    for (const listener of listeners) listener();
  }

  function nextLayer(): number {
    return entries.length;
  }

  /**
   * Procedural defaults — generated on a 2D canvas, then uploaded layer by
   * layer. Using a real canvas keeps the parametric logic close to the
   * pixels (we already have `Canvas2D`); switching to a compute shader is
   * possible later.
   */
  function seedProcedural(): void {
    const canvas = new OffscreenCanvas(TEXTURE_SIZE, TEXTURE_SIZE);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const drawers: Array<{ label: string; draw: (ctx: OffscreenCanvasRenderingContext2D) => void }> = [
      { label: 'Stripes', draw: drawStripes },
      { label: 'Dots', draw: drawDots },
      { label: 'Checkers', draw: drawCheckers },
      { label: 'Vignette', draw: drawVignette }
    ];

    for (const { label, draw } of drawers) {
      ctx.clearRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
      draw(ctx);
      const layer = nextLayer();
      if (layer >= ATLAS_CAPACITY) break;
      device.queue.copyExternalImageToTexture(
        { source: canvas },
        { texture, origin: { x: 0, y: 0, z: layer } },
        { width: TEXTURE_SIZE, height: TEXTURE_SIZE }
      );
      entries.push({
        layer,
        label,
        kind: 'procedural',
        thumbnailUrl: '' // filled in the thumbnail pass below
      });
    }

    // Re-render each procedural into a small thumbnail canvas and stash
    // its data URL.
    const thumbCanvas = document.createElement('canvas');
    thumbCanvas.width = 64;
    thumbCanvas.height = 64;
    const thumbCtx = thumbCanvas.getContext('2d');
    if (!thumbCtx) return;
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      const offscreen = new OffscreenCanvas(TEXTURE_SIZE, TEXTURE_SIZE);
      const offCtx = offscreen.getContext('2d');
      if (!offCtx) continue;
      drawers[i].draw(offCtx);
      thumbCtx.clearRect(0, 0, 64, 64);
      thumbCtx.drawImage(offscreen, 0, 0, 64, 64);
      entry.thumbnailUrl = thumbCanvas.toDataURL('image/png');
    }
  }

  seedProcedural();

  function uploadBitmap(bitmap: ImageBitmap, label: string): TextureEntry | undefined {
    const layer = nextLayer();
    if (layer >= ATLAS_CAPACITY) {
      console.warn(`[textures] atlas full (cap=${ATLAS_CAPACITY}), dropping ${label}`);
      return undefined;
    }
    device.queue.copyExternalImageToTexture(
      { source: bitmap },
      { texture, origin: { x: 0, y: 0, z: layer } },
      { width: TEXTURE_SIZE, height: TEXTURE_SIZE }
    );

    // Snapshot a 64×64 thumbnail.
    const thumbCanvas = document.createElement('canvas');
    thumbCanvas.width = 64;
    thumbCanvas.height = 64;
    const thumbCtx = thumbCanvas.getContext('2d');
    let thumbnailUrl = '';
    if (thumbCtx) {
      thumbCtx.drawImage(bitmap, 0, 0, 64, 64);
      thumbnailUrl = thumbCanvas.toDataURL('image/png');
    }

    const entry: TextureEntry = { layer, label, kind: 'uploaded', thumbnailUrl };
    entries.push(entry);
    emit();
    return entry;
  }

  function subscribe(callback: () => void): () => void {
    listeners.add(callback);
    return () => listeners.delete(callback);
  }

  function dispose(): void {
    listeners.clear();
    texture.destroy();
  }

  return {
    texture,
    sampler,
    capacity: ATLAS_CAPACITY,
    entries,
    uploadBitmap,
    subscribe,
    dispose
  };
}

// ---------- procedural pattern drawers ----------

function drawStripes(ctx: OffscreenCanvasRenderingContext2D): void {
  const bands = 10;
  const bandH = TEXTURE_SIZE / bands;
  for (let i = 0; i < bands; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#ffffff' : '#7f7f7f';
    ctx.fillRect(0, i * bandH, TEXTURE_SIZE, bandH);
  }
}

function drawDots(ctx: OffscreenCanvasRenderingContext2D): void {
  ctx.fillStyle = '#7f7f7f';
  ctx.fillRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
  ctx.fillStyle = '#ffffff';
  const grid = 8;
  const step = TEXTURE_SIZE / grid;
  const r = step * 0.28;
  for (let y = 0; y < grid; y++) {
    for (let x = 0; x < grid; x++) {
      ctx.beginPath();
      ctx.arc(x * step + step * 0.5, y * step + step * 0.5, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawCheckers(ctx: OffscreenCanvasRenderingContext2D): void {
  const grid = 8;
  const cell = TEXTURE_SIZE / grid;
  for (let y = 0; y < grid; y++) {
    for (let x = 0; x < grid; x++) {
      ctx.fillStyle = (x + y) % 2 === 0 ? '#ffffff' : '#5f5f5f';
      ctx.fillRect(x * cell, y * cell, cell, cell);
    }
  }
}

function drawVignette(ctx: OffscreenCanvasRenderingContext2D): void {
  const r = TEXTURE_SIZE * 0.6;
  const gradient = ctx.createRadialGradient(
    TEXTURE_SIZE / 2,
    TEXTURE_SIZE / 2,
    0,
    TEXTURE_SIZE / 2,
    TEXTURE_SIZE / 2,
    r
  );
  gradient.addColorStop(0, '#ffffff');
  gradient.addColorStop(1, '#5f5f5f');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
}
