# Decisions (append-only log)

> Settled choices. Add date + one-line rationale. Don't delete — supersede.

- **2026-06-21** — Topic: **fuse DOD + WebGPU**, not one alone. WebGPU = spectacle, DOD =
  transferable lesson. Accessibility shelved (weak demo fit for this crowd).
- **2026-06-21** — Lean **technical**. Host explicitly requested more techy content for variety.
- **2026-06-21** — **Show own demos**, built fresh for the talk. Credibility + Q&A safety +
  the battle-scar story can't be borrowed.
- **2026-06-21** — Demo direction (provisional, pending lock): **"tiny Figma" infinite canvas**
  with an OO-vs-DOD toggle as the central argument. See [[Demo-Ideas]].
- **2026-06-21** — Virality is **not** a goal. Optimize for the room, not the YouTube algorithm.
- **2026-06-21** — Length: **~20-25 min**. Budget: core toggle + a CPU-DOD segment + one GPU flourish.
- **2026-06-21** — Goal: **inspire + one idea**, weighted away from "able to rebuild." Show the
  contrast and the principle; gloss gnarly code. They steal the DOD *mindset*. → less code on
  slides, more felt contrast.
- **2026-06-21** — Primitives: **start rects-only**, add glyphs/paths only if week-1 buffer
  allows. Glyph atlas is the main scope risk and "inspire" goal doesn't require it.
- **2026-06-21** — **Spine = Tiny Figma + DOD** (not the integer-pipeline framing). Relatable
  daily-tool anchor wins. [[Thesis-Integers]] demoted from headline to engine-room: bitECS's
  integer arrays are the *implementation* of the DOD scene, and SAB/workers/networking become
  "look how far this composes" **asides**, not the spine.
- **2026-06-21** — **bitECS** is the concrete DOD engine: components = integer typed arrays =
  the struct-of-arrays. This is what makes the SAB/GPU asides cheap.
- **2026-06-21** — **Framework interop (Three→texture→Pixi) = 30-sec pre-recorded throwaway**
  near the end. "And also, this is possible." Not a build pillar.
- **2026-06-21** — **SAB/worker + networking = optional asides/encores.** First to cut if time
  or build pressure. Core stays: tiny-Figma canvas + OO-vs-DOD toggle + GPU instancing.
- **2026-06-21** — **Engine already exists**: `figma-ecs` prototype does 1M shapes, WebGPU
  instanced + GPU cull + bitECS + SAB + workers, running. See [[Prototype-State]]. Stack
  question is therefore CLOSED (raw WebGPU + WGSL + bitecs + Vite). Month reallocated from
  "build engine" → "build the argument (villain/toggle) + sim aside + rehearse". [[Build-Plan]].
- **2026-06-21** — **#1 remaining work = the villain (OO/AoS path + toggle).** The prototype is
  pure DOD with no contrast; the toggle IS the argument. Highest narrative priority.
- **2026-06-21** — **Villain = AoS only** (not DOM). Isolates *data layout* as the variable:
  same WebGPU draw, same N, only the data representation changes (array-of-structs objects +
  per-object JS vs struct-of-arrays). Cleaner, more honest argument; the data layout is the
  whole point. DOM-villain idea dropped.
- **2026-06-21** — **Rebuild figma-ecs self-contained** as project **`gpu-figma`**: drop the
  promecs workspace deps. `@promecs/core` = bitecs re-export + ~80-line `fields.ts`; `@promecs/
  ticker` is unused. Plan: `npm i bitecs@^0.4.0`, vendor `fields.ts` locally, rewrite the 7
  `@promecs/core` import sites, copy vite/tsconfig/index.html, new package.json. See [[Rebuild-Plan]].
- **2026-06-21** — **Rename project dir `talk` → `gpu-figma`.** Procedure for keeping this Claude
  session's context across the rename recorded in [[Rebuild-Plan]] (rename the matching
  `~/.claude/projects/` folder too; vault + CLAUDE.md are the path-independent safety net).
  **DONE** — rename happened mid-session, context preserved.
