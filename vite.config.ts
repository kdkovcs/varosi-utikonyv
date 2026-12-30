import { readdirSync, writeFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/** Fejlesztéskor ugyanaz a szerverkód szolgálja ki az /api útvonalat, mint élesben. */
const api = (): Plugin => ({
  name: 'local-api',
  configureServer(s) {
    s.middlewares.use('/api', async (req, res) => {
      const { handle } = await s.ssrLoadModule('/server/router.ts');
      const r: Response = await handle(new Request(`http://localhost/api${req.url}`, { method: req.method }));
      res.statusCode = r.status; r.headers.forEach((v, k) => res.setHeader(k, v)); res.end(await r.text());
    });
  },
});
/** Lista a service workernek, hogy a lusta modulok is elérhetők legyenek offline. */
const assetList = (): Plugin => ({ name: 'asset-list', apply: 'build', writeBundle(o) { writeFileSync(`${o.dir}/assets-list.json`, JSON.stringify(readdirSync(`${o.dir}/assets`).filter((f) => /\.(js|css)$/.test(f) || /latin(-ext)?-.*woff2$/.test(f)).map((f) => `/assets/${f}`))); } });
export default defineConfig({ plugins: [react(), api(), assetList()], worker: { format: 'es' }, build: { target: 'es2022', chunkSizeWarningLimit: 1100, rollupOptions: { output: { manualChunks: (id) => (id.includes('maplibre-gl') ? 'map' : id.includes('opening_hours') || id.includes('i18next') ? 'hours' : undefined) } } } });
