import { get as idbGet, set as idbSet } from 'idb-keyval';
import { useSyncExternalStore } from 'react';
import type { City, CityHit, Config, Place, Program, Specialty, Transport } from '../shared/types';
import { isoDay } from './lib';

export interface Lodging { name: string; address: string; lat: number; lon: number }
export interface Stop { key: string; ref: string | null; title: string; lat: number | null; lon: number | null; at: string; dur: number; note: string; meal: boolean }
export interface Day { id: string; date: string; start: string; stops: Stop[] }
export interface CardEntry { id: string; name: string; price: number | null; currency: string; covers: string[]; transit: number | null }
export interface CityState { hit: CityHit; from: string; to: string; lodging: Lodging | null; favs: string[]; visited: string[]; want: string[]; done: string[]; days: Day[]; durations: Record<string, number>; prices: Record<string, { v: number; c: string }>; notes: string; cards: CardEntry[] }
export interface DataMap { city: City; sights: Place[]; food: Place[]; shops: Place[]; specialties: { items: Specialty[]; warnings: string[] }; transport: Transport & { warnings: string[] }; programs: { items: Program[]; warnings: string[] } }
export type Key = keyof DataMap;
export const KEYS: Key[] = ['city', 'sights', 'food', 'specialties', 'shops', 'transport', 'programs'];
export const KEY_LABEL: Record<Key, string> = { city: 'Városismertető', sights: 'Nevezetességek', food: 'Éttermek és kávézók', specialties: 'Helyi különlegességek', shops: 'Üzletek és piacok', transport: 'Közlekedés', programs: 'Programok' };
export interface Entry<T> { status: 'idle' | 'loading' | 'ready' | 'error'; data: T | null; at: number; hu: boolean; error: string | null; translating: boolean; warnings: string[] }
type Data = { [K in Key]: Entry<DataMap[K]> };
interface State { ready: boolean; q: string | null; cities: Record<string, CityState>; data: Data; config: Config; online: boolean; toast: string | null }
const none = (): Entry<any> => ({ status: 'idle', data: null, at: 0, hu: false, error: null, translating: false, warnings: [] });
const empty = () => Object.fromEntries(KEYS.map((k) => [k, none()])) as unknown as Data;
let state: State = { ready: false, q: null, cities: {}, data: empty(), config: { transit: false, ai: false, viator: false, googleRatings: false }, online: navigator.onLine, toast: null };
const subs = new Set<() => void>(); const set = (p: Partial<State>) => { state = { ...state, ...p }; subs.forEach((f) => f()); };
export const useStore = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => state);
export const getState = () => state;
let tt: ReturnType<typeof setTimeout>; export const toast = (t: string) => { set({ toast: t }); clearTimeout(tt); tt = setTimeout(() => set({ toast: null }), 3500); };

let st: ReturnType<typeof setTimeout>; const persist = () => { clearTimeout(st); st = setTimeout(flush, 250); };
const flush = () => { clearTimeout(st); if (state.ready) idbSet('user', { q: state.q, cities: state.cities }).catch(() => toast('A mentés nem sikerült: a böngésző nem enged helyi tárolást.')); };
addEventListener('pagehide', flush); addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && flush());
addEventListener('online', () => { set({ online: true }); if (state.q) KEYS.forEach((k) => state.data[k].status === 'error' && load(k)); }); addEventListener('offline', () => set({ online: false }));