- **2026-06-21** — Monorepo scaffold (pnpm + eslint boundaries + catalog + changesets) cloned
  from promecs tooling. Scope chosen: **`@gpu-figma/*`**. App dir: **`apps/canvas`**.
- **2026-06-21** — **Rebuild DONE & verified.** `apps/canvas` (= old figma-ecs) + `packages/core`
  (`@gpu-figma/core` = `fields.ts` + bitecs re-export). Severed promecs entirely. Verified:
  typecheck clean, Vite prod build (30 modules + worker), dev server serves with COOP/COEP,
  workspace link resolves to local core. NOT yet verified: the actual 1M WebGPU render (needs a
  real GPU/browser — confirm on Pim's machine). See [[Rebuild-Plan]].
- **2026-06-21** — **`core` is minimal**: only `fields.ts` + `bitecs.ts` (what the app used). The
  promecs engine framework (createApp/defineSystem/scheduler/bridge) was unused → omitted. Add
  back if a future app needs it. NOTE: this supersedes the earlier "vendor fields into the app"
  plan — kept the package abstraction since the monorepo wants shared logic in `packages/`.
- **2026-06-21** — `apps/canvas/tsconfig.json` is the original app's verbatim config (DOM libs,
  `allowImportingTsExtensions`, no `noUncheckedIndexedAccess`/`exactOptionalPropertyTypes`) — does
  NOT extend `tsconfig.base.json`, to avoid type churn on ported code. Harmonising is a later cleanup.
- **2026-06-21** — **Villain = SEPARATE apps, not an in-app toggle.** Reason (Pim): two
  representations in one runtime skew benchmarks — *especially memory*. One document's heap can't
  be attributed per-representation (both always allocated; GC timing; `measureUserAgentSpecificMemory`
  is per-document). Clean memory/perf stats require separate processes. The earlier in-app toggle
  (villain.ts + canvas wiring) is REVERTED.
- **2026-06-21** — Benchmark stats are a headline metric. Memory gap is bigger than the CPU gap:
  at 262k, SoA ≈ 9.4 MB flat (9× f32 columns) vs AoS ≈ 25–45 MB (object headers + boxed doubles +
  pointer array), ~3–5×. We're cross-origin isolated (COOP/COEP) → `performance.measureUserAgentSpecificMemory()`
  is available for real on-screen numbers.
- **2026-06-21** — **Architecture for the head-to-head:**
  - `packages/render-webgpu` (`@gpu-figma/render-webgpu`) — NEW minimal shared instanced-rect
    renderer (device + pipeline + WGSL + camera). Purpose-built for bench; does NOT touch the
    hero app's renderer (keep `apps/canvas` working & pristine).
  - `packages/bench` (`@gpu-figma/bench`) — shared harness: deterministic seed values, animation
    loop, stats panel (fps / frame ms / pack ms / JS heap), `PackStrategy` interface, COOP/COEP
    vite plugin. Prevents the two twins from drifting (drift = invalid benchmark).
  - `apps/bench-soa` + `apps/bench-aos` — thin twins; identical except the storage strategy. No
    bitecs (raw SoA columns vs object array — layout is the only variable).
  - `apps/canvas` — unchanged hero (the ECS + scale + features showcase). Reverted to pristine 1M.
  - Stage: run the twins side-by-side; two memory counters (~9 MB steady vs ~40 MB twitching).
  - eslint: add a `bench` boundaries element + allow app→bench, bench→engine-render-webgpu.
