// @gpu-figma/bench — shared SoA/AoS benchmark harness.
export { runBench } from './run';
export type { PackStrategy, BenchOptions } from './run';
export { seedScene, NODE_FIELDS, READ_FIELDS } from './seed';
export type { SeededScene } from './seed';
export { INSTANCE_FLOATS } from '@gpu-figma/render-webgpu';

/**
 * Animation parameters — shared by both strategies so the twins do identical
 * math. The ONLY thing that may differ between SoA and AoS is data layout.
 *
 * The trig is computed ONCE per frame (see each strategy): the per-element work
 * is a cheap rotate of the stored orbit offset, so the loop is memory-bound and
 * data layout is what actually decides the time.
 */
export const ANIM = { speed: 1.4 } as const;
