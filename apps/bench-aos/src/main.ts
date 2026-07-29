import { runBench } from '@gpu-figma/bench';
import { aosStrategy } from './strategy';

runBench(aosStrategy()).catch((error) => {
  const pre = document.createElement('pre');
  pre.style.cssText = 'color:#f88;padding:2rem;font:14px ui-monospace,monospace';
  pre.textContent = `Benchmark boot failed:\n\n${error instanceof Error ? error.message : String(error)}`;
  document.body.appendChild(pre);
});
