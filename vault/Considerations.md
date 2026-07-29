# Considerations (risks & constraints)

## Live demo risk (highest)
- WebGPU can fail on unknown hardware/browser. **Recorded fallback video is mandatory.**
- Rehearse the failure path: laptop dies, projector hates the GPU, browser flag off.
- Prefer **own laptop**, tested resolution, no live network dependency.
- Have a "break glass" slide deck that can carry the talk if the demo is fully dead.

## Don't let WebGPU steal the moral
- The transferable win for this audience is **DOD**, which helps even with zero GPU.
- If they leave thinking "cool, but I'll never write a shader," the talk failed its job.
- Make sure at least one segment shows the **CPU-only DOD win** before the GPU enters.

## Scope creep (a month, solo)
- One canvas, one control bar. Every extra feature is a rehearsal risk.
- Text/glyph rendering is the biggest tar pit — gate it behind week-1 progress.
- GPU compute (cull/pick) is optional flourish, not the core. Core = the toggle + instancing.

## Audience calibration
- Big names present → expect sharp Q&A. Know your numbers and your tradeoffs cold.
- Mixed depth: some are deep eng, some are designers-who-code. Don't lose either.
  Anchor every technical point to a felt UI symptom (jank, freeze, dropped frame).

## Honesty traps to avoid
- Don't strawman the OO path. Make it a *fair* naive implementation, or skeptics pounce.
- Be upfront: real Figma does more than this toy (tiling, LOD, CRDT). You're showing the
  *core idea*, not claiming to reimplement Figma.
- Frame budget numbers must be real and reproducible, not cherry-picked once.

## SharedArrayBuffer gotchas (new — integer thesis)
- SAB requires **cross-origin isolation**: `COOP: same-origin` + `COEP: require-corp` headers.
  Won't work from a naive `file://` or a server without those headers. Test the venue/serving
  setup early. A wrong header = no SAB = core demo dead. Bake headers into the dev server now.
- Workers + SAB + WebGPU together is three moving parts. Each is a failure point on stage.
  The buffer inspector should degrade gracefully (still show single-thread path if SAB unavailable).

## Scope risk just went UP (new ingredients)
- bitECS + worker + SAB + WebGPU + (maybe networking) + (maybe Three/Pixi interop) is a LOT
  for one month + a 22-min slot. The thesis helps cut, but be ruthless: core = the integer
  buffer flowing worker→main→GPU. Networking and framework-interop are encores, first to go.
- Framework interop (Three→texture→Pixi) is a *separate* technical rabbit hole (cross-renderer
  resource sharing is fiddly and version-sensitive). If kept, time-box it hard or pre-record it.

## Benchmark methodology — why the first SoA-vs-AoS cut TIED (2026-06-21)
First bench showed both ~5.2 ms CPU, ~71 MB. A tie = the benchmark wasn't measuring layout.
Two mistakes (both fixed; also a good talk aside — "naive benchmarks lie"):
1. **Trig-bound, not memory-bound.** `Math.sin/cos` per element dominated the loop; cache
   layout was noise underneath. Fix: hoist trig to once/frame, rotate a stored orbit offset
   (cheap mul/add per element) → loop is memory-bound → layout decides the time.
2. **Thin, sequentially-allocated, fully-read objects.** An 8-field object built in a loop is
   ~contiguous, and reading every field walks memory like the SoA columns do. The real SoA win
   is **skipping fields you don't touch**. Fix: **fat nodes** — NODE_FIELDS=24 per node, but the
   pack reads only ~10 (position/orbit/size/colour). SoA reads those columns and skips the rest;
   AoS streams the whole 24-field struct through cache. Models reality: a Figma node has dozens
   of props; animation only moves position.
3. **Memory tie was baseline-dominated.** 71 MB ≈ runtime + WebGPU + shared 8 MB buffers; the
   real representation delta was buried. Surface the deterministic `est.` on screen; the live
   heap delta widens with N and NODE_FIELDS.
Knobs if the gap still underwhelms on real hardware: raise NODE_FIELDS, raise N, or (bigger
hammer) give AoS a nested sub-object per node (second allocation → worse cache + memory, still
honest — effects/constraints really are nested in Figma).

## Production / recording
- Code on screen must be **legible from the back row** — large font, high contrast theme.
- FPS/stat overlay must be big enough to read on the YouTube recording too.
