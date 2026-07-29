# Open Questions

> Unresolved. Each needs an answer before it blocks build or narrative.

## Blocking the demo lock
- [x] **Thesis fork** → **Tiny Figma + DOD** is the spine. Integer-pipeline demoted to
      engine-room (bitECS implementation + composes-everywhere asides). (2026-06-21)
- [x] **Framework interop** → 30-sec pre-recorded throwaway near the end. (2026-06-21)
- [x] **Networking** → optional encore, first to cut. (2026-06-21)
- [ ] **How much SAB/worker aside to show?** Full live worker-sim, or just a slide + the
      "it's the same bytes" point? Depends on week-2/3 buffer. Don't let it threaten the core.
- [ ] **What shape primitives?** Rects only (simplest, still impressive) vs rects + text glyphs
      vs + strokes/paths. Text is where it gets *really* Figma-like but adds a glyph-atlas chunk.
- [ ] **Target N for the climax?** 100k? 500k? 1M? Pick a number we can guarantee on the venue
      machine, then push past it as the encore.
- [x] **GPU compute in scope?** → Already built (GPU cull). See [[Prototype-State]]. (2026-06-21)
- [x] **Which villain (OO path)?** → **AoS only.** Same WebGPU draw + same N, only data layout
      changes (array-of-structs + per-object JS vs SoA). Isolates layout as the variable. (2026-06-21)
- [ ] **Frame-budget metric framing** — 16ms (60Hz) or 8ms (120Hz)? Match the venue display.

## Blocking the narrative
- [x] **Talk length?** → ~20-25 min. (2026-06-21)
- [x] **Inspire vs enable?** → inspire + one idea. (2026-06-21)
- [ ] **Audience baseline?** Do they know what a draw call is? A cache line? Calibrates how much
      we explain vs assume. Still open — ask host or gauge from prior talks.

## Logistics
- [ ] **Talk date?** Anchors the [[Build-Plan]] timeline.
- [ ] **Venue machine + browser?** Will WebGPU be enabled? Own laptop or theirs? GPU model?
      This determines the guaranteed N and whether the live demo is even safe.
- [ ] **Can I plug in my own laptop?** Critical for a WebGPU live demo.
