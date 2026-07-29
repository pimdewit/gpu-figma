/**
 * Procedural city layout via a CONNECTION MASK. Each grid cell records which of
 * its four edges carry a road (N/E/S/W bits). The matching modular tile is then
 * chosen and rotated to fit:
 *   1 edge  → dead-end      2 opposite → straight     2 adjacent → curve
 *   3 edges → T-junction    4 edges    → crossroad
 *
 * Roads are drawn as MEANDERING arterials that occasionally jog sideways, so
 * curves, T-junctions and dead-ends emerge organically instead of a rigid grid.
 * The same mask grid yields the lane graph for traffic (Increment 3).
 */

export type TileKind = 'straight' | 'curve' | 'tee' | 'cross' | 'end';

export interface WorldPath {
  samples: [number, number][]; // Precomputed XZ positions
  tangents: [number, number][]; // Precomputed XZ tangents
  fromPort: 'N' | 'E' | 'S' | 'W';
  toPort: 'N' | 'E' | 'S' | 'W';
  length: number;
}

export interface Tile {
  kind: TileKind;
  x: number;
  z: number;
  rotY: number;
  rotSteps: number;
  /** Road direction for straights (null otherwise) — drives car lane offsets. */
  axis: 'x' | 'z' | null;
  paths: WorldPath[];
  gridI: number;
  gridJ: number;
}

export interface City {
  tiles: Tile[];
  extent: number;
  grid: (Tile | null)[];
  gridSize: number;
  footprint: number;
}

// edge bits
const N = 1;
const E = 2;
const S = 4;
const W = 8;

// --- TUNABLE: each tile's connected edges at rotation 0, for the chosen GLB. ---
const BASE = {
  straight: E | W, // ──
  curve: S | W, // ╮  (south + west at rot 0)
  tee: E | S | W, // ┳  (missing north)
  end: E // ╶  (connects east at rot 0)
};
/**
 * A +90° modelYRS rotation maps a road arm East→North, which is CCW in the mask
 * bits, while rotationFor() walks CW — so the visual rotation per CW step is -90°.
 */
const ROT_SIGN = -1;

// --- Local Bezier Lane Paths at Rotation 0 ---
// Footprint is assumed centered at [0,0] with range [-0.5, 0.5].
// Right-hand traffic lane offset is 0.18.
export interface LocalPath {
  p0: [number, number];
  p1: [number, number];
  p2: [number, number];
  fromPort: 'N' | 'E' | 'S' | 'W';
  toPort: 'N' | 'E' | 'S' | 'W';
}

const LOCAL_PATHS: Record<TileKind, LocalPath[]> = {
  straight: [
    { p0: [-0.5, -0.18], p1: [0, -0.18], p2: [0.5, -0.18], fromPort: 'W', toPort: 'E' },
    { p0: [0.5, 0.18], p1: [0, 0.18], p2: [-0.5, 0.18], fromPort: 'E', toPort: 'W' }
  ],
  curve: [
    { p0: [-0.18, 0.5], p1: [-0.18, 0.18], p2: [-0.5, 0.18], fromPort: 'S', toPort: 'W' },
    { p0: [-0.5, -0.18], p1: [0.18, -0.18], p2: [0.18, 0.5], fromPort: 'W', toPort: 'S' }
  ],
  tee: [
    // Straight East-West
    { p0: [-0.5, -0.18], p1: [0, -0.18], p2: [0.5, -0.18], fromPort: 'W', toPort: 'E' },
    { p0: [0.5, 0.18], p1: [0, 0.18], p2: [-0.5, 0.18], fromPort: 'E', toPort: 'W' },
    // Turns to/from South
    { p0: [-0.5, -0.18], p1: [0.18, -0.18], p2: [0.18, 0.5], fromPort: 'W', toPort: 'S' },
    { p0: [-0.18, 0.5], p1: [-0.18, 0.18], p2: [-0.5, 0.18], fromPort: 'S', toPort: 'W' },
    { p0: [0.5, 0.18], p1: [0.18, 0.18], p2: [0.18, 0.5], fromPort: 'E', toPort: 'S' },
    { p0: [-0.18, 0.5], p1: [-0.18, -0.18], p2: [0.5, -0.18], fromPort: 'S', toPort: 'E' }
  ],
  cross: [
    // Straight paths
    { p0: [-0.5, -0.18], p1: [0, -0.18], p2: [0.5, -0.18], fromPort: 'W', toPort: 'E' },
    { p0: [0.5, 0.18], p1: [0, 0.18], p2: [-0.5, 0.18], fromPort: 'E', toPort: 'W' },
    { p0: [-0.18, 0.5], p1: [-0.18, 0], p2: [-0.18, -0.5], fromPort: 'S', toPort: 'N' },
    { p0: [0.18, -0.5], p1: [0.18, 0], p2: [0.18, 0.5], fromPort: 'N', toPort: 'S' },
    // Left turns (tight)
    { p0: [-0.5, -0.18], p1: [-0.18, -0.18], p2: [-0.18, -0.5], fromPort: 'W', toPort: 'N' },
    { p0: [0.18, -0.5], p1: [0.18, -0.18], p2: [0.5, -0.18], fromPort: 'N', toPort: 'E' },
    { p0: [0.5, 0.18], p1: [0.18, 0.18], p2: [0.18, 0.5], fromPort: 'E', toPort: 'S' },
    { p0: [-0.18, 0.5], p1: [-0.18, 0.18], p2: [-0.5, 0.18], fromPort: 'S', toPort: 'W' },
    // Right turns (wide)
    { p0: [-0.5, -0.18], p1: [0.18, -0.18], p2: [0.18, 0.5], fromPort: 'W', toPort: 'S' },
    { p0: [-0.18, 0.5], p1: [-0.18, -0.18], p2: [0.5, -0.18], fromPort: 'S', toPort: 'E' },
    { p0: [0.5, 0.18], p1: [-0.18, 0.18], p2: [-0.18, -0.5], fromPort: 'E', toPort: 'N' },
    { p0: [0.18, -0.5], p1: [0.18, 0.18], p2: [-0.5, 0.18], fromPort: 'N', toPort: 'W' }
  ],
  end: [
    { p0: [0.5, 0.18], p1: [-0.3, 0], p2: [0.5, -0.18], fromPort: 'E', toPort: 'E' }
  ]
};

