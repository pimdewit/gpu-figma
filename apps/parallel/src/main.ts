/**
 * Parallel particle field — SoA + SharedArrayBuffer, exploratory.
 *
 * The point: when your state is flat columns in shared memory, parallelism is
 * almost free. `px/py/vx/vy` are SoA Float32Arrays backed by SharedArrayBuffers.
 * A pool of workers each integrates a disjoint slice every step (Atomics
 * barrier → correct fixed timestep), and the main thread renders ALL particles
 * from the very same buffers — zero copy across the thread boundary or to the
 * GPU. Drag the worker count up and watch sim-ms fall ~1/K. AoS can't do this:
 * you'd be serializing objects across postMessage.
 */
import { createRenderer, INSTANCE_FLOATS } from '@gpu-figma/render-webgpu';
import SimWorker from './sim.worker?worker';

const N = 200_000;
const WORLD = 1600; // half-extent of the square world
const PARTICLE = 9; // half-size in world units (≈3px on a 1080p canvas)
const DT = 1 / 60;

const GEN = 0;
const ARRIVED = 1;

const HW_MAX = Math.max(1, (navigator.hardwareConcurrency || 8) - 1);

async function main(): Promise<void> {
  if (!crossOriginIsolated) {
    throw new Error('Not cross-origin isolated — SharedArrayBuffer unavailable (need COOP/COEP).');
  }
  const canvas = document.getElementById('stage') as HTMLCanvasElement | null;
  if (!canvas) throw new Error('Missing #stage canvas.');

  // --- SoA columns, in shared memory ---
  const px = new Float32Array(new SharedArrayBuffer(N * 4));
  const py = new Float32Array(new SharedArrayBuffer(N * 4));
  const vx = new Float32Array(new SharedArrayBuffer(N * 4));
  const vy = new Float32Array(new SharedArrayBuffer(N * 4));
  const ctrl = new Int32Array(new SharedArrayBuffer(8)); // [GEN, ARRIVED]
  const params = new Float32Array(new SharedArrayBuffer(16)); // [ax, ay, dt, _]
  params[2] = DT;

  // Deterministic seed — particles scattered in a disc, zero velocity.
  let s = 0x1234abcd >>> 0;
  const rnd = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const renderer = await createRenderer(canvas, N);
  const instances = new Float32Array(N * INSTANCE_FLOATS);
  for (let i = 0; i < N; i++) {
    const ang = rnd() * Math.PI * 2;
    const rad = Math.sqrt(rnd()) * WORLD * 0.55;
    px[i] = Math.cos(ang) * rad;
    py[i] = Math.sin(ang) * rad;
    const o = i * INSTANCE_FLOATS;
    instances[o + 2] = PARTICLE;
    instances[o + 3] = PARTICLE;
    // colour by seed angle → a swirl of hues
    const [r, g, b] = hslToRgb((ang * 180) / Math.PI, 0.7, 0.6);
    instances[o + 4] = r;
    instances[o + 5] = g;
    instances[o + 6] = b;
    instances[o + 7] = 0.9;
  }

  // --- worker pool ---
  let workers: Worker[] = [];
  let workerCount = 0;

  function spawn(k: number): void {
    for (const w of workers) w.terminate();
    workers = [];
    Atomics.store(ctrl, ARRIVED, 0);
    const per = Math.ceil(N / k);
    for (let i = 0; i < k; i++) {
      const worker = new SimWorker();
      const start = i * per;
      const end = Math.min(N, start + per);
      worker.postMessage({
        type: 'init',
        pxBuf: px.buffer,
        pyBuf: py.buffer,
        vxBuf: vx.buffer,
        vyBuf: vy.buffer,
        ctrlBuf: ctrl.buffer,
        paramsBuf: params.buffer,
        start,
        end
      });
      workers.push(worker);
    }
    workerCount = k;
  }

  /** Advance the sim one fixed step: bump generation, wait for all workers. */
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

  // --- camera (static fit) + cursor attractor ---
  let attractX = 0;
  let attractY = 0;
  let cursorActive = false;
  let cursorWorldX = 0;
  let cursorWorldY = 0;
  let camScaleX = 1;
  let camScaleY = 1;

  canvas.addEventListener('pointermove', (e) => {
    const rect = canvas.getBoundingClientRect();
    const ndcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = ((e.clientY - rect.top) / rect.height) * 2 - 1;
    cursorWorldX = ndcX / camScaleX;
    cursorWorldY = ndcY / camScaleY;
    cursorActive = true;
  });
  canvas.addEventListener('pointerleave', () => {
    cursorActive = false;
  });

  const ui = createUi(HW_MAX, (k) => {
    pendingWorkers = k;
  });
  let pendingWorkers = Math.min(4, HW_MAX);
  spawn(pendingWorkers);
  ui.setWorkers(pendingWorkers);

  // --- stats ---
  let emaFrame = 16.7;
  let emaSim = 1;
  let lastT = performance.now();
  let lastUi = 0;

  const clear: GPUColor = { r: 0.04, g: 0.045, b: 0.06, a: 1 };
  const t0 = performance.now();

  async function frame(): Promise<void> {
    if (pendingWorkers !== workerCount) spawn(pendingWorkers);

    const t = (performance.now() - t0) / 1000;
    // attractor: cursor if present, else a slow auto-orbit
    if (cursorActive) {
      attractX = cursorWorldX;
      attractY = cursorWorldY;
    } else {
      attractX = Math.cos(t * 0.6) * WORLD * 0.4;
      attractY = Math.sin(t * 0.6) * WORLD * 0.4;
    }
    params[0] = attractX;
    params[1] = attractY;

    const simStart = performance.now();
    await step();
    const simMs = performance.now() - simStart;

    // pack positions (the rest of each instance is static) + render
    for (let i = 0; i < N; i++) {
      const o = i * INSTANCE_FLOATS;
      instances[o] = px[i];
      instances[o + 1] = py[i];
    }
    const size = renderer.resize();
    const zoom = Math.min(size.width, size.height) / (WORLD * 2) * 0.96;
    camScaleX = (2 * zoom) / size.width;
    camScaleY = -(2 * zoom) / size.height;
    renderer.writeCamera(0, 0, camScaleX, camScaleY);
    renderer.writeInstances(instances, 0);
    renderer.frame(N, clear);

    const now = performance.now();
    const dt = now - lastT;
    lastT = now;
    emaFrame += (dt - emaFrame) * 0.1;
    emaSim += (simMs - emaSim) * 0.1;
    if (now - lastUi > 200) {
      lastUi = now;
      ui.setStats({
        fps: 1000 / emaFrame,
        simMs: emaSim,
        workers: workerCount,
        particles: N
      });
    }
    requestAnimationFrame(() => void frame());
  }
  requestAnimationFrame(() => void frame());
}

