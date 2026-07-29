/**
 * City — procedural roads + parallel AI traffic in 3D WebGPU.
 *
 * The car simulation (path progression · collision · velocity) runs in WORKERS
 * over SharedArrayBuffers: the car SoA is shared memory the workers mutate and
 * the GPU renders from, with zero copies. The main thread only rebuilds the
 * spatial hash (serial) and renders. The stats panel splits the frame into
 * grid (serial) · sim (parallel) so you can watch where the work goes (Amdahl).
 */
import { createSceneRenderer, mat4, type Mat4 } from '@gpu-figma/render-webgpu';
import { loadGlb, loadImage, type LoadedModel } from './glb';
import { generateOrganic, type TileKind } from './city';
import { buildRoadTables } from './network';
import TrafficWorker from './traffic.worker?worker';

const CAR_NAMES = ['sedan', 'taxi', 'police', 'suv', 'truck', 'van', 'hatchback-sports', 'ambulance'];
const GRID_SIZE = 1024;
const MAX_CARS = 4000; // workers lift the ceiling; actual count capped to road capacity
const WARNING_DISTANCE = 0.85;
const STOP_DISTANCE = 0.52;
const CLEAR_COLOR: GPUColor = { r: 0.6, g: 0.72, b: 0.84, a: 1 };
const GEN = 0;
const ARRIVED = 1;
const HW = Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 1));

const sf32 = (n: number) => new Float32Array(new SharedArrayBuffer(n * 4));
const si32 = (n: number) => new Int32Array(new SharedArrayBuffer(n * 4));

