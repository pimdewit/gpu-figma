# Prototype State — figma-ecs (ALREADY BUILT)

Location: `/Users/pim/code/personal/projects/promecs/apps/figma-ecs`
Monorepo: `/Users/pim/code/personal/projects/promecs` (pnpm workspace).
Run: `pnpm dev` (Vite, port 5174). ~4k LOC, TS strict, zero TODOs. **It runs.**

> Bottom line: the *engine* the talk needs is already done — at 1M shapes, 10× the 100k target.
> The month is now about the TEACHING SCAFFOLDING (the villain/toggle), one sim aside, and
> rehearsal — not building the renderer. Make-or-break baseline = already passed.

## Stack
- TypeScript + Vite 7. WebGPU native API, WGSL shaders.
- **bitecs 0.4.0** as the data store. `@promecs/core` (bitecs wrapper), `@promecs/ticker`.
- Vite dev+preview already set **COOP: same-origin / COEP: require-corp** (SAB works). ✅

## What's built (✅ = ready to demo)
- ✅ Infinite canvas, **1,048,576 shapes** seeded deterministically, smooth pan/zoom (0.01×–32×).
- ✅ WebGPU **instanced draw via drawIndirect**; 12 floats/instance (posSize, color, params).
- ✅ **GPU compute culling** — AABB test/instance/frame, atomic visible counter, indirect buffer.
- ✅ **bitECS SoA components**, all **SharedArrayBuffer-backed**: Transform2D(x,y,w,h), Fill(rgba),
  Corner(radius), Cluster(u32), TexturedFill(u8); tags Visible/Selected/Textured/Kind*.
- ✅ **Worker pool** — repack (filter→dense pack + 32×32 CSR spatial grid) on worker 0; bulk ops
  (tint/randomise/round/sharpen/scatter) fanned across pool via Uint32Array.subarray (zero copy).
- ✅ Selection (live SAB flag read in shader), filter chips (tag queries), SDF selection ring.
- ✅ HUD: shapes / matched / visible(GPU-culled) / selected / frame(ms) / zoom.
- ✅ Render-on-demand scheduler (rAF only when dirty), async GPU readback (1-frame latency).

## Key file map
| What | File |
|------|------|
| Entry / seed / loop | `src/main.ts` (~480 LOC) |
| Components (SAB SoA) | `src/ecs/components.ts` |
| Scene seed (256 clusters × 4k) | `src/ecs/seed.ts` |
| GPU pipeline + frame encode | `src/render/rect-pipeline.ts` |
| Vertex/frag shader | `src/render/rect.wgsl.ts` |
| Compute cull shader | `src/render/cull.wgsl.ts` |
| Worker repack + ops | `src/worker/repack.worker.ts` |
| Worker pool | `src/worker-pool.ts` |
| Camera / input | `src/render/camera.ts`, `src/input.ts` |
| HUD | `src/hud.ts` |
| Spatial grid (CSR) | `src/spatial-grid.ts` |
| Vite COOP/COEP | `vite.config.ts` |
| bitecs re-export site | `packages/core/src/bitecs.ts` |

## Gaps vs the talk (the actual remaining work)
- ❌ **OO/AoS villain path + toggle** — NOT present. Build is pure DOD. **This is the #1 gap**:
  the talk's whole argument is the contrast, and there's nothing to flip against. See [[Open-Questions]].
- ❌ **Background sim thread** — worker infra exists, but workers only repack/mutate on command;
  no continuous per-frame simulation loop. Needed for the live "same bytes, another thread"
  aside in §4 of [[Talk-Arc]]. Medium add — infra is there.
- ⚠️ **Frame-budget metric** — HUD shows frame ms but no "% of 16ms budget". Trivial (<5 min).
- ❌ 30-sec Three→Pixi interop throwaway — separate, pre-recorded.
- ❌ Networking encore — not present.

## Implication for the plan
Reallocate the freed month: villain/toggle (priority 1), sim aside, narrative + slides,
legibility/recording polish, and lots of rehearsal. See rewritten [[Build-Plan]].
