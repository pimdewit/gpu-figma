# Thesis — "It's all just integers"

> STATUS (2026-06-21): **demoted from headline to engine-room.** Spine is now Tiny Figma + DOD
> (see [[Decisions]]). This idea survives as: (a) bitECS integer arrays = the DOD implementation,
> and (b) the "look how far this composes" asides in §4 of [[Talk-Arc]]. Kept here intact in
> case a future/longer talk wants to promote it back to headline.

The unifying idea that ties Pim's wishlist into ONE talk instead of three.

## Statement
Data-Oriented Design (via bitECS) stores the entire world as **contiguous integer/typed-array
buffers**. Because the data is just numbers in a row — no objects, no pointers, no per-entity
boxing — it flows through every boundary in the system **with zero translation**:

    [ worker thread ]  --SharedArrayBuffer-->  [ main thread ]  --upload-->  [ GPU ]
          sim                  (same bytes)         render            instanced draw
                                                                          |
                                                                  --over the wire-->  [ network ]

The same buffer is the simulation state, the render source, and the network packet. One format
to rule them all.

## Why this is the talk (not just a demo)
- DOD's usual pitch is *speed*. The fresher, less-told pitch is **interoperability**:
  uniform data is portable data. That's a takeaway nobody else is giving this crowd.
- It granly absorbs Pim's whole wishlist under one banner instead of three disconnected wows.
- bitECS being **integer-based** isn't a footnote — it's the *mechanism* that makes SAB and
  GPU upload trivial. The constraint is the feature.

## The one idea they steal
"Model your state as flat typed arrays, and it stops mattering *where* the code runs — thread,
GPU, or wire all speak the same language: integers in a buffer."

## Proofs (in priority order)
1. 🟢 **Same buffer, two threads** — SharedArrayBuffer, worker sims, main renders, zero copy.
2. 🟢 **Same buffer, on the GPU** — upload once, instanced draw of 100k+ entities.
3. 🟡 **Same buffer, over the wire** — networking encore, if time allows.

## What this replaces / absorbs
- Supersedes the standalone [[Demo-Ideas]] "tiny Figma" framing — but tiny-Figma's *visual*
  survives: render the ECS entities as UI-ish shapes so it still reads as "design," not gamedev.
- The OO-vs-DOD toggle from [[Concept]] still works, now as "object soup vs integer buffer."

## Open: does the integer thesis beat plain tiny-Figma?
Trade-off logged in [[Open-Questions]]. Integer-pipeline = more novel + more "Pim", slightly
less daily-tool-relatable. Lean: integer pipeline, with UI-ish visuals to keep design crowd.
