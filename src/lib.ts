import type { Place, Price } from '../shared/types';
import type { Stop, CityState } from './store';
import { CATS } from './icons';

export const dist = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) => { const r = Math.PI / 180, x = (b.lon - a.lon) * r * Math.cos(((a.lat + b.lat) / 2) * r), y = (b.lat - a.lat) * r; return Math.sqrt(x * x + y * y) * 6371000; };
/** Légvonalból becsült menetidő percben: 1,3-as kerülőút-szorzó, gyalog 4,7 km/h, kerékpárral 14 km/h. */
export const estimate = (m: number, mode: 'walk' | 'bike' = 'walk') => Math.max(1, Math.round((m * 1.3) / (mode === 'walk' ? 78 : 233)));
const nf = (d: number) => new Intl.NumberFormat('hu-HU', { maximumFractionDigits: d });
export const fDist = (m: number) => (m < 950 ? `${Math.round(m / 10) * 10} m` : `${nf(1).format(m / 1000)} km`);
export const fMin = (min: number) => { const m = Math.round(min); return m < 60 ? `${m} perc` : `${Math.floor(m / 60)} óra${m % 60 ? ` ${m % 60} perc` : ''}`; };
export const fMoney = (n: number, c: string) => { try { return new Intl.NumberFormat('hu-HU', { style: 'currency', currency: c, maximumFractionDigits: n % 1 ? 2 : 0 }).format(n); } catch { return `${nf(2).format(n)} ${c}`; } };
export const fPrice = (p: Price) => (p.max > p.min ? `${nf(2).format(p.min)}–${fMoney(p.max, p.currency)}` : fMoney(p.min, p.currency));
export const fNum = (n: number) => nf(0).format(n);
export const fDate = (d: string, o: Intl.DateTimeFormatOptions = { year: 'numeric', month: 'short', day: 'numeric' }) => { const x = new Date(`${d.slice(0, 10)}T12:00:00`); return isNaN(+x) ? d : x.toLocaleDateString('hu-HU', o); };
export const LEVEL = { 1: 'Kedvező árú', 2: 'Középkategória', 3: 'Prémium' } as const;
export const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export const matches = (p: { name: string; altNames?: string[] }, q: string) => { const n = norm(q.trim()); return !n || [p.name, ...(p.altNames ?? [])].some((x) => norm(x).includes(n)); };
const D: Record<string, string> = { Mo: 'H', Tu: 'K', We: 'Sze', Th: 'Cs', Fr: 'P', Sa: 'Szo', Su: 'V', PH: 'ünnepnap', SH: 'iskolai szünet', off: 'zárva', closed: 'zárva', sunrise: 'napkelte', sunset: 'napnyugta', Jan: 'jan.', Feb: 'febr.', Mar: 'márc.', Apr: 'ápr.', May: 'máj.', Jun: 'jún.', Jul: 'júl.', Aug: 'aug.', Sep: 'szept.', Oct: 'okt.', Nov: 'nov.', Dec: 'dec.', week: 'hét', easter: 'húsvét' };
export const fHours = (h: string) => (h.trim() === '24/7' ? 'éjjel-nappal' : h.replace(/\b([A-Z][a-z]{1,2}|PH|SH|off|closed|sunrise|sunset|week|easter)\b/g, (x) => D[x] ?? x).replace(/\s*;\s*/g, '; '));

