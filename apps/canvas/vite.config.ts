import { defineConfig, type Plugin } from 'vite';

/**
 * Cross-origin isolation headers — required for `SharedArrayBuffer`. Without
 * these, `new SharedArrayBuffer(...)` throws and the worker offload pitch
 * silently falls back to copying. Applied to dev + preview servers.
 *
 * Production hosts must serve the same two headers; this plugin only
 * affects local development.
 */
function coopCoepHeaders(): Plugin {
  return {
    name: 'coop-coep',
    configureServer(server) {
      server.middlewares.use((_req, res, next) => {
        res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
        res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
        next();
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use((_req, res, next) => {
        res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
        res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
        next();
      });
    }
  };
}

export default defineConfig({
  server: { port: 5174 },
  build: { target: 'esnext' },
  worker: { format: 'es' },
  plugins: [coopCoepHeaders()]
});
