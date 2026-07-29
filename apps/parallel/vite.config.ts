import { defineConfig, type Plugin } from 'vite';

/** COOP/COEP — required for SharedArrayBuffer (and the cross-origin-isolated context). */
function coopCoepHeaders(): Plugin {
  const apply = (res: { setHeader(k: string, v: string): void }) => {
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
  };
  return {
    name: 'coop-coep',
    configureServer(server) {
      server.middlewares.use((_req, res, next) => {
        apply(res);
        next();
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use((_req, res, next) => {
        apply(res);
        next();
      });
    }
  };
}

export default defineConfig({
  server: { port: 5178 },
  build: { target: 'esnext' },
  worker: { format: 'es' },
  plugins: [coopCoepHeaders()]
});
