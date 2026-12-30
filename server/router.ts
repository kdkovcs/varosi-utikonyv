import { aiReady, aiToken } from './ai.js';
import { check, checkOn } from './check.js';
import { city, search } from './city.js';
import { forget, today, UpstreamError } from './http.js';
import { overpass, stopsQuery, toPlace } from './osm.js';
import { food, shops, sights } from './places.js';
import { geocode, rating, streets, transit, transitOn } from './route.js';
import { specialties } from './specialties.js';
import { programs, transport } from './transport.js';

const DATA = 'public, max-age=300, s-maxage=604800, stale-while-revalidate=2592000', SHORT = 'public, max-age=60, s-maxage=600', NONE = 'no-store';
class Bad extends Error {}
const json = (b: unknown, status = 200, cache = NONE) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': cache } });

export async function handle(req: Request): Promise<Response> {
  const u = new URL(req.url), p = u.searchParams, route = p.get('__r') || u.pathname.replace(/^\/api\/?/, '').split('/')[0];
  const num = (k: string, lim: number) => { const n = Number(p.get(k)); if (!p.get(k) || !Number.isFinite(n) || Math.abs(n) > lim) throw new Bad(`Hibás paraméter: ${k}`); return n; };
  const text = (k: string, max = 120) => { const s = (p.get(k) ?? '').trim(); if (s.length < 2 || s.length > max) throw new Bad(`Hibás paraméter: ${k}`); return s; };
  const q = () => { const s = p.get('q') ?? ''; if (!/^Q\d{1,10}$/.test(s)) throw new Bad('Hibás városazonosító.'); return s; };
  // Az AI-változat külön URL (hu=1), így az eredeti forrásszöveg gyorsan megjelenhet, a magyar utána érkezik.
  const ai = p.get('hu') === '1' ? aiToken(req) : '';
  if (ai && !(await aiReady(ai))) return json({ error: 'A magyar szövegkészítés nincs bekapcsolva.' }, 503);
  const data = async (make: (id: string) => Promise<any>) => { const id = q(); if (p.get('refresh') === today()) forget(id); const r = await make(id); return json(r, 200, r?.warnings?.length ? SHORT : DATA); };
  try {
    if (req.method !== 'GET') return json({ error: 'Csak GET kérés engedélyezett.' }, 405);
    switch (route) {
      case 'config': return json({ transit: transitOn(), ai: await aiReady(aiToken(req)), viator: Boolean(process.env.VIATOR_API_KEY), googleRatings: Boolean(process.env.GOOGLE_MAPS_API_KEY) }, 200, SHORT);
      case 'search': return json(await search(text('text', 80)), 200, DATA);
      case 'city': return await data((id) => city(id, ai));
      case 'sights': return await data((id) => sights(id, ai));
      case 'food': return await data((id) => food(id, ai));
      case 'shops': return await data((id) => shops(id, ai));
      case 'specialties': return await data((id) => specialties(id, ai));
      case 'transport': return await data((id) => transport(id, ai));
      case 'programs': { const d = (k: string) => (/^\d{4}-\d{2}-\d{2}$/.test(p.get(k) ?? '') ? p.get(k)! : undefined); return await data((id) => programs(id, ai, d('from'), d('to'))); }
      case 'stops': { const la = num('lat', 90), lo = num('lon', 180), e = await overpass(stopsQuery(la, lo), la, lo, 20000); return json(e.map((x) => toPlace(x, x.tags?.highway ? 'bus' : 'train')).filter(Boolean), 200, DATA); }
      case 'geocode': return json(await geocode(text('text'), num('lat', 90), num('lon', 180)), 200, DATA);
      case 'route': {
        const pts = (p.get('pts') ?? '').split(';').map((s) => { const [lat, lon] = s.split(',').map(Number); return { lat, lon }; });
        if (pts.length < 2 || pts.length > 15 || pts.some((x) => !Number.isFinite(x.lat) || !Number.isFinite(x.lon) || Math.abs(x.lat) > 90 || Math.abs(x.lon) > 180)) throw new Bad('Legalább 2, legfeljebb 15 érvényes pont kell.');
        const mode = p.get('mode') ?? 'walk';
        if (mode === 'transit') { if (pts.length !== 2) throw new Bad('Tömegközlekedésnél egyszerre két pont adható meg.'); const mt = p.get('maxTransfers'); return json(await transit(pts[0], pts[1], { time: /^[\dT:.Z+-]{10,30}$/.test(p.get('time') ?? '') ? p.get('time')! : undefined, arriveBy: p.get('arriveBy') === '1', maxTransfers: mt && /^\d$/.test(mt) ? Number(mt) : undefined }), 200, 'public, max-age=60, s-maxage=120'); }
        if (!['walk', 'bike', 'car'].includes(mode)) throw new Bad('Ismeretlen közlekedési mód.');
        return json(await streets(mode, pts), 200, DATA);
      }
      case 'rating': return json(await rating(text('name'), num('lat', 90), num('lon', 180)));
      case 'check': if (checkOn()) return json(await check(q(), ai, p.get('part') ?? ''));
      default: return json({ error: 'Nincs ilyen végpont.' }, 404);
    }
  } catch (e) {
    if (e instanceof Bad) return json({ error: e.message }, 400);
    if (e instanceof UpstreamError) { console.error(route, e.message); return json({ error: e.status === 501 ? e.message : `A(z) ${e.service} szolgáltatás most nem válaszolt megfelelően.`, service: e.service, status: e.status }, e.status === 404 ? 404 : e.status === 501 ? 501 : 502); }
    console.error(route, e); return json({ error: 'Váratlan hiba történt az adatok összegyűjtésekor.' }, 500);
  }
}
