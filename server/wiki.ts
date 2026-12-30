import type { Img, Text } from '../shared/types.js';
import { cached, chunk, getJson, pool } from './http.js';
import { plain, trimWords } from './text.js';

const DAY = 864e5;
const api = (host: string, params: Record<string, string>) => `https://${host}/w/api.php?${new URLSearchParams({ format: 'json', formatversion: '2', maxlag: '10', ...params })}`;
export const wikiUrl = (lang: string, title: string, site = 'wikipedia') => `https://${lang}.${site}.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`;

export async function sparql(query: string, timeout = 28000, retries = 0): Promise<Record<string, string>[]> {
  const r = await getJson<any>('https://query.wikidata.org/sparql', { service: 'Wikidata', timeout, retries, init: { method: 'POST', body: new URLSearchParams({ query }), headers: { Accept: 'application/sparql-results+json' } } });
  return r.results.bindings.map((b: any) => Object.fromEntries(Object.entries(b).map(([k, v]: any) => [k, v.value])));
}
export const qid = (uri: string) => uri.slice(uri.lastIndexOf('/') + 1);
export async function entities(ids: string[], props = 'labels|descriptions|claims|sitelinks|aliases', languages = 'hu|en|mul'): Promise<Record<string, any>> {
  const parts = await pool(chunk([...new Set(ids)], 50), 3, (c) => getJson(api('www.wikidata.org', { action: 'wbgetentities', ids: c.join('|'), props, languages, languagefallback: '1' }), { service: 'Wikidata' }));
  return Object.assign({}, ...parts.map((p: any) => p?.entities ?? {}));
}
export const claims = (e: any, p: string): any[] => {
  const all = (e?.claims?.[p] ?? []).filter((c: any) => c.rank !== 'deprecated' && c.mainsnak.datavalue && !c.qualifiers?.P582);
  const pref = all.filter((c: any) => c.rank === 'preferred'); return (pref.length ? pref : all).map((c: any) => c.mainsnak.datavalue.value);
};
export const label = (e: any, l = 'hu'): string => e?.labels?.[l]?.value ?? e?.labels?.en?.value ?? e?.labels?.mul?.value ?? e?.id ?? '';
export const searchEntities = (q: string, lang: string) => getJson<any>(api('www.wikidata.org', { action: 'wbsearchentities', search: q, language: lang, uselang: 'hu', type: 'item', limit: '20' }), { service: 'Wikidata' }).then((r) => (r.search ?? []) as { id: string }[]);

