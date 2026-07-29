# Demo Ideas

## THE PICK — "Tiny Figma" infinite canvas
Infinite pan/zoom canvas, 100k+ shapes (rects, glyphs, maybe strokes), buttery at 120fps.
Control bar: N slider, OO/DOD toggle, live FPS + frame-budget readout.

Hits all criteria:
- **Striking**: a huge living canvas, smooth, is genuinely impressive in person.
- **Has a villain**: the OO/DOD toggle gives a before/after you can *feel*.
- **Design-relevant**: it's literally the tool they use all day.
- **Buildable in a month**: scope is controllable (see [[Build-Plan]]).

Shows both powers:
- DOD → struct-of-arrays scene, cache-coherent, batchable.
- WebGPU → instanced draw, custom shaders, compute for cull/pick.

Possible "wow" escalations (add only if time):
- GPU compute culling — only draw what's in viewport, show the cull count live.
- GPU hit-testing — hover 100k shapes, pick under cursor with zero CPU loop.
- Live animation — wiggle all 100k shapes per frame to prove per-frame headroom.

## Candidates considered & rejected
- **1M boids / particle sim** — max spectacle, pure GPU compute showcase.
  Rejected: not design-relevant. Says "I can do graphics," not "this is *your* problem."
- **Massive scatterplot / dataviz** (1M points, live filter/scrub) — strong, relatable to
  dashboards. Runner-up. Rejected: canvas hits closer to this specific audience's daily tool.
  Keep in pocket as a fallback if canvas proves too hard.
- **Node-based graph editor** (thousands of nodes/edges) — good DOD story (edges as arrays).
  Rejected: narrower appeal, edge-routing is a time sink.
- **Full GPU UI framework** (render real components on GPU) — too big for a month, scope risk.

## New ingredients (2026-06-21) — tiered against the integer thesis
See [[Thesis-Integers]]. Pim's wishlist, ranked by how well each serves ONE narrative:

- 🟢 **bitECS, integer-based** — the spine. Components = typed arrays of ints = perfect SoA.
  This is the *mechanism* that makes everything below cheap. Non-negotiable.
- 🟢 **SharedArrayBuffer, worker ↔ main** — core proof. Same bytes, two threads, zero copy.
  Worker simulates the ECS world, main thread renders it. On-thesis, beautiful.
- 🟢 **GPU instanced render from the ECS buffer** — core proof. Same bytes, now on GPU.
- 🟡 **Networking** — encore only, if time. Same ints over the wire. On-thesis but cuttable.
- 🟠 **Framework interop (Three.js → render-to-texture → PixiJS)** — genuinely insane, BUT
  off-axis: it's about sharing **GPU resources between renderers**, not integer data flowing
  through the system. Dilutes the thesis if made core. Options: (a) cut, (b) 30-sec "and also
  this is possible" throwaway near the end, (c) save for a separate/longer talk. Lean: (b) or (a).

### The killer artifact this unlocks
One screen with a **buffer inspector**: watch the SAME integer buffer get mutated by the worker
(sim), read zero-copy by main, and drawn by the GPU (100k+ entities). A panel that says "these
are literally the same bytes." Proves DOD + SAB + GPU in one gesture. Keep entities rendered as
UI-ish shapes so it still reads "design," not "gamedev."

## Demo design principles
- The contrast must be **felt, not described**. The toggle is non-negotiable.
- Numbers on screen at all times: N, FPS, frame ms, draw calls, culled count.
- One canvas, one control bar. Resist feature creep — depth on one mechanism beats breadth.
- Everything must survive a live failure. Recorded fallback video mandatory. See [[Considerations]].