type OH = { getOpenIntervals(a: Date, b: Date): [Date, Date, boolean, string | undefined][] };
let Lib: any; const memo = new Map<string, OH | null>();
export const loadHours = async () => { Lib ??= ((await import('opening_hours')) as any).default; };
function oh(p: Place, cc: string | null): OH | null {
  if (!Lib || !p.hours) return null; const k = `${p.hours}|${cc}`;
  if (!memo.has(k)) { let v: OH | null = null; try { v = new Lib(p.hours, { lat: p.lat, lon: p.lon, address: { country_code: cc ?? '', state: '' } }); } catch { try { v = new Lib(p.hours.replace(/;?\s*(PH|SH)[^;]*/g, '') || 'x', null); } catch { v = null; } } memo.set(k, v); }
  return memo.get(k)!;
}
/** Nyitvatartási sávok a nap perceiben. null = nincs gépileg értelmezhető adat, [] = zárva. */
export function openOn(p: Place, date: string, cc: string | null): [number, number][] | null {
  const o = oh(p, cc); if (!o) return null; const a = new Date(`${date}T00:00:00`), b = new Date(+a + 864e5); if (isNaN(+a)) return null;
  try { return o.getOpenIntervals(a, b).filter((x) => !x[2]).map(([s, e]) => [(+s - +a) / 6e4, (+e - +a) / 6e4]); } catch { return null; }
}
export const hhmm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(Math.round(m % 60)).padStart(2, '0')}`;
export const toMin = (s: string) => { const [h, m] = s.split(':').map(Number); return h * 60 + (m || 0); };
export const minutesFor = (p: Place, st: CityState) => st.durations[p.id] ?? CATS[p.category].minutes;

export interface Slot { stop: Stop; travel: number | null; meters: number | null; arrive: number; leave: number; warn: string | null }
export function schedule(stops: Stop[], start: string, date: string | undefined, from: { lat: number; lon: number } | null, get: (id: string) => Place | undefined, cc: string | null): Slot[] {
  let t = toMin(start || '09:00'), at = from; const out: Slot[] = [];
  for (const s of stops) {
    const here = s.lat != null && s.lon != null ? { lat: s.lat, lon: s.lon } : null, m = at && here ? dist(at, here) : null, travel = m == null ? null : estimate(m, 'walk');
    let arrive = t + (travel ?? 0), warn: string | null = null; if (s.at) { const f = toMin(s.at); if (arrive > f + 5) warn = `A becsült érkezés ${hhmm(arrive)}, később a megadott időpontnál.`; arrive = Math.max(arrive, f); }
    const p = s.ref ? get(s.ref) : undefined, iv = p && date ? openOn(p, date, cc) : null;
    if (iv && !iv.length) warn = 'Ezen a napon a nyitvatartási adat szerint zárva van.'; else if (iv && !iv.some(([a, b]) => arrive >= a - 1 && arrive + Math.min(s.dur, 30) <= b)) warn = `Ebben az időben zárva: nyitva ${iv.map(([a, b]) => `${hhmm(a)}–${hhmm(b)}`).join(', ')}.`;
    out.push({ stop: s, travel, meters: m, arrive, leave: arrive + s.dur, warn }); t = arrive + s.dur; if (here) at = here;
  }
  return out;
}
/** Sorrend-optimalizálás: séta és várakozás minimalizálása, a zárva tartás és a rögzített időpontok büntetésével. */
export function optimize(stops: Stop[], cost: (o: Stop[]) => number): Stop[] {
  let best = [...stops], c = cost(best);
  for (let changed = true, n = 0; changed && n < 40; n++) {
    changed = false;
    for (let i = 0; i < best.length; i++) for (let j = 0; j < best.length; j++) {
      if (i === j) continue; const moved = [...best]; moved.splice(j, 0, ...moved.splice(i, 1)); const rev = i < j ? [...best.slice(0, i), ...best.slice(i, j + 1).reverse(), ...best.slice(j + 1)] : null;
      for (const o of rev ? [moved, rev] : [moved]) { const k = cost(o); if (k < c - 0.01) { best = o; c = k; changed = true; } }
    }
  }
  return best;
}
export const planCost = (sl: Slot[]) => sl.reduce((s, x, i) => s + (x.travel ?? 0) + (x.warn ? 180 : 0) + Math.max(0, x.arrive - (x.travel ?? 0) - (i ? sl[i - 1].leave : x.arrive)) * 0.5, 0);
export const gmaps = (pts: { lat: number; lon: number }[], mode: string) => { const f = (p: { lat: number; lon: number }) => `${p.lat},${p.lon}`; const u = new URL('https://www.google.com/maps/dir/'); u.searchParams.set('api', '1'); if (pts.length > 1) u.searchParams.set('origin', f(pts[0])); u.searchParams.set('destination', f(pts[pts.length - 1])); if (pts.length > 2) u.searchParams.set('waypoints', pts.slice(1, -1).map(f).join('|')); u.searchParams.set('travelmode', { walk: 'walking', bike: 'bicycling', car: 'driving', transit: 'transit' }[mode] ?? 'walking'); return u.href; };
export const reviewsUrl = (name: string, city: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${name}, ${city}`)}`;
export const platforms = (q: string) => [{ name: 'GetYourGuide', url: `https://www.getyourguide.com/s/?q=${encodeURIComponent(q)}` }, { name: 'Viator', url: `https://www.viator.com/searchResults/all?text=${encodeURIComponent(q)}` }, { name: 'Tiqets', url: `https://www.tiqets.com/en/search?q=${encodeURIComponent(q)}` }];
export const isoDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
