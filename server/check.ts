import type { Place } from '../shared/types.js';
import { city } from './city.js';
import { pool, userAgent } from './http.js';
import { food, shops, sights } from './places.js';
import { specialties } from './specialties.js';
import { programs, transport } from './transport.js';

/** Fejlesztői adatellenőrzés: darabszámok, kitöltöttség, időmérés, linkek. Éles környezetben nem érhető el. */
export const checkOn = () => process.env.VERCEL_ENV !== 'production';
const share = (l: any[], k: string) => l.filter((x) => (Array.isArray(x[k]) ? x[k].length : x[k] != null)).length;
const places = ({ items: l, warnings }: { items: Place[]; warnings: string[] }) => ({ warnings,
  n: l.length, cat: l.reduce<Record<string, number>>((o, p) => ({ ...o, [p.category]: (o[p.category] ?? 0) + 1 }), {}),
  filled: Object.fromEntries(['desc', 'image', 'address', 'hours', 'hoursText', 'fee', 'price', 'website', 'ticketUrl', 'fame'].map((k) => [k, share(l, k)])),
  hu: l.filter((p) => p.desc?.lang === 'hu').length, langs: [...new Set(l.map((p) => p.desc?.lang))],
  top: l.slice(0, 25).map((p) => `${p.name} [${p.category}] ${p.fee ?? '-'} ${p.priceText?.slice(0, 40) ?? ''}`), first: l[0],
});
const ok = async (url: string) => {
  try { const r = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(9000), headers: { 'User-Agent': userAgent() } }); await r.body?.cancel(); return r.status; } catch (e) { return (e as Error).name === 'TimeoutError' ? 'idotullepes' : String((e as any).cause?.code ?? 'hiba'); }
};
export async function check(q: string, ai: string, part: string) {
  const t = Date.now(); let r: any;
  switch (part) {
    case 'city': r = await city(q, ai); break;
    case 'sights': r = places(await sights(q, ai)); break;
    case 'food': r = places(await food(q, ai)); break;
    case 'shops': r = places(await shops(q, ai)); break;
    case 'specialties': { const { items: l, warnings } = await specialties(q, ai); r = { warnings, n: l.length, items: l.slice(0, 60).map((s) => `${s.name} (${s.group}/${s.type}/${s.level}${s.mentioned ? '/említve' : ''}) kép:${s.image ? 1 : 0} hely:${s.placeIds.length} ${s.desc?.lang ?? '-'}`), first: l[0] }; break; }
    case 'transport': { const x = await transport(q, ai); r = { ...x, lines: x.lines.map((l) => ({ ...l, refs: l.refs.slice(0, 12), n: l.refs.length })), stations: x.stations.map((s) => s.name).slice(0, 20), airports: x.airports.map((s) => s.name) }; break; }
    case 'programs': { const { items: a, warnings } = await programs(q, ai); r = { warnings, n: a.length, items: a.slice(0, 40).map((p) => `${p.name} [${p.kind}] ${p.priceText ?? ''} ${p.url ?? ''}`), first: a[0] }; break; }
    case 'links': { const u = (await sights(q, '')).items.map((p) => p.website).filter((x): x is string => Boolean(x)).slice(0, 40), s = await pool(u, 10, ok); const bad = u.map((x, i) => [x, s[i]]).filter((x) => x[1] !== 200); r = { n: u.length, ok: u.length - bad.length, bad }; break; }
    case 'bundle': { const [c, si, fo, sh, sp, tr, pr] = await Promise.all([city(q, ai), sights(q, ai), food(q, ai), shops(q, ai), specialties(q, ai), transport(q, ai), programs(q, ai)]); r = { city: c, sights: si, food: fo, shops: sh, specialties: sp, transport: tr, programs: pr }; break; }
    default: r = { error: 'part?' };
  }
  return { ms: Date.now() - t, ...r };
}