- **2026-06-21** — **BUILT & verified (build layer).** `packages/render-webgpu`, `packages/bench`,
  `apps/bench-soa` (:5175), `apps/bench-aos` (:5176). All 6 projects typecheck clean; both bench
  apps Vite-build; `pnpm lint` passes (boundaries architecture satisfied); both dev servers serve
  200 with COOP/COEP (→ `measureUserAgentSpecificMemory` available). Canvas reverted to pristine
  1M hero. NOT yet verified (needs Pim's GPU): the actual render + the live SoA-vs-AoS fps/pack/
  heap numbers. Run both: `pnpm --filter @gpu-figma/bench-soa dev` + `... bench-aos dev`.
  Shared animation params in `@gpu-figma/bench` `ANIM` so the twins can't drift on the math.
- **2026-06-21** — **Villain VALIDATED on Pim's GPU.** At 262k fat (24-field) nodes:
  **SoA 4 ms / 70 MB vs AoS 13 ms / 155 MB** (~3.3× CPU, ~2.2× memory). Same data, same draw
  (GPU 0.72 ms both). The three-act progression that gets here is itself the teaching arc:
  (1) thin+contiguous+fully-read → TIE; (2) fat nodes, skip unused fields → memory splits, CPU
  ties (contiguous AoS still prefetches); (3) **scatter the AoS heap (realistic)** → CPU splits.
  Lesson per act, conclusion earned not asserted. The AoS scatter (shuffled allocation order)
  models a real edited scene graph; contiguous bump-alloc was AoS's unrealistic best case.
  Knobs for stage: raise N (~500k makes AoS cross below 60fps and visibly stutter while SoA
  stays smooth — the "feel it" moment); split static/dynamic GPU buffers for an even bigger CPU
  gap (not needed — 3.3× already reads as real, bigger risks looking rigged).
- **2026-06-21** — **Added `apps/bench-array` (control, :5177)** — SoA from plain JS Arrays
  (PACKED_DOUBLE). Decomposes the win into two factors and pre-empts the "you only won because
  TypedArrays" critique (see [[Reference-JS-Memory]]): AoS→Array-SoA isolates **layout** (same
  doubles, reorganised → fast); Array-SoA→TypedArray-SoA isolates **width/guarantee** (≈ same CPU,
  ~½ memory via f32). Three runtimes now: bench-aos (:5176, red, slow+big), bench-array (:5177,
  amber, fast+big), bench-soa (:5175, green, fast+small). All build/lint/serve clean.
- **2026-06-21** — **Trio VALIDATED on Pim's GPU** (262k, 24-field nodes):
  - AoS (scattered objects): **13 ms / 155 MB**
  - Array-SoA (plain Array, f64): **3.37 ms / 125 MB**
  - TypedArray-SoA (Float32Array): **3.97 ms / 70 MB**
  Reading: AoS→Array = **~4× CPU win from LAYOUT alone** (memory ~flat) — kills "you only won
  because TypedArrays". Array→Typed = **CPU wash (within noise), ~½ memory** — TypedArrays buy
  width + the guarantee, not speed. Matches [[Reference-JS-Memory]] exactly. Note: typed read
  widens f32→f64 each access (why plain-array CPU can edge it); plain-array 125 MB includes
  push() capacity slack → TypedArrays win memory on TWO axes (width + exact sizing).
  **Bench demo is DONE.** Three clean acts, two cleanly-separated factors.
