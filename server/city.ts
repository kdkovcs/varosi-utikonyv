import type { City, CityHit, Text } from '../shared/types.js';
import tzlookup from 'tz-lookup';
import { guide } from './ai.js';
import { cached, distance, today, UpstreamError } from './http.js';
import { airportText, norm, plain, sections, trimWords } from './text.js';
import { article, claims, entities, imageOf, images, intros, label, qid, searchEntities, sparql, voyage, wikiUrl } from './wiki.js';

const DAY = 864e5;
const NOT_CITY = new Set(['Q6256', 'Q3624078', 'Q5', 'Q4167410', 'Q476028', 'Q35657', 'Q10864048', 'Q3917681']);
export async function search(q: string): Promise<CityHit[]> {
  const [hu, en] = await Promise.all([searchEntities(q, 'hu'), searchEntities(q, 'en')]);
  const ids = [...new Set([...hu, ...en].map((x) => x.id))]; if (!ids.length) return [];
  const es = await entities(ids, 'labels|descriptions|claims|sitelinks');
  // Település: van koordinátája, országa és lakosságszáma, és nem ország vagy nagyobb közigazgatási egység.
  const ok = ids.map((i) => es[i]).filter((e) => e && claims(e, 'P625')[0] && claims(e, 'P17')[0] && claims(e, 'P1082')[0] && !claims(e, 'P31').some((c) => NOT_CITY.has(c.id)) && !/\b(province|region|county|state of|autonomous community|department|district of|megye|tartomány|közösség|régió|prefecture|administrative|raion|oblast|voivodeship|canton|borough|neighbou?rhood)\b/i.test(e.descriptions?.en?.value?.split(/ in | of /)[0] ?? '') && !/(prefektúra|járás|megye|kerület|régió|tartomány|vármegye)$/i.test(label(e)) && !/közigazgatási egység|egyik kerülete/i.test(e.descriptions?.hu?.value ?? ''));
  const co = await entities(ok.map((e) => claims(e, 'P17')[0].id), 'labels');
  const pop = (e: any) => Number(claims(e, 'P1082').at(-1)?.amount ?? 0);
  const score = (e: any) => Object.keys(e.sitelinks ?? {}).length + Math.log10(pop(e) + 1) * 12;
  // Ugyanaz a város néha két Wikidata-elemként is szerepel (település és községe): az ismertebb marad.
  const near = (a: any, b: any) => { const x = claims(a, 'P625')[0], y = claims(b, 'P625')[0]; return norm(label(a)) === norm(label(b)) && distance(x.latitude, x.longitude, y.latitude, y.longitude) < 25000; };
  const uniq = ok.sort((a, b) => score(b) - score(a)).filter((e, i, l) => !l.slice(0, i).some((f) => near(e, f)));
  return uniq.slice(0, 8).map((e) => ({ q: e.id, name: label(e), desc: e.descriptions?.hu?.value ?? e.descriptions?.en?.value ?? '', country: label(co[claims(e, 'P17')[0].id]), lat: claims(e, 'P625')[0].latitude, lon: claims(e, 'P625')[0].longitude, population: pop(e) || null }));
}
export interface Core { q: string; e: any; country: any; name: string; localName: string; lat: number; lon: number; radius: number; voyage: string | null; hu: string | null; en: string | null; regions: { q: string; name: string }[] }
export const core = (q: string) => cached(`core:${q}`, DAY, async (): Promise<Core> => {
  const e = (await entities([q]))[q]; const c = claims(e, 'P625')[0]; const cq = claims(e, 'P17')[0]?.id;
  if (!e || !c || !cq) throw new UpstreamError('Wikidata', 404, 'Ehhez az azonosítóhoz nem tartozik város.');
  const country = (await entities([cq], 'labels|claims'))[cq];
  let regions: { q: string; name: string }[] = [];
  try { regions = (await sparql(`SELECT DISTINCT ?r ?l WHERE { wd:${q} wdt:P131+ ?r. FILTER(?r != wd:${cq}) OPTIONAL{?r rdfs:label ?hu FILTER(LANG(?hu)="hu")} OPTIONAL{?r rdfs:label ?en FILTER(LANG(?en)="en")} BIND(COALESCE(?hu,?en) AS ?l) } LIMIT 8`, 20000)).map((r) => ({ q: qid(r.r), name: r.l ?? '' })); } catch { /* régiók nélkül is működik */ }
  const unit = Number(claims(e, 'P2046')[0]?.amount ?? 0), km2 = claims(e, 'P2046')[0]?.unit?.endsWith('Q712226') ? unit : 0;
  const radius = Math.round(Math.min(11000, Math.max(4000, km2 ? Math.sqrt(km2 / Math.PI) * 1000 : 6000)));
  return { q, e, country, name: label(e), localName: claims(e, 'P1705')[0]?.text ?? label(e, 'en'), lat: c.latitude, lon: c.longitude, radius, voyage: e.sitelinks?.enwikivoyage?.title ?? null, hu: e.sitelinks?.huwiki?.title ?? null, en: e.sitelinks?.enwiki?.title ?? null, regions };
});
const TITLES: Record<string, string> = { history: 'Történelmi és kulturális jelentőség', architecture: 'Jellemző építészet', mood: 'Hangulat és sajátosságok', season: 'Ajánlott utazási időszak', customs: 'Hasznos tudnivalók és szokások', airport: 'A repülőtérről a belvárosba', transit: 'Helyi közlekedés' };

