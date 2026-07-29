/**
 * The VILLAIN: Array-of-Structs. One plain object per node — the obvious way
 * to model a scene. The node is FAT (a real Figma node has dozens of props),
 * but the pack loop only needs position + size + colour. Doesn't matter: every
 * field shares the object's cache lines, so reading two fields streams the
 * whole 24-field struct through cache — 262k separate heap objects, a pointer
 * chase and a fresh cache line each. Same math, same output, same GPU draw as
 * the SoA twin — only the layout differs.
 */
import { ANIM, INSTANCE_FLOATS, NODE_FIELDS, type PackStrategy, type SeededScene } from '@gpu-figma/bench';

interface Node {
  // Animated fields (read every frame).
  x: number;
  y: number;
  orbitX: number;
  orbitY: number;
  halfWidth: number;
  halfHeight: number;
  r: number;
  g: number;
  b: number;
  a: number;
  // The node's other properties — stored, never read in the hot loop.
  rotation: number;
  opacity: number;
  skewX: number;
  skewY: number;
  strokeW: number;
  strokeAlign: number;
  shadowX: number;
  shadowY: number;
  shadowBlur: number;
  blend: number;
  constraintX: number;
  constraintY: number;
  layout: number;
  z: number;
}

export function aosStrategy(): PackStrategy {
  let count = 0;
  let nodes: Node[] = [];

  return {
    name: 'aos',
    title: 'AoS · array of objects',
    accent: '#ff6b6b',
    build(scene: SeededScene) {
      count = scene.count;
      nodes = new Array<Node>(count);
      const base = scene.base;

      // Allocate in SHUFFLED index order. V8 bump-allocates objects in creation
      // order, so building them in a random permutation scatters them across the
      // heap — `nodes[i]` for sequential i then jumps all over memory, a cache
      // miss per node that prefetch can't hide. This is the realistic case: a
      // scene graph is created/edited over a session and traversed in a
      // different order than it was built. The contiguous bump-allocated layout
      // is AoS's unrealistic best case (and still costs 2× the memory).
      const order = new Uint32Array(count);
      for (let i = 0; i < count; i++) order[i] = i;
      let rng = 0x9e3779b1 >>> 0;
      for (let i = count - 1; i > 0; i--) {
        rng = (Math.imul(rng ^ (rng >>> 15), 0x2c1b3c6d) + 0x1) >>> 0;
        const j = rng % (i + 1);
        const tmp = order[i];
        order[i] = order[j];
        order[j] = tmp;
      }

      for (let k = 0; k < count; k++) {
        const i = order[k];
        const nodeBase = i * NODE_FIELDS;
        nodes[i] = {
          x: base[nodeBase + 0],
          y: base[nodeBase + 1],
          orbitX: base[nodeBase + 2],
          orbitY: base[nodeBase + 3],
          halfWidth: base[nodeBase + 4],
          halfHeight: base[nodeBase + 5],
          r: base[nodeBase + 6],
          g: base[nodeBase + 7],
          b: base[nodeBase + 8],
          a: base[nodeBase + 9],
          rotation: base[nodeBase + 10],
          opacity: base[nodeBase + 11],
          skewX: base[nodeBase + 12],
          skewY: base[nodeBase + 13],
          strokeW: base[nodeBase + 14],
          strokeAlign: base[nodeBase + 15],
          shadowX: base[nodeBase + 16],
          shadowY: base[nodeBase + 17],
          shadowBlur: base[nodeBase + 18],
          blend: base[nodeBase + 19],
          constraintX: base[nodeBase + 20],
          constraintY: base[nodeBase + 21],
          layout: base[nodeBase + 22],
          z: base[nodeBase + 23]
        };
      }
    },
    packFrame(packed: Float32Array, time: number) {
      const cos = Math.cos(time * ANIM.speed);
      const sin = Math.sin(time * ANIM.speed);
      for (let i = 0; i < count; i++) {
        const node = nodes[i];
        const outBase = i * INSTANCE_FLOATS;
        packed[outBase + 0] = node.x + node.orbitX * cos - node.orbitY * sin;
        packed[outBase + 1] = node.y + node.orbitX * sin + node.orbitY * cos;
        packed[outBase + 2] = node.halfWidth;
        packed[outBase + 3] = node.halfHeight;
        packed[outBase + 4] = node.r;
        packed[outBase + 5] = node.g;
        packed[outBase + 6] = node.b;
        packed[outBase + 7] = node.a;
      }
    },
    bytesEstimate() {
      // ~NODE_FIELDS boxed doubles + object header + pointer-array slot.
      return count * (NODE_FIELDS * 8 + 24 + 8);
    }
  };
}
