import type { Price } from '../shared/types.js';

/** Sablonok kiszedése zárójel-párosítással, mert a felsorolások egymásba ágyazott sablonokat tartalmaznak. */
export function templates(src: string): { name: string; args: Record<string, string>; start: number; end: number }[] {
  const out: { name: string; args: Record<string, string>; start: number; end: number }[] = [];
  for (let i = src.indexOf('{{'); i !== -1; i = src.indexOf('{{', i)) {
    let depth = 0, j = i;
    for (; j < src.length; j++) {
      if (src.startsWith('{{', j)) { depth++; j++; } else if (src.startsWith('}}', j)) { depth--; j++; if (!depth) break; }
    }
    if (depth) { i += 2; continue; }
    const parts = splitTop(src.slice(i + 2, j - 1));
    const args: Record<string, string> = {}; let pos = 1;
    for (const p of parts.slice(1)) {
      const eq = p.indexOf('=');
      if (eq > 0 && /^[\s\w-]+$/.test(p.slice(0, eq))) args[p.slice(0, eq).trim().toLowerCase()] = p.slice(eq + 1).trim();
      else args[String(pos++)] = p.trim();
    }
    out.push({ name: parts[0].trim().toLowerCase(), args, start: i, end: j + 1 });
    i = j + 1;
  }
  return out;
}
function splitTop(s: string) {
  const parts: string[] = []; let d = 0, last = 0;
  for (let i = 0; i < s.length; i++) {
    const two = s.slice(i, i + 2);
    if (two === '{{' || two === '[[') { d++; i++; } else if (two === '}}' || two === ']]') { d--; i++; } else if (s[i] === '|' && d === 0) { parts.push(s.slice(last, i)); last = i + 1; }
  }
  parts.push(s.slice(last)); return parts;
}
const ENT: Record<string, string> = { '&nbsp;': ' ', '&amp;': '&', '&ndash;': '–', '&mdash;': '—', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&euro;': '€', '&pound;': '£', '&yen;': '¥', '&deg;': '°', '&eacute;': 'é', '&hellip;': '…', '&minus;': '−', '&thinsp;': ' ', '&ensp;': ' ', '&frac12;': '½' };
export function plain(src: string): string {
  let s = src.replace(/<!--[\s\S]*?-->/g, '').replace(/<ref[^>]*\/>/g, '').replace(/<ref[\s\S]*?<\/ref>/g, '').replace(/<gallery[\s\S]*?<\/gallery>/gi, '');
  // Pénznem- és mértékegység-sablonok értékét megtartjuk, a többi sablon kiesik.
  for (let k = 0; k < 4 && s.includes('{{'); k++) {
    s = s.replace(/\{\{([^{}]*)\}\}/g, (_, b: string) => {
      const p = b.split('|').map((x) => x.trim()), n = p[0].toLowerCase();
      const cur: Record<string, string> = { '€': '€', '£': '£', '¥': '¥', $: '$', euro: '€', yen: '¥', eur: '€', usd: 'US$', gbp: '£', jpy: '¥', chf: 'CHF ', huf: 'HUF ', czk: 'CZK ', pln: 'PLN ', sek: 'SEK ', dkk: 'DKK ', nok: 'NOK ', try: 'TRY ', ron: 'RON ', aud: 'A$', cad: 'C$' };
      if (cur[n] && p[1]) return cur[n] + p[1];
      if (['km', 'm', 'ft', 'mi', 'mile', 'miles', 'kilometer', 'meter'].includes(n) && p[1]) return `${p[1]} ${n}`;
      if (['convert', 'cvt'].includes(n) && p[2]) return `${p[1]} ${p[2]}`;
      if (n === 'marker') return p.find((x) => x.startsWith('name='))?.slice(5) ?? '';
      if (['rint', 'rail-interchange', 'station'].includes(n)) return p[p.length - 1].includes('=') ? '' : p[p.length - 1];
      if (['ill', 'lang', 'nowrap'].includes(n)) return p[n === 'lang' ? 2 : 1] ?? '';
      return '';
    });
  }
  return s.replace(/\[\[(?:file|image|fájl|kép):[^\[\]]*(?:\[\[[^\]]*\]\][^\[\]]*)*\]\]/gi, '')
    .replace(/\[\[(?:[^|\]]*\|)?([^\]]*)\]\]/g, '$1').replace(/\[https?:\S+\s+([^\]]+)\]/g, '$1').replace(/\[https?:\S+\]/g, '')
    .replace(/'{2,}/g, '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/__\w+__/g, '')
    .replace(/&[a-z]+;/gi, (e) => ENT[e.toLowerCase()] ?? e).replace(/^[*#:;]+\s*/gm, '').replace(/[ \t]+/g, ' ').replace(/ +([,.;])/g, '$1').replace(/\n{3,}/g, '\n\n').trim();
}
export interface Section { path: string[]; title: string; level: number; body: string }
/** Szakaszok, mindegyik csak a saját törzsével; a path a szülők címeit is tartalmazza. */
export function sections(src: string): Section[] {
  const out: Section[] = [{ path: [], title: '', level: 1, body: '' }]; const stack: { t: string; l: number }[] = [];
  let last = 0; const re = /^(={2,5})\s*(.+?)\s*\1\s*$/gm; let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    out[out.length - 1].body = src.slice(last, m.index); last = re.lastIndex;
    const l = m[1].length, t = plain(m[2]);
    while (stack.length && stack[stack.length - 1].l >= l) stack.pop();
    stack.push({ t, l }); out.push({ path: stack.map((x) => x.t), title: t, level: l, body: '' });
  }
  out[out.length - 1].body = src.slice(last); return out;
}
/** Egész mondatoknál vág. */
export function trimWords(text: string, max: number): string {
  const t = text.replace(/\s+/g, ' ').trim(); if (t.split(' ').length <= max) return t;
  const s = t.match(/[^.!?]+(?:\.(?=\S)[^.!?]*)*[.!?]+["”)]*\s*/g) ?? [t]; let out = '';
  for (const x of s) { if ((out + x).trim().split(' ').length > max && out) break; out += x; }
  const w = out.trim().split(' '); return w.length > max * 1.4 ? w.slice(0, max).join(' ') + '…' : out.trim();
}
const CUR: [RegExp, string][] = [[/€|\bEUR\b|\beuros?\b/i, 'EUR'], [/£|\bGBP\b/, 'GBP'], [/\bHUF\b|\bFt\b/, 'HUF'], [/\bCHF\b/, 'CHF'], [/\bCZK\b|Kč/, 'CZK'], [/\bPLN\b|zł/, 'PLN'], [/\bSEK\b/, 'SEK'], [/\bDKK\b/, 'DKK'], [/\bNOK\b/, 'NOK'], [/\bRON\b|\blei\b/i, 'RON'], [/\bTRY\b|₺/, 'TRY'], [/¥|\bJPY\b|\byen\b/i, 'JPY'], [/A\$/, 'AUD'], [/C\$/, 'CAD'], [/US\$|\bUSD\b|\$/, 'USD'], [/฿|\bbaht\b/i, 'THB'], [/₹|\bINR\b/, 'INR'], [/₩|\bKRW\b/, 'KRW']];
/** Csak akkor ad árat, ha a szövegben egyértelmű pénznem és szám is szerepel. A felnőtt (első) árat veszi. */
export function parsePrice(text: string | null | undefined): Price | null {
  if (!text) return null; const cur = CUR.find(([re]) => re.test(text)); if (!cur) return null;
  const sym = '(?:€|£|¥|₺|₹|₩|฿|(?:US|A|C)?\\$|\\b[A-Z]{3}\\b|Ft|zł|Kč|euros?)', num = '(\\d{1,3}(?:[ .,]\\d{3})+(?![\\d])|\\d+(?:[.,]\\d{1,2})?)';
  const m = new RegExp(`${sym}\\s*${num}(?:\\s*[–-]\\s*${sym}?\\s*${num})?`).exec(text) ?? new RegExp(`${num}(?:\\s*[–-]\\s*${num})?\\s*${sym}`).exec(text);
  if (!m) return null;
  const n = (s?: string) => { if (!s) return NaN; const x = /[ .,]\d{3}$/.test(s) ? s.replace(/[ .,]/g, '') : s.replace(',', '.'); return Number(x); };
  const a = n(m[1]), b = n(m[2]); if (!Number.isFinite(a) || a <= 0) return null;
  return { min: a, max: Number.isFinite(b) && b > a ? b : a, currency: cur[1] };
}
export const isFree = (t?: string | null) => Boolean(t && /^\W*(free|ingyenes|gratis|no charge|no fee|(admission|entry|entrance)( fee)? (is )?free)\b/i.test(t) && !/\bfor\b|under|children|with/i.test(t.split(/[.,;]/)[0]));
export function freeTimes(t?: string | null): string | null {
  if (!t) return null;
  const s = t.split(/(?<=[.;])\s+|,\s+(?=free)/i).filter((x) => /\bfree\b/i.test(x) && /\b(mon|tue|wed|thu|fri|sat|sun|day|first|last|after|before|month|evening|hour|holiday|(mo|tu|we|th|fr|sa|su)\b)/i.test(x));
  return s.length ? s.join(' ').trim() : null;
}
export const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
export const safeUrl = (u?: string | null): string | null => { if (!u) return null; const s = /^https?:\/\//i.test(u) ? u : /^[\w-]+(\.[\w-]+)+/.test(u) ? `https://${u}` : ''; try { return s && !/\.(jpe?g|png|gif|webp|svg)$|\/\/([\w-]+\.)*(wikipedia|wikimedia|openstreetmap)\.(org|hu)\//i.test(s) ? new URL(s).href : null; } catch { return null; } };

export function airportText(vs: Section[]): string {
  const ps = vs.filter((s) => /^Get in \/ (By )?(plane|air)/i.test(s.path.join(' / '))).flatMap((s) => plain(s.body).split('\n')).filter((x) => x.length > 50);
  const score = (x: string) => (/\b(metro|subway|underground|bus(es)?|trains?|tram|taxis?|shuttle|S-Bahn|U-Bahn)\b/i.test(x) ? 2 : 0) + (/city|cent(re|er)|downtown|minutes/i.test(x) ? 1 : 0) + (parsePrice(x) ? 2 : 0);
  const rated = ps.map((x, i) => ({ x, i, s: score(x) - (/hours? (out|away)|if no flight|other airports?|budget airlines?|airports are/i.test(x) ? 9 : 0) })).filter((v) => v.s > -2).sort((a, b) => b.s - a.s || a.i - b.i);
  const good = rated.filter((v) => v.s >= 3); return (good.length ? good : rated.slice(0, 3)).map((v) => v.x).join(' ');
}
