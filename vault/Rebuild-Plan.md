# Rebuild Plan — self-contained `gpu-figma`

Goal: lift `promecs/apps/figma-ecs` out of the monorepo into a standalone project `gpu-figma`,
with zero promecs deps. See [[Prototype-State]] for the source map.

## What promecs actually provides (the whole surface to sever)
- `@promecs/core` = (a) a thin re-export of **bitecs** + (b) `fields.ts`, ~80 lines of
  zero-dependency typed-array factories.
- `@promecs/ticker` = listed as a dep but **never imported** by figma-ecs → drop entirely.

## The 7 import sites (all `from '@promecs/core'`)
- `src/ecs/components.ts` — f32Shared, tag, u8Shared, u32Shared
- `src/ecs/seed.ts` — addComponents, addEntity, f32Shared, u32Shared, u8Shared, type World
- `src/main.ts` — asBuffer, createWorld, f32Shared, i32Shared, query, u32Shared
- `src/filter.ts` — query, type World
- `src/ops.ts` — addComponent, hasComponent, removeComponent, type World
- `src/selection.ts` — u8Shared
- `src/spatial-grid.ts` — u32Shared

Split: **bitecs symbols** (createWorld, query, addComponent, addComponents, hasComponent,
removeComponent, addEntity, asBuffer, type World) → import `from 'bitecs'`.
**Field helpers** (f32Shared, i32Shared, u32Shared, u8Shared, tag) → import from vendored local.

## Steps
1. Create `gpu-figma/` (becomes the renamed talk dir root — see rename procedure below).
2. Copy `apps/figma-ecs/src/**`, `index.html`, `vite.config.ts`, `tsconfig.json` verbatim.
3. Vendor `packages/core/src/fields.ts` → `gpu-figma/src/lib/fields.ts` (it has no imports; copy as-is).
4. Rewrite the 7 import sites: bitecs symbols `from 'bitecs'`, field helpers `from '<rel>/lib/fields'`.
   (Optional: a local barrel `src/lib/ecs.ts` re-exporting both, to keep imports one-line — but a
   relative-path barrel still varies by depth, so direct imports are simplest for 7 files.)
5. New `package.json`: name `gpu-figma`, drop workspace deps, concrete versions —
   deps: `bitecs@^0.4.0`; devDeps: `@webgpu/types@^0.1.70`, `typescript@^6.0.3`, `vite@^7.0.0`,
   `@types/node@^25.9.2`. Scripts: dev/build/preview/check (same as today).
6. `npm install` (or pnpm, standalone). `npm run dev` → verify 1M shapes still render + pan/zoom.
7. `tsc --noEmit` clean.

## Risk: low
No logic changes. Pure dependency severing + import rewrites. Verify by running.

## Then: the AoS villain (separate task, post-rebuild)
Add an alternate scene representation (array-of-structs objects + per-object JS transform/pack)
behind a toggle, same WebGPU draw + same N, so only the data layout differs. See [[Build-Plan]] P1.

---

## Directory rename — keeping this Claude session's context
The session transcripts + user-memory live at
`~/.claude/projects/-Users-pim-code-personal-projects-talk/`. Claude Code keys conversations by
the cwd path, so renaming the project dir alone would orphan this conversation. To carry it:

1. **Flush durable context first** (already done): the [[00-Index|vault]] + a root `CLAUDE.md`
   pointer are path-independent — even if the session link breaks, a fresh Claude reads the vault
   and is back up to speed. This is the real safety net.
2. **Quit Claude Code** (don't rename a live session's cwd).
3. Rename the project:
   `mv /Users/pim/code/personal/projects/talk /Users/pim/code/personal/projects/gpu-figma`
4. Rename the matching history folder so `--continue` finds it (memory subdir rides along):
   `mv ~/.claude/projects/-Users-pim-code-personal-projects-talk \`
   `   ~/.claude/projects/-Users-pim-code-personal-projects-gpu-figma`
5. Relaunch in the new dir and resume this exact conversation:
   `cd /Users/pim/code/personal/projects/gpu-figma && claude --continue`
   (or `claude --resume` to pick from a list).

Reversible: `mv` back if anything looks off. Step 4 is the trick that literally preserves THIS
chat; step 1 is the fallback that preserves the *knowledge* regardless.
