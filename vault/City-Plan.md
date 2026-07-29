# City demo — plan & state

**Decision (2026-06-22):** build a 3D city with **procedural roads + AI traffic** as a **talk
centerpiece**, **orbit perspective** camera. Most on-thesis demo for "feel is architecture":
thousands of cars with real behaviour, SoA-over-workers, instanced 3D, in a browser. See [[Concept]].

## Assets (Kenney, CC0, staged in `apps/city/public/`)
- 72 road tiles + 16 cars, low-poly GLB, **one shared `colormap.png` atlas** (8.6 KB), no Draco.
- Gotcha 1: `KHR_texture_transform` — identity for these (offset/scale absent) → UVs already
  index the atlas; loader applies it anyway for safety.
- Gotcha 2: cars are **multi-primitive** (ambulance = 7 meshes) → loader merges per file into one
  mesh (applying node TRS) → one instanced draw per car type.

## Architecture
- `packages/render-webgpu/src/mesh.ts` — NEW 3D instanced-mesh renderer + minimal column-major
  `mat4` (perspective ZO for WebGPU z∈[0,1], lookAt, multiply, modelYRS). Per-instance = mat4 in
  a storage buffer (instance_index). Perspective cam + depth24plus + 1 directional light (lambert)
  + shared atlas (nearest sampling to avoid palette bleed). Dependency-free.
- `apps/city/src/glb.ts` — minimal GLB/glTF-2.0 loader for this subset. Dependency-free (own the
  output → straight into renderer buffers = "plays well with DOD").
- `apps/city` (:5180), COOP/COEP set (for the SAB traffic workers in Increment 3+).

## Increments
1. ✅ **3D foundation — VERIFIED on Pim's GPU** (2026-06-22). Loader + renderer + orbit camera +
   lighting render correctly; cars scale-normalized (kit ≠ road scale → fit length to ~0.45 tile)
   and seated on road top. road-straight runs along Z (rotation assumption confirmed).
2. ✅ **Procedural road grid — BUILT** (GPU verify pending). `src/city.ts` `generateGrid(G,block,F)`
   → Manhattan grid (24×24, road every 4 tiles): crossroads at junctions, straights along
   segments, blocks between; one instanced draw per model + scattered static cars. Camera frames
   the whole extent. Next-grow: this module emits the LANE GRAPH for traffic (Increment 3).
3. ✅ **Cars driving + AI — BUILT** (Pim wrote it; reviewed + hardened). Per-tile Bézier lane
   paths with N/E/S/W ports → tile-to-tile lane graph traversal (random turns at junctions,
   U-turn at dead-ends). SoA `TrafficSystem`. Three systems: path progression / collision /
   velocity. Collision now **spatial-hashed** (O(N), was O(N²)); instance buffers preallocated;
   MAX_CARS 800. Curve geometry fixed (road-bend + BASE.curve = S|W).
4. ✅ **Traffic on WORKERS over SAB — BUILT** (GPU/thread verify pending). `network.ts` flattens
   the lane graph into SAB typed arrays (pathSamples/tangents/length/ports/tile + tilePathStart
   CSR). `traffic.worker.ts` runs progression+collision+velocity over a slice; Atomics barrier
   (GEN/ARRIVED, waitAsync on main). Car SoA is SAB; main rebuilds the spatial hash (serial) +
   renders; stats panel splits **sim·parallel** vs **grid·serial** (the Amdahl story, live). MAX_CARS
   4000 (capped to road.pathCount×2). Workers = hwConcurrency−1.
5. **NEXT — Intersection right-of-way** (cross-traffic still phases through at crossings;
   collision filters to same-heading cars). Reservation or per-intersection lights. Then polish.

## Things to eyeball on first GPU run (couldn't verify headless)
- Does the 3D pipeline render at all; orbit drag + wheel-zoom work.
- **road-straight orientation** — assumed the road runs along **Z** (so +X/-X arms rotated 90°).
  If roads look crossways, flip the rotation in `main.ts`.
- **Tile footprint** — tiles should abut seamlessly (spacing = `footprint`); gaps/overlap → unit wrong.
- **Cars**: sit on the road at y=0? (raise/lower if floating/sunk). Scale matches roads (Kenney
  kits share units → should match at scale 1).
- **Back-face culling** is `back`; material is `doubleSided`. If faces are missing/holes, switch
  `cullMode` to `'none'` in `mesh.ts`.
- Atlas colours correct (KHR_texture_transform identity assumption).
