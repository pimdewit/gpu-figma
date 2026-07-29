# Talk Vault — Index

Design Engineering meet-up talk. ~1 month to prepare (target date TBD).
Host explicitly requested **more technical** content (most prior talks were design-leaning).
YouTube recording likely — **not** optimizing for virality, just a side effect.

## The concept (locked)
**Spine = the room's question: "Why doesn't my stuff feel like Figma?"**
Answer, earned at the midpoint: **feel is an architecture problem** — where data lives + which
thread does the work. Demos (1M canvas, bench villain, city) are the evidence, not the topic.

See [[Concept]] (thesis) and [[Talk-Arc]] (v4, question-first).

## Map
- [[Concept]] — the narrative spine and thesis
- [[Demo-Ideas]] — what to build, candidates + the pick
- [[Decisions]] — settled choices (append-only log)
- [[Open-Questions]] — unresolved, needs an answer
- [[Considerations]] — risks, constraints, things to keep in mind
- [[Talk-Arc]] — section-by-section structure (fills in as we go)
- [[Build-Plan]] — the demo build, scoped to a month
- [[Reference-JS-Memory]] — V8 layout/element-kinds findings backing the DOD argument
- [[Reference-Hardware-Path]] — "one layout, three wins" (CPU → upload → GPU); candidate beat-3 line + write-up depth
- [[Slide-Snippets]] — slide-ready SoA/AoS code snippets (data shape + loops) for §2
- `slides/preview.html` — first-pass deck (19 slides) built from the FEEL arc; open in a browser
- [[City-Plan]] — 3D city + AI traffic centerpiece (Kenney assets); increment plan + state

## Status
- [x] **ANGLE LOCKED: "Feel is an architecture problem"** (feel/craft entry; demos = evidence) → [[Concept]]
- [x] Designer = visual collaborator, credited, not presenting
- [x] Topic direction: DOD + WebGPU (fused), techy angle
- [x] Show own demos: yes, built fresh for the talk
- [x] Talk length: ~20-25 min
- [x] Goal: inspire + one idea
- [x] Primitives: start rects-only
- [x] Demo concept: **Tiny Figma + DOD** spine, bitECS engine, SAB/networking/interop as asides
- [x] Stack: raw WebGPU + WGSL + bitecs + Vite (set by existing prototype)
- [x] Engine baseline: **already built** — 1M shapes running → see [[Prototype-State]]
- [x] Villain locked: **AoS only** (same draw/N, layout is the only variable)
- [x] Rebuild figma-ecs → self-contained `apps/canvas` + `@gpu-figma/core` (builds + serves; 1M render unverified on this machine)
- [x] Rename project dir `talk` → `gpu-figma` (done, context preserved)
- [x] **1M render verified on Pim's GPU** (canvas works)
- [x] Villain built as **separate twin apps** (bench-soa / bench-aos) sharing render-webgpu + bench harness — builds, lints, serves. See [[Decisions]].
- [x] **Bench DONE & VALIDATED** (trio, 262k): AoS 13ms/155MB · Array-SoA 3.37ms/125MB · TypedArray-SoA 3.97ms/70MB. Layout=CPU(~4×), width=memory(~2×). See [[Decisions]], [[Reference-JS-Memory]].
- [ ] Decide stage N (262k safe default vs ~500k for the "AoS visibly stutters" moment)
- [x] **[[Talk-Arc]] reframed (v3) around FEEL** — felt-first; bench=watch-feel-die, 1M=ceiling, horde/Amdahl=climax
- [x] **[[Talk-Arc]] v4 — QUESTION-FIRST** (2026-07-02): spine = "Why doesn't my stuff feel like Figma?"; thesis = midpoint reveal; 1M canvas = cold open; **city = climax** (horde → backup); Monday-morning beat mandatory; guardrails: never say "optimisation", DOD unnamed until felt
- [ ] City worker build verified on Pim's machine (stage-readiness gate for the climax beat)
- [ ] How much SAB/worker aside to show (live sim vs slide) → [[Open-Questions]]
- [ ] Venue machine / WebGPU availability confirmed
- [ ] Talk date confirmed