// --- Math Helpers for Curves ---

export function getBezierPoint(p0: [number, number], p1: [number, number], p2: [number, number], t: number): [number, number] {
  const oneMinusT = 1 - t;
  const x = oneMinusT * oneMinusT * p0[0] + 2 * oneMinusT * t * p1[0] + t * t * p2[0];
  const z = oneMinusT * oneMinusT * p0[1] + 2 * oneMinusT * t * p1[1] + t * t * p2[1];
  return [x, z];
}

export function getBezierTangent(p0: [number, number], p1: [number, number], p2: [number, number], t: number): [number, number] {
  // B'(t) = 2(1-t)(p1 - p0) + 2t(p2 - p1)
  const x = 2 * (1 - t) * (p1[0] - p0[0]) + 2 * t * (p2[0] - p1[0]);
  const z = 2 * (1 - t) * (p1[1] - p0[1]) + 2 * t * (p2[1] - p1[1]);
  const len = Math.hypot(x, z) || 1;
  return [x / len, z / len];
}

function getPathLength(p0: [number, number], p1: [number, number], p2: [number, number]): number {
  let len = 0;
  let prev = p0;
  for (let i = 1; i <= 10; i++) {
    const curr = getBezierPoint(p0, p1, p2, i / 10);
    len += Math.hypot(curr[0] - prev[0], curr[1] - prev[1]);
    prev = curr;
  }
  return len;
}

function localToWorld(lx: number, lz: number, tx: number, tz: number, rotY: number, F: number): [number, number] {
  const sx = lx * F;
  const sz = lz * F;
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  const wx = c * sx + s * sz + tx;
  const wz = -s * sx + c * sz + tz;
  return [wx, wz];
}

const PORT_ORDER = ['N', 'E', 'S', 'W'] as const;
function rotatePort(port: 'N' | 'E' | 'S' | 'W', rSteps: number): 'N' | 'E' | 'S' | 'W' {
  const idx = PORT_ORDER.indexOf(port);
  return PORT_ORDER[(idx + rSteps) % 4];
}

// --- Tile Resolution and Grid Logic ---

function popcount(m: number): number {
  return (m & 1) + ((m >> 1) & 1) + ((m >> 2) & 1) + ((m >> 3) & 1);
}
function rotateCW(m: number): number {
  return ((m << 1) | (m >> 3)) & 0xf;
}
function rotationFor(base: number, target: number): number {
  let m = base;
  for (let r = 0; r < 4; r++) {
    if (m === target) return r;
    m = rotateCW(m);
  }
  return 0;
}

function resolveTile(mask: number): { kind: TileKind; rotY: number; rotSteps: number } | null {
  const count = popcount(mask);
  if (count === 0) return null;
  if (count === 4) return { kind: 'cross', rotY: 0, rotSteps: 0 };
  let kind: TileKind;
  let base: number;
  if (count === 1) {
    kind = 'end';
    base = BASE.end;
  } else if (count === 3) {
    kind = 'tee';
    base = BASE.tee;
  } else if (mask === (N | S) || mask === (E | W)) {
    kind = 'straight';
    base = BASE.straight;
  } else {
    kind = 'curve';
    base = BASE.curve;
  }
  const r = rotationFor(base, mask);
  return { kind, rotY: r * (Math.PI / 2) * ROT_SIGN, rotSteps: r };
}

