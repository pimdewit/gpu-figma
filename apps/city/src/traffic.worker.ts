/**
 * One traffic worker. Owns a slice [start, end) of the car SoA — all in
 * SharedArrayBuffers, so it's the SAME memory the main thread renders from and
 * the other workers share. Per step it runs the three systems for its cars:
 *   1. progression — advance along the current lane path; on path end, pick a
 *      connecting path in the next tile (random turn) or respawn
 *   2. collision   — car-following via the spatial hash main rebuilt this frame
 *   3. velocity    — ease speed toward target; respawn if stuck
 *
 * Coordinated by an Atomics barrier (main bumps GEN, workers ARRIVE) — the exact
 * pattern from the horde/particle demos.
 */

const GEN = 0;
const ARRIVED = 1;
const SAMPLES = 11;

interface Init {
  type: 'init';
  // car SoA (shared)
  x: SharedArrayBuffer;
  z: SharedArrayBuffer;
  dx: SharedArrayBuffer;
  dz: SharedArrayBuffer;
  rotY: SharedArrayBuffer;
  speed: SharedArrayBuffer;
  baseSpeed: SharedArrayBuffer;
  targetSpeed: SharedArrayBuffer;
  t: SharedArrayBuffer;
  pathId: SharedArrayBuffer;
  stuckTime: SharedArrayBuffer;
  // road tables (shared)
  pathSamples: SharedArrayBuffer;
  pathTangents: SharedArrayBuffer;
  pathLength: SharedArrayBuffer;
  pathFromPort: SharedArrayBuffer;
  pathToPort: SharedArrayBuffer;
  pathTile: SharedArrayBuffer;
  tilePathStart: SharedArrayBuffer;
  // spatial hash (shared, rebuilt by main each frame)
  cellStart: SharedArrayBuffer;
  cellItems: SharedArrayBuffer;
  // control
  ctrl: SharedArrayBuffer;
  params: SharedArrayBuffer; // [dt]
  // scalars
  start: number;
  end: number;
  pathCount: number;
  gridSize: number;
  gridCols: number;
  cellSize: number;
  gridMin: number;
  warning: number;
  stop: number;
  workerSeed: number;
}

let x!: Float32Array;
let z!: Float32Array;
let dx!: Float32Array;
let dz!: Float32Array;
let rotY!: Float32Array;
let speed!: Float32Array;
let baseSpeed!: Float32Array;
let targetSpeed!: Float32Array;
let tt!: Float32Array;
let pathId!: Int32Array;
let stuckTime!: Float32Array;
let pathSamples!: Float32Array;
let pathTangents!: Float32Array;
let pathLength!: Float32Array;
let pathFromPort!: Uint8Array;
let pathToPort!: Uint8Array;
let pathTile!: Int32Array;
let tilePathStart!: Int32Array;
let cellStart!: Int32Array;
let cellItems!: Int32Array;
let ctrl!: Int32Array;
let params!: Float32Array;

let start = 0;
let end = 0;
let pathCount = 0;
let gridSize = 0;
let gridCols = 0;
let cellSize = 1;
let gridMin = 0;
let warning = 0.85;
let stop = 0.52;
let lastGen = 0;
let rng = 1;
const rnd = () => {
  rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
  return rng / 4294967296;
};

self.onmessage = (event: MessageEvent<Init>) => {
  const d = event.data;
  if (d.type !== 'init') return;
  x = new Float32Array(d.x);
  z = new Float32Array(d.z);
  dx = new Float32Array(d.dx);
  dz = new Float32Array(d.dz);
  rotY = new Float32Array(d.rotY);
  speed = new Float32Array(d.speed);
  baseSpeed = new Float32Array(d.baseSpeed);
  targetSpeed = new Float32Array(d.targetSpeed);
  tt = new Float32Array(d.t);
  pathId = new Int32Array(d.pathId);
  stuckTime = new Float32Array(d.stuckTime);
  pathSamples = new Float32Array(d.pathSamples);
  pathTangents = new Float32Array(d.pathTangents);
  pathLength = new Float32Array(d.pathLength);
  pathFromPort = new Uint8Array(d.pathFromPort);
  pathToPort = new Uint8Array(d.pathToPort);
  pathTile = new Int32Array(d.pathTile);
  tilePathStart = new Int32Array(d.tilePathStart);
  cellStart = new Int32Array(d.cellStart);
  cellItems = new Int32Array(d.cellItems);
  ctrl = new Int32Array(d.ctrl);
  params = new Float32Array(d.params);
  start = d.start;
  end = d.end;
  pathCount = d.pathCount;
  gridSize = d.gridSize;
  gridCols = d.gridCols;
  cellSize = d.cellSize;
  gridMin = d.gridMin;
  warning = d.warning;
  stop = d.stop;
  rng = (d.workerSeed || 1) >>> 0;
  lastGen = 0;
  loop();
};

function respawn(i: number): void {
  pathId[i] = (rnd() * pathCount) | 0;
  tt[i] = 0;
  stuckTime[i] = 0;
}

