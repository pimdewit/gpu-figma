/**
 * One simulation worker. It owns a *slice* [start, end) of the SoA columns —
 * which live in SharedArrayBuffers, so this is the SAME memory the main thread
 * allocated and the GPU renders from. No copies, no postMessage of particle
 * data: at init we receive the SABs by reference and create views over them.
 *
 * Stepping is coordinated by a tiny Atomics barrier so every worker advances
 * the sim by exactly one fixed-dt step per generation (no worker runs ahead):
 *   - main bumps ctrl[GEN] and notifies → workers wake, integrate their slice,
 *     Atomics.add(ctrl[ARRIVED], 1), notify main, then wait for the next GEN.
 */

const GEN = 0;
const ARRIVED = 1;

// Physics constants — tuned for a calm swirl, not realism. PULL/SWIRL are
// accelerations along the normalized direction to the attractor (so the whole
// field moves, near and far alike), not an inverse-square force.
const SOFTEN = 8;
const PULL = 900;
const SWIRL = 650;
const DAMP = 0.99;

let px!: Float32Array;
let py!: Float32Array;
let vx!: Float32Array;
let vy!: Float32Array;
let ctrl!: Int32Array;
let params!: Float32Array; // [attractorX, attractorY, dt, _]
let start = 0;
let end = 0;
let lastGen = 0;

interface InitMessage {
  type: 'init';
  pxBuf: SharedArrayBuffer;
  pyBuf: SharedArrayBuffer;
  vxBuf: SharedArrayBuffer;
  vyBuf: SharedArrayBuffer;
  ctrlBuf: SharedArrayBuffer;
  paramsBuf: SharedArrayBuffer;
  start: number;
  end: number;
}

self.onmessage = (event: MessageEvent<InitMessage>) => {
  const d = event.data;
  if (d.type !== 'init') return;
  px = new Float32Array(d.pxBuf);
  py = new Float32Array(d.pyBuf);
  vx = new Float32Array(d.vxBuf);
  vy = new Float32Array(d.vyBuf);
  ctrl = new Int32Array(d.ctrlBuf);
  params = new Float32Array(d.paramsBuf);
  start = d.start;
  end = d.end;
  // Start at gen 0 (NOT the current GEN): if main has already advanced GEN
  // before this init ran, `Atomics.wait(GEN, 0)` returns immediately and we
  // process the live generation — otherwise we'd wait for a gen that already
  // passed and the barrier would deadlock (black screen).
  lastGen = 0;
  loop();
};

function loop(): void {
  // Runs until the main thread terminates this worker (on reconfigure).
  for (;;) {
    // Block efficiently until main starts the next generation.
    Atomics.wait(ctrl, GEN, lastGen);
    lastGen = Atomics.load(ctrl, GEN);
    integrate();
    Atomics.add(ctrl, ARRIVED, 1);
    Atomics.notify(ctrl, ARRIVED);
  }
}

function integrate(): void {
  const ax = params[0];
  const ay = params[1];
  const dt = params[2];
  for (let j = start; j < end; j++) {
    let x = px[j];
    let y = py[j];
    let ux = vx[j];
    let uy = vy[j];
    const dx = ax - x;
    const dy = ay - y;
    const inv = 1 / Math.sqrt(dx * dx + dy * dy + SOFTEN); // 1 / distance
    // unit vector toward attractor: (dx*inv, dy*inv)
    // constant pull along it + a perpendicular swirl component
    ux += (dx * inv * PULL - dy * inv * SWIRL) * dt;
    uy += (dy * inv * PULL + dx * inv * SWIRL) * dt;
    ux *= DAMP;
    uy *= DAMP;
    x += ux * dt;
    y += uy * dt;
    px[j] = x;
    py[j] = y;
    vx[j] = ux;
    vy[j] = uy;
  }
}
