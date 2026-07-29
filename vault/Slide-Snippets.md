# Slide snippets — SoA vs AoS (raw material for slides)

Code for the §2 slides (see [[Talk-Arc]]). Faithful to the real bench (`apps/bench-*`,
`packages/bench`) but trimmed for legibility — real nodes carry 24 fields; here a few + a
`// …` to convey "fat node" without clutter. Variable names match the actual code (`x, y, ox,
oy`, rotate = `x + ox*c - oy*s`). Each block is captioned with the beat it backs and the line.

---

## Slide A — the data shape (side by side)
> Beat: §2 setup. "Same data. Two ways to lay it out."

```ts
// ── AoS · array of structs ──            // ── SoA · struct of arrays ──
interface Node {                           const x          = new Float32Array(N)
  x; y                  // position        const y          = new Float32Array(N)
  orbitX; orbitY        // orbit offset    const orbitX     = new Float32Array(N)
  halfWidth; halfHeight // size            const orbitY     = new Float32Array(N)
  r; g; b; a            // colour          const halfWidth  = new Float32Array(N)
  // …14 more node props                   const halfHeight = new Float32Array(N)
  //   (rotation, stroke, effects…)        // …r, g, b, a + 14 more — one each
}                                          //   (24 contiguous columns)
const nodes: Node[] = new Array(N)         // N objects, scattered in the heap
```

Caption: *"One object per node — versus one array per field. Same numbers, different memory."*

---

## Slide B — the loop that runs every frame
> Beat: §2 core. "Same math. Look where the data comes from."

```ts
// ── AoS · chase a pointer per node ──          // ── SoA · stream contiguous columns ──
for (let i = 0; i < N; i++) {                    for (let i = 0; i < N; i++) {
  const n = nodes[i]   // ← deref                  out[o]   = x[i] + orbitX[i]*c - orbitY[i]*s
  out[o]   = n.x + n.orbitX*c - n.orbitY*s         out[o+1] = y[i] + orbitX[i]*s + orbitY[i]*c
  out[o+1] = n.y + n.orbitX*s + n.orbitY*c         // …reads only the columns it needs
}                                                }
// reading n.x drags the WHOLE 24-field           // x[], y[], orbitX[], orbitY[]: tight streams
// object through cache, scattered                // the CPU prefetches perfectly
```

Caption: *"Identical arithmetic. The only difference is the address the data lives at."*
(`c = Math.cos(t)`, `s = Math.sin(t)` — hoisted once per frame, not per element.)

---

## Slide C — why AoS actually dies (the realism beat)
> Beat: §2 Act 3. "This is what your heap looks like after a session of editing."

```ts
// Nodes aren't created in traversal order. Build them shuffled →
// they scatter across the heap → nodes[i] for sequential i = a cache miss each.
const order = shuffle([0, 1, 2, …, N-1])
for (const i of order) nodes[i] = makeNode(i)   // allocation order ≠ index order
```

Caption: *"Contiguous AoS was the unrealistic best case. Real object graphs are scattered."*

---

## Slide D — the coda: layout vs types
> Beat: §2 Coda. "It's not the TypedArray. It's the layout."

```ts
const x = []                    // plain Array → PACKED_DOUBLE (f64)
                                //   fast (contiguous), but 8 bytes/elem
const x = new Float32Array(N)   // TypedArray (f32)
                                //   same speed, 4 bytes/elem, guaranteed layout
```

Caption: *"Layout buys the speed. Types buy the memory + the guarantee. Don't conflate them."*

---

## Slide E — the scoreboard (262k nodes, measured)
> Beat: §2 payoff. The numbers on screen.

```
                       CPU / frame     memory
  AoS  (objects)          13 ms         155 MB        ← scattered, boxed, fat
  SoA  (plain Array)      3.4 ms        125 MB        ← layout fixes CPU
  SoA  (Float32Array)     4.0 ms         70 MB        ← types fix memory
```

Caption: *"~4× CPU from layout. ~2× memory from types. Same scene, same GPU draw."*

---

## Notes for slide-building later
- Keep AoS left / SoA right consistently; colour AoS red, SoA green (matches the live apps).
- Highlight the single differing token per loop (`n.x` vs `x[i]`) — that's the whole talk.
- Don't show all 24 fields; the `// …` carries "fat node" and keeps the slide readable from the back.
- These are illustrative; the running truth is the live `apps/bench-*` windows next to the slide.
