/**
 * The EXPERIMENT: same SoA columns as bench-soa, but packFrame makes one full
 * pass over the data per output field (8 loops of `count`) instead of one
 * fused loop. Tests the intuition that touching several arrays inside one
 * loop "loses" the cache line — it shouldn't: the fused loop streams a handful
 * of sequential columns concurrently, well within what the cache and
 * prefetchers track. The split version re-walks the strided `packed` output
 * eight times and reads the orbit columns twice, so if anything it should be
 * a touch slower. Run both side by side and let the numbers talk.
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
    name: 'soa-pure',
    title: 'SoA · one pass per field',
    accent: '#f59e0b',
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
      // One full pass over `count` per output field — the "pure" version of
      // one-array-at-a-time. Note the orbit columns are read by two passes.
      for (let i = 0; i < count; i++) {
        packed[i * INSTANCE_FLOATS + 0] = x[i] + orbitX[i] * cos - orbitY[i] * sin;
      }
      for (let i = 0; i < count; i++) {
        packed[i * INSTANCE_FLOATS + 1] = y[i] + orbitX[i] * sin + orbitY[i] * cos;
      }
      for (let i = 0; i < count; i++) {
        packed[i * INSTANCE_FLOATS + 2] = halfWidth[i];
      }
      for (let i = 0; i < count; i++) {
        packed[i * INSTANCE_FLOATS + 3] = halfHeight[i];
      }
      for (let i = 0; i < count; i++) {
        packed[i * INSTANCE_FLOATS + 4] = r[i];
      }
      for (let i = 0; i < count; i++) {
        packed[i * INSTANCE_FLOATS + 5] = g[i];
      }
      for (let i = 0; i < count; i++) {
        packed[i * INSTANCE_FLOATS + 6] = b[i];
      }
      for (let i = 0; i < count; i++) {
        packed[i * INSTANCE_FLOATS + 7] = a[i];
      }
    },
    bytesEstimate() {
      // NODE_FIELDS contiguous Float32 columns.
      return count * NODE_FIELDS * 4;
    }
  };
}
