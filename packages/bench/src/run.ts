/**
 * The shared benchmark loop. Both twins call `runBench` with their own
 * `PackStrategy`; everything else — seed, camera, render, stats — is identical,
 * so the ONLY variable across the two apps is how the strategy stores and reads
 * its data. A static camera frames the whole field; the shapes animate, so the
 * per-frame CPU repack runs every frame and its cost is what the HUD shows.
 */
import { createRenderer, INSTANCE_FLOATS } from '@gpu-figma/render-webgpu';
import { seedScene, type SeededScene } from './seed';
import { createStats } from './stats';

export interface PackStrategy {
  /** Short id, e.g. 'soa' | 'aos'. */
  readonly name: string;
  /** Panel title shown on screen. */
  readonly title: string;
  /** Accent colour for the title — green for the hero, red for the villain. */
  readonly accent: string;
  /** Build the internal representation from the canonical base data. */
  build(scene: SeededScene): void;
  /** Rebuild `packed` (count × INSTANCE_FLOATS) in place for time `t` seconds. */
  packFrame(packed: Float32Array, t: number): void;
  /** Best-effort bytes held by the representation, for the "est." readout. */
  bytesEstimate(): number;
}

export interface BenchOptions {
  count?: number;
}

const DEFAULT_COUNT = 262_144;

export async function runBench(
  strategy: PackStrategy,
  options: BenchOptions = {}
): Promise<void> {
  const count = options.count ?? DEFAULT_COUNT;
  const canvas = document.getElementById('stage') as HTMLCanvasElement | null;
  if (!canvas) throw new Error('Missing #stage canvas.');

  const renderer = await createRenderer(canvas, count);
  const scene = seedScene(count);
  strategy.build(scene);

  const packed = new Float32Array(scene.count * INSTANCE_FLOATS);
  const stats = createStats({
    title: strategy.title,
    accent: strategy.accent,
    count: scene.count,
    bytesEstimate: strategy.bytesEstimate()
  });

  const { minX, minY, maxX, maxY } = scene.world;
  const worldW = maxX - minX;
  const worldH = maxY - minY;
  const camX = (minX + maxX) * 0.5;
  const camY = (minY + maxY) * 0.5;

  const clear: GPUColor = { r: 0.055, g: 0.06, b: 0.075, a: 1 };
  const t0 = performance.now();

  function loop(): void {
    const t = (performance.now() - t0) / 1000;
    const size = renderer.resize();
    const zoom = Math.min(size.width / worldW, size.height / worldH) * 0.96;
    renderer.writeCamera(camX, camY, (2 * zoom) / size.width, -(2 * zoom) / size.height);

    const tPack = performance.now();
    strategy.packFrame(packed, t);
    const packMs = performance.now() - tPack;

    renderer.writeInstances(packed, 0);
    renderer.frame(scene.count, clear);
    stats.frame(packMs);
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
}
