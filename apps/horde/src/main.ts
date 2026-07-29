/**
 * Horde survivor — 100k animated enemies swarming a player you move, with
 * inter-enemy separation (spatial-grid neighbour search) and a kill-aura that
 * clears the crowd around you. SoA enemy state lives in SharedArrayBuffers;
 * worker threads run the AI AND pack the GPU instances in parallel over disjoint
 * slices; the GPU renders every enemy from the same memory.
 *
 * The panel breaks the frame into grid (serial, main) · sim (parallel, workers)
 * · draw (upload+render, main) so you can see exactly which part scales with the
 * worker count and which is the serial floor (Amdahl). WASD / arrows move.
 */
import { createSpriteRenderer, SPRITE_FLOATS } from '@gpu-figma/render-webgpu';
import SimWorker from './sim.worker?worker';
import { makeWaldodSheet } from './sprite-sheet';

const N = 50_000;
const FRAMES = 8;
// boil pace — WalDoD's hand-drawn wobble sits around a few redraws a second,
// not a fast flipbook
const ANIM_FPS = 2;
const SPRITE_HALF = 20;
const PLAYER_HALF = 32;
// zoom — world units shown vertically; scroll wheel moves it between the
// bounds (start zoomed in, wheel out to take in the whole horde)
const VIEW_MIN = 800;
const VIEW_MAX = 7000;
const DT = 1 / 60;
const PLAYER_SPEED = 330;

// spatial grid (a window that follows the player)
// CELL must stay >= the separation radius — the worker only scans the 3×3
// neighbourhood, so neighbours further than one cell away are invisible
const CELL = 40;
const GRID = 300; // cols = rows
const SPAN = CELL * GRID;
const CELL_COUNT = GRID * GRID;

// sim tuning (all live-tweakable; passed to workers at init)
const CONFIG = {
  cols: GRID,
  rows: GRID,
  cellSize: CELL,
  // separation radius = sprite width (2 × SPRITE_HALF) — the push kicks in
  // exactly when heads visually touch, so contact reads as contact
  sepR2: 40 * 40,
  auraR: 90,
  // shrink band outside the aura — enemies scale out smoothly across it
  // instead of popping when the aura removes them
  auraFade: 100,
  despawn: SPAN * 0.5 - CELL,
  ringR: 2000,
  // gentle pull toward the player — must stay well below the separation
  // impulse or the crowd compresses against its own spacing and vibrates
  chase: 150,
  sep: 4096 * 1.5,
  // keep ~92% of velocity per frame — shoves survive long enough to ripple
  // through neighbours (1.0 never settles, low values eat every push)
  damp: 0.62,
  // walking pace, not a stampede — whole-field motion is what makes the
  // demo dizzying, so cap it around a stroll (~100 px/s on screen at min zoom)
  maxSpeed: 80,
  maxScan: 512,
  spriteHalf: SPRITE_HALF,
  animFps: ANIM_FPS,
  frames: FRAMES
};

const GEN = 0;
const ARRIVED = 1;
const HW = Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 1));

