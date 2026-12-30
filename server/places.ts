import type { Category, Place, Text } from '../shared/types.js';
import { toHungarian } from './ai.js';
import { core, type Core } from './city.js';
import { cached, chunk, distance, pool, today } from './http.js';
import { foodCategory, foodQuery, overpass, shopQuery, sightCategory, sightsQuery, toPlace } from './osm.js';
import { freeTimes, isFree, norm, parsePrice, plain, safeUrl, sections, templates, trimWords } from './text.js';
import { fileName, imageOf, images, intros, qid, sparql, voyage, wikiUrl } from './wiki.js';

const DAY = 864e5;
export interface Listing { kind: string; section: string[]; place: Place }
const CAT_WORDS: [RegExp, Category][] = [[/museum|galler|exhibition/i, 'museum'], [/castle|palace|fort|schloss|alc[aá]zar|castillo/i, 'castle'], [/church|cathedral|basilica|abbey|monaster|synagogue|mosque|temple|chapel/i, 'church'], [/park|garden/i, 'park'], [/view|tower|lookout|panorama/i, 'viewpoint'], [/market/i, 'market'], [/square|plaza|platz|piazza|street/i, 'square'], [/beach|lake|river|island|hill|forest|nature/i, 'nature'], [/theat|opera|concert|festival|cinema/i, 'culture'], [/zoo|aquarium|amusement|swim|bath|spa/i, 'fun']];
export function parseListings(pages: { title: string; text: string; date: string }[]): Listing[] {
  const out: Listing[] = [];
  for (const pg of pages) for (const s of sections(pg.text)) for (const t of templates(s.body)) {
    let kind = t.name; if (kind === 'listing') kind = t.args.type || (s.path[0] ?? '').toLowerCase();
    if (!['see', 'do', 'buy', 'eat', 'drink', 'sleep'].includes(kind)) continue;
    const a = t.args, name = plain(a.name ?? ''); if (!name) continue;
    const lat = Number(a.lat), lon = Number(a.long), has = Boolean(a.lat && a.long && Number.isFinite(lat) && Number.isFinite(lon));
    const content = plain(a.content ?? ''), price = plain(a.price ?? '') || null, hoursText = plain(a.hours ?? '') || null, sec = s.path.join(' / ');
    const url = wikiUrl('en', pg.title, 'wikivoyage'), date = /^\d{4}-\d{2}-\d{2}$/.test(a.lastedit ?? '') ? a.lastedit : undefined;
    const hint = `${name} ${s.title}`; let category: Category = CAT_WORDS.find(([re]) => re.test(hint))?.[1] ?? 'historic';
    if (kind === 'do') category = CAT_WORDS.find(([re]) => re.test(hint))?.[1] ?? 'fun';
    if (kind === 'eat') category = /bakery|baker/i.test(hint) ? 'bakery' : /pastr|cake|confection|ice cream|gelat|sweet/i.test(hint) ? 'pastry' : /caf[eé]|coffee/i.test(hint) ? 'cafe' : /street food|fast food|stall/i.test(sec) ? 'streetfood' : 'restaurant';
    if (kind === 'drink') category = /caf[eé]|coffee|tea/i.test(hint) ? 'cafe' : 'bar';
    if (kind === 'buy') category = /market/i.test(hint) ? 'market' : 'shop';
    const paid = parsePrice(price), free = isFree(price);
    out.push({ kind, section: s.path, place: {
      id: `wv-${norm(`${name} ${has ? lat.toFixed(4) : pg.title}`).replace(/ /g, '-')}`, name, altNames: [a.alt ? plain(a.alt) : ''].filter(Boolean), category, lat: has ? lat : null, lon: has ? lon : null,
      desc: content.length > 15 ? { text: trimWords(content, 70), lang: 'en', source: 'Wikivoyage', url } : null, image: null, address: plain(a.address ?? '') || null, hours: null, hoursText,
      fee: free ? 'free' : paid ? 'paid' : null, priceText: price, price: paid, priceLevel: /budget|cheap/i.test(sec) ? 1 : /mid-?range/i.test(sec) ? 2 : /splurge|expensive|upscale/i.test(sec) ? 3 : null,
      freeTimes: free ? null : freeTimes(price ?? '') ?? freeTimes(content), access: null, wheelchair: null, website: safeUrl(a.url), ticketUrl: null, menuUrl: null, reservation: null, phone: a.phone ? plain(a.phone) : null,
      fame: null, editorial: true, cuisine: [], tags: [...(a.image ? [`img:${fileName(a.image)}`] : []), ...(/vegetarian|vegan/i.test(`${sec} ${content}`) ? ['vegetarian'] : []), ...(/breakfast|brunch/i.test(`${sec} ${content}`) ? ['breakfast'] : []), ...(/panoram|rooftop|(great|superb|beautiful|city) view/i.test(content) ? ['panorama'] : []), ...(/traditional|local (food|dish|cuisine|special)|typical/i.test(content) && kind !== 'see' ? ['local'] : []), ...(/interior|decor|art nouveau|historic (caf|rest|build)/i.test(content) && (kind === 'eat' || kind === 'drink') ? ['interior'] : [])],
      wikidata: /^Q\d+$/.test(a.wikidata ?? '') ? a.wikidata : null, sources: [{ name: 'Wikivoyage', url, date: date ?? pg.date }], checked: today(),
    } });
  }
  return out;
}
/** Ugyanaz a hely: azonos Wikidata-azonosító, vagy hasonló név 250 méteren belül. */
export function same(a: Place, b: Place): boolean {
  if (a.wikidata && b.wikidata) return a.wikidata === b.wikidata;
  if (a.lat == null || b.lat == null) return norm(a.name) === norm(b.name);
  if (distance(a.lat, a.lon!, b.lat, b.lon!) > 250) return false;
  const A = [a.name, ...a.altNames].map(norm).filter((x) => x.length > 2), B = [b.name, ...b.altNames].map(norm).filter((x) => x.length > 2);
  return A.some((x) => B.some((y) => x === y || (Math.min(x.length, y.length) > 5 && (` ${x} `.includes(` ${y} `) || ` ${y} `.includes(` ${x} `)))));
}
export function merge(a: Place, b: Place): Place {
  const m = { ...a } as any; for (const [k, v] of Object.entries(b)) if ((m[k] == null || m[k] === '') && v != null) m[k] = v;
  m.altNames = [...new Set([...a.altNames, b.name, ...b.altNames])].filter((x) => x !== a.name); m.tags = [...new Set([...a.tags, ...b.tags])]; m.cuisine = [...new Set([...a.cuisine, ...b.cuisine])];
  m.sources = [...a.sources, ...b.sources].filter((s: any, i: number, l: any[]) => l.findIndex((x) => x.url === s.url && x.name === s.name) === i).slice(0, 5); m.editorial = a.editorial || b.editorial; return m;
}
export function dedupe(list: Place[]): Place[] {
  const out: Place[] = []; const byQ = new Map<string, number>(), grid = new Map<string, number[]>();
  const cell = (p: Place, dx = 0, dy = 0) => (p.lat == null ? `x:${norm(p.name)}` : `${Math.floor(p.lat / 0.004) + dy}:${Math.floor(p.lon! / 0.004) + dx}`);
  for (const p of list) {
    let hit = p.wikidata ? byQ.get(p.wikidata) ?? -1 : -1;
    if (hit < 0) for (const [dx, dy] of p.lat == null ? [[0, 0]] : [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) { const f = (grid.get(cell(p, dx, dy)) ?? []).find((i) => same(out[i], p)); if (f !== undefined) { hit = f; break; } }
    if (hit >= 0) out[hit] = merge(out[hit], p); else { hit = out.push(p) - 1; const c = cell(p); grid.set(c, [...(grid.get(c) ?? []), hit]); }
    if (out[hit].wikidata) byQ.set(out[hit].wikidata!, hit);
  }
  return out;
}
interface Meta { sl: number; img?: string; hu?: string; huT?: string; enT?: string; web?: string }
async function meta(ids: string[]): Promise<Map<string, Meta>> {
  const m = new Map<string, Meta>();
  await pool(chunk([...new Set(ids)], 350), 2, async (c) => {
    const rows = await sparql(`SELECT ?i ?sl (SAMPLE(?im) AS ?img) (SAMPLE(?h) AS ?hu) (SAMPLE(?ht) AS ?huT) (SAMPLE(?et) AS ?enT) (SAMPLE(?w) AS ?web) WHERE { VALUES ?i {${c.map((x) => `wd:${x}`).join(' ')}} ?i wikibase:sitelinks ?sl. OPTIONAL{?i wdt:P18 ?im} OPTIONAL{?i rdfs:label ?h FILTER(LANG(?h)="hu")} OPTIONAL{?a schema:about ?i; schema:isPartOf <https://hu.wikipedia.org/>; schema:name ?ht} OPTIONAL{?b schema:about ?i; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?et} OPTIONAL{?i wdt:P856 ?w} } GROUP BY ?i ?sl`);
    for (const r of rows) m.set(qid(r.i), { sl: Number(r.sl), img: r.img, hu: r.hu, huT: r.huT, enT: r.enT, web: r.web });
  }); return m;
}
const full = (p: Place) => [p.hours, p.website, p.fee, p.address, p.desc, p.hoursText].filter(Boolean).length;
async function enrich(list: Place[], m: Map<string, Meta>, describe: number): Promise<Place[]> {
  const imgs = await images(list.map((p) => (p.wikidata && m.get(p.wikidata)?.img) || p.tags.find((t) => t.startsWith('img:'))?.slice(4) || '').filter(Boolean)).catch(() => new Map());
  const top = list.slice(0, describe); const huT = top.map((p) => m.get(p.wikidata ?? '')?.huT).filter((x): x is string => Boolean(x));
  const enT = top.filter((p) => !m.get(p.wikidata ?? '')?.huT).map((p) => m.get(p.wikidata ?? '')?.enT).filter((x): x is string => Boolean(x));
  const [hu, en] = await Promise.all([intros('hu', huT).catch(() => new Map<string, Text>()), intros('en', enT).catch(() => new Map<string, Text>())]);
  return list.map((p) => {
    const w = p.wikidata ? m.get(p.wikidata) : undefined, file = w?.img ?? p.tags.find((t) => t.startsWith('img:'))?.slice(4);
    const d = (w?.huT && hu.get(w.huT)) || p.desc || (w?.enT && en.get(w.enT)) || null;
    const src = [...p.sources]; if (w) src.push({ name: 'Wikidata', url: `https://www.wikidata.org/wiki/${p.wikidata}` }); if (d && d.source === 'Wikipédia') src.push({ name: 'Wikipédia', url: d.url });
    const alt = [...p.altNames, ...(w?.hu && w.hu !== p.name ? [w.hu] : [])];
    return { ...p, fame: w ? w.sl : null, image: imageOf(imgs, file), desc: d ? { ...d } : null, website: p.website ?? w?.web ?? null, altNames: [...new Set(w?.hu && w.hu !== p.name ? [w.hu, ...alt] : alt)].slice(0, 5), tags: p.tags.filter((t) => !/^(img|wp):/.test(t)), sources: src.slice(0, 6) };
  });
}
export const listings = (c: Core) => (c.voyage ? voyage(c.voyage).then(parseListings).catch(() => [] as Listing[]) : Promise.resolve([] as Listing[]));

export const sights = (q: string, ai: string) => cached(`sights:${q}:${Boolean(ai)}`, DAY / 4, async (): Promise<Place[]> => {
  const c = await core(q); const [osm, ls] = await Promise.all([overpass(sightsQuery(c.radius, c.lat, c.lon)), listings(c)]);
  const far = (p: Place) => p.lat != null && distance(c.lat, c.lon, p.lat, p.lon!) > 45000;
  const fromOsm = osm.map((e) => toPlace(e, sightCategory(e.tags ?? {}))).filter((p): p is Place => Boolean(p)).filter((p) => p.wikidata !== q);
  const wv = ls.filter((l) => l.kind === 'see' || (l.kind === 'do' && l.place.lat != null)).map((l) => l.place).filter((p) => !far(p));
  let all = dedupe([...fromOsm.sort((a, b) => Number(Boolean(b.wikidata)) - Number(Boolean(a.wikidata)) || full(b) - full(a)), ...wv]);
  const m = await meta(all.map((p) => p.wikidata).filter((x): x is string => Boolean(x))).catch(() => new Map<string, Meta>());
  const rank = (p: Place) => (m.get(p.wikidata ?? '')?.sl ?? 0) * 1.0 + (p.editorial ? 12 : 0) + full(p) * 1.5 + (p.wikidata && m.get(p.wikidata)?.img ? 3 : 0);
  all.sort((a, b) => rank(b) - rank(a));
  // Kategóriánként is marad elég találat, hogy a templomok és szobrok ne szorítsák ki a többit.
  const keep = new Set(all.slice(0, 170)); const per: Record<string, number> = {}; for (const p of all) { per[p.category] = (per[p.category] ?? 0) + 1; if (per[p.category] <= 14 && rank(p) > 5) keep.add(p); } for (const p of all) if (p.editorial && keep.size < 330) keep.add(p);
  all = await enrich(all.filter((p) => keep.has(p)), m, 220);
  for (const p of all) if ((p.fame ?? 0) <= 4) p.tags.push('hidden');
  await toHungarian(ai, all.map((p) => p.desc)); return all;
});
const GEN = /^(restaurant|cafe|bar|pub|ristorante|kavehaz|etterem)$/;
export const food = (q: string, ai: string) => cached(`food:${q}:${Boolean(ai)}`, DAY / 4, async (): Promise<Place[]> => {
  const c = await core(q); const [osm, ls] = await Promise.all([overpass(foodQuery(Math.min(c.radius, 6000), c.lat, c.lon)), listings(c)]);
  const fromOsm = osm.map((e) => toPlace(e, foodCategory(e.tags ?? {}))).filter((p): p is Place => Boolean(p) && !GEN.test(norm(p!.name)));
  // Üzletláncok: sok azonos nevű egység; ezek nem helyi ajánlások.
  const n: Record<string, number> = {}; for (const p of fromOsm) n[norm(p.name)] = (n[norm(p.name)] ?? 0) + 1;
  const wv = ls.filter((l) => l.kind === 'eat' || l.kind === 'drink').map((l) => l.place).filter((p) => p.lat == null || distance(c.lat, c.lon, p.lat, p.lon!) < 45000);
  let all = dedupe([...wv, ...fromOsm.filter((p) => n[norm(p.name)] < 4)]);
  const rank = (p: Place) => (p.editorial ? 14 : 0) + (p.wikidata ? 8 : 0) + (p.tags.includes('local') ? 5 : 0) + full(p) * 1.5 + (p.reservation ? 1 : 0) + p.tags.length * 0.5 - (p.lat != null ? distance(c.lat, c.lon, p.lat, p.lon!) / 3000 : 1);
  all.sort((a, b) => rank(b) - rank(a)); const per: Record<string, number> = {}; const cap: Record<string, number> = { restaurant: 170, cafe: 70, pastry: 45, bakery: 35, streetfood: 45, bar: 40, shop: 5 };
  all = all.filter((p) => (per[p.category] = (per[p.category] ?? 0) + 1) <= (cap[p.category] ?? 30));
  const m = await meta(all.map((p) => p.wikidata).filter((x): x is string => Boolean(x))).catch(() => new Map<string, Meta>());
  all = await enrich(all, m, 120); await toHungarian(ai, all.map((p) => p.desc)); return all;
});
export const shops = (q: string, ai: string) => cached(`shops:${q}:${Boolean(ai)}`, DAY / 4, async (): Promise<Place[]> => {
  const c = await core(q); const [osm, ls] = await Promise.all([overpass(shopQuery(Math.min(c.radius, 6000), c.lat, c.lon)), listings(c)]);
  const o = osm.map((e) => toPlace(e, e.tags?.amenity === 'marketplace' ? 'market' : 'shop')).filter((p): p is Place => Boolean(p));
  const wv = ls.filter((l) => l.kind === 'buy').map((l) => l.place).filter((p) => p.lat == null || distance(c.lat, c.lon, p.lat, p.lon!) < 45000);
  let all = dedupe([...wv, ...o]); const rank = (p: Place) => (p.editorial ? 14 : 0) + (p.tags.some((t) => t.startsWith('craft:')) ? 6 : 0) + (p.category === 'market' ? 5 : 0) + full(p) * 1.5;
  all = all.sort((a, b) => rank(b) - rank(a)).slice(0, 150);
  const m = await meta(all.map((p) => p.wikidata).filter((x): x is string => Boolean(x))).catch(() => new Map<string, Meta>());
  all = await enrich(all, m, 60); await toHungarian(ai, all.map((p) => p.desc)); return all;
});
