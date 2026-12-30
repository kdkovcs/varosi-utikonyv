import type { Place, SpecGroup, Specialty, Text } from '../shared/types.js';
import { toHungarian } from './ai.js';
import { core } from './city.js';
import { cached } from './http.js';
import { norm, plain, sections } from './text.js';
import { article, imageOf, images, intros, qid, sparql, titleIds, voyage } from './wiki.js';
import { food, isDish, listings, shops } from './places.js';

const FOOD = ['Q2095', 'Q40050'];
/** Gyakori ételosztályok az országos lekérdezéshez; ott a teljes osztályfa bejárása túl lassú lenne. */
const FOOD_DIRECT = ['Q746549', 'Q19861951', 'Q2095', 'Q40050', 'Q182940', 'Q10943', 'Q7802', 'Q477248', 'Q13276', 'Q41415', 'Q28803', 'Q282', 'Q44', 'Q56139', 'Q154', 'Q178'];
const PRODUCT = ['Q28823', 'Q11460', 'Q45621', 'Q161439', 'Q2207288', 'Q130693', 'Q11469', 'Q231250', 'Q34379', 'Q3172759'];
const CULTURE = ['Q132241', 'Q11639', 'Q188451', 'Q82821', 'Q59198'];
const v = (a: string[]) => a.map((x) => `wd:${x}`).join(' ');
const body = `?i wikibase:sitelinks ?sl. OPTIONAL{?i wdt:P18 ?im} OPTIONAL{?i rdfs:label ?h FILTER(LANG(?h)="hu")} OPTIONAL{?i rdfs:label ?e FILTER(LANG(?e)="en")} OPTIONAL{?i wdt:P1705 ?nat} OPTIONAL{?i wdt:P1843 ?nat} OPTIONAL{?a schema:about ?i; schema:isPartOf <https://hu.wikipedia.org/>; schema:name ?ht} OPTIONAL{?b schema:about ?i; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?et} OPTIONAL{?i wdt:P527|wdt:P186 ?g. ?g rdfs:label ?gl FILTER(LANG(?gl)="hu")} OPTIONAL{?i wdt:P31|wdt:P279 ?k. ?k rdfs:label ?kl FILTER(LANG(?kl)="en")}`;
const sel = `SELECT ?i ?pl ?sl ?root (SAMPLE(?im) AS ?img) (SAMPLE(?h) AS ?hu) (SAMPLE(?e) AS ?en) (SAMPLE(?nat) AS ?orig) (SAMPLE(?ht) AS ?huT) (SAMPLE(?et) AS ?enT) (GROUP_CONCAT(DISTINCT ?gl;separator="|") AS ?ing) (GROUP_CONCAT(DISTINCT ?kl;separator="|") AS ?kinds)`;
const near = (places: string[], roots: string[], rel = 'wdt:P495|wdt:P1071|wdt:P2341') => `${sel} WHERE { hint:Query hint:optimizer "None". VALUES ?pl {${v(places)}} ?i ${rel} ?pl. ?i wikibase:sitelinks ?s0. FILTER(?s0>=1) ?i wdt:P31|wdt:P279 ?c0. ?c0 wdt:P279* ?root. FILTER(?root IN (${roots.map((x) => `wd:${x}`).join(',')})) ${body} } GROUP BY ?i ?pl ?sl ?root LIMIT 300`;
const country = (c: string, cls: string[], min: number) => `${sel} WHERE { hint:Query hint:optimizer "None". { SELECT DISTINCT ?i ?root WHERE { ?i wdt:P495|wdt:P2341 wd:${c}. ?i wikibase:sitelinks ?s. FILTER(?s>=${min}) ?i wdt:P31|wdt:P279 ?c0. ?c0 wdt:P279? ?root. FILTER(?root IN (${cls.map((x) => `wd:${x}`).join(',')})) } ORDER BY DESC(?s) LIMIT 90 } BIND(wd:${c} AS ?pl) ${body} } GROUP BY ?i ?pl ?sl ?root`;

