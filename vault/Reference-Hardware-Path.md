# Reference — One Layout, Three Wins (the hardware path)

> Captured 2026-07-13 from a working session. Status: **candidate beat / write-up material**,
> not yet in [[Talk-Arc]]. See "Where it fits" below before promoting.

## The idea in one line
**One layout decision (columns) is honoured by the entire machine** — the CPU, the CPU→GPU
transfer, and the GPU itself. It's not a CPU trick; it's the shape hardware everywhere wants.
The AoS villain doesn't lose once — it loses three times, on the same data and the same math.

## Stage-safe version (feel vocabulary, one breath)
"Columns aren't a CPU trick. The whole machine wants that shape — the CPU streams it, the
hand-off to the GPU is one clean move, and the GPU drinks it in parallel. One decision,
honoured everywhere."

## Why it earns its place
- **Bridges the two demos.** The bench ([[Talk-Arc]] beat 2) proves layout on the *CPU*; the
  cold open (1M canvas) is a *GPU* spectacle. Without this line, a sharp audience member can
  think "fine, but the GPU was doing the real work." This is the connective tissue: the same
  decision powers both.
- **Strengthens the thesis.** "Feel is an architecture problem" lands harder when the decision
  *compounds* — beat 4 already says decision one enables decision two (SAB/threads); this adds
  that decision one is also honoured by CPU, transfer, and GPU. Architecture, not a trick —
  now with three receipts.

## Where it fits
- **On stage: one sentence in beat 3**, replacing/absorbing the current "the GPU draws it
  almost for free" line. NOT a new section — beat 3 is 2 min and is the reveal; don't fatten it.
- **Full depth: the link-out write-up** (Monday-morning beat, per Perri: depth lives in
  documents). The material below is for that write-up, not slides.

## The full technical backing (write-up depth — never on stage)

### Win 1 — CPU prep loop
Per-frame ECS/cull/instance-data loop scans contiguous `Float32Array`s. Hardware prefetcher
detects linear stride and streams cache lines ahead; loop runs at ~L1 speed. AoS-by-pointer
(array of JS objects) = pointer chase per element, ~full RAM-latency miss each hop. This is
the bench result ([[Reference-JS-Memory]]): layout ≈ 4× on CPU, width ≈ 2× on memory.

### Win 2 — the upload
Mapped WebGPU staging buffers live in write-combined (WC) memory: writes bypass CPU caches
and flush in 64-byte bursts. WC rules: write sequentially, never read back (reads are uncached,
catastrophically slow). SoA frame data = one linear `set()`/`writeBuffer` memcpy — exactly the
access pattern WC wants. Scattered per-object writes = partial-burst flushes. On UMA (Apple
Silicon), CPU and GPU share RAM and the system-level cache, so the "upload" is nearly free —
but the linear-write discipline still wins on discrete GPUs (PCIe/DMA path).

### Win 3 — the GPU read
GPUs hide latency with parallelism, but memory coalescing is their cache-line rule: adjacent
shader invocations reading adjacent addresses get merged into one memory transaction. SoA
storage buffer → invocation *i* reads `positions[i]` → one contiguous run per wavefront →
coalesced. Fat AoS stride → one transaction per thread → bandwidth explodes. Same SoA argument,
third time it pays.

### GPU cache hierarchy (for the curious, write-up only)
Registers (huge file, split among threads — register pressure trades against occupancy) →
workgroup memory (`var<workgroup>`, user-managed scratchpad) → L1 per SM/CU → shared L2 → VRAM.
CPU *minimises* latency; GPU *hides* it with thousands of resident threads. Different
philosophy, same preference for contiguous data.

## Guardrail check ([[Talk-Arc]] governing rules)
- No new CS on stage: the beat is one sentence of feel vocabulary. Cache tables, WC memory,
  "coalescing" — write-up only.
- Doesn't name DOD, doesn't say "optimisation"/"performance".
- Risk if ignored: beat 3 bloats into the CS lecture [[Concept]] explicitly warns against.
