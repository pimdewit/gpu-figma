# Talk Arc — ~20-25 min (v4, QUESTION-FIRST)

Spine: **the room's own question — "Why doesn't my stuff feel like Figma?"**
The thesis ("feel is an architecture problem", see [[Concept]]) is no longer the opening claim —
it's the **midpoint reveal**, the answer to a mystery the room watches happen. v3's felt-first
rule stays; v4 adds: **lead with their question, not our answer.**

Why the reframe (2026-07-02, see [[Decisions]]): friends-chat signal. Perri ("I'd clock out the
moment you start talking about performance optimisation") = the audience's allergy, verbatim.
Guy ("DOD sails over vibe-coders' heads") = true *only if DOD is the subject* — so it never is.
emiel ("combination: WebGPU as the show, DOD as the why, link out for depth") = the shape we
already have. Re-aim, not rebuild.

## Governing rules
- **Their question first.** Every beat answers something the room already carries. The talk is
  never "let me teach you X"; it's "you've felt this — here's why."
- **Felt first, explained second** (kept from v3). Let each demo breathe before a word.
- **Never say "optimisation" or "performance" as framing.** Sensory verbs only: fluid, instant,
  alive, huge, cheap, dead. Numbers appear as *evidence after the feeling*, never as the pitch.
- **DOD is never named as a topic** until it's been felt working AND felt breaking. After the
  villain, it's not a lecture — it's the answer to a whodunit.

Demo assets: `apps/canvas` (1M cold open), `apps/bench-{aos,array,soa}` (the villain),
`apps/city` (the climax). `apps/horde` = backup/encore; `apps/parallel` = cut.

## Beat sheet

### 0. Cold open — the question, posed silently (≈2 min)
- `apps/canvas`, full screen, no title slide, no name. Pan, zoom, a million layers gliding.
  Let it breathe.
- "This is a Figma-style canvas. A million editable layers. It's a browser tab."
- Then the spine, out loud: "Every one of you has shipped something that janked at a *thousandth*
  of this. Tonight's question: **why doesn't your stuff feel like Figma — and what would have to
  change so it could?**"
- (Alternative silent open: the city. Decide at rehearsal — whichever survives the projector
  better opens; the other keeps its own beat regardless.)

### 1. Their pain — polish has a ceiling (≈3 min)
- Name what they already know: the difference between software that feels *alive* and software
  that feels like a webpage. Their craft vocabulary: easing, springs, optimistic UI, invisible
  details. Honour it — this room is good at that layer.
- Their scar: the prototype that janked at 5k nodes, the list that couldn't scroll, the canvas
  that died. They reached for the craft tools. It still stuttered. Then they blamed themselves —
  or accepted "the web is just like that."
- The setup line: "Polish has a ceiling. Tonight is about what's above it. And it's not
  'optimise harder' — I promise never to say that word."

### 2. The villain — watch the feel die (bench, ≈6 min) — THE TRANSFERABLE BIT
- Two windows, identical scenes. "Same shapes. Same code. Same GPU. *Feel* them." One glides,
  one stutters. Sit in it. **Nothing about the easing changed** — the feel died somewhere polish
  can't reach.
- Reveal the only difference: **where the data lives.** Objects scattered across the heap vs
  contiguous columns. Same math, same output, same draw.
- Three acts as a whodunit, one lesson each: contiguous → survives (a tie, be honest); fat
  nodes → memory splits; **scattered (a real edited document) → feel dies.** Coda in one line:
  plain-Array control proves it's *layout*, not TypedArrays.
- Take-home seed, planted early: "This layer exists in your React app too. No GPU required —
  this is the part you can use Monday."

### 3. The reveal — feel is an architecture problem (≈2 min)
- The midpoint. "You just watched feel die twice with zero code changes. So where does feel
  actually live? **Two decisions, both made before any pixel: where the data sits, and which
  thread does the work.** That's architecture. Figma feels like that because of these two
  decisions — not because they polished harder than you."
- Pay off the cold open: "A million layers is what the first decision buys. Once your data is
  already columns, the GPU draws it almost for free — one instanced call." (Brief peek, spectacle
  not lecture, then move on.)