function loop(): void {
  for (;;) {
    Atomics.wait(ctrl, GEN, lastGen);
    lastGen = Atomics.load(ctrl, GEN);
    const dt = params[0];
    progression(dt);
    collision();
    velocity(dt);
    Atomics.add(ctrl, ARRIVED, 1);
    Atomics.notify(ctrl, ARRIVED);
  }
}

function progression(dt: number): void {
  for (let i = start; i < end; i++) {
    let pid = pathId[i];
    tt[i] += (dt * speed[i]) / pathLength[pid];

    if (tt[i] >= 1) {
      const exit = pathToPort[pid];
      const g = pathTile[pid];
      let gi = g % gridSize;
      let gj = (g / gridSize) | 0;
      if (exit === 0) gj--;
      else if (exit === 1) gi++;
      else if (exit === 2) gj++;
      else gi--;
      const opp = (exit + 2) % 4;
      if (gi >= 0 && gi < gridSize && gj >= 0 && gj < gridSize) {
        const ng = gj * gridSize + gi;
        const s0 = tilePathStart[ng];
        const e0 = tilePathStart[ng + 1];
        let chosen = -1;
        let nc = 0;
        for (let p = s0; p < e0; p++) {
          if (pathFromPort[p] === opp) {
            nc++;
            if (rnd() * nc < 1) chosen = p; // reservoir pick (uniform turn)
          }
        }
        if (chosen >= 0) {
          pathId[i] = chosen;
          tt[i] -= 1;
          pid = chosen;
        } else {
          respawn(i);
          pid = pathId[i];
        }
      } else {
        respawn(i);
        pid = pathId[i];
      }
    }

    // sample position + tangent along the (possibly new) path
    let ct = tt[i];
    if (ct < 0) ct = 0;
    else if (ct > 1) ct = 1;
    const fidx = ct * (SAMPLES - 1);
    let i0 = fidx | 0;
    if (i0 > SAMPLES - 1) i0 = SAMPLES - 1;
    let i1 = i0 + 1;
    if (i1 > SAMPLES - 1) i1 = SAMPLES - 1;
    const f = fidx - i0;
    const b = pid * SAMPLES * 2;
    const ax = pathSamples[b + i0 * 2];
    const az = pathSamples[b + i0 * 2 + 1];
    x[i] = ax + f * (pathSamples[b + i1 * 2] - ax);
    z[i] = az + f * (pathSamples[b + i1 * 2 + 1] - az);
    const tax = pathTangents[b + i0 * 2];
    const taz = pathTangents[b + i0 * 2 + 1];
    const ddx = tax + f * (pathTangents[b + i1 * 2] - tax);
    const ddz = taz + f * (pathTangents[b + i1 * 2 + 1] - taz);
    dx[i] = ddx;
    dz[i] = ddz;
    rotY[i] = Math.atan2(ddx, ddz);
  }
}

function collision(): void {
  for (let i = start; i < end; i++) {
    let minTarget = baseSpeed[i];
    const xi = x[i];
    const zi = z[i];
    let cx = ((xi - gridMin) / cellSize) | 0;
    let cz = ((zi - gridMin) / cellSize) | 0;
    if (cx < 0) cx = 0;
    else if (cx >= gridCols) cx = gridCols - 1;
    if (cz < 0) cz = 0;
    else if (cz >= gridCols) cz = gridCols - 1;
    for (let gz = cz - 1; gz <= cz + 1; gz++) {
      if (gz < 0 || gz >= gridCols) continue;
      for (let gx = cx - 1; gx <= cx + 1; gx++) {
        if (gx < 0 || gx >= gridCols) continue;
        const cell = gz * gridCols + gx;
        const s0 = cellStart[cell];
        const e0 = cellStart[cell + 1];
        for (let k = s0; k < e0; k++) {
          const j = cellItems[k];
          if (i === j) continue;
          const ex = x[j] - xi;
          const ez = z[j] - zi;
          const dist = Math.hypot(ex, ez);
          if (dist >= warning) continue;
          const dot = dx[i] * dx[j] + dz[i] * dz[j];
          if (dot <= 0.5) continue;
          const forward = ex * dx[i] + ez * dz[i];
          if (forward <= 0 || forward >= warning) continue;
          let target = 0;
          if (forward > stop) target = (baseSpeed[i] * (forward - stop)) / (warning - stop);
          if (target < minTarget) minTarget = target;
        }
      }
    }
    targetSpeed[i] = minTarget;
  }
}

function velocity(dt: number): void {
  for (let i = start; i < end; i++) {
    const target = targetSpeed[i];
    if (speed[i] < target) speed[i] = Math.min(target, speed[i] + dt * 2.5);
    else if (speed[i] > target) speed[i] = Math.max(target, speed[i] - dt * 8.0);
    if (speed[i] < 0.05) {
      stuckTime[i] += dt;
      if (stuckTime[i] > 4) respawn(i);
    } else {
      stuckTime[i] = 0;
    }
  }
}