// ---------- tiny UI ----------

interface Stats {
  fps: number;
  simMs: number;
  workers: number;
  particles: number;
}

function createUi(
  max: number,
  onPick: (k: number) => void
): { setWorkers(k: number): void; setStats(s: Stats): void } {
  const style = document.createElement('style');
  style.textContent = `
    .par-panel { position: fixed; top: 16px; left: 16px; z-index: 10;
      background: rgba(16,18,24,0.82); border: 1px solid rgba(255,255,255,0.08);
      border-radius: 12px; padding: 14px 18px; min-inline-size: 220px; color: #e8e6f0;
      font: 14px/1.5 ui-monospace, Menlo, monospace; box-shadow: 0 12px 32px -10px rgba(0,0,0,0.6);
      user-select: none; backdrop-filter: blur(8px); }
    .par-panel h1 { margin: 0 0 10px; font-size: 14px; letter-spacing: 0.04em; color: #7dd3fc; }
    .par-grid { display: grid; grid-template-columns: max-content 1fr; column-gap: 20px;
      row-gap: 5px; font-variant-numeric: tabular-nums; }
    .par-grid .k { color: #8a8794; text-transform: uppercase; font-size: 11px; letter-spacing: 0.12em; align-self: center; }
    .par-grid .v { text-align: end; font-weight: 500; }
    .par-grid .big { font-size: 22px; font-weight: 700; }
    .par-workers { display: flex; gap: 6px; margin-block-start: 12px; }
    .par-workers button { flex: 1; padding: 6px 0; border-radius: 8px; cursor: pointer;
      border: 1px solid rgba(255,255,255,0.12); background: rgba(255,255,255,0.05);
      color: #e8e6f0; font: inherit; font-size: 13px; }
    .par-workers button.on { background: rgba(125,211,252,0.22); border-color: rgba(125,211,252,0.6); color: #7dd3fc; }
    .par-hint { margin-block-start: 8px; font-size: 11px; color: #8a8794; }
  `;
  document.head.appendChild(style);

  const el = document.createElement('aside');
  el.className = 'par-panel';
  el.innerHTML = `
    <h1>SoA · SharedArrayBuffer</h1>
    <div class="par-grid">
      <span class="k">fps</span><span class="v big" data-fps>—</span>
      <span class="k">sim</span><span class="v" data-sim>—</span>
      <span class="k">workers</span><span class="v" data-workers>—</span>
      <span class="k">particles</span><span class="v" data-particles>—</span>
    </div>
    <div class="par-workers" data-workers-btns></div>
    <div class="par-hint">move the cursor to pull the field</div>`;
  document.body.appendChild(el);

  const btnHost = el.querySelector('[data-workers-btns]') as HTMLElement;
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
  const fps = el.querySelector('[data-fps]') as HTMLElement;
  const sim = el.querySelector('[data-sim]') as HTMLElement;
  const workers = el.querySelector('[data-workers]') as HTMLElement;
  const particles = el.querySelector('[data-particles]') as HTMLElement;

  return {
    setWorkers(k) {
      for (const [kk, bb] of buttons) bb.classList.toggle('on', kk === k);
    },
    setStats(st) {
      fps.textContent = st.fps.toFixed(0);
      sim.textContent = `${st.simMs.toFixed(2)} ms`;
      workers.textContent = String(st.workers);
      particles.textContent = nf.format(st.particles);
    }
  };
}

function hslToRgb(h: number, sat: number, l: number): [number, number, number] {
  const c = (1 - Math.abs(2 * l - 1)) * sat;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let rgb: [number, number, number];
  if (h < 60) rgb = [c, x, 0];
  else if (h < 120) rgb = [x, c, 0];
  else if (h < 180) rgb = [0, c, x];
  else if (h < 240) rgb = [0, x, c];
  else if (h < 300) rgb = [x, 0, c];
  else rgb = [c, 0, x];
  return [rgb[0] + m, rgb[1] + m, rgb[2] + m];
}

main().catch((error) => {
  const pre = document.createElement('pre');
  pre.style.cssText = 'color:#f88;padding:2rem;font:14px ui-monospace,monospace';
  pre.textContent = `Boot failed:\n\n${error instanceof Error ? error.message : String(error)}`;
  document.body.appendChild(pre);
});