async function main(): Promise<void> {
  if (!crossOriginIsolated) throw new Error('Not cross-origin isolated (need COOP/COEP).');
  const canvas = document.getElementById('stage') as HTMLCanvasElement | null;
  if (!canvas) throw new Error('Missing #stage canvas.');

  const atlas = await loadImage('/colormap.png');
  const renderer = await createSceneRenderer(canvas, atlas);

  // road tile set
  const straight = await loadGlb('/roads/road-straight.glb');
  const curve = await loadGlb('/roads/road-bend.glb');
  const tee = await loadGlb('/roads/road-intersection.glb');
  const cross = await loadGlb('/roads/road-crossroad.glb');
  const end = await loadGlb('/roads/road-end.glb');
  const carModelsData: Record<string, LoadedModel> = {};
  for (const name of CAR_NAMES) carModelsData[name] = await loadGlb(`/cars/${name}.glb`);
  const F = straight.footprint;

  const city = generateOrganic(GRID_SIZE, F);
  const road = buildRoadTables(city);
  console.info(`[city] ${city.tiles.length} tiles, ${road.pathCount} lane paths`);

  // --- render: road tiles (one instanced draw per kind) ---
  const cap = GRID_SIZE * GRID_SIZE;
  const tileModels: Record<TileKind, ReturnType<typeof renderer.addModel>> = {
    straight: renderer.addModel(straight.mesh, cap),
    curve: renderer.addModel(curve.mesh, cap),
    tee: renderer.addModel(tee.mesh, cap),
    cross: renderer.addModel(cross.mesh, cap),
    end: renderer.addModel(end.mesh, cap)
  };
  const tileInst: Record<TileKind, number[]> = { straight: [], curve: [], tee: [], cross: [], end: [] };
  const tmp = new Float32Array(16);
  for (const t of city.tiles) {
    mat4.modelYRS(tmp, t.x, 0, t.z, t.rotY, 1);
    const arr = tileInst[t.kind];
    for (let k = 0; k < 16; k++) arr.push(tmp[k]);
  }
  for (const kind of Object.keys(tileModels) as TileKind[]) {
    tileModels[kind].setInstances(new Float32Array(tileInst[kind]), tileInst[kind].length / 16);
  }

  // --- cars ---
  const roadTop = straight.max[1];
  const carLen = (c: LoadedModel) => Math.max(c.max[0] - c.min[0], c.max[2] - c.min[2]);
  const carScales: Record<string, number> = {};
  const carModels: Record<string, ReturnType<typeof renderer.addModel>> = {};
  for (const name of CAR_NAMES) {
    carScales[name] = (F * 0.45) / carLen(carModelsData[name]);
    carModels[name] = renderer.addModel(carModelsData[name].mesh, MAX_CARS);
  }

  const count = Math.min(MAX_CARS, road.pathCount * 2);

  // car SoA — SAB for fields the workers touch; plain arrays for render-only.
  const car = {
    x: sf32(count),
    z: sf32(count),
    dx: sf32(count),
    dz: sf32(count),
    rotY: sf32(count),
    speed: sf32(count),
    baseSpeed: sf32(count),
    targetSpeed: sf32(count),
    t: sf32(count),
    pathId: si32(count),
    stuckTime: sf32(count)
  };
  const modelIndex = new Uint8Array(count); // render-only (main)
  const scale = new Float32Array(count); // render-only (main)

  let seed = 0x9e37 >>> 0;
  const rnd = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < count; i++) {
    const m = (rnd() * CAR_NAMES.length) | 0;
    modelIndex[i] = m;
    scale[i] = carScales[CAR_NAMES[m]];
    car.pathId[i] = (rnd() * road.pathCount) | 0;
    car.t[i] = rnd();
    const bSpd = 1.2 + rnd() * 0.8;
    car.baseSpeed[i] = bSpd;
    car.speed[i] = bSpd;
    car.targetSpeed[i] = bSpd;
  }

  // --- spatial hash (main rebuilds each frame; workers read) ---
  const cellSize = Math.max(WARNING_DISTANCE, city.extent / 220);
  const gridCols = Math.ceil(city.extent / cellSize) + 3;
  const gridMin = -city.extent / 2 - cellSize;
  const cellCount = gridCols * gridCols;
  const cellCounts = new Int32Array(cellCount); // main-local scratch
  const cellCursor = new Int32Array(cellCount);
  const cellStart = si32(cellCount + 1); // shared
  const cellItems = si32(count); // shared
  const cellIndex = (px: number, pz: number): number => {
    let cx = ((px - gridMin) / cellSize) | 0;
    let cz = ((pz - gridMin) / cellSize) | 0;
    if (cx < 0) cx = 0;
    else if (cx >= gridCols) cx = gridCols - 1;
    if (cz < 0) cz = 0;
    else if (cz >= gridCols) cz = gridCols - 1;
    return cz * gridCols + cx;
  };

  // --- worker pool + Atomics barrier ---
  const ctrl = si32(2);
  const params = sf32(4); // [dt]
  const workerCount = HW;
  const per = Math.ceil(count / workerCount);
  for (let w = 0; w < workerCount; w++) {
    const worker = new TrafficWorker();
    worker.postMessage({
      type: 'init',
      x: car.x.buffer,
      z: car.z.buffer,
      dx: car.dx.buffer,
      dz: car.dz.buffer,
      rotY: car.rotY.buffer,
      speed: car.speed.buffer,
      baseSpeed: car.baseSpeed.buffer,
      targetSpeed: car.targetSpeed.buffer,
      t: car.t.buffer,
      pathId: car.pathId.buffer,
      stuckTime: car.stuckTime.buffer,
      pathSamples: road.pathSamples.buffer,
      pathTangents: road.pathTangents.buffer,
      pathLength: road.pathLength.buffer,
      pathFromPort: road.pathFromPort.buffer,
      pathToPort: road.pathToPort.buffer,
      pathTile: road.pathTile.buffer,
      tilePathStart: road.tilePathStart.buffer,
      cellStart: cellStart.buffer,
      cellItems: cellItems.buffer,
      ctrl: ctrl.buffer,
      params: params.buffer,
      start: w * per,
      end: Math.min(count, w * per + per),
      pathCount: road.pathCount,
      gridSize: city.gridSize,
      gridCols,
      cellSize,
      gridMin,
      warning: WARNING_DISTANCE,
      stop: STOP_DISTANCE,
      workerSeed: 0x1234 + w * 2654435761
    });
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

  function rebuildGrid(): void {
    cellCounts.fill(0);
    for (let i = 0; i < count; i++) cellCounts[cellIndex(car.x[i], car.z[i])]++;
    let acc = 0;
    for (let c = 0; c < cellCount; c++) {
      cellStart[c] = acc;
      acc += cellCounts[c];
    }
    cellStart[cellCount] = acc;
    cellCursor.set(cellStart.subarray(0, cellCount));
    for (let i = 0; i < count; i++) cellItems[cellCursor[cellIndex(car.x[i], car.z[i])]++] = i;
  }

  // preallocated per-model instance buffers
  const carInst: Record<string, Float32Array> = {};
  const carInstCount: Record<string, number> = {};
  for (const name of CAR_NAMES) carInst[name] = new Float32Array(MAX_CARS * 16);

  const ui = createUi(count, workerCount);

  // --- orbit camera ---
  let yaw = 0.6;
  let pitch = 0.7;
  let distance = city.extent * 0.85;
  let dragging = false;
  let lastX = 0;
  let lastY = 0;
  canvas.addEventListener('pointerdown', (e) => {
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointerup', () => (dragging = false));
  canvas.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    yaw -= (e.clientX - lastX) * 0.006;
    pitch = Math.max(0.12, Math.min(1.45, pitch + (e.clientY - lastY) * 0.006));
    lastX = e.clientX;
    lastY = e.clientY;
  });
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      distance = Math.max(F * 3, Math.min(city.extent * 1.6, distance * (1 + e.deltaY * 0.001)));
    },
    { passive: false }
  );

  const proj = mat4.create();
  const view = mat4.create();
  const viewProj = mat4.create();
  let last = performance.now();
  let emaFrame = 16.7;
  let emaGrid = 1;
  let emaSim = 1;
  let lastUi = 0;

  async function frame(now: number): Promise<void> {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    params[0] = dt;
    if (!dragging) yaw += dt * 0.05;

    // sim — parallel, on workers (reads last frame's grid)
    const tSim = performance.now();
    await step();
    const simMs = performance.now() - tSim;

    // grid — serial, on main (for next frame's collision)
    const tGrid = performance.now();
    rebuildGrid();
    const gridMs = performance.now() - tGrid;

    // render sync
    for (const name of CAR_NAMES) carInstCount[name] = 0;
    for (let i = 0; i < count; i++) {
      mat4.modelYRS(tmp, car.x[i], roadTop, car.z[i], car.rotY[i], scale[i]);
      const name = CAR_NAMES[modelIndex[i]];
      carInst[name].set(tmp, carInstCount[name] * 16);
      carInstCount[name]++;
    }
    for (const name of CAR_NAMES) carModels[name].setInstances(carInst[name], carInstCount[name]);

    // camera + draw
    const size = renderer.resize();
    mat4.perspective(proj, (50 * Math.PI) / 180, size.width / size.height, 0.5, city.extent * 4);
    const eye: [number, number, number] = [
      Math.cos(pitch) * Math.sin(yaw) * distance,
      Math.sin(pitch) * distance,
      Math.cos(pitch) * Math.cos(yaw) * distance
    ];
    mat4.lookAt(view, eye, [0, 0, 0], [0, 1, 0]);
    mat4.multiply(viewProj as Mat4, proj, view);
    renderer.setCamera(viewProj, [0.45, 1, 0.6], 0.55);
    renderer.render(CLEAR_COLOR);

    const frameMs = performance.now() - tSim;
    emaFrame += (frameMs - emaFrame) * 0.1;
    emaGrid += (gridMs - emaGrid) * 0.1;
    emaSim += (simMs - emaSim) * 0.1;
    if (now - lastUi > 200) {
      lastUi = now;
      ui.set(1000 / Math.max(emaFrame, 0.001), emaGrid, emaSim);
    }
    requestAnimationFrame((n) => void frame(n));
  }
  requestAnimationFrame((n) => void frame(n));
}

