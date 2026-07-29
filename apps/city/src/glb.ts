/**
 * Minimal GLB (binary glTF 2.0) loader for the Kenney kits. Handles exactly the
 * subset these assets use: embedded buffer, non-interleaved f32 POSITION/NORMAL/
 * TEXCOORD_0 accessors, u16/u32 indices, node TRS hierarchy, and the (identity)
 * KHR_texture_transform. It MERGES every primitive of a file — applying each
 * node's world transform — into one indexed mesh, so a 7-part car becomes a
 * single instanced draw. Output goes straight into the renderer's buffer layout.
 *
 * Deliberately dependency-free: we control the output, which is the whole point
 * of "plays well with our data-oriented pipeline".
 */
import type { MeshData } from '@gpu-figma/render-webgpu';

export interface LoadedModel {
  mesh: MeshData;
  /** World-space AABB of the merged mesh. */
  min: [number, number, number];
  max: [number, number, number];
  /** Largest horizontal extent — handy for grid tiling. */
  footprint: number;
}

interface Gltf {
  scenes?: { nodes: number[] }[];
  scene?: number;
  nodes: GltfNode[];
  meshes: { primitives: GltfPrim[] }[];
  accessors: GltfAccessor[];
  bufferViews: { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number }[];
  materials?: { pbrMetallicRoughness?: { baseColorTexture?: { extensions?: Record<string, unknown> } } }[];
}
interface GltfNode {
  mesh?: number;
  children?: number[];
  matrix?: number[];
  translation?: [number, number, number];
  rotation?: [number, number, number, number];
  scale?: [number, number, number];
}
interface GltfPrim {
  attributes: { POSITION: number; NORMAL?: number; TEXCOORD_0?: number };
  indices?: number;
  material?: number;
}
interface GltfAccessor {
  bufferView: number;
  byteOffset?: number;
  componentType: number;
  count: number;
  type: 'SCALAR' | 'VEC2' | 'VEC3' | 'VEC4';
  normalized?: boolean;
}

const NUM_COMPONENTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 } as const;

