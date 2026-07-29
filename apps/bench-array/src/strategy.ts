/**
 * The CONTROL: Structure-of-Arrays built from PLAIN JS Arrays (not TypedArrays).
 *
 * This exists to settle the "you only won because TypedArrays" objection. Each
 * column is a regular `Array` of numbers — V8 stores a numeric-dense array as
 * PACKED_DOUBLE_ELEMENTS: unboxed 64-bit floats sitting contiguously, like a C
 * array. So it has the SAME layout advantage as the TypedArray twin and lands
 * ≈ the same CPU time — proving the win is *layout*, not the typed container.
 *
 * It holds the same doubles as the AoS villain, just reorganised into columns:
 *   - vs AoS  → same data, ~same total bytes, but FAST (contiguous, no pointer
 *               chase) → isolates LAYOUT as the cause of the CPU gap.
 *   - vs TypedArray SoA → ~same CPU, but ~2× the memory (f64 vs f32) → isolates
 *               WIDTH/the guarantee as what TypedArrays actually buy you.
 */
import {
  ANIM,
  INSTANCE_FLOATS,
  NODE_FIELDS,
  type PackStrategy,
  type SeededScene
} from '@gpu-figma/bench';

export function arraySoaStrategy(): PackStrategy {
  let count = 0;
  let columns: number[][] = [];

  return {
    name: 'array-soa',
    title: 'SoA · plain Arrays',
    accent: '#fbbf24',
    build(scene: SeededScene) {
      count = scene.count;
      const base = scene.base;
      columns = [];
      for (let field = 0; field < NODE_FIELDS; field++) {
        // Push doubles in order → PACKED_DOUBLE_ELEMENTS (contiguous, unboxed).
        const column: number[] = [];
        for (let i = 0; i < count; i++) column.push(base[i * NODE_FIELDS + field]);
        columns.push(column);
      }
    },
    packFrame(packed: Float32Array, time: number) {
      const cos = Math.cos(time * ANIM.speed);
      const sin = Math.sin(time * ANIM.speed);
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
      // NODE_FIELDS columns of unboxed f64 (PACKED_DOUBLE) = 8 bytes/elem.
      return count * NODE_FIELDS * 8;
    }
  };
}