/** Bevezetők több szócikkhez. */
export async function intros(lang: string, titles: string[], words = 60): Promise<Map<string, Text>> {
  const out = new Map<string, Text>();
  await pool(chunk([...new Set(titles)], 20), 3, async (c) => {
    const r = await getJson<any>(api(`${lang}.wikipedia.org`, { action: 'query', prop: 'extracts', exintro: '1', explaintext: '1', exlimit: '20', redirects: '1', titles: c.join('|') }), { service: 'Wikipédia' });
    const alias = new Map<string, string>(); for (const x of [...(r.query?.normalized ?? []), ...(r.query?.redirects ?? [])]) alias.set(x.to, x.from);
    for (const p of r.query?.pages ?? []) {
      const text = trimWords((p.extract ?? '').replace(/\((?:[^()]*(?:ejtsd|listen|IPA|pronounced)[^()]*)\)/g, ''), words); if (text.length < 40) continue;
      const v: Text = { text, lang, source: 'Wikipédia', url: wikiUrl(lang, p.title) };
      out.set(p.title, v); let t = p.title; for (let k = 0; k < 3 && alias.has(t); k++) { t = alias.get(t)!; out.set(t, v); }
    }
  });
  return out;
}
export async function article(lang: string, title: string): Promise<{ title: string; text: string }[]> {
  const r = await getJson<any>(api(`${lang}.wikipedia.org`, { action: 'query', prop: 'extracts', explaintext: '1', exsectionformat: 'wiki', redirects: '1', titles: title }), { service: 'Wikipédia' });
  const src: string = r.query?.pages?.[0]?.extract ?? ''; const out: { title: string; text: string }[] = []; let cur = { title: '', text: '' }; let parent = '';
  for (const line of src.split('\n')) {
    const m = /^(={2,4})\s*(.+?)\s*\1$/.exec(line);
    if (m) { out.push(cur); if (m[1].length === 2) parent = m[2]; cur = { title: m[1].length === 2 ? m[2] : `${parent} / ${m[2]}`, text: '' }; } else cur.text += line + '\n';
  }
  out.push(cur); return out.filter((s) => s.text.trim().length > 80);
}
/** Wikivoyage városoldal és a kerületi aloldalak nyers szövege. */
export const voyage = (title: string) => cached(`voyage:${title}`, DAY, async () => {
  const pages: { title: string; text: string; date: string }[] = [];
  const add = (r: any) => { for (const p of r?.query?.pages ?? []) { const rev = p.revisions?.[0]; if (rev) pages.push({ title: p.title, text: rev.slots.main.content, date: rev.timestamp.slice(0, 10) }); } };
  const base = { action: 'query', prop: 'revisions', rvprop: 'content|timestamp', rvslots: 'main' };
  add(await getJson(api('en.wikivoyage.org', { ...base, titles: title, redirects: '1' }), { service: 'Wikivoyage' }));
  try {
    const l = await getJson<any>(api('en.wikivoyage.org', { action: 'query', list: 'allpages', apprefix: `${title}/`, apfilterredir: 'nonredirects', aplimit: '40' }), { service: 'Wikivoyage' });
    const subs: string[] = (l.query?.allpages ?? []).map((p: any) => p.title).filter((t: string) => !/itinerar|phrasebook/i.test(t));
    await pool(chunk(subs, 8), 3, async (c) => add(await getJson(api('en.wikivoyage.org', { ...base, titles: c.join('|') }), { service: 'Wikivoyage' })));
  } catch { /* az aloldalak hiánya nem akasztja meg a főoldalt */ }
  return pages;
});
/** Commons-képek bélyegképe, szerzője és licence. */
export async function images(files: string[]): Promise<Map<string, Img>> {
  const out = new Map<string, Img>(); const clean = [...new Set(files.map(fileName).filter((f) => f && !/\.(svg|pdf|ogv|webm|tiff?)$/i.test(f)))];
  await pool(chunk(clean, 50), 3, async (c) => {
    const r = await getJson<any>(api('commons.wikimedia.org', { action: 'query', prop: 'imageinfo', iiprop: 'url|extmetadata', iiextmetadatafilter: 'Artist|LicenseShortName', iiurlwidth: '500', titles: c.map((f) => `File:${f}`).join('|') }), { service: 'Wikimedia Commons' });
    for (const p of r.query?.pages ?? []) {
      const i = p.imageinfo?.[0]; if (!i?.thumburl) continue;
      const artist = plain(i.extmetadata?.Artist?.value ?? '').replace(/\s+/g, ' ').slice(0, 80), lic = i.extmetadata?.LicenseShortName?.value ?? '';
      out.set(norm(p.title), { thumb: i.thumburl, large: i.thumburl.replace(/\/500px-/, '/1280px-'), page: i.descriptionurl, credit: [artist, lic].filter(Boolean).join(', ') || 'Wikimedia Commons' });
    }
  });
  return out;
}
export const fileName = (s: string) => { let f = s; try { f = decodeURIComponent(s); } catch { /* marad az eredeti */ } return f.replace(/^.*(?:Special:FilePath\/|File:)/i, '').replace(/_/g, ' ').split(/[?#]/)[0].trim(); };
const norm = (t: string) => { const f = fileName(t); return f.charAt(0).toUpperCase() + f.slice(1); };
export const imageOf = (m: Map<string, Img>, f?: string | null) => (f ? m.get(norm(f)) ?? null : null);

/** Angol Wikipédia-címek Wikidata-azonosítói; a nem létező címek kimaradnak. */
export async function titleIds(titles: string[]): Promise<string[]> {
  const out: string[] = [];
  await pool(chunk([...new Set(titles)], 50), 3, async (c) => { const r = await getJson<any>(api('en.wikipedia.org', { action: 'query', prop: 'pageprops', ppprop: 'wikibase_item', redirects: '1', titles: c.join('|') }), { service: 'Wikipédia' }); for (const p of r.query?.pages ?? []) if (p.pageprops?.wikibase_item) out.push(p.pageprops.wikibase_item); });
  return [...new Set(out)];
}