export class ApiError extends Error { constructor(m: string, public status: number) { super(m); } }
export async function api<T>(path: string): Promise<T> {
  let r: Response; try { r = await fetch(`/api/${path}`, { signal: AbortSignal.timeout(130000) }); } catch { throw new ApiError(navigator.onLine ? 'A kérés nem ért célba. Próbáld újra.' : 'Ehhez internetkapcsolat kell.', 0); }
  const b = await r.json().catch(() => null); if (!r.ok) throw new ApiError(b?.error ?? `Hiba (${r.status})`, r.status); return b as T;
}
const WEEK = 7 * 864e5; const patch = <K extends Key>(k: K, p: Partial<Entry<DataMap[K]>>) => set({ data: { ...state.data, [k]: { ...state.data[k], ...p } } });
const cfgReady = { p: null as Promise<void> | null };
export async function load(k: Key, force = false) {
  const q = state.q; if (!q) return; const id = `data:${q}:${k}`, still = () => state.q === q; const cur = state.data[k];
  if (!cur.data) { const c = (await idbGet(id).catch(() => null)) as Entry<any> | null; if (!still()) return; if (c?.data) patch(k, { ...c, status: 'ready', error: null, translating: false }); }
  await cfgReady.p; if (!still()) return; const now = state.data[k], fresh = now.data && Date.now() - now.at < (now.warnings?.length ? 36e5 : WEEK) && !force;
  const c = state.cities[q]; const extra = `${force ? `&refresh=${new Date().toISOString().slice(0, 10)}` : ''}${k === 'programs' && c.from && c.to ? `&from=${c.from}&to=${c.to}` : ''}`;
  if (fresh && (now.hu || !state.config.ai)) return;
  const save = async (raw: any, hu: boolean) => { if (!still()) return; const warnings: string[] = raw?.warnings ?? [], data = k === 'sights' || k === 'food' || k === 'shops' ? raw.items : raw; const e = { warnings, data, at: Date.now(), hu, status: 'ready' as const, error: null, translating: false }; patch(k, e); await idbSet(id, e).catch(() => {}); };
  try {
    if (!fresh) { patch(k, { status: 'loading', error: null }); await save(await api(`${k}?q=${q}${extra}`), false); }
    if (state.config.ai && still()) { patch(k, { translating: true }); try { await save(await api(`${k}?q=${q}&hu=1${extra}`), true); } catch { if (still()) patch(k, { translating: false }); } }
  } catch (e) { if (still()) patch(k, { status: state.data[k].data ? 'ready' : 'error', error: (e as Error).message, translating: false }); }
}
/** Az ételek és termékek a helyek adataira épülnek, ezért sorban indulnak, hogy a szerver újra tudja használni a letöltött adatot. */
export async function loadAll(force = false) { await Promise.all([load('city', force), load('sights', force).then(() => load('food', force)).then(() => load('shops', force)).then(() => load('specialties', force)), load('transport', force), load('programs', force)]); }
export function selectCity(hit: CityHit) { const old = state.cities[hit.q]; set({ q: hit.q, data: empty(), cities: { ...state.cities, [hit.q]: old ?? { hit, from: '', to: '', lodging: null, favs: [], visited: [], want: [], done: [], days: [], durations: {}, prices: {}, notes: '', cards: [] } } }); persist(); void loadAll(); }
export function removeCity(q: string) { const { [q]: _, ...cities } = state.cities; set({ cities, ...(state.q === q ? { q: null, data: empty() } : {}) }); persist(); }
export function update(f: (c: CityState) => Partial<CityState>) { const q = state.q; if (!q) return; const c = state.cities[q]; set({ cities: { ...state.cities, [q]: { ...c, ...f(c) } } }); persist(); }
export const toggle = (k: 'favs' | 'visited' | 'want' | 'done', id: string) => update((c) => ({ [k]: c[k].includes(id) ? c[k].filter((x) => x !== id) : [...c[k], id] }));
export const uid = () => Math.random().toString(36).slice(2, 10);
export const addDays = (d: string, n: number) => { const x = new Date(`${d}T12:00:00`); x.setDate(x.getDate() + n); return isoDay(x); };
export function setDates(from: string, to: string) {
  update((c) => { const days = [...c.days]; if (from && to && to >= from) { const n = Math.min(21, Math.round((+new Date(to) - +new Date(from)) / 864e5) + 1); while (days.length < n) days.push({ id: uid(), date: '', start: '09:00', stops: [] }); while (days.length > n && !days[days.length - 1].stops.length) days.pop(); } return { from, to, days: days.map((d, i) => ({ ...d, date: from ? addDays(from, i) : d.date })) }; });
  if (state.config.viator && from && to) void load('programs', true);
}
export function addDay() { update((c) => ({ days: [...c.days, { id: uid(), date: c.from ? addDays(c.from, c.days.length) : '', start: '09:00', stops: [] }] })); }
export function addStop(s: Omit<Stop, 'key' | 'at' | 'note' | 'meal'> & Partial<Stop>, dayId?: string) {
  if (!state.cities[state.q!].days.length) addDay(); const c = state.cities[state.q!], d = c.days.find((x) => x.id === dayId) ?? c.days[0];
  update((x) => ({ days: x.days.map((y) => (y.id === d.id ? { ...y, stops: [...y.stops, { at: '', note: '', meal: false, ...s, key: uid() }] } : y)) })); toast(`Hozzáadva: ${c.days.indexOf(d) + 1}. nap`);
}
export async function init() {
  cfgReady.p = api<Config>('config').then((c) => set({ config: c })).catch(() => {});
  const u = (await idbGet('user').catch(() => null)) as { q: string | null; cities: Record<string, CityState> } | null; set({ ready: true, q: u?.q ?? null, cities: u?.cities ?? {} }); if (state.q) void loadAll();
  void navigator.storage?.persist?.();
}