async function main(): Promise<void> {
  if (!crossOriginIsolated) throw new Error('Not cross-origin isolated (need COOP/COEP).');
  const canvas = document.getElementById('stage') as HTMLCanvasElement | null;
  if (!canvas) throw new Error('Missing #stage canvas.');

  // --- enemy SoA + the shared instance buffer, all in shared memory ---
  const px = new Float32Array(new SharedArrayBuffer(N * 4));
  const py = new Float32Array(new SharedArrayBuffer(N * 4));
  const vx = new Float32Array(new SharedArrayBuffer(N * 4));
  const vy = new Float32Array(new SharedArrayBuffer(N * 4));
  const anim = new Float32Array(new SharedArrayBuffer(N * 4));
  const inst = new Float32Array(new SharedArrayBuffer((N + 1) * SPRITE_FLOATS * 4));
  const ctrl = new Int32Array(new SharedArrayBuffer(8)); // [GEN, ARRIVED]
  const params = new Float32Array(new SharedArrayBuffer(24)); // [px,py,dt,time,gridMinX,gridMinY]
  const cellStart = new Int32Array(new SharedArrayBuffer((CELL_COUNT + 1) * 4));
  const items = new Int32Array(new SharedArrayBuffer(N * 4));
  const counts = new Int32Array(CELL_COUNT); // main-local grid scratch
  const cursor = new Int32Array(CELL_COUNT);

  // seed enemies in a disc around the origin (player spawns at 0,0)
  let s = 0xc0ffee >>> 0;
  const rnd = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = 0; i < N; i++) {
    const a = rnd() * Math.PI * 2;
    const r = Math.sqrt(rnd()) * CONFIG.ringR;
    px[i] = Math.cos(a) * r;
    py[i] = Math.sin(a) * r;
    anim[i] = rnd() * 4; // stagger animation phase
  }

  const sheet = await makeWaldodSheet(FRAMES, 64);
  const renderer = await createSpriteRenderer(canvas, N + 1, sheet);

  // --- worker pool (re-spawnable to change the count live) ---
  let workers: Worker[] = [];
  let workerCount = 0;
  function spawn(k: number): void {
    for (const w of workers) w.terminate();
    workers = [];
    Atomics.store(ctrl, ARRIVED, 0);
    const per = Math.ceil(N / k);
    for (let i = 0; i < k; i++) {
      const worker = new SimWorker();
      worker.postMessage({
        type: 'init',
        pxBuf: px.buffer,
        pyBuf: py.buffer,
        vxBuf: vx.buffer,
        vyBuf: vy.buffer,
        animBuf: anim.buffer,
        instBuf: inst.buffer,
        ctrlBuf: ctrl.buffer,
        paramsBuf: params.buffer,
        cellStartBuf: cellStart.buffer,
        itemsBuf: items.buffer,
        start: i * per,
        end: Math.min(N, i * per + per),
        ...CONFIG
      });
      workers.push(worker);
    }
    workerCount = k;
  }

  async function step(): Promise<void> {
    Atomics.store(ctrl, ARRIVED, 0);
    Atomics.add(ctrl, GEN, 1);
    Atomics.notify(ctrl, GEN);
    let arrived = Atomics.load(ctrl, ARRIVED);
    while (arrived < workerCount) {
      const w = Atomics.waitAsync(ctrl, ARRIVED, arrived);
      if (w.async) await w.value;
      arrived = Atomics.load(ctrl, ARRIVED);
    }
  }

  // --- player input ---
  const keys = new Set<string>();
  window.addEventListener('keydown', (e) => keys.add(e.key.toLowerCase()));
  window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
  let playerX = 0;
  let playerY = 0;

  // --- zoom input ---
  let viewWorld = VIEW_MIN;
  window.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      viewWorld = Math.min(
        VIEW_MAX,
        Math.max(VIEW_MIN, viewWorld * Math.exp(e.deltaY * 0.0012))
      );
    },
    { passive: false }
  );

  let pendingWorkers = HW;
  const ui = createUi(HW, (k) => {
    pendingWorkers = k;
  });
  spawn(pendingWorkers);
  ui.setWorkers(pendingWorkers);

  let emaFrame = 16.7;
  let emaGrid = 1;
  let emaSim = 1;
  let emaDraw = 1;
  let lastT = performance.now();
  let lastUi = 0;
  let time = 0;
  const clear: GPUColor = { r: 0.05, g: 0.06, b: 0.08, a: 1 };

  function buildGrid(gridMinX: number, gridMinY: number): void {
    counts.fill(0);
    for (let i = 0; i < N; i++) {
      let cx = ((px[i] - gridMinX) / CELL) | 0;
      let cy = ((py[i] - gridMinY) / CELL) | 0;
      if (cx < 0) cx = 0;
      else if (cx >= GRID) cx = GRID - 1;
      if (cy < 0) cy = 0;
      else if (cy >= GRID) cy = GRID - 1;
      counts[cy * GRID + cx]++;
    }
    let acc = 0;
    for (let c = 0; c < CELL_COUNT; c++) {
      cellStart[c] = acc;
      acc += counts[c];
    }
    cellStart[CELL_COUNT] = acc;
    cursor.set(cellStart.subarray(0, CELL_COUNT));
    for (let i = 0; i < N; i++) {
      let cx = ((px[i] - gridMinX) / CELL) | 0;
      let cy = ((py[i] - gridMinY) / CELL) | 0;
      if (cx < 0) cx = 0;
      else if (cx >= GRID) cx = GRID - 1;
      if (cy < 0) cy = 0;
      else if (cy >= GRID) cy = GRID - 1;
      const cell = cy * GRID + cx;
      items[cursor[cell]++] = i;
    }
  }

  async function frame(): Promise<void> {
    if (pendingWorkers !== workerCount) spawn(pendingWorkers);

    // player movement
    let mx = 0;
    let my = 0;
    if (keys.has('w') || keys.has('arrowup')) my -= 1;
    if (keys.has('s') || keys.has('arrowdown')) my += 1;
    if (keys.has('a') || keys.has('arrowleft')) mx -= 1;
    if (keys.has('d') || keys.has('arrowright')) mx += 1;
    if (mx !== 0 || my !== 0) {
      const inv = 1 / Math.hypot(mx, my);
      playerX += mx * inv * PLAYER_SPEED * DT;
      playerY += my * inv * PLAYER_SPEED * DT;
    }
    time += DT;

    const gridMinX = playerX - SPAN / 2;
    const gridMinY = playerY - SPAN / 2;
    params[0] = playerX;
    params[1] = playerY;
    params[2] = DT;
    params[3] = time;
    params[4] = gridMinX;
    params[5] = gridMinY;

    // grid build — serial, on main (the Amdahl floor)
    const gridStart = performance.now();
    buildGrid(gridMinX, gridMinY);
    const gridMs = performance.now() - gridStart;

    // sim + pack — parallel, on workers
    const simStart = performance.now();
    await step();
    const simMs = performance.now() - simStart;

    // draw — main: write the player instance, upload, render
    const drawStart = performance.now();
    const po = N * SPRITE_FLOATS;
    inst[po] = playerX;
    inst[po + 1] = playerY;
    inst[po + 2] = PLAYER_HALF;
    inst[po + 3] = PLAYER_HALF;
    // WalDoD characters stay upright — the head never rotates into its heading
    inst[po + 4] = 0;
    // player frames live on row 1 of the sheet (FRAMES..2×FRAMES-1)
    inst[po + 5] = FRAMES + (Math.floor(time * ANIM_FPS) % FRAMES);
    inst[po + 6] = 1;
    const size = renderer.resize();
    const zoom = size.height / viewWorld;
    renderer.writeCamera(playerX, playerY, (2 * zoom) / size.width, -(2 * zoom) / size.height);
    renderer.writeInstances(inst, 0);
    renderer.frame(N + 1, clear);
    const drawMs = performance.now() - drawStart;

    const now = performance.now();
    const dtFrame = now - lastT;
    lastT = now;
    emaFrame += (dtFrame - emaFrame) * 0.1;
    emaGrid += (gridMs - emaGrid) * 0.1;
    emaSim += (simMs - emaSim) * 0.1;
    emaDraw += (drawMs - emaDraw) * 0.1;
    if (now - lastUi > 200) {
      lastUi = now;
      ui.setStats({
        fps: 1000 / emaFrame,
        gridMs: emaGrid,
        simMs: emaSim,
        drawMs: emaDraw,
        enemies: N,
        workers: workerCount
      });
    }
    requestAnimationFrame(() => void frame());
  }
  requestAnimationFrame(() => void frame());
}

