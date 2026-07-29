import { defineConfig, type Plugin } from 'vite';

/** COOP/COEP — required for SharedArrayBuffer AND measureUserAgentSpecificMemory. */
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
  server: { port: 5177 },
  build: { target: 'esnext' },
  plugins: [coopCoepHeaders()]
});