const FOODISH = /food|dish|cuisine|dessert|cake|pastry|bread|soup|stew|drink|beverage|wine|beer|cheese|sausage|sandwich|snack|confection|sweet|meat|sauce|salad|rice|noodle|coffee|tea\b|liqueur|pancake|dumpling|doughnut|torte|schnitzel|pasta|seafood|fruit|vegetable|spirit|condiment|ice cream/i;
const foodType = (k: string) => (/soup|stew|rice dish/i.test(k) ? 'Hagyományos étel' : /drink|beverage|wine|beer|liqueur|spirit|coffee|cocktail|juice/i.test(k) ? 'Ital' : /dessert|cake|sweet|tart\b|custard|pudding|muffin|confection|biscuit|cookie|doughnut|ice cream|torte/i.test(k) ? 'Desszert és sütemény' : /bread|pastry|baked|bun|roll/i.test(k) ? 'Péksütemény' : /cheese|sausage|ham|ingredient|condiment|spice|oil|sauce|meat product|honey|cultivar/i.test(k) ? 'Alapanyag' : /street food|sandwich|fast food|snack/i.test(k) ? 'Street food' : 'Hagyományos étel');
const prodType = (k: string) => (/ceramic|porcelain|pottery|tile|earthenware/i.test(k) ? 'Kerámia' : /textile|lace|fabric|carpet|embroid/i.test(k) ? 'Textília' : /cloth|costume|garment|dress|hat|shoe|footwear|shawl|accessor/i.test(k) ? 'Viselet és kiegészítő' : /jewel/i.test(k) ? 'Ékszer' : /instrument/i.test(k) ? 'Hangszer' : 'Kézműves termék');
const cultType = (k: string) => (/festival|carnival|event|holiday|celebration/i.test(k) ? 'Fesztivál és esemény' : /dance/i.test(k) ? 'Tánc' : /music|song/i.test(k) ? 'Zene' : /craft/i.test(k) ? 'Kézműves mesterség' : 'Hagyomány');