function createUi(cars: number, workers: number): { set(fps: number, gridMs: number, simMs: number): void } {
  const style = document.createElement('style');
  style.textContent = `
    .city-panel { position: fixed; top: 16px; left: 16px; z-index: 10;
      background: rgba(16,18,24,0.82); border: 1px solid rgba(255,255,255,0.08);
      border-radius: 12px; padding: 14px 18px; min-inline-size: 220px; color: #e8e6f0;
      font: 14px/1.5 ui-monospace, Menlo, monospace; box-shadow: 0 12px 32px -10px rgba(0,0,0,0.6);
      user-select: none; backdrop-filter: blur(8px); }
    .city-panel h1 { margin: 0 0 10px; font-size: 14px; letter-spacing: 0.04em; color: #c084fc; }
    .city-grid { display: grid; grid-template-columns: max-content 1fr; column-gap: 20px; row-gap: 5px; font-variant-numeric: tabular-nums; }
    .city-grid .k { color: #8a8794; text-transform: uppercase; font-size: 11px; letter-spacing: 0.12em; align-self: center; }
    .city-grid .v { text-align: end; font-weight: 500; }
    .city-grid .big { font-size: 22px; font-weight: 700; }
    .city-grid .sim { color: #34d399; }
    .city-grid .ser { color: #fbbf24; }
  `;
  document.head.appendChild(style);
  const el = document.createElement('aside');
  el.className = 'city-panel';
  const nf = new Intl.NumberFormat('en-US');
  el.innerHTML = `
    <h1>City · parallel traffic</h1>
    <div class="city-grid">
      <span class="k">fps</span><span class="v big" data-fps>—</span>
      <span class="k sim">sim · parallel</span><span class="v sim" data-sim>—</span>
      <span class="k ser">grid · serial</span><span class="v ser" data-grid>—</span>
      <span class="k">cars</span><span class="v">${nf.format(cars)}</span>
      <span class="k">workers</span><span class="v">${workers}</span>
    </div>`;
  document.body.appendChild(el);
  const fps = el.querySelector('[data-fps]') as HTMLElement;
  const sim = el.querySelector('[data-sim]') as HTMLElement;
  const grid = el.querySelector('[data-grid]') as HTMLElement;
  return {
    set(f, gridMs, simMs) {
      fps.textContent = f.toFixed(0);
      sim.textContent = `${simMs.toFixed(2)} ms`;
      grid.textContent = `${gridMs.toFixed(2)} ms`;
    }
  };
}

main().catch((error) => {
  const pre = document.createElement('pre');
  pre.style.cssText = 'color:#f88;padding:2rem;font:14px ui-monospace,monospace';
  pre.textContent = `City boot failed:\n\n${error instanceof Error ? error.message : String(error)}`;
  document.body.appendChild(pre);
});
