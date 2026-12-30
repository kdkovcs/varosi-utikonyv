/* Offline működés: az app fájljai, a megnyitott városok adatai, a látott képek és térképcsempék. */
const V = 'v1', SHELL = `shell-${V}`, API = 'api', IMG = 'img', TILE = 'tile';
self.addEventListener('install', (e) => { e.waitUntil((async () => {
  const c = await caches.open(SHELL), r = await fetch('/', { cache: 'reload' }), html = await r.clone().text(); await c.put('/', r);
  const files = [...html.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map((m) => m[1]); await Promise.allSettled(files.map((f) => c.add(f)));
  // A később betöltődő modulok is kellenek hálózat nélkül: a build listát ad róluk.
  try { const l = await (await fetch('/assets-list.json', { cache: 'reload' })).json(); await Promise.allSettled(l.map((f) => c.add(f))); } catch {}
  self.skipWaiting(); })()); });
self.addEventListener('activate', (e) => e.waitUntil((async () => { for (const k of await caches.keys()) if (k.startsWith('shell-') && k !== SHELL) await caches.delete(k); await self.clients.claim(); })()));
const trim = async (name, max) => { const c = await caches.open(name), k = await c.keys(); for (const x of k.slice(0, Math.max(0, k.length - max))) await c.delete(x); };
const first = async (req, name, max) => { const c = await caches.open(name), hit = await c.match(req); if (hit) return hit; const r = await fetch(req); if (r.ok || r.type === 'opaque') { await c.put(req, r.clone()); if (Math.random() < 0.05) trim(name, max); } return r; };
const net = async (req, name, key = req) => { const c = await caches.open(name); try { const r = await fetch(req); if (r.ok) c.put(key, r.clone()); return r; } catch (e) { const hit = await c.match(key); if (hit) return hit; throw e; } };
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET') return;
  if (u.origin === location.origin) {
    if (u.pathname.startsWith('/api/')) { if (/\/api\/(config|route|stops)$/.test(u.pathname)) e.respondWith(net(e.request, API)); return; }
    if (e.request.mode === 'navigate') return e.respondWith(net(e.request, SHELL, '/'));
    if (u.pathname.startsWith('/assets/')) return e.respondWith(first(e.request, SHELL, 500)); return e.respondWith(net(e.request, SHELL));
  }
  if (/^(upload|thumb)\.wikimedia\.org$/.test(u.hostname)) return e.respondWith(first(e.request, IMG, 400));
  if (u.hostname === 'tiles.openfreemap.org') return e.respondWith(first(e.request, TILE, 700));
});
