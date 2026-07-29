# gpu-figma

Conference talk (Design Engineering meet-up, ~July 2026) **and** the demo it's built around:
a Figma-style infinite canvas rendering 1M+ shapes via WebGPU, data-oriented (bitECS + SoA +
SharedArrayBuffer + workers).

## Orient yourself first
Read **`vault/00-Index.md`** — it's the source of truth for the talk's concept, decisions, open
questions, and build plan. The vault is an Obsidian vault; notes link via `[[wikilinks]]`.

Key vault notes:
- `vault/Concept.md` — thesis + narrative
- `vault/Decisions.md` — settled choices (append-only log; read this to catch up fast)
- `vault/Open-Questions.md` — what's still unresolved
- `vault/Build-Plan.md` — what to build, prioritised
- `vault/Prototype-State.md` — the existing engine (source: see Rebuild-Plan)
- `vault/Rebuild-Plan.md` — severing promecs → self-contained `gpu-figma`

## Current state (2026-06-21)
- Talk spine: **Tiny Figma + DOD**. Villain = **AoS-only** toggle (the argument). ~20-25 min, inspire.
- Engine already exists (was `promecs/apps/figma-ecs`); being rebuilt standalone here as `gpu-figma`.
- Stack: WebGPU + WGSL, bitecs, Vite. SAB needs COOP/COEP headers (already in vite.config).

## Conventions
- Keep populating the vault with decisions/questions/considerations as work proceeds.
- Update `vault/Decisions.md` (append-only) and `vault/00-Index.md` status when things change.
