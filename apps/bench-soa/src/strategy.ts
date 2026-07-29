/**
 * The HERO: Structure-of-Arrays. Each node field is its own contiguous typed
 * array. A node has NODE_FIELDS columns, but the per-frame pack reads only the
 * ~10 it needs (position, orbit, size, colour) — it never touches the other
 * columns, so the dead-weight fields cost it nothing at pack time. Sequential
 * reads, full cache-line utilisation, no boxing.
 */
import {
  ANIM,
  INSTANCE_FLOATS,
  NODE_FIELDS,
  type PackStrategy,
  type SeededScene
} from '@gpu-figma/bench';

export function soaStrategy(): PackStrategy {
  let count = 0;
  // One column per field. Allocated for parity with the AoS node; only the
  // first ten are read in packFrame.
  let columns: Float32Array[] = [];

  return {
    name: 'soa',
    title: 'SoA · typed arrays',
    accent: '#34d399',
    build(scene: SeededScene) {
      count = scene.count;
      columns = Array.from({ length: NODE_FIELDS }, () => new Float32Array(count));
      const base = scene.base;
      for (let i = 0; i < count; i++) {
        const nodeBase = i * NODE_FIELDS;
        for (let field = 0; field < NODE_FIELDS; field++) {
          columns[field][i] = base[nodeBase + field];
        }
      }
    },
    packFrame(packed: Float32Array, time: number) {
      // Hoist the trig: one sin/cos for the whole frame.
      const cos = Math.cos(time * ANIM.speed);
      const sin = Math.sin(time * ANIM.speed);
      // The ten columns the pack reads (see field layout in seed.ts).
      const x = columns[0];
      const y = columns[1];
      const orbitX = columns[2];
      const orbitY = columns[3];
      const halfWidth = columns[4];
      const halfHeight = columns[5];
      const r = columns[6];
      const g = columns[7];
      const b = columns[8];
      const a = columns[9];
      for (let i = 0; i < count; i++) {
        const outBase = i * INSTANCE_FLOATS;
        packed[outBase + 0] = x[i] + orbitX[i] * cos - orbitY[i] * sin;
        packed[outBase + 1] = y[i] + orbitX[i] * sin + orbitY[i] * cos;
        packed[outBase + 2] = halfWidth[i];
        packed[outBase + 3] = halfHeight[i];
        packed[outBase + 4] = r[i];
        packed[outBase + 5] = g[i];
        packed[outBase + 6] = b[i];
        packed[outBase + 7] = a[i];
      }
    },
    bytesEstimate() {
      // NODE_FIELDS contiguous Float32 columns.
      return count * NODE_FIELDS * 4;
    }
  };
}
