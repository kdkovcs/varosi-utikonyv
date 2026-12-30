import { useEffect, useState } from 'react';
import type { Text } from '../shared/types';

/** A Chrome és az Edge beépített, eszközön futó fordítója. Kulcs nélkül, ingyen működik; ahol nincs, külső fordítóoldalra mutató hivatkozás marad. */
interface Tr { translate(s: string): Promise<string> }
const api = () => (globalThis as any).Translator as { availability(o: object): Promise<string>; create(o: object): Promise<Tr> } | undefined;
const pair = (l: string) => ({ sourceLanguage: l, targetLanguage: 'hu' }); const made = new Map<string, Promise<Tr>>(), done = new Map<string, string>(); const subs = new Set<() => void>(); const state = new Map<string, string>();
const check = (l: string) => { if (state.has(l)) return; state.set(l, 'none'); api()?.availability(pair(l)).then((s) => { state.set(l, s); subs.forEach((f) => f()); }).catch(() => {}); };
export const external = (t: Text) => `https://translate.google.com/?${new URLSearchParams({ sl: t.lang, tl: 'hu', text: t.text, op: 'translate' })}`;
export function useHungarian(t: Text | null) {
  const [, tick] = useState(0), [busy, setBusy] = useState(false), need = t && t.lang !== 'hu' ? t : null, key = need?.text ?? '';
  useEffect(() => { if (!need) return; const f = () => tick((n) => n + 1); subs.add(f); check(need.lang); return () => { subs.delete(f); }; }, [key]);
  const can = need ? state.get(need.lang) : 'none';
  const run = async () => { if (!need || done.has(key)) return; setBusy(true); try { if (!made.has(need.lang)) made.set(need.lang, api()!.create(pair(need.lang))); done.set(key, await (await made.get(need.lang)!).translate(key)); state.set(need.lang, 'available'); subs.forEach((f) => f()); } catch { made.delete(need.lang); state.set(need.lang, 'none'); } setBusy(false); };
  useEffect(() => { if (need && can === 'available') void run(); }, [key, can]);
  return { text: done.get(key) ?? t?.text ?? '', translated: done.has(key), busy, run: need && !done.has(key) && (can === 'downloadable' || can === 'downloading') ? run : null, link: need && !done.has(key) ? external(need) : null };
}