export function generateOrganic(gridSize: number, footprint: number, seed = 0x1234abcd): City {
  const size = gridSize;
  const mask = new Uint8Array(size * size);
  const idx = (i: number, j: number) => j * size + i;
  const inB = (i: number, j: number) => i >= 0 && i < size && j >= 0 && j < size;
  let s = seed >>> 0;
  const rnd = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };

  function link(i1: number, j1: number, i2: number, j2: number): void {
    if (!inB(i1, j1) || !inB(i2, j2)) return;
    const di = i2 - i1;
    const dj = j2 - j1;
    if (di === 1) {
      mask[idx(i1, j1)] |= E;
      mask[idx(i2, j2)] |= W;
    } else if (di === -1) {
      mask[idx(i1, j1)] |= W;
      mask[idx(i2, j2)] |= E;
    } else if (dj === 1) {
      mask[idx(i1, j1)] |= S;
      mask[idx(i2, j2)] |= N;
    } else if (dj === -1) {
      mask[idx(i1, j1)] |= N;
      mask[idx(i2, j2)] |= S;
    }
  }

  // A gently meandering arterial along `cross0`: walk across, occasionally
  // jogging ONE cell sideways (a clean pair of curves), with a cooldown so the
  // curves don't bunch. Weaves organically without tangling.
  function arterial(horizontal: boolean, cross0: number): void {
    let cross = cross0;
    let cooldown = 0;
    for (let along = 0; along < size - 1; along++) {
      const i = horizontal ? along : cross;
      const j = horizontal ? cross : along;
      const ni = horizontal ? along + 1 : cross;
      const nj = horizontal ? cross : along + 1;
      link(i, j, ni, nj);
      cooldown--;
      if (cooldown <= 0 && rnd() < 0.25 && along > 2 && along < size - 4) {
        const shift = rnd() < 0.5 ? -1 : 1;
        const next = cross + shift;
        if (next >= 2 && next < size - 2) {
          if (horizontal) link(ni, cross, ni, next);
          else link(cross, nj, next, nj);
          cross = next;
          cooldown = 3; // don't jog again immediately
        }
      }
    }
  }

  // Evenly-but-jittered spacing (4–6 cells) → clean blocks, no clustered roads.
  function placeArterials(horizontal: boolean): void {
    let p = 2 + ((rnd() * 2) | 0);
    while (p < size - 2) {
      arterial(horizontal, p);
      p += 4 + ((rnd() * 3) | 0);
    }
  }
  placeArterials(true);
  placeArterials(false);

  const tiles: Tile[] = [];
  const grid: (Tile | null)[] = new Array(size * size).fill(null);
  const half = (size * footprint) / 2 - footprint / 2;

  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const m = mask[idx(i, j)];
      const resolved = resolveTile(m);
      if (!resolved) continue;

      const tx = i * footprint - half;
      const tz = j * footprint - half;

      // Generate world paths for this tile kind and rotation
      const paths: WorldPath[] = [];
      const locals = LOCAL_PATHS[resolved.kind];
      if (locals) {
        for (const lp of locals) {
          const w0 = localToWorld(lp.p0[0], lp.p0[1], tx, tz, resolved.rotY, footprint);
          const w1 = localToWorld(lp.p1[0], lp.p1[1], tx, tz, resolved.rotY, footprint);
          const w2 = localToWorld(lp.p2[0], lp.p2[1], tx, tz, resolved.rotY, footprint);

          const samples: [number, number][] = [];
          const tangents: [number, number][] = [];
          const SAMPLES = 10;
          for (let s = 0; s <= SAMPLES; s++) {
            const tVal = s / SAMPLES;
            samples.push(getBezierPoint(w0, w1, w2, tVal));
            tangents.push(getBezierTangent(w0, w1, w2, tVal));
          }

          paths.push({
            samples,
            tangents,
            fromPort: rotatePort(lp.fromPort, resolved.rotSteps),
            toPort: rotatePort(lp.toPort, resolved.rotSteps),
            length: getPathLength(w0, w1, w2)
          });
        }
      }

      const tile: Tile = {
        kind: resolved.kind,
        x: tx,
        z: tz,
        rotY: resolved.rotY,
        rotSteps: resolved.rotSteps,
        axis: m === (E | W) ? 'x' : m === (N | S) ? 'z' : null,
        paths,
        gridI: i,
        gridJ: j
      };

      tiles.push(tile);
      grid[idx(i, j)] = tile;
    }
  }

  return { tiles, extent: size * footprint, grid, gridSize: size, footprint };
}