- "Decision two is the one that hurt me. Let me show you." → the city.

### 4. The climax — the city, and the wrong thread (≈6 min)
- `apps/city`: a procedural city, thousands of cars with real behaviour — queuing, turning,
  stopping. 3D, in a tab. Let them enjoy it; it's a *place*, not a benchmark.
- The turn (personal story, true): "The sim is thousands of brains. I threw eight cores at it —
  and one number refused to move." Show the HUD: **sim·parallel falls as workers scale; the
  serial floor doesn't.** The room watches Amdahl happen without ever hearing the name.
- The reveal, in feel terms: aliveness isn't "more power," it's **work in the right place.**
  The main thread's job is to *feel* — input, motion, response. Everything else is a guest.
  Feel dies on the wrong thread, and no easing curve can fix a blocked thread.
- Mechanics in one breath, not a lecture: same columns, shared across workers — no copying,
  because the data was already the kind of memory threads can share. Decision one *enables*
  decision two. That's why it's architecture and not a trick.

### 5. Monday morning (≈3 min)
- Honestly scoped: "You don't need WGSL. You need the two decisions, at your scale:"
  - **Bulk state out of the DOM/component tree** — big data in columns, UI framework as a view.
  - **Typed arrays when data gets big** — half the memory, and it's shareable across threads.
  - **Heavy work off the main thread** — the main thread's only job is feel.
  - **Recognise the ceiling** — when it janks at scale, it's not your skill and not "the web";
    it's an architecture decision someone made for you. Now you can tell which.
- For the room's vibe-coder half, no condescension: "This is the layer you can't prompt your way
  out of — but now you know what to ask for."
- Link-out slide for depth (the SoA/AoS write-up, repo) — detail lives in documents, per Perri.

### 6. Close (≈1-2 min)
- "Figma doesn't feel like that because they polished harder. They decided where the data lives
  and which thread does the work. Those decisions are available to you — in a browser tab."
- Credit slide: the artist/designer who made the demos beautiful. Repo + links. Done.

## Timing
2 + 3 + 6 + 2 + 6 + 3 + 1.5 ≈ 23.5. Trim order if over: shrink beat 1 anecdotes → collapse bench
coda to one line → tighten city mechanics breath. Beats 0, 2's stutter moment, and 4's HUD turn
are untouchable.

## What changed from v3
- Spine inverted: v3 opened with the thesis; v4 opens with the audience's question and earns the
  thesis at the midpoint (beat 3).
- **City replaces horde as the climax** — it's the centerpiece build ([[City-Plan]]), reads as a
  *place* (design crowd), and its sim·parallel/grid·serial HUD shows the serial-floor story live.
  Horde → backup/encore if the city isn't stage-ready or dies on venue HW.
- Monday-morning beat is now mandatory (was folded into the close) — the "can I use this?" gap
  was the biggest audience-fit risk.
- Guardrails formalised: never "optimisation"/"performance" as framing; DOD unnamed until felt.

## Production notes
- **Stage N (bench):** 262k safe default; consider ~500k so the scattered window visibly
  *stutters* while the other glides. Decide at rehearsal. [[Open-Questions]].
- **City stage-readiness:** worker build verified end-to-end; HUD numbers legible from the back
  row AND on the recording; intersection right-of-way is demo polish, not a talk blocker.
- **Rehearse the two turns**: the bench stutter (beat 2) and the "one number refused to move"
  HUD moment (beat 4). These carry the talk.
- Pre-warm every demo (JIT settle) before speaking. Mandatory recorded fallback of every demo
  (WebGPU can die on venue HW). Practise the silences.