export const specialties = (q: string, ai: string) => cached(`spec:${q}:${Boolean(ai)}`, 216e5, async (): Promise<{ items: Specialty[]; warnings: string[] }> => {
  const c = await core(q), cq = c.country.id, local = [q, ...c.regions.map((r) => r.q)]; const warnings: string[] = [];
  const venues = Promise.all([food(q, '').then((r) => r.items).catch(() => [] as Place[]), shops(q, '').then((r) => r.items).catch(() => [] as Place[])]);
  const run = (group: SpecGroup, query: string, what: string) => sparql(query).then((r) => r.map((x) => ({ ...x, group }) as Record<string, string>)).catch((e) => { console.error(what, e.message); warnings.push(what); return [] as Record<string, string>[]; });
  const [a, b, d, e, f, vy, art, ls] = await Promise.all([
    run('food', near(local, FOOD), 'helyi ételek'), run('food', country(cq, FOOD_DIRECT, 8), 'országos ételek'),
    run('product', near(local, PRODUCT), 'helyi termékek').then(async (x) => [...x, ...(await run('product', country(cq, PRODUCT, 4), 'országos termékek'))]), run('culture', near(local, CULTURE), 'helyi hagyományok').then(async (x) => [...x, ...(await run('culture', near([q], ['Q132241', 'Q82821'], 'wdt:P276|wdt:P131'), 'helyi fesztiválok'))]),
    run('culture', country(cq, ['Q11639', 'Q188451', 'Q3172759', 'Q1153484', 'Q82821', 'Q59198'], 12), 'országos hagyományok'),
    c.voyage ? voyage(c.voyage).catch(() => []) : [], c.en ? article('en', c.en).catch(() => []) : [], listings(c),
  ]);
  // A Wikivoyage városoldalán névvel felsorolt ételek és italok
  const dishes = ls.filter(isDish), dq = dishes.map((l) => l.place.wikidata).filter((x): x is string => Boolean(x));
  const g = dq.length ? await run('food', `${sel} WHERE { VALUES ?i {${v(dq)}} OPTIONAL{?i wdt:P495 ?o} BIND(IF(BOUND(?o),?o,wd:${q}) AS ?pl) BIND(wd:Q2095 AS ?root) ${body} } GROUP BY ?i ?pl ?sl ?root`, 'a városkalauz ételei') : [];
  // A kalauz evés-ivás szakaszaiban kiemelt nevek közül azok az ételek, amelyek eredete a Wikidata szerint ez a város, régió vagy ország
  const names = vy.flatMap((p) => sections(p.text)).filter((x) => /^(Eat|Drink)/.test(x.path[0] ?? '')).flatMap((x) => [...x.body.matchAll(/'{2,3}([^'\n[\]{}|]{3,40})'{2,3}|\[\[(?:w:)?([^|\]:]{3,40})(?:\|[^\]]*)?\]\]/g)].map((m) => (m[1] ?? m[2]).trim().replace(/[.:,]$/, ''))).filter((x) => /^\p{L}/u.test(x));
  const mined = (await titleIds([...new Set(names)].slice(0, 200).map((x) => x.charAt(0).toUpperCase() + x.slice(1))).catch(() => [] as string[])).filter((x) => !dq.includes(x));
  const h = mined.length ? (await run('food', `${sel} WHERE { VALUES ?i {${v(mined)}} VALUES ?pl {${v([...local, cq])}} ?i wdt:P495|wdt:P1071|wdt:P2341 ?pl. BIND(wd:Q2095 AS ?root) ${body} } GROUP BY ?i ?pl ?sl ?root`, 'a városkalauz ételei')).filter((x) => FOODISH.test(x.kinds ?? '')).map((x): Record<string, string> => ({ ...x, wvm: '1' })) : [];
  const cityText = ` ${norm([...vy.map((p) => plain(p.text)), ...art.map((s) => s.text)].join(' '))} `;
  const rank = { city: 0, region: 1, country: 2 }; const by = new Map<string, { r: Record<string, string>; s: Specialty }>();
  for (const r of [...a, ...h, ...b, ...g, ...d, ...e, ...f]) {
    const id = qid(r.i), pl = qid(r.pl), level = pl === q ? 'city' : pl === cq ? 'country' : 'region', label0 = r.hu ?? r.en, name = label0 && label0.charAt(0).toUpperCase() + label0.slice(1); if (!name || /^(Q\d+$|\d|[IVXLC]+\.\s)/.test(name)) continue;
    const k = r.kinds ?? ''; if (dq.includes(id) && !FOODISH.test(k)) continue; if (/restaurant|company|brand|enterprise|organi[sz]ation|building|museum|album|film|brewery|business|street|venue|edition|recurring sporting|sports/i.test(k)) continue;
    if (level === 'region' && pl !== cq && !c.regions.some((x) => x.q === pl) && !dq.includes(id)) continue;
    if (r.group === 'culture' && level === 'country' && /music/i.test(k) && !/folk|traditional|dance/i.test(k)) continue;
    const old = by.get(id); if (old && rank[old.s.level] <= rank[level]) continue;
    const names = [r.en, r.orig, r.hu].filter(Boolean).map(norm).filter((x) => x.length > 3), group = r.group as SpecGroup;
    by.set(id, { r, s: { id: `wd-${id}`, group, type: group === 'food' ? foodType(k + '|' + (r.root === 'http://www.wikidata.org/entity/Q40050' ? 'drink' : '')) : group === 'product' ? prodType(k) : cultType(k), name, original: r.orig ?? r.en ?? name, nameHu: r.hu ?? null, level, mentioned: Boolean(r.wvm) || names.some((x) => cityText.includes(` ${x} `) || cityText.includes(` ${x}s `)), desc: null, image: null, ingredients: (r.ing ?? '').split('|').filter(Boolean).slice(0, 8), origin: level === 'city' ? c.name : level === 'region' ? c.regions.find((x) => x.q === pl)?.name ?? null : c.country.labels?.hu?.value ?? null, placeIds: [], fame: Number(r.sl), sources: [{ name: 'Wikidata', url: `https://www.wikidata.org/wiki/${id}` }] } });
  }
  for (const l of dishes) {
    const p = l.place; if (p.wikidata && !by.has(p.wikidata)) continue; const hit = p.wikidata ? by.get(p.wikidata) : [...by.values()].find((x) => [x.s.name, x.s.original].some((n) => norm(n) === norm(p.name)));
    const src = { name: 'Wikivoyage', url: p.sources[0].url, date: p.sources[0].date };
    if (hit) { hit.s.mentioned = true; hit.s.sources.push(src); if (hit.s.level === 'region' && !hit.s.origin) hit.s.level = 'city'; hit.s.desc = p.desc; continue; }
    const id = p.wikidata ?? p.id; by.set(id, { r: { en: p.name, img: p.tags.find((t) => t.startsWith('img:'))?.slice(4) ?? '', wv: '1' }, s: { id: `sp-${id}`, group: 'food', type: l.kind === 'drink' ? 'Ital' : foodType(p.desc?.text ?? ''), name: p.name, original: p.name, nameHu: null, level: 'city', mentioned: true, desc: p.desc, image: null, ingredients: [], origin: null, placeIds: [], fame: 0, sources: [src] } });
  }
  const score = (s: Specialty) => (s.mentioned ? 100 : 0) + (s.level === 'city' ? 80 : s.level === 'region' ? 45 : 0) + Math.min(s.fame, 60);
  const per: Record<string, number> = {}; const cap = { food: 48, product: 30, culture: 36 };
  const list = [...by.values()].filter((x) => x.r.enT || x.r.huT || (x.r.img && x.s.group === 'food') || x.r.wv).sort((x, y) => score(y.s) - score(x.s)).filter((x) => (per[x.s.group] = (per[x.s.group] ?? 0) + 1) <= cap[x.s.group]);
  const [fo, sh] = await venues;
  const [im, hu, en] = await Promise.all([
    images(list.map((x) => x.r.img ?? '').filter(Boolean)).catch(() => new Map()), intros('hu', list.map((x) => x.r.huT).filter(Boolean), 70).catch(() => new Map<string, Text>()), intros('en', list.map((x) => x.r.enT).filter(Boolean), 70).catch(() => new Map<string, Text>()),
  ]);
  const has = (p: Place, ns: string[]) => { const t = ` ${norm([p.name, p.desc?.text ?? '', p.cuisine.join(' '), p.tags.join(' ')].join(' '))} `; return ns.some((x) => t.includes(` ${x} `)); };
  const TAG: Record<string, RegExp> = { Kerámia: /shop:(pottery|porcelain)|craft:pottery/, Ékszer: /shop:jewelry|craft:(jeweller|goldsmith)/, 'Kézműves termék': /shop:(craft|crafts|gift|glass)|craft:(handicraft|glassblower|basket_maker)/, Textília: /craft:(weaver|embroiderer)/, 'Viselet és kiegészítő': /shop:leather|craft:(leather|shoemaker)/ };
  const items = list.map(({ r, s }) => {
    const t = (r.huT && hu.get(r.huT)) || s.desc || (r.enT && en.get(r.enT)) || null, ns = [r.en, r.orig, r.hu].filter(Boolean).map(norm).filter((x) => x.length > 3);
    const src = s.group === 'food' ? [...fo, ...sh.filter((p) => p.category === 'market')] : sh; let hits = src.filter((p) => has(p, ns));
    if (!hits.length && s.group === 'product' && TAG[s.type]) hits = sh.filter((p) => p.tags.some((x) => TAG[s.type].test(x)));
    return { ...s, image: imageOf(im, r.img), desc: t ? { ...t } : null, placeIds: hits.slice(0, 6).map((p) => p.id), sources: t && t.source === 'Wikipédia' ? [...s.sources, { name: 'Wikipédia', url: t.url }] : s.sources };
  });
  await toHungarian(ai, items.map((i) => i.desc)); return { items, warnings };
});
