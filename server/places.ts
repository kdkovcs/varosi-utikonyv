import type { Category, Place, Text } from '../shared/types.js';
import { toHungarian } from './ai.js';
import { core, type Core } from './city.js';
import { cached, chunk, distance, forget, pool, today, UpstreamError, userAgent } from './http.js';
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
interface Meta { sl: number; img?: string; hu?: string; huT?: string; enT?: string; web?: string; kinds?: string; co?: string }
async function meta(ids: string[]): Promise<Map<string, Meta>> {
  const m = new Map<string, Meta>();
  await pool(chunk([...new Set(ids)], 350), 2, async (c) => {
    const rows = await sparql(`SELECT ?i ?sl (SAMPLE(?im) AS ?img) (SAMPLE(?h) AS ?hu) (SAMPLE(?ht) AS ?huT) (SAMPLE(?et) AS ?enT) (SAMPLE(?w) AS ?web) (SAMPLE(?c) AS ?co) (GROUP_CONCAT(DISTINCT ?kl;separator="|") AS ?kinds) WHERE { VALUES ?i {${c.map((x) => `wd:${x}`).join(' ')}} ?i wikibase:sitelinks ?sl. OPTIONAL{?i wdt:P18 ?im} OPTIONAL{?i rdfs:label ?h FILTER(LANG(?h)="hu")} OPTIONAL{?a schema:about ?i; schema:isPartOf <https://hu.wikipedia.org/>; schema:name ?ht} OPTIONAL{?b schema:about ?i; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?et} OPTIONAL{?i wdt:P856 ?w} OPTIONAL{?i wdt:P625 ?c} OPTIONAL{?i wdt:P31 ?k. ?k rdfs:label ?kl FILTER(LANG(?kl)="en")} } GROUP BY ?i ?sl`);
    for (const r of rows) m.set(qid(r.i), { sl: Number(r.sl), img: r.img, hu: r.hu, huT: r.huT, enT: r.enT, web: r.web, kinds: r.kinds, co: r.co });
  }); return m;
}
/** Wikidata-elemek a városban: az ismert látnivalók akkor is megvannak, ha az OpenStreetMap-kiszolgáló épp nem válaszol. */
const KINDS: [RegExp, Category][] = [[/museum|art gallery|gallery/, 'museum'], [/castle|palace|fort|citadel|city wall|city gate|château|alcazar/, 'castle'], [/church|cathedral|basilica|abbey|monaster|convent|synagogue|mosque|temple|chapel|shrine/, 'church'], [/zoo|aquarium|amusement|theme park|water park/, 'fun'], [/park|garden/, 'park'], [/observation|viewpoint|belvedere/, 'viewpoint'], [/market/, 'market'], [/square|plaza|street|promenade|avenue/, 'square'], [/beach|lake|island|hill|mountain|nature reserve|cave|waterfall/, 'nature'], [/theat|opera|concert|cultural cent|arts cent/, 'culture'], [/bridge|tower|skyscraper|lighthouse|building|architectural structure|library|villa|house|town hall|exchange/, 'architecture'], [/monument|memorial|archaeolog|ruins|statue|fountain|cemetery|triumphal|obelisk|heritage|landmark|attraction|bath/, 'historic']];
const NOT_SIGHT = /university|school|faculty|hospital|stadium|company|business|organi[sz]ation|airport|railway station|metro station|station|football|club|hotel|airline|bank|newspaper|embassy|prison|circuit|race track|motorsport|district|quarter|neighbo|municipality|human settlement|city|event|battle|bishop|diocese|language|shopping/;
async function known(c: Core): Promise<Place[]> {
  const rows = await sparql(`SELECT ?i ?sl (SAMPLE(?c) AS ?co) (SAMPLE(?h) AS ?hu) (SAMPLE(?e) AS ?en) (SAMPLE(?o) AS ?or) (GROUP_CONCAT(DISTINCT ?kl;separator="|") AS ?kinds) WHERE { hint:Query hint:optimizer "None". SERVICE wikibase:around { ?i wdt:P625 ?c. bd:serviceParam wikibase:center "Point(${c.lon} ${c.lat})"^^geo:wktLiteral. bd:serviceParam wikibase:radius "${(c.radius / 1000).toFixed(1)}". } ?i wikibase:sitelinks ?sl. FILTER(?sl>=6) ?i wdt:P31 ?k. ?k rdfs:label ?kl. FILTER(LANG(?kl)="en") OPTIONAL{?i rdfs:label ?h. FILTER(LANG(?h)="hu")} OPTIONAL{?i rdfs:label ?e. FILTER(LANG(?e)="en")} OPTIONAL{?i wdt:P1705 ?o} } GROUP BY ?i ?sl`);
  return rows.flatMap((r) => {
    const cat = KINDS.find(([re]) => re.test(r.kinds ?? ''))?.[1], m = /Point\(([-\d.]+) ([-\d.]+)\)/.exec(r.co ?? ''), name = r.or ?? r.en ?? r.hu, id = qid(r.i);
    if (!cat || !m || !name || id === c.q || (NOT_SIGHT.test(r.kinds) && !/museum|castle|palace|church|cathedral|park|monument|attraction|market/.test(r.kinds))) return [];
    return [{ id: `wd-${id}`, name, altNames: [r.hu, r.en].filter((x): x is string => Boolean(x) && x !== name), category: cat, lat: Number(m[2]), lon: Number(m[1]), desc: null, image: null, address: null, hours: null, hoursText: null, fee: null, priceText: null, price: null, priceLevel: null, freeTimes: null, access: null, wheelchair: null, website: null, ticketUrl: null, menuUrl: null, reservation: null, phone: null, fame: Number(r.sl), editorial: false, cuisine: [], tags: [], wikidata: id, sources: [], checked: today() } satisfies Place];
  });
}
/** A Wikivoyage néha magát az ételt sorolja fel étteremként (például „Paella”). Ezek a helyi különlegességekhez tartoznak. */
export const isDish = (l: Listing) => (l.kind === 'eat' || l.kind === 'drink') && l.place.lat == null && !l.place.address && !l.place.phone && !l.place.website && !l.place.hoursText && !l.place.priceText && !/restaurant|izakaya|\b(bars?|pub|atmosphere|menu|staff|chain|located|eatery|district|prices?|meals|waiters?|owner|junction|open)\b|[¥€£$]\s?\d/i.test(l.place.desc?.text ?? '');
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
    // Koordináta és kategória pótlása a Wikidatából, ha a Wikivoyage-bejegyzésben nem volt
    const pt = p.lat == null ? /Point\(([-\d.]+) ([-\d.]+)\)/.exec(w?.co ?? '') : null, kind = p.category === 'historic' && !p.sources.some((s) => s.name === OSM) ? KINDS.find(([re]) => re.test(w?.kinds ?? ''))?.[1] : undefined;
    const alt = [...p.altNames, ...(w?.hu && w.hu !== p.name ? [w.hu] : [])];
    // A Wikidata-azonosító stabil, így a kedvencek akkor is megmaradnak, ha máskor más forrásból jön a hely.
    const latin = !/\p{Script=Latin}/u.test(p.name) ? [w?.hu, ...p.altNames, w?.enT].find((x) => x && /\p{Script=Latin}/u.test(x)) : undefined; if (latin) { alt.unshift(p.name); }
    return { ...p, ...(latin ? { name: latin } : {}), ...(pt ? { lat: Number(pt[2]), lon: Number(pt[1]) } : {}), category: kind ?? p.category, id: p.wikidata ? `pl-${p.wikidata}` : p.id, fame: w ? w.sl : p.fame, image: imageOf(imgs, file), desc: d ? { ...d } : null, website: p.website ?? safeUrl(w?.web), altNames: [...new Set(latin ? alt : w?.hu && w.hu !== p.name ? [w.hu, ...alt] : alt)].filter((x) => x !== (latin ?? p.name)).slice(0, 5), tags: p.tags.filter((t) => !/^(img|wp):/.test(t)), sources: src.slice(0, 6) };
  });
}
/** A biztosan megszűnt weboldalakat (404, 410, nem létező domain) kivesszük. A robotokat tiltó oldalak (403) maradnak, böngészőben működnek. */
async function dropDead(list: Place[]) {
  await pool(list.filter((p) => p.website && !/^https?:\/\/(\d+\.|localhost|\[)/.test(p.website)), 24, async (p) => {
    try { const r = await fetch(p.website!, { signal: AbortSignal.timeout(4000), headers: { 'User-Agent': userAgent() } }); void r.body?.cancel(); if (r.status === 404 || r.status === 410) p.website = null; } catch (e) { if ((e as any).cause?.code === 'ENOTFOUND') p.website = null; }
  });
}
/** Hiányos eredményt nem tartunk meg órákig: a következő kérés újra próbálja a kimaradt forrást. */
const listed = (key: string, make: () => Promise<List>) => cached(key, DAY / 4, make).then((r) => { if (r.warnings.length) forget(key); return r; });
/** A magyar változat a már összegyűjtött adatból készül, így a külső forrásokat nem kérdezzük le újra. */
const hungarian = (name: string, base: (q: string) => Promise<List>) => (q: string, ai: string) => (!ai ? base(q) : listed(`${name}:${q}:hu`, async () => { const b = structuredClone(await base(q)); await toHungarian(ai, b.items.map((p) => p.desc)); return b; }));
export const listings = (c: Core) => (c.voyage ? voyage(c.voyage).then(parseListings).catch(() => [] as Listing[]) : Promise.resolve([] as Listing[]));

export interface List { items: Place[]; warnings: string[] }
const OSM = 'OpenStreetMap';
export const sights = hungarian('sights', (q) => listed(`sights:${q}`, async (): Promise<List> => {
  const c = await core(q); const warnings: string[] = [];
  const [osm, ls, wd] = await Promise.all([overpass(sightsQuery(c.radius, c.lat, c.lon), c.lat, c.lon).catch(() => { warnings.push(OSM); return []; }), listings(c), known(c).catch((e) => { console.error('known', e.message); return [] as Place[]; })]);
  if (!osm.length && !ls.length && !wd.length) throw new UpstreamError(OSM, 504);
  const far = (p: Place) => p.lat != null && distance(c.lat, c.lon, p.lat, p.lon!) > 45000;
  const fromOsm = osm.map((e) => toPlace(e, sightCategory(e.tags ?? {}))).filter((p): p is Place => Boolean(p)).filter((p) => p.wikidata !== q);
  const wv = ls.filter((l) => l.kind === 'see' || (l.kind === 'do' && l.place.lat != null)).map((l) => l.place).filter((p) => !far(p));
  let all = dedupe([...fromOsm.sort((a, b) => Number(Boolean(b.wikidata)) - Number(Boolean(a.wikidata)) || full(b) - full(a)), ...wd, ...wv]);
  const m = await meta(all.map((p) => p.wikidata).filter((x): x is string => Boolean(x))).catch(() => new Map<string, Meta>());
  const rank = (p: Place) => (m.get(p.wikidata ?? '')?.sl ?? 0) * (/universit|stadium|railway station|metro station|hospital|orchestra|choir|broadcaster|government|ministry|company/i.test(m.get(p.wikidata ?? '')?.kinds ?? '') ? 0.35 : 1) + (p.editorial ? 12 : 0) + full(p) * 1.5 + (p.wikidata && m.get(p.wikidata)?.img ? 3 : 0);
  all.sort((a, b) => rank(b) - rank(a));
  // Kategóriánként is marad elég találat, hogy a templomok és szobrok ne szorítsák ki a többit.
  const keep = new Set(all.slice(0, 170)); const per: Record<string, number> = {}; for (const p of all) { per[p.category] = (per[p.category] ?? 0) + 1; if (per[p.category] <= 14 && rank(p) > 5) keep.add(p); } for (const p of all) if (p.editorial && keep.size < 330) keep.add(p);
  all = await enrich(all.filter((p) => keep.has(p)), m, 220);
  await dropDead(all.slice(0, 90));
  // Az OSM és a Wikivoyage néha ellentmond: ha a forrás konkrét árat ír, a hely nem lehet egyszerűen „ingyenes”.
  for (const p of all) { if (p.fee === 'free' && p.price) p.fee = 'paid'; p.freeTimes ??= p.fee === 'paid' ? freeTimes(p.priceText) : null; if ((p.fame ?? 0) <= 4) p.tags.push('hidden'); }
  return { items: all, warnings };
}));
const GEN = /^(restaurant|cafe|bar|pub|ristorante|kavehaz|etterem)$/;
export const food = hungarian('food', (q) => listed(`food:${q}`, async (): Promise<List> => {
  const c = await core(q); const warnings: string[] = []; const [osm, ls] = await Promise.all([overpass(foodQuery(Math.min(c.radius, 6000), c.lat, c.lon), c.lat, c.lon).catch(() => { warnings.push(OSM); return []; }), listings(c)]);
  if (!osm.length && !ls.length) throw new UpstreamError(OSM, 504);
  const fromOsm = osm.map((e) => toPlace(e, foodCategory(e.tags ?? {}))).filter((p): p is Place => Boolean(p) && !GEN.test(norm(p!.name)));
  // Üzletláncok: sok azonos nevű egység; ezek nem helyi ajánlások.
  const n: Record<string, number> = {}; for (const p of fromOsm) n[norm(p.name)] = (n[norm(p.name)] ?? 0) + 1;
  const wv = ls.filter((l) => (l.kind === 'eat' || l.kind === 'drink') && !isDish(l)).map((l) => l.place).filter((p) => p.lat == null || distance(c.lat, c.lon, p.lat, p.lon!) < 45000);
  let all = dedupe([...wv, ...fromOsm.filter((p) => n[norm(p.name)] < 4)]);
  const rank = (p: Place) => (p.editorial ? 14 : 0) + (p.wikidata ? 8 : 0) + (p.tags.includes('local') ? 5 : 0) + full(p) * 1.5 + (p.reservation ? 1 : 0) + p.tags.length * 0.5 - (p.lat != null ? distance(c.lat, c.lon, p.lat, p.lon!) / 3000 : 1);
  all.sort((a, b) => rank(b) - rank(a)); const per: Record<string, number> = {}; const cap: Record<string, number> = { restaurant: 170, cafe: 70, pastry: 45, bakery: 35, streetfood: 45, bar: 40, shop: 5 };
  all = all.filter((p) => (per[p.category] = (per[p.category] ?? 0) + 1) <= (cap[p.category] ?? 30));
  const m = await meta(all.map((p) => p.wikidata).filter((x): x is string => Boolean(x))).catch(() => new Map<string, Meta>());
  all = await enrich(all, m, 120); return { items: all, warnings };
}));
export const shops = hungarian('shops', (q) => listed(`shops:${q}`, async (): Promise<List> => {
  const c = await core(q); const warnings: string[] = []; const [osm, ls] = await Promise.all([overpass(shopQuery(Math.min(c.radius, 6000), c.lat, c.lon), c.lat, c.lon).catch(() => { warnings.push(OSM); return []; }), listings(c)]);
  if (!osm.length && !ls.length) throw new UpstreamError(OSM, 504);
  const o = osm.map((e) => toPlace(e, e.tags?.amenity === 'marketplace' ? 'market' : 'shop')).filter((p): p is Place => Boolean(p));
  const wv = ls.filter((l) => l.kind === 'buy' && !/\b(spar|aldi|lidl|tesco|penny|carrefour|mercadona|discount store|supermarket|hypermarket)\b/i.test(l.place.name)).map((l) => l.place).filter((p) => p.lat == null || distance(c.lat, c.lon, p.lat, p.lon!) < 45000);
  let all = dedupe([...wv, ...o]); const rank = (p: Place) => (p.editorial ? 14 : 0) + (p.tags.some((t) => t.startsWith('craft:')) ? 6 : 0) + (p.category === 'market' ? 5 : 0) + full(p) * 1.5;
  all = all.sort((a, b) => rank(b) - rank(a)).slice(0, 150);
  const m = await meta(all.map((p) => p.wikidata).filter((x): x is string => Boolean(x))).catch(() => new Map<string, Meta>());
  all = await enrich(all, m, 60); return { items: all, warnings };
}));