- **2026-06-21** — **Built `apps/parallel` (:5178) — exploratory, NOT in the talk yet.** Shows the
  *other* SoA superpower: parallelism. SoA columns `px/py/vx/vy` live in SharedArrayBuffers;
  a worker pool integrates disjoint slices each step (Atomics barrier on a shared `ctrl` Int32Array
  → correct fixed-dt; main drives via `Atomics.waitAsync` since it can't `Atomics.wait`); the GPU
  renders all particles from the *same* memory — zero copy across threads or to the GPU. Worker-
  count control (1/2/4/8, capped to hwConcurrency-1) → watch **sim-ms fall ~1/K**. The point AoS
  can't match: you'd serialise objects across postMessage. Reuses `@gpu-figma/render-webgpu`.
  Builds/lints/serves clean; runtime (threads+GPU) unverified on this box — Pim to run. Could
  later become the §4 "same bytes, another thread" aside, or stay a standalone exploration.
  Note: workers write while main reads (lock-free, benign tearing — fine for particles).
- **2026-06-21** — **Built `apps/horde` (:5179) — exploratory game-dev demo, increment 1.**
  "Horde survivor": 100k animated sprite enemies swarm a WASD-controlled player. THREE systems
  per enemy per step, parallel over SoA in SABs: chase + **separation via spatial-grid neighbour
  search** (the expensive system that makes it a real DOD/cache workload) + animate; a kill-aura
  respawns enemies on a ring (the "mow them down" feel). Main builds the CSR spatial grid each
  frame (grid window follows player); workers steer via Atomics barrier; GPU renders rotated,
  animation-framed sprites. Added `createSpriteRenderer` to `@gpu-figma/render-webgpu` (textured
  + rotated + atlas-frame; rect renderer untouched). Procedural placeholder sprite sheet
  (`sprite-sheet.ts`) so it runs pre-art — swap: load a PNG via createImageBitmap, pass
  {source,width,height,cols,rows}. Builds/lints/serves clean; runtime unverified (threads+GPU).
  **Increment 2 = projectiles/weapons.** Pim supplying an animated sprite sheet.
- **2026-06-21** — **TALK ANGLE LOCKED: "Feel is an architecture problem."** Entry point =
  **feel/craft** (not CS, not a WebGPU tutorial, not "SoA vs OOP"). Thesis: fluid/responsive/
  alive/huge are consequences of *where data lives + which thread does the work*, not polish.
  SoA bench/WebGPU/parallel = **evidence**, not headline. Audience = design engineers (Vercel /
  DeepMind-creative / Figma) → speak feel, not cache lines. The horde **Amdahl moment** is the
  emotional climax ("8 workers, nothing faster → feel dies on the wrong thread"). See [[Concept]].
- **2026-06-21** — **Designer = visual collaborator, NOT co-presenter.** A 3D-artist/illustrator
  helps build the prototype visuals (make demos compelling for visually-inclined viewers, avoid
  programmer-art); **credited on a slide**, does not present. Pim presents solo.
- **2026-06-21** — **[[Talk-Arc]] needs a reframe pass** to lead from feel/craft (current v2 still
  leads from the DOD argument). Demos stay; framing shifts to "felt first, explained second".
- **2026-07-02** — **[[Talk-Arc]] v4: QUESTION-FIRST spine.** Spine = the room's own question
  ("Why doesn't my stuff feel like Figma?"); "feel is an architecture problem" demoted from
  opening claim to **midpoint reveal**. Trigger: Pim's confidence wobble + friends-chat signal
  (Perri: "I'd clock out the moment you start talking about performance optimisation" — the
  audience allergy, verbatim; Guy: "DOD sails over vibe-coders' heads" — true only if DOD is the
  *subject*; emiel: combination WebGPU-show/DOD-why + "people love seeing work" — the shape we
  already had). **Re-aim, not rebuild** — same demos, same one-idea, inverted direction: lead
  with their question, earn the answer. Guardrails formalised: never say "optimisation"/
  "performance" as framing (sensory verbs only; numbers = evidence after the feeling); DOD never
  named until felt working AND felt breaking.
- **2026-07-02** — **City = the climax demo** (supersedes v3's horde-as-climax). Reasons: it's
  the centerpiece build ([[City-Plan]]), it reads as a *place* not a benchmark (design crowd),
  and its live **sim·parallel vs grid·serial** HUD shows the serial-floor (Amdahl) story on
  screen while workers scale. **Horde → backup/encore** (fallback if city isn't stage-ready or
  dies on venue HW); `apps/parallel` stays cut. 1M canvas = cold open (poses the Figma question
  silently). **Monday-morning beat now mandatory** — the "can I use this?" gap was the biggest
  audience-fit risk; includes the vibe-coder line ("the layer you can't prompt your way out of —
  but now you know what to ask for").
