/**
 * One horde simulation worker — owns a slice [start, end) of the enemy SoA,
 * all in SharedArrayBuffers. Per enemy, per step it runs the AI AND packs the
 * GPU instance for that enemy:
 *   1. chase    — accelerate toward the player
 *   2. separate — push away from nearby enemies via the shared spatial grid
 *   3. animate  — advance the animation phase; respawn on the ring if killed
 *   4. pack     — write this enemy's instance (pos, angle=atan2(v), frame) into
 *                 the SHARED instance buffer the GPU uploads
 *
 * Packing here (not on main) is deliberate: it moves the per-entity `atan2` +
 * writes off the serial main thread, so the frame stops being gated by it and
 * `step()` actually scales with worker count. Coordinated by an Atomics barrier.
 */

const GEN = 0;
const ARRIVED = 1;
const TWO_PI = Math.PI * 2;
const STRIDE = 8; // must match SPRITE_FLOATS in @gpu-figma/render-webgpu

interface Config {
  cols: number;
  rows: number;
  cellSize: number;
  sepR2: number;
  auraR: number;
  auraFade: number;
  despawn: number;
  ringR: number;
  chase: number;
  sep: number;
  damp: number;
  maxSpeed: number;
  maxScan: number;
  spriteHalf: number;
  animFps: number;
  frames: number;
}

interface InitMessage extends Config {
  type: 'init';
  pxBuf: SharedArrayBuffer;
  pyBuf: SharedArrayBuffer;
  vxBuf: SharedArrayBuffer;
  vyBuf: SharedArrayBuffer;
  animBuf: SharedArrayBuffer;
  instBuf: SharedArrayBuffer;
  ctrlBuf: SharedArrayBuffer;
  paramsBuf: SharedArrayBuffer;
  cellStartBuf: SharedArrayBuffer;
  itemsBuf: SharedArrayBuffer;
  start: number;
  end: number;
}

let px!: Float32Array;
let py!: Float32Array;
let vx!: Float32Array;
let vy!: Float32Array;
let anim!: Float32Array;
let inst!: Float32Array;
let ctrl!: Int32Array;
let params!: Float32Array; // [playerX, playerY, dt, time, gridMinX, gridMinY]
let cellStart!: Int32Array;
let items!: Int32Array;
let cfg!: Config;
let start = 0;
let end = 0;
let lastGen = 0;

self.onmessage = (event: MessageEvent<InitMessage>) => {
  const d = event.data;
  if (d.type !== 'init') return;
  px = new Float32Array(d.pxBuf);
  py = new Float32Array(d.pyBuf);
  vx = new Float32Array(d.vxBuf);
  vy = new Float32Array(d.vyBuf);
  anim = new Float32Array(d.animBuf);
  inst = new Float32Array(d.instBuf);
  ctrl = new Int32Array(d.ctrlBuf);
  params = new Float32Array(d.paramsBuf);
  cellStart = new Int32Array(d.cellStartBuf);
  items = new Int32Array(d.itemsBuf);
  cfg = d;
  start = d.start;
  end = d.end;
  lastGen = 0;
  loop();
};

function loop(): void {
  for (;;) {
    Atomics.wait(ctrl, GEN, lastGen);
    lastGen = Atomics.load(ctrl, GEN);
    step();
    Atomics.add(ctrl, ARRIVED, 1);
    Atomics.notify(ctrl, ARRIVED);
  }
}

function step(): void {
  const playerX = params[0];
  const playerY = params[1];
  const dt = params[2];
  const time = params[3];
  const gridMinX = params[4];
  const gridMinY = params[5];
  const {
    cols,
    rows,
    cellSize,
    sepR2,
    auraR,
    auraFade,
    despawn,
    ringR,
    chase,
    sep,
    damp,
    maxSpeed,
    maxScan,
    spriteHalf,
    animFps,
    frames
  } = cfg;
  const maxSpeed2 = maxSpeed * maxSpeed;

  for (let i = start; i < end; i++) {
    let x = px[i];
    let y = py[i];
    let ux = vx[i];
    let uy = vy[i];

    // 1. chase the player
    const dx = playerX - x;
    const dy = playerY - y;
    const dist = Math.sqrt(dx * dx + dy * dy) + 1e-3;
    const inv = 1 / dist;
    ux += dx * inv * chase * dt;
    uy += dy * inv * chase * dt;

    // 2. separation via the shared spatial grid (3×3 cells around me)
    let cx = ((x - gridMinX) / cellSize) | 0;
    let cy = ((y - gridMinY) / cellSize) | 0;
    if (cx < 0) cx = 0;
    else if (cx >= cols) cx = cols - 1;
    if (cy < 0) cy = 0;
    else if (cy >= rows) cy = rows - 1;
    let sepx = 0;
    let sepy = 0;
    let scanned = 0;
    for (let gy = cy - 1; gy <= cy + 1; gy++) {
      if (gy < 0 || gy >= rows) continue;
      for (let gx = cx - 1; gx <= cx + 1; gx++) {
        if (gx < 0 || gx >= cols) continue;
        const cell = gy * cols + gx;
        const cs = cellStart[cell];
        const ce = cellStart[cell + 1];
        for (let k = cs; k < ce; k++) {
          const j = items[k];
          if (j === i) continue;
          const ddx = x - px[j];
          const ddy = y - py[j];
          const d2 = ddx * ddx + ddy * ddy;
          if (d2 < sepR2 && d2 > 1e-4) {
            const w = (sepR2 - d2) / (sepR2 * Math.sqrt(d2));
            sepx += ddx * w;
            sepy += ddy * w;
          }
          if (++scanned >= maxScan) break;
        }
        if (scanned >= maxScan) break;
      }
      if (scanned >= maxScan) break;
    }
    ux += sepx * sep * dt;
    uy += sepy * sep * dt;

    // damping + speed clamp
    ux *= damp;
    uy *= damp;
    const sp2 = ux * ux + uy * uy;
    if (sp2 > maxSpeed2) {
      const f = maxSpeed / Math.sqrt(sp2);
      ux *= f;
      uy *= f;
    }
    x += ux * dt;
    y += uy * dt;

    // 3. aura kill / despawn → respawn on the ring around the player
    if (dist < auraR || dist > despawn) {
      const a = (i * 2.3999632 + time * 0.7) % TWO_PI;
      x = playerX + Math.cos(a) * ringR;
      y = playerY + Math.sin(a) * ringR;
      ux = 0;
      uy = 0;
    }

    const ph = anim[i] + dt;
    anim[i] = ph;
    px[i] = x;
    py[i] = y;
    vx[i] = ux;
    vy[i] = uy;

    // 4. pack this enemy's GPU instance directly into shared memory.
    // Scale is derived from distance to the player every frame (stateless):
    // full size outside the fade band, shrinking to zero at the aura edge —
    // so the respawn teleport above always happens at scale 0, never a pop.
    let scale = (dist - auraR) / auraFade;
    if (scale > 1) scale = 1;
    else if (scale < 0) scale = 0;
    scale = scale * scale * (3 - 2 * scale); // smoothstep — eases both ends
    const o = i * STRIDE;
    inst[o] = x;
    inst[o + 1] = y;
    inst[o + 2] = spriteHalf * scale;
    inst[o + 3] = spriteHalf * scale;
    // WalDoD characters stay upright — heads never rotate into their heading
    inst[o + 4] = 0;
    inst[o + 5] = Math.floor(ph * animFps) % frames;
    inst[o + 6] = 1;
  }
}