export async function city(q: string, ai: string): Promise<City> {
  const c = await core(q); const es = c.e;
  const linked = [...claims(es, 'P37'), ...claims(c.country, 'P37')].map((x) => x.id), curr = claims(c.country, 'P38').map((x) => x.id), tz = [...claims(es, 'P421'), ...claims(c.country, 'P421')].map((x) => x.id);
  const own = claims(es, 'P37').length ? claims(es, 'P37').map((x) => x.id) : linked;
  const [refs, img, hu, en, vy] = await Promise.all([
    entities([...own.slice(0, 4), ...curr.slice(0, 1), ...tz.slice(0, 1)], 'labels|claims'),
    images(claims(es, 'P18')).catch(() => new Map()),
    c.hu ? article('hu', c.hu).catch(() => []) : [], c.en ? article('en', c.en).catch(() => []) : [],
    c.voyage ? voyage(c.voyage).catch(() => []) : [],
  ]);
  const vs = vy[0] ? sections(vy[0].text) : [];
  const vText = (re: RegExp, words = 90): Text | null => { const s = vs.filter((x) => re.test(x.path.join(' / '))).map((x) => plain(x.body)).filter((x) => x.length > 60).join(' '); return s ? { text: trimWords(s, words), lang: 'en', source: 'Wikivoyage', url: wikiUrl('en', c.voyage!, 'wikivoyage') } : null; };
  const wText = (re: RegExp, words = 80): Text | null => { for (const [l, a, t] of [['hu', hu, c.hu], ['en', en, c.en]] as const) { const s = a.find((x) => re.test(x.title)); if (s && (l === 'en' || !c.en || s.text.split(/\s+/).length > 45)) return { text: trimWords(s.text, words), lang: l, source: 'Wikipédia', url: wikiUrl(l, t!) }; } return null; };
  const huIntro = hu.find((s) => s.title === ''), enIntro = en.find((s) => s.title === '');
  const longHu = huIntro && huIntro.text.split(/\s+/).length >= 60;
  let intro: Text | null = longHu || (huIntro && !enIntro) ? { text: trimWords(huIntro!.text, 140), lang: 'hu', source: 'Wikipédia', url: wikiUrl('hu', c.hu!) } : enIntro ? { text: trimWords(enIntro.text, 140), lang: 'en', source: 'Wikipédia', url: wikiUrl('en', c.en!) } : vText(/^$|Understand$/, 120);
  if (!intro) intro = (c.hu && (await intros('hu', [c.hu])).get(c.hu)) || null;
  const found: Record<string, Text | null> = {
    history: wText(/^(Története|Történelem|Történelme|Történet|History)( \/|$)/i), architecture: wText(/(építészet|városkép|architecture|cityscape)/i), mood: vText(/^Understand$/),
    season: vText(/(Climate|When to (go|visit)|Weather|Events|Festivals)/i, 80), customs: vText(/^(Respect|Stay safe|Cope|Connect)$|^Understand \/ (Etiquette|Customs)/i, 90),
    airport: vs.length && airportText(vs) ? { text: trimWords(airportText(vs), 110), lang: 'en', source: 'Wikivoyage', url: wikiUrl('en', c.voyage!, 'wikivoyage') } : null, transit: vText(/^Get around \/ .*(public|transit|metro|subway|underground|bus|tram|train)/i, 110) ?? vText(/^Get around$/i, 110),
  };
  if (ai) {
    const src = [enIntro?.text.slice(0, 3500), huIntro?.text.slice(0, 2500), ...en.filter((s) => /^(history|architecture|cityscape|culture)( \/|$)/i.test(s.title)).slice(0, 6).map((s) => s.text.slice(0, 1800)), ...vs.filter((s) => /^(Understand|Get in|Get around|Respect|Stay safe|Cope)/.test(s.path[0] ?? '')).slice(0, 26).map((s) => `${s.path.join(' / ')}: ${plain(s.body).slice(0, 1400)}`)].filter(Boolean).join('\n\n').slice(0, 42000);
    try {
      const g = await guide(ai, c.name, src);
      const mk = (k: string, wiki: boolean): Text | null => (g[k] ? { text: g[k], lang: 'hu', ai: true, source: wiki ? 'Wikipédia és Wikivoyage' : 'Wikivoyage', url: wiki && c.en ? wikiUrl('en', c.en) : c.voyage ? wikiUrl('en', c.voyage, 'wikivoyage') : wikiUrl('en', c.en ?? c.name) } : null);
      intro = mk('intro', true) ?? intro; for (const k of Object.keys(TITLES)) found[k] = mk(k, k === 'history' || k === 'architecture') ?? found[k];
    } catch (e) { console.error('AI', (e as Error).message); /* AI nélkül az eredeti forrásszöveg marad */ }
  }
  const cu = refs[curr[0]], z = refs[tz[0]];
  return {
    q, name: c.name, localName: c.localName, country: label(c.country), countryCode: claims(c.country, 'P297')[0]?.toLowerCase() ?? null, countryQ: c.country.id, lat: c.lat, lon: c.lon, radius: c.radius,
    population: Number(claims(es, 'P1082').at(-1)?.amount ?? 0) || null, image: imageOf(img, claims(es, 'P18')[0]), languages: [...new Set(own.slice(0, 4).map((i) => label(refs[i])))],
    currency: cu ? { name: label(cu), code: claims(cu, 'P498')[0] ?? '' } : null, timezone: z ? label(z) : null, tz: zone(c.lat, c.lon), intro,
    sections: Object.keys(TITLES).filter((k) => found[k]).map((k) => ({ key: k, title: TITLES[k], body: found[k]! })), website: claims(es, 'P856')[0] ?? null,
    sources: [{ name: 'Wikidata', url: `https://www.wikidata.org/wiki/${q}` }, ...(c.hu ? [{ name: 'Wikipédia (magyar)', url: wikiUrl('hu', c.hu) }] : []), ...(c.en ? [{ name: 'Wikipédia (angol)', url: wikiUrl('en', c.en) }] : []), ...(c.voyage ? [{ name: 'Wikivoyage (angol)', url: wikiUrl('en', c.voyage, 'wikivoyage'), date: vy[0]?.date }] : [])], checked: today(), aiAvailable: Boolean(ai),
  };
}
/** IANA-időzóna a koordinátából: a menetrendi idők így a város helyi ideje szerint látszanak. */
const zone = (lat: number, lon: number): string | null => { try { return tzlookup(lat, lon); } catch { return null; } };
