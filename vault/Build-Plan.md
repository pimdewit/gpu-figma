# Build Plan — REVISED (engine already exists)

The renderer is done (see [[Prototype-State]]): 1M shapes, WebGPU instanced, GPU cull, bitECS,
SAB, workers — all running. The month is no longer "build the engine." It's **build the
argument, then rehearse**.

Priority order = narrative value, not technical novelty.

## Priority 1 — The villain + toggle (THE TALK'S ARGUMENT)
Without a contrast, it's a tech demo, not a talk. Build a **fair, honest** naive path and a
toggle to flip live. See [[Open-Questions]] for which villain.
- Implement the naive retained-object approach a real design engineer would actually write
  (lean: DOM nodes or Canvas2D with an object-per-shape retained scene — see questions).
- Wire a toggle + an N slider so the same scene renders both ways.
- Tune N range so the OO path collapses *visibly and truthfully* (find its cliff, e.g. ~3–10k).
- Goal: flip toggle → OO chokes → DOD flies at 1M. The gasp moment.
- ⚠️ Must be fair, not a strawman. Skeptics in the room will check. See [[Considerations]].

## Priority 2 — Frame-budget HUD polish (trivial, high payoff)
- Add "% of 16ms (or 8ms @120Hz) budget used" to the HUD. Big, legible. <1 hr.
- Make all HUD numbers readable from the back row AND on the YouTube recording.

## Priority 3 — The "same bytes, another thread" sim aside
- Add a continuous worker sim loop that mutates Transform2D in the SAB each frame (gentle drift
  / jitter / flock) while main renders. Worker infra already exists — this is a new worker mode.
- The point: "worker writes, main reads, GPU draws — literally the same memory, zero copy."
- Keep it cuttable. If it slips, fall back to a slide + the existing bulk-op demo.

## Priority 4 — Encores (only if comfortably ahead)
- 30-sec Three.js→render-to-texture→PixiJS clip. **Pre-record it.** Don't build live.
- Networking: same ints over the wire. First thing to cut.

## Priority 5 — Slides + narrative glue
- Build the non-demo beats from [[Talk-Arc]]: cold-open framing, the reframe, the takeaway.
- Code shown on slides must be legible + minimal (goal = inspire, not enable).

## Priority 6 — Rehearse & harden (do NOT skip — month allows it now)
- Full run-through on the **actual laptop** + projector resolution, 3+ times.
- **Record the fallback video** of the whole demo working. Mandatory.
- Rehearse failure paths: WebGPU off, laptop swap, SAB header missing → break-glass slides.
- Feature freeze the final week. Polish + rehearsal only.

## Suggested rough cadence (4 weeks)
- Wk1: villain + toggle (P1), frame-budget HUD (P2). Lock the gasp moment.
- Wk2: sim aside (P3), start slides (P5).
- Wk3: encores if ahead (P4), finish slides, record fallback video.
- Wk4: rehearse, harden, legibility, freeze.

## Stack note
Already decided by the prototype: raw WebGPU + WGSL, bitecs, Vite. No stack question left. ✅