export async function loadGlb(url: string): Promise<LoadedModel> {
  const buffer = await (await fetch(url)).arrayBuffer();
  const view = new DataView(buffer);
  if (view.getUint32(0, true) !== 0x46546c67) throw new Error(`Not a GLB: ${url}`);

  // chunks: [JSON][BIN]
  let json: Gltf | null = null;
  let bin: ArrayBuffer | null = null;
  let offset = 12;
  while (offset < view.byteLength) {
    const chunkLen = view.getUint32(offset, true);
    const chunkType = view.getUint32(offset + 4, true);
    const start = offset + 8;
    if (chunkType === 0x4e4f534a) {
      json = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, start, chunkLen))) as Gltf;
    } else if (chunkType === 0x004e4942) {
      bin = buffer.slice(start, start + chunkLen);
    }
    offset = start + chunkLen + ((4 - (chunkLen % 4)) % 4);
  }
  if (!json || !bin) throw new Error(`GLB missing JSON or BIN chunk: ${url}`);
  const g = json;
  const binBuf = bin;

  // Raw integer/float view of an accessor (tightly packed — these aren't interleaved).
  function rawAccessor(index: number): Float32Array | Uint8Array | Uint16Array | Uint32Array | Int8Array | Int16Array {
    const acc = g.accessors[index];
    const bv = g.bufferViews[acc.bufferView];
    const n = acc.count * NUM_COMPONENTS[acc.type];
    const off = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
    switch (acc.componentType) {
      case 5126: return new Float32Array(binBuf.slice(off, off + n * 4));
      case 5125: return new Uint32Array(binBuf.slice(off, off + n * 4));
      case 5123: return new Uint16Array(binBuf.slice(off, off + n * 2));
      case 5122: return new Int16Array(binBuf.slice(off, off + n * 2));
      case 5121: return new Uint8Array(binBuf.slice(off, off + n));
      case 5120: return new Int8Array(binBuf.slice(off, off + n));
      default: throw new Error(`Unsupported componentType ${acc.componentType}`);
    }
  }

  // A vertex attribute as f32, normalizing integer types per glTF rules.
  function readAttribute(index: number): Float32Array {
    const acc = g.accessors[index];
    const src = rawAccessor(index);
    if (src instanceof Float32Array) return src;
    let divisor = 1;
    if (acc.normalized) {
      if (src instanceof Uint8Array) divisor = 255;
      else if (src instanceof Uint16Array) divisor = 65535;
      else if (src instanceof Int8Array) divisor = 127;
      else if (src instanceof Int16Array) divisor = 32767;
    }
    const out = new Float32Array(src.length);
    for (let i = 0; i < src.length; i++) out[i] = src[i] / divisor;
    return out;
  }

  // Indices as plain integers (any width).
  function readIndices(index: number): Float32Array | Uint8Array | Uint16Array | Uint32Array | Int8Array | Int16Array {
    return rawAccessor(index);
  }

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  function addPrimitive(prim: GltfPrim, m: Float32Array): void {
    const pos = readAttribute(prim.attributes.POSITION);
    const nrm = prim.attributes.NORMAL !== undefined ? readAttribute(prim.attributes.NORMAL) : null;
    const uv =
      prim.attributes.TEXCOORD_0 !== undefined ? readAttribute(prim.attributes.TEXCOORD_0) : null;
    const vertexCount = pos.length / 3;
    const base = positions.length / 3;

    // KHR_texture_transform offset/scale (defaults to identity for these assets).
    const xform = g.materials?.[prim.material ?? -1]?.pbrMetallicRoughness?.baseColorTexture
      ?.extensions?.['KHR_texture_transform'] as { offset?: [number, number]; scale?: [number, number] } | undefined;
    const uo = xform?.offset?.[0] ?? 0;
    const vo = xform?.offset?.[1] ?? 0;
    const us = xform?.scale?.[0] ?? 1;
    const vs = xform?.scale?.[1] ?? 1;

    for (let i = 0; i < vertexCount; i++) {
      const px = pos[i * 3], py = pos[i * 3 + 1], pz = pos[i * 3 + 2];
      positions.push(
        m[0] * px + m[4] * py + m[8] * pz + m[12],
        m[1] * px + m[5] * py + m[9] * pz + m[13],
        m[2] * px + m[6] * py + m[10] * pz + m[14]
      );
      if (nrm) {
        const nx = nrm[i * 3], ny = nrm[i * 3 + 1], nz = nrm[i * 3 + 2];
        normals.push(
          m[0] * nx + m[4] * ny + m[8] * nz,
          m[1] * nx + m[5] * ny + m[9] * nz,
          m[2] * nx + m[6] * ny + m[10] * nz
        );
      } else {
        normals.push(0, 1, 0);
      }
      if (uv) uvs.push(uo + uv[i * 2] * us, vo + uv[i * 2 + 1] * vs);
      else uvs.push(0, 0);
    }

    if (prim.indices !== undefined) {
      const idx = readIndices(prim.indices);
      for (let i = 0; i < idx.length; i++) indices.push(base + idx[i]);
    } else {
      for (let i = 0; i < vertexCount; i++) indices.push(base + i);
    }
  }

  // Walk the node hierarchy, accumulating world matrices.
  const roots = g.scenes?.[g.scene ?? 0]?.nodes ?? g.nodes.map((_, i) => i);
  const stack: { node: number; parent: Float32Array }[] = roots.map((n) => ({ node: n, parent: identity() }));
  for (let item = stack.pop(); item !== undefined; item = stack.pop()) {
    const { node, parent } = item;
    const n = g.nodes[node];
    const local = nodeMatrix(n);
    const world = multiply(parent, local);
    if (n.mesh !== undefined) {
      for (const prim of g.meshes[n.mesh].primitives) addPrimitive(prim, world);
    }
    if (n.children) for (const child of n.children) stack.push({ node: child, parent: world });
  }

  const pos = new Float32Array(positions);
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) {
    for (let a = 0; a < 3; a++) {
      const v = pos[i + a];
      if (v < min[a]) min[a] = v;
      if (v > max[a]) max[a] = v;
    }
  }
  return {
    mesh: { positions: pos, normals: new Float32Array(normals), uvs: new Float32Array(uvs), indices: new Uint32Array(indices) },
    min,
    max,
    footprint: Math.max(max[0] - min[0], max[2] - min[2])
  };
}

// ---- tiny column-major mat4 helpers for node transforms ----

function identity(): Float32Array {
  const m = new Float32Array(16);
  m[0] = m[5] = m[10] = m[15] = 1;
  return m;
}

function nodeMatrix(n: GltfNode): Float32Array {
  if (n.matrix) return new Float32Array(n.matrix);
  const t = n.translation ?? [0, 0, 0];
  const q = n.rotation ?? [0, 0, 0, 1];
  const s = n.scale ?? [1, 1, 1];
  const [x, y, z, w] = q;
  const x2 = x + x, y2 = y + y, z2 = z + z;
  const xx = x * x2, xy = x * y2, xz = x * z2;
  const yy = y * y2, yz = y * z2, zz = z * z2;
  const wx = w * x2, wy = w * y2, wz = w * z2;
  const m = new Float32Array(16);
  m[0] = (1 - (yy + zz)) * s[0]; m[1] = (xy + wz) * s[0]; m[2] = (xz - wy) * s[0]; m[3] = 0;
  m[4] = (xy - wz) * s[1]; m[5] = (1 - (xx + zz)) * s[1]; m[6] = (yz + wx) * s[1]; m[7] = 0;
  m[8] = (xz + wy) * s[2]; m[9] = (yz - wx) * s[2]; m[10] = (1 - (xx + yy)) * s[2]; m[11] = 0;
  m[12] = t[0]; m[13] = t[1]; m[14] = t[2]; m[15] = 1;
  return m;
}

function multiply(a: Float32Array, b: Float32Array): Float32Array {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    const b0 = b[c * 4], b1 = b[c * 4 + 1], b2 = b[c * 4 + 2], b3 = b[c * 4 + 3];
    out[c * 4 + 0] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
    out[c * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
    out[c * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
    out[c * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
  }
  return out;
}

export async function loadImage(url: string): Promise<ImageBitmap> {
  const blob = await (await fetch(url)).blob();
  return createImageBitmap(blob, { colorSpaceConversion: 'none' });
}
