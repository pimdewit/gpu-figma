/**
 * WalDoD-skinned sprite sheet, composed at boot from the game's texture atlas
 * (public/sprites.png — copied from waldo/packages/assets/src/output/).
 *
 * Layout: cols = `frames`, rows = 2.
 *   row 0 (frames 0..N-1)  — enemy: square head (head-block) wearing
 *                            eyes-sunglasses, each part redrawn per frame
 *                            with a tiny offset/rotation jitter → the
 *                            hand-drawn "boil" the game uses everywhere.
 *   row 1 (frames N..2N-1) — player: head-round + eyes-robot + mouth-teeth,
 *                            parts boiling out of phase (same trick as the
 *                            game's SMIL seed animation).
 *
 * Every cell is drawn through a vertical mirror: the renderer's UV/camera
 * combination displays the sheet flipped, so the canvas holds the upside-down
 * version and the screen shows it upright.
 *
 * Atlas rects are pinned from sprites.json at the time of copying; re-copy
 * the PNG and refresh these if the atlas is ever repacked.
 */
import type { SpriteSheet } from '@gpu-figma/render-webgpu';

const ATLAS_URL = './sprites.png';

// From waldo sprites.json — {x, y, w, h} in atlas pixels.
const HEAD_BLOCK = { x: 1, y: 461, w: 52, h: 51 };
const SUNGLASSES = { x: 1, y: 724, w: 32, h: 11 };
const HEAD_ROUND = { x: 1, y: 406, w: 53, h: 53 };
const EYES_ROBOT = { x: 1, y: 737, w: 31, h: 11 };
const MOUTH_TEETH = { x: 1, y: 750, w: 29, h: 20 };

// Per-frame boil: [dx, dy, rotation] in cell-relative units. Hand-picked so
// the loop reads as a wobble, not a spin.
const BOIL: readonly (readonly [number, number, number])[] = [
  [0, 0, 0],
  [1.2, -0.8, 0.045],
  [-0.9, 0.7, -0.03],
  [0.5, 1.1, 0.06],
  [-1.3, -0.4, -0.055],
  [0.8, 0.9, 0.025],
  [-0.6, -1.2, -0.04],
  [1.0, 0.3, 0.05]
];

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function drawBoiled(
  ctx: CanvasRenderingContext2D,
  atlas: ImageBitmap,
  rect: Rect,
  cellX: number,
  cellY: number,
  cellSize: number,
  drawW: number,
  centerYFrac: number,
  frame: number,
  jitterScale: number
): void {
  const [dx, dy, rot] = BOIL[frame % BOIL.length]!;
  const drawH = drawW * (rect.h / rect.w);
  ctx.save();
  ctx.translate(
    cellX + cellSize * 0.5 + dx * jitterScale,
    cellY + cellSize * centerYFrac + dy * jitterScale
  );
  ctx.rotate(rot);
  ctx.drawImage(atlas, rect.x, rect.y, rect.w, rect.h, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();
}

/** Draw a cell's parts vertically mirrored (see header comment). */
function flippedCell(
  ctx: CanvasRenderingContext2D,
  cellY: number,
  cellSize: number,
  draw: () => void
): void {
  ctx.save();
  ctx.translate(0, cellY * 2 + cellSize);
  ctx.scale(1, -1);
  draw();
  ctx.restore();
}

export async function makeWaldodSheet(frames = 8, size = 64): Promise<SpriteSheet> {
  const response = await fetch(ATLAS_URL);
  if (!response.ok) throw new Error(`Atlas fetch failed: ${response.status} ${ATLAS_URL}`);
  const atlas = await createImageBitmap(await response.blob());

  const canvas = document.createElement('canvas');
  canvas.width = size * frames;
  canvas.height = size * 2;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2d context unavailable for sprite sheet.');
  // The GPU sampler is already nearest — but Canvas2D would bake linear blur
  // into the sheet while upscaling the atlas sprites. Nearest all the way
  // down: crisp doodle pixels, like the game.
  ctx.imageSmoothingEnabled = false;

  for (let f = 0; f < frames; f++) {
    const ox = f * size;

    // row 0 — enemy: square head in sunglasses
    flippedCell(ctx, 0, size, () => {
      const headW = size * 0.8;
      const partScale = headW / HEAD_BLOCK.w;
      drawBoiled(ctx, atlas, HEAD_BLOCK, ox, 0, size, headW, 0.5, f + 1, 1.2);
      drawBoiled(ctx, atlas, SUNGLASSES, ox, 0, size, SUNGLASSES.w * partScale, 0.44, f + 4, 1.0);
    });

    // row 1 — player: round head, robot eyes, toothy grin
    const oy = size;
    flippedCell(ctx, oy, size, () => {
      const headW = size * 0.88;
      const partScale = headW / HEAD_ROUND.w;
      drawBoiled(ctx, atlas, HEAD_ROUND, ox, oy, size, headW, 0.5, f, 1.2);
      drawBoiled(ctx, atlas, EYES_ROBOT, ox, oy, size, EYES_ROBOT.w * partScale, 0.42, f + 3, 1.0);
      drawBoiled(ctx, atlas, MOUTH_TEETH, ox, oy, size, MOUTH_TEETH.w * partScale, 0.66, f + 5, 1.0);
    });
  }

  return { source: canvas, width: canvas.width, height: canvas.height, cols: frames, rows: 2 };
}
