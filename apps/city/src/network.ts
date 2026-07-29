/**
 * Flatten the road network into SharedArrayBuffer-backed typed arrays so the
 * traffic workers can read it with zero copies. The lane paths (per-tile nested
 * arrays of Bézier samples/tangents/ports) become flat columns:
 *
 *   - paths are numbered globally (pathId), grouped by tile in CSR order
 *   - per path: 11 samples (x,z), 11 tangents (x,z), length, from/to port, tile
 *   - tilePathStart[g] .. tilePathStart[g+1] = the pathIds owned by grid cell g
 *
 * Same data the main thread built; just laid out so it's shareable + cache-tight.
 */
import type { City } from './city';

const PORT_INT: Record<string, number> = { N: 0, E: 1, S: 2, W: 3 };
const SAMPLES = 11; // 0..10 inclusive

export interface RoadTables {
  pathCount: number;
  cells: number;
  pathSamples: Float32Array; // pathCount × 22 (11 × x,z)
  pathTangents: Float32Array; // pathCount × 22
  pathLength: Float32Array; // pathCount
  pathFromPort: Uint8Array; // pathCount (0=N,1=E,2=S,3=W)
  pathToPort: Uint8Array; // pathCount
  pathTile: Int32Array; // pathCount → grid cell index
  tilePathStart: Int32Array; // cells + 1 (CSR offsets)
}

const f32 = (n: number) => new Float32Array(new SharedArrayBuffer(n * 4));
const i32 = (n: number) => new Int32Array(new SharedArrayBuffer(n * 4));
const u8 = (n: number) => new Uint8Array(new SharedArrayBuffer(n));

export function buildRoadTables(city: City): RoadTables {
  const cells = city.gridSize * city.gridSize;
  let pathCount = 0;
  for (const t of city.tiles) pathCount += t.paths.length;

  const tables: RoadTables = {
    pathCount,
    cells,
    pathSamples: f32(pathCount * SAMPLES * 2),
    pathTangents: f32(pathCount * SAMPLES * 2),
    pathLength: f32(pathCount),
    pathFromPort: u8(pathCount),
    pathToPort: u8(pathCount),
    pathTile: i32(pathCount),
    tilePathStart: i32(cells + 1)
  };

  let pid = 0;
  for (let g = 0; g < cells; g++) {
    tables.tilePathStart[g] = pid;
    const tile = city.grid[g];
    if (!tile) continue;
    for (const p of tile.paths) {
      const base = pid * SAMPLES * 2;
      for (let s = 0; s < SAMPLES; s++) {
        tables.pathSamples[base + s * 2] = p.samples[s][0];
        tables.pathSamples[base + s * 2 + 1] = p.samples[s][1];
        tables.pathTangents[base + s * 2] = p.tangents[s][0];
        tables.pathTangents[base + s * 2 + 1] = p.tangents[s][1];
      }
      tables.pathLength[pid] = p.length;
      tables.pathFromPort[pid] = PORT_INT[p.fromPort];
      tables.pathToPort[pid] = PORT_INT[p.toPort];
      tables.pathTile[pid] = g;
      pid++;
    }
  }
  tables.tilePathStart[cells] = pid;
  return tables;
}
