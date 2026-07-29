/**
 * Live stats overlay — fps / frame ms / pack ms / JS heap. Built to be read
 * from the back row of a conference: large tabular numbers, a coloured title
 * per strategy, and a real memory figure via the cross-origin-isolated
 * `measureUserAgentSpecificMemory()` API (falls back to the legacy
 * `performance.memory` heap, then to "—").
 */

export interface StatsPanel {
  /** Call once per rendered frame with this frame's CPU pack time (ms). */
  frame(packMs: number): void;
}

interface StatsOptions {
  title: string;
  /** Accent colour for the title — green for SoA, red for AoS. */
  accent: string;
  count: number;
  /** Theoretical bytes the representation holds, for the "est." line. */
  bytesEstimate: number;
}

const PANEL_CSS = `
.bench-stats {
  position: fixed; top: 16px; left: 16px; z-index: 10;
  background: rgba(16, 18, 24, 0.82); border: 1px solid rgba(255,255,255,0.08);
  border-radius: 12px; padding: 14px 18px; min-inline-size: 230px;
  font: 14px/1.5 ui-monospace, 'SF Mono', Menlo, Consolas, monospace;
  color: #e8e6f0; box-shadow: 0 12px 32px -10px rgba(0,0,0,0.6);
  user-select: none; backdrop-filter: blur(8px);
}
.bench-stats h1 {
  margin: 0 0 10px; font-size: 15px; letter-spacing: 0.04em; font-weight: 700;
}
.bench-stats .grid {
  display: grid; grid-template-columns: max-content 1fr; column-gap: 20px; row-gap: 5px;
  font-variant-numeric: tabular-nums;
}
.bench-stats .k {
  color: #8a8794; text-transform: uppercase; font-size: 11px; letter-spacing: 0.12em;
  align-self: center;
}
.bench-stats .v { text-align: end; font-weight: 500; }
.bench-stats .big { font-size: 22px; font-weight: 700; }
.bench-stats .sep { margin-block-start: 6px; padding-block-start: 6px;
  border-block-start: 1px solid rgba(255,255,255,0.08); }
`;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const nf = new Intl.NumberFormat('en-US');

export function createStats(options: StatsOptions): StatsPanel {
  if (!document.getElementById('bench-stats-css')) {
    const style = document.createElement('style');
    style.id = 'bench-stats-css';
    style.textContent = PANEL_CSS;
    document.head.appendChild(style);
  }

  const el = document.createElement('aside');
  el.className = 'bench-stats';
  el.innerHTML = `
    <h1 style="color:${options.accent}">${options.title}</h1>
    <div class="grid">
      <span class="k">fps</span><span class="v big" data-fps>—</span>
      <span class="k">frame</span><span class="v" data-frame>—</span>
      <span class="k">pack</span><span class="v" data-pack>—</span>
      <span class="k sep">shapes</span><span class="v sep" data-count>${nf.format(options.count)}</span>
      <span class="k">heap</span><span class="v" data-heap>—</span>
      <span class="k">est.</span><span class="v" data-est>${formatBytes(options.bytesEstimate)}</span>
    </div>`;
  document.body.appendChild(el);

  const $ = (sel: string) => el.querySelector(sel) as HTMLElement;
  const fpsEl = $('[data-fps]');
  const frameEl = $('[data-frame]');
  const packEl = $('[data-pack]');
  const heapEl = $('[data-heap]');

  // Frame timing — EMA over rAF deltas, refreshed to the DOM ~5×/sec.
  let lastT = performance.now();
  let emaFrame = 16.7;
  let lastUiAt = 0;

  // Memory — sampled at most once a second; the API is async + costly.
  let memInFlight = false;
  let lastMemAt = 0;
  // Feature-detect without leaning on lib.dom typings for the new API.
  const measureMem = (
    performance as unknown as {
      measureUserAgentSpecificMemory?: () => Promise<{ bytes: number }>;
    }
  ).measureUserAgentSpecificMemory;
  const legacyMem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;

  function sampleMemory(now: number): void {
    if (now - lastMemAt < 1000) return;
    lastMemAt = now;
    if (measureMem && crossOriginIsolated) {
      if (memInFlight) return;
      memInFlight = true;
      void measureMem.call(performance).then((result) => {
        heapEl.textContent = formatBytes(result.bytes);
        memInFlight = false;
      });
    } else if (legacyMem) {
      heapEl.textContent = `${formatBytes(legacyMem.usedJSHeapSize)} *`;
    } else {
      heapEl.textContent = 'n/a';
    }
  }

  return {
    frame(packMs: number) {
      const now = performance.now();
      const dt = now - lastT;
      lastT = now;
      emaFrame += (dt - emaFrame) * 0.1;
      if (now - lastUiAt > 200) {
        lastUiAt = now;
        fpsEl.textContent = (1000 / emaFrame).toFixed(0);
        frameEl.textContent = `${emaFrame.toFixed(2)} ms`;
        packEl.textContent = `${packMs.toFixed(2)} ms`;
      }
      sampleMemory(now);
    }
  };
}
