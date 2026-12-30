import type { Place, Program, Text, Transport } from '../shared/types.js';
import { toHungarian } from './ai.js';
import { core } from './city.js';
import { cached, distance, getJson, today } from './http.js';
import { overpass, toPlace, transportQuery } from './osm.js';
import { listings } from './places.js';
import { airportText, norm, parsePrice, plain, safeUrl, sections, trimWords } from './text.js';
import { entities, imageOf, images, claims, voyage, wikiUrl } from './wiki.js';

/** Névvel jelölt kártyák és bérletek: legalább egy nagybetűs név áll a „card” vagy „pass” előtt. */
const PASS = /(?<![\p{L}\p{N}])((?:\p{Lu}[\p{L}\p{N}'’&+-]*\s+(?:\d+\s+)?){1,4}(?:[Cc]ity ?[Cc]ard|[Cc]ard|[Pp]ass|Tourist Ticket|[Tt]ravel ?[Cc]ard)|\p{Lu}[\p{L}]*(?:Card|Pass))(?![\p{L}\p{N}])/gu;
export const transport = (q: string, ai: string) => cached(`transport:${q}:${Boolean(ai)}`, 216e5, async (): Promise<Transport & { warnings: string[] }> => {
  const c = await core(q); const warnings: string[] = [];
  const [els, vy] = await Promise.all([overpass(transportQuery(c.lat, c.lon), c.lat, c.lon).catch(() => { warnings.push('vonalak és állomások'); return []; }), c.voyage ? voyage(c.voyage).catch(() => []) : []]);
  const by: Record<string, { refs: Set<string>; ops: Record<string, number>; nets: Record<string, number> }> = {};
  for (const e of els) { const t = e.tags ?? {}; if (t.type !== 'route' || !t.ref || /flixbus|eurolines|long_distance|international/i.test(`${t.operator} ${t.network} ${t.service}`)) continue; const m = (by[t.route] ??= { refs: new Set(), ops: {}, nets: {} }); m.refs.add(t.ref); for (const o of (t.operator ?? '').split(';').map((x) => x.trim()).filter(Boolean)) m.ops[o] = (m.ops[o] ?? 0) + 1; if (t.network) m.nets[t.network] = (m.nets[t.network] ?? 0) + 1; }
  const top = (r: Record<string, number>, n: number) => Object.entries(r).sort((a, b) => b[1] - a[1]).slice(0, n).map((x) => x[0]);
  const order = ['subway', 'light_rail', 'tram', 'trolleybus', 'bus', 'monorail', 'funicular', 'ferry'];
  const lines = Object.entries(by).sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0])).map(([mode, m]) => ({ mode, refs: [...m.refs].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })), operators: top(m.ops, 4), networks: top(m.nets, 3) }));
  const st = new Map<string, Place>(); const airports: Place[] = [];
  for (const e of els) { const t = e.tags ?? {}; if (t.type === 'route') continue; const p = toPlace(e, t.aeroway ? 'airport' : t.railway ? 'train' : 'bus'); if (!p) continue; if (t.aeroway) { p.tags.push(`iata:${t.iata}`); airports.push(p); } else { const k = `${p.category}:${norm(p.name)}`; if (!st.has(k)) st.set(k, p); } }
  const vs = vy[0] ? sections(vy[0].text) : [], url = c.voyage ? wikiUrl('en', c.voyage, 'wikivoyage') : ''; const T = (text: string, n = 110): Text => ({ text: trimWords(text, n), lang: 'en', source: 'Wikivoyage', url });
  /** A reptéri részből azok a mondatok kellenek, amelyek a városba jutásról szólnak, nem a légitársaságok listája. */
  const air = airportText(vs);
  const pick = (key: string, title: string, re: RegExp) => { const s = vs.filter((x) => re.test(x.path.join(' / '))).map((x) => plain(x.body)).filter((x) => x.length > 50).join(' '); return s ? [{ key, title, body: T(s) }] : []; };
  const secs = [...(air ? [{ key: 'airport', title: 'Repülőtéri transzfer', body: T(air) }] : []), ...pick('general', 'Közlekedés a városban', /^Get around$/i), ...pick('public', 'Tömegközlekedés', /^Get around \/ .*(public|transit|metro|subway|underground|bus|tram|train)/i), ...pick('tickets', 'Jegyek és bérletek', /(ticket|fare|pass(es)?\b|card)/i), ...pick('walk', 'Gyalog', /^Get around \/ (On|By) foot/i), ...pick('bike', 'Kerékpár', /^Get around \/ By (bi)?(cycle|ke)/i)];
  const seen = new Set<string>(), passes: Transport['passes'] = [];
  for (const s of vs.filter((x) => /^(Get around|See|Understand|Do|Buy|Get in)/.test(x.path[0] ?? ''))) for (const para of plain(s.body).split('\n')) for (const m of para.matchAll(PASS)) {
    const name = m[1].replace(/^(?:(?:The|A|An|With|If|Also|Another|This|These|That|Each|Every|Your|Any|All|Same|Buy|Use|Get|For|You|There|Both|Most|Some|One|No|When|While|Using|Cards?)\s+)+/, '').trim(); if (seen.has(norm(name)) || /credit|debit|\bsim\b|\bid card|post|student|bank|passenger|one-day|two-day|three-day|visa|master|american express|phone|key/i.test(name) || !/^\p{Lu}\S*(\s|[a-z]*(Card|Pass)$)/u.test(name)) continue; seen.add(norm(name));
    const i = para.indexOf(m[1]), a = Math.max(0, para.lastIndexOf('. ', i) + 1), text = trimWords(para.slice(a), 60); if (text.length > 50 && passes.length < 8) passes.push({ name, body: T(text, 60), price: parsePrice(text) });
  }
  const links = new Map<string, string>(); for (const m of (vy[0]?.text ?? '').matchAll(/\[(https?:\/\/[^\s\]]+)\s+([^\]]{3,60})\]/g)) { const at = vs.find((s) => /^Get (around|in)/.test(s.path[0] ?? '') && s.body.includes(m[1])); const u = safeUrl(m[1]); if (at && u && !links.has(u) && /^\p{Lu}(?!he |ee )/u.test(plain(m[2]).trim()) && !/^(online|map|here|link|website|site|this|app|pdf|info|book|tickets?|timetable|schedule)$/i.test(plain(m[2]).trim())) links.set(u, plain(m[2])); }
  await toHungarian(ai, [...secs.map((s) => s.body), ...passes.map((p) => p.body)]);
  return { lines, stations: [...st.values()], airports: airports.sort((a, b) => distance(c.lat, c.lon, a.lat!, a.lon!) - distance(c.lat, c.lon, b.lat!, b.lon!)), sections: secs, passes, links: [...links].slice(0, 14).map(([u, name]) => ({ name, url: u })), sources: [{ name: 'OpenStreetMap', url: 'https://www.openstreetmap.org/copyright' }, ...(c.voyage ? [{ name: 'Wikivoyage', url, date: vy[0]?.date }] : [])], checked: today(), warnings };
});
const KIND: [RegExp, Program['kind']][] = [[/hop.?on|sightseeing bus|bus tour|open.?top/i, 'bus'], [/\b(boats?|cruises?|gondola|ferry|kayak\w*|sail\w*)\b/i, 'boat'], [/\b(workshops?|class(es)?|courses?|lessons?)\b/i, 'workshop'], [/food|wine|tasting|culinary|beer|tapas/i, 'food'], [/walking tour|guided tour|city tour|free tour/i, 'guided'], [/\b(tours?|segway|bikes?|cycling)\b/i, 'theme'], [/opera|concert|theat|festival|music|flamenco|ballet|cinema|event/i, 'culture']];
export const programs = (q: string, ai: string, from?: string, to?: string) => cached(`programs:${q}:${from}:${to}:${Boolean(ai)}`, 216e5, async (): Promise<{ items: Program[]; warnings: string[] }> => {
  const c = await core(q); const warnings: string[] = []; const [ls, vy] = await Promise.all([listings(c), c.voyage ? voyage(c.voyage).catch(() => []) : []]); const items: Program[] = [];
  for (const { place: p } of ls.filter((l) => l.kind === 'do' || (l.kind === 'see' && /tour|cruise|hop.?on/i.test(l.place.name)))) {
    const t = `${p.name} ${p.desc?.text ?? ''}`, kind = KIND.find(([re]) => re.test(p.name))?.[1] ?? KIND.find(([re]) => re.test(t))?.[1] ?? 'other';
    items.push({ id: `pr-${p.id}`, name: p.name.replace(/\s*[:,]$/, ""), kind, provider: null, image: null, desc: p.desc ? { ...p.desc } : null, duration: /(\d+(?:\s*(?:[.,–-]|to)\s*\d+)?\s*(?:hours?|hrs?|minutes?|min)\b)/i.exec(`${p.hoursText ?? ''} ${p.desc?.text ?? ''}`)?.[1] ?? null, price: p.price, priceText: p.priceText, rating: null, reviews: null, start: p.address, stops: [], languages: [], url: p.website, lat: p.lat, lon: p.lon, hoursText: p.hoursText, sources: p.sources, checked: today() });
  }
  // Nagyvárosban több száz tétel is lehet: a látogatónak szóló programok maradnak elöl, a kondi- és teniszklubok kiesnek
  const useful = (p: Program) => (p.kind === 'other' ? 0 : 4) + (p.price || p.priceText ? 2 : 0) + (p.url ? 1 : 0) + (p.desc ? Math.min(2, p.desc.text.length / 150) : -3);
  const keep = items.filter((p) => !(p.kind === 'other' && /tennis|fitness|squash|gym\b|billiard|sport(s)? ?cent|swimming pool|hotel/i.test(p.name))).sort((a, b) => useful(b) - useful(a)).slice(0, 120); items.splice(0, items.length, ...keep);
  // Környékbeli célpontok a Wikivoyage „Go next” szakaszából
  const next = (vy[0] ? sections(vy[0].text) : []).filter((s) => s.path[0] === 'Go next').flatMap((s) => s.body.split('\n')).filter((l) => /^\*/.test(l)); const trips: { t: string; d: string }[] = [];
  for (const l of next) { const m = /\[\[([^|\]#]+)/.exec(l) ?? /name=\[?\[?([^|\]}]+)/.exec(l); if (m && !/:/.test(m[1])) trips.push({ t: m[1].trim(), d: plain(l) }); }
  if (trips.length) try {
    const r = await getJson<any>(`https://en.wikivoyage.org/w/api.php?${new URLSearchParams({ action: 'query', prop: 'pageprops|coordinates', ppprop: 'wikibase_item', titles: trips.slice(0, 30).map((x) => x.t).join('|'), redirects: '1', format: 'json', formatversion: '2' })}`, { service: 'Wikivoyage' });
    const pg = new Map<string, any>((r.query?.pages ?? []).map((p: any) => [p.title, p])); for (const x of r.query?.redirects ?? []) pg.set(x.from, pg.get(x.to));
    const es = await entities([...pg.values()].map((p) => p?.pageprops?.wikibase_item).filter(Boolean), 'claims|labels'); const im = await images(Object.values(es).map((e) => claims(e, 'P18')[0]).filter(Boolean)).catch(() => new Map());
    for (const t of trips.slice(0, 30)) { const page = pg.get(t.t), p = page?.title === t.t ? page : null, e = p && es[p.pageprops?.wikibase_item], co = claims(e, 'P625')[0]; const km = co ? distance(c.lat, c.lon, co.latitude, co.longitude) / 1000 : null; if (km !== null && km > 260) continue;
      items.push({ id: `dt-${norm(t.t).replace(/ /g, '-')}`, name: (e?.labels?.hu?.value ?? t.t).replace(/ (község|település)$/, ''), kind: 'daytrip', provider: null, image: imageOf(im, claims(e, 'P18')[0]), desc: t.d.length > 25 ? { text: trimWords(t.d, 60), lang: 'en', source: 'Wikivoyage', url: wikiUrl('en', c.voyage!, 'wikivoyage') } : null, duration: null, price: null, priceText: null, rating: null, reviews: null, start: c.name, stops: [t.t], languages: [], url: null, lat: co?.latitude ?? null, lon: co?.longitude ?? null, hoursText: null, sources: [{ name: 'Wikivoyage', url: wikiUrl('en', t.t, 'wikivoyage') }], checked: today() }); }
  } catch { warnings.push('kirándulóhelyek'); }
  if (process.env.VIATOR_API_KEY) try {
    const r = await getJson<any>('https://api.viator.com/partner/search/freetext', { service: 'Viator', init: { method: 'POST', headers: { 'exp-api-key': process.env.VIATOR_API_KEY, Accept: 'application/json;version=2.0', 'Accept-Language': 'en-US', 'Content-Type': 'application/json' }, body: JSON.stringify({ searchTerm: `${c.e.labels?.en?.value ?? c.name}, ${c.country.labels?.en?.value ?? ''}`, currency: 'EUR', searchTypes: [{ searchType: 'PRODUCTS', pagination: { start: 1, count: 40 } }], ...(from && to ? { productFiltering: { dateRange: { from, to } } } : {}) }) } });
    for (const p of r.products?.results ?? []) { const v = p.images?.[0]?.variants?.find((x: any) => x.width >= 480) ?? p.images?.[0]?.variants?.at(-1), d = p.duration?.fixedDurationInMinutes ?? p.duration?.variableDurationFromMinutes;
      items.unshift({ id: `vi-${p.productCode}`, name: p.title, kind: KIND.find(([re]) => re.test(p.title))?.[1] ?? 'other', provider: 'Viator', image: v ? { thumb: v.url, large: v.url, page: p.productUrl, credit: 'Viator' } : null, desc: p.description ? { text: trimWords(p.description, 60), lang: 'en', source: 'Viator', url: p.productUrl } : null, duration: d ? `${d} min` : null, price: p.pricing?.summary?.fromPrice ? { min: p.pricing.summary.fromPrice, max: p.pricing.summary.fromPrice, currency: p.pricing.currency } : null, priceText: null, rating: p.reviews?.combinedAverageRating ?? null, reviews: p.reviews?.totalReviews ?? null, start: null, stops: [], languages: [], url: safeUrl(p.productUrl), lat: null, lon: null, hoursText: null, sources: [{ name: 'Viator', url: p.productUrl }], checked: today() }); }
  } catch { warnings.push('Viator'); }
  await toHungarian(ai, items.filter((i) => i.provider !== 'Viator').map((i) => i.desc)); return { items, warnings };
});
