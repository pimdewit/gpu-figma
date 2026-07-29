# Concept

> ANGLE LOCKED 2026-06-21: **"Feel is an architecture problem."** Led from the **feel/craft**
> entry point, for **design engineers** (Vercel / DeepMind-creative / Figma). Earlier framings
> ("UI jank is a data-layout problem", "model UI as columns") are now *evidence*, not the thesis.
>
> REFRAMED 2026-07-02 ([[Talk-Arc]] v4): the thesis below is unchanged but is no longer the
> *opening claim* — the talk opens with the room's own question (**"Why doesn't my stuff feel
> like Figma?"**) and earns the thesis as the midpoint reveal. City (not horde) is the climax.

## Thesis
The qualities a design engineer chases — **fluid, responsive, alive, huge** — are not polish you
add at the end. They are *consequences of architecture*: **where your data lives** and **which
thread does the work**. Figma feels native because of an architecture almost no web work adopts.
This talk opens that engine room — data-oriented, GPU-driven, parallel — and shows what it
unlocks for *design*.

## Why this angle, for this room
- Design engineers' religion is **feel** (motion, latency, direct manipulation, 120fps). That's
  the seam between design and engineering — literally who is in the room. Speak *that*, not CS.
- "SoA vs OOP" / cache lines is a **means**, covered to death, and CS-flavoured. It stays as
  *evidence* ("watch the feel die"), never as the headline.
- WebGPU is the **spectacle + enabler**, not the subject. They meet it via Three.js (which
  under-uses it); we show the ceiling raised, then get out of the way. No WGSL tutorial — they
  won't write shaders Monday.
- It **expands their design space** (boundary-pushers want new *material*, not optimisation tips)
  and **demystifies a tool they revere** ("how does Figma feel native?" — felt by all, answered
  for none).
- It's **web-native** — the browser as a serious medium, no native escape hatch. (Vercel crowd.)

## The spine (demos as evidence for "feel = architecture")
Each demo is felt first, explained second. Beat order lives in [[Talk-Arc]] (v4, question-first).
- **Tiny Figma at 1M** (`apps/canvas`) — *the cold open.* Poses the Figma question silently;
  pan/zoom buttery at a million layers, in a tab.
- **SoA/AoS bench** (`apps/bench-*`) — *the villain: "watch the feel die."* Not a benchmark
  slide; the three acts (tie → memory → scatter) show feel degrade as the data scatters.
- **The city** (`apps/city`) — *the climax.* Thousands of cars, alive, in a place — then the HUD:
  the parallel part scales with workers, the serial floor doesn't. Feel dies on the wrong thread.
  (Horde = backup/encore if the city isn't stage-ready.)
- **WebGPU** — the through-line that makes the above visible; spectacle, not lecture.

## One-sentence takeaway (what they leave with)
"The feel you're chasing is designed into the architecture — where the data lives and who does
the work — not polished on at the end. Here's the vocabulary to build for it."

## Designer / visual collaborator
A 3D-artist/illustrator helps **build the prototype visuals** — making the demos genuinely
compelling for the visually-inclined (not programmer-art). **Credited on a slide; not presenting.**
Their job: ideate on what makes each demo beautiful/interesting. See [[Decisions]].

## Honest framing note
Don't let WebGPU steal the moral, and don't let the bench turn into a CS lecture. The moral is
about *feel and craft*; the tech is how you earn it. See [[Considerations]].
