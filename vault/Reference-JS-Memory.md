# Reference — JS memory & layout (for the DOD argument)

Two posts by Royal Bhati. They validate + sharpen the bench findings ([[Decisions]],
[[Considerations]]). Use the vocabulary on stage; they make the argument bulletproof.

## js-array-vs-typedarray (the directly relevant one)
https://www.royalbhati.com/posts/js-array-vs-typedarray
- AoS vs SoA, 1M 3D points: **~42ms vs ~10ms (4×)**. Same order as our 13/4 at 262k.
- **Killer nuance:** a well-optimised *regular* packed-double Array ≈ a TypedArray for sequential
  read ("negligible, within margin of error"). *"The TypedArray advantage is about **guaranteeing**
  that performance, not achieving it."* → the win is NOT "TypedArrays are magic".
- Real factors behind the speedup:
  1. **Property-access overhead** — `point.x` = hidden-class lookup; `arr[i]` = direct index
     (and the JIT hoists the `.x` lookup out of the loop in SoA).
  2. **Allocation + cache locality + GC** — 1M objects = 1M heap allocations → fragmentation,
     poor locality, GC pressure. SoA = a few contiguous allocations.
- V8 **element kinds**: numeric-dense arrays → `PACKED_DOUBLE_ELEMENTS` (unboxed, contiguous,
  C-like). Pointer-chasing only with mixed types / holey/sparse arrays.
- Honesty: it got the exact "rigged benchmark" Reddit critique (push() vs prealloc) and
  addressed it. We prealloc both sides already → we're clean on that.

## why-js-is-fast (background, more tangential)
https://www.royalbhati.com/posts/why-js-is-fast
- JIT: interpret → spot hot paths → compile to optimised machine code; **deopt** when type
  assumptions break. Hidden classes + inline caches make property access fast *when monomorphic*.
- Relevance to us: our AoS villain keeps objects **monomorphic** (one literal shape) — that's the
  FAIR comparison (fast property access). A polymorphic/megamorphic villain would be slower still,
  but that's a *different* axis (don't conflate; possible separate aside).

## How this maps to our bench (we already rediscovered most of it empirically)
- Our "thin + contiguous + fully-read → TIE" == their "packed Array ≈ TypedArray". Same lesson.
- Our "scatter the heap → CPU splits" == their "objects aren't contiguous → poor cache locality".
- Our memory gap == object header + boxed doubles + pointer array vs flat f32 columns.

## What to incorporate
- **Narrative (definitely):** frame the win as **layout + access + allocation/GC**, not
  "TypedArrays". Use "element kinds", "PACKED_DOUBLE", "monomorphic", "guarantee not magic".
  Pre-empt the rigged-benchmark critique by naming it.
- **Code (optional, high value):** add a third control — **SoA with plain JS Arrays** (packed
  doubles). Shows ≈ TypedArray CPU (→ it's layout, not TypedArrays) at ~2× memory (→ TypedArrays
  give you the *guarantee* + width choice). Turns the "unfair TypedArray" objection into a beat.
- **Don't:** polymorphism villain, SIMD, JIT deep-dive — scope creep, separate talk.