interface UiStats {
  fps: number;
  gridMs: number;
  simMs: number;
  drawMs: number;
  enemies: number;
  workers: number;
}

function createUi(
  max: number,
  onPick: (k: number) => void
): { setWorkers(k: number): void; setStats(s: UiStats): void } {
  const style = document.createElement('style');
  style.textContent = `
    .horde-panel { position: fixed; top: 16px; left: 16px; z-index: 10;
      background: rgba(16,18,24,0.82); border: 1px solid rgba(255,255,255,0.08);
      border-radius: 12px; padding: 14px 18px; min-inline-size: 230px; color: #e8e6f0;
      font: 14px/1.5 ui-monospace, Menlo, monospace; box-shadow: 0 12px 32px -10px rgba(0,0,0,0.6);
      user-select: none; backdrop-filter: blur(8px); }
    .horde-panel h1 { margin: 0 0 10px; font-size: 14px; letter-spacing: 0.04em; color: #c084fc; }
    .horde-grid { display: grid; grid-template-columns: max-content 1fr; column-gap: 20px;
      row-gap: 5px; font-variant-numeric: tabular-nums; }
    .horde-grid .k { color: #8a8794; text-transform: uppercase; font-size: 11px; letter-spacing: 0.12em; align-self: center; }
    .horde-grid .v { text-align: end; font-weight: 500; }
    .horde-grid .big { font-size: 22px; font-weight: 700; }
    .horde-grid .sim { color: #34d399; }
    .horde-grid .ser { color: #fbbf24; }
    .horde-workers { display: flex; gap: 6px; margin-block-start: 12px; }
    .horde-workers button { flex: 1; padding: 6px 0; border-radius: 8px; cursor: pointer;
      border: 1px solid rgba(255,255,255,0.12); background: rgba(255,255,255,0.05);
      color: #e8e6f0; font: inherit; font-size: 13px; }
    .horde-workers button.on { background: rgba(192,132,252,0.22); border-color: rgba(192,132,252,0.6); color: #c084fc; }
    .horde-hint { margin-block-start: 8px; font-size: 11px; color: #8a8794; }
  `;
  document.head.appendChild(style);
  const el = document.createElement('aside');
  el.className = 'horde-panel';
  el.innerHTML = `
    <h1>Horde · SoA + workers</h1>
    <div class="horde-grid">
      <span class="k">fps</span><span class="v big" data-fps>—</span>
      <span class="k ser">grid · serial</span><span class="v ser" data-grid>—</span>
      <span class="k sim">sim · parallel</span><span class="v sim" data-sim>—</span>
      <span class="k">draw</span><span class="v" data-draw>—</span>
      <span class="k">enemies</span><span class="v" data-enemies>—</span>
      <span class="k">workers</span><span class="v" data-workers>—</span>
    </div>
    <div class="horde-workers" data-btns></div>
    <div class="horde-hint">WASD / arrows · sim should fall with workers; grid won't</div>`;
  document.body.appendChild(el);

  const btnHost = el.querySelector('[data-btns]') as HTMLElement;
  const choices = [1, 2, 4, 8].filter((k) => k <= max);
  if (!choices.includes(max)) choices.push(max);
  const buttons = new Map<number, HTMLButtonElement>();
  for (const k of choices) {
    const b = document.createElement('button');
    b.textContent = String(k);
    b.addEventListener('click', () => {
      onPick(k);
      for (const [kk, bb] of buttons) bb.classList.toggle('on', kk === k);
    });
    btnHost.appendChild(b);
    buttons.set(k, b);
  }

  const nf = new Intl.NumberFormat('en-US');
  const $ = (sel: string) => el.querySelector(sel) as HTMLElement;
  const fps = $('[data-fps]');
  const grid = $('[data-grid]');
  const sim = $('[data-sim]');
  const draw = $('[data-draw]');
  const enemies = $('[data-enemies]');
  const workers = $('[data-workers]');
  return {
    setWorkers(k) {
      for (const [kk, bb] of buttons) bb.classList.toggle('on', kk === k);
    },
    setStats(st) {
      fps.textContent = st.fps.toFixed(0);
      grid.textContent = `${st.gridMs.toFixed(2)} ms`;
      sim.textContent = `${st.simMs.toFixed(2)} ms`;
      draw.textContent = `${st.drawMs.toFixed(2)} ms`;
      enemies.textContent = nf.format(st.enemies);
      workers.textContent = String(st.workers);
    }
  };
}

main().catch((error) => {
  const pre = document.createElement('pre');
  pre.style.cssText = 'color:#f88;padding:2rem;font:14px ui-monospace,monospace';
  pre.textContent = `Boot failed:\n\n${error instanceof Error ? error.message : String(error)}`;
  document.body.appendChild(pre);
});
