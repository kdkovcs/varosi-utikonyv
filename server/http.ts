/** Kimenő hívások: időkorlát, azonosítás, tisztelettudó újrapróbálás, rövid memóriabeli gyorsítótár. */
const contact = () => process.env.APP_CONTACT || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '');
export const userAgent = () => `VarosiUtikonyv/0.1${contact() ? ` (+${contact()})` : ''}`;
export const hasContact = () => Boolean(contact());

export class UpstreamError extends Error {
  constructor(public service: string, public status: number, detail = '') { super(`${service}: ${status} ${detail}`.trim()); }
}
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const memo = new Map<string, { at: number; value: Promise<unknown> }>();

export function cached<T>(key: string, ttlMs: number, make: () => Promise<T>): Promise<T> {
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value as Promise<T>;
  const value = make();
  memo.set(key, { at: Date.now(), value });
  value.catch(() => memo.delete(key));
  if (memo.size > 200) memo.delete(memo.keys().next().value!);
  return value;
}
export const forget = (part: string) => { for (const k of memo.keys()) if (k.includes(part)) memo.delete(k); };

interface Opt { service: string; timeout?: number; retries?: number; init?: RequestInit }
export async function getJson<T = any>(url: string, { service, timeout = 25000, retries = 1, init = {} }: Opt): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    let status = 0, wait = 1500 * (attempt + 1), detail = '';
    try {
      const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeout), headers: { 'User-Agent': userAgent(), Accept: 'application/json', ...(init.headers as object) } });
      if (res.ok) return (await res.json()) as T;
      status = res.status;
      detail = (await res.text()).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 400);
      const ra = Number(res.headers.get('retry-after'));
      if (ra) wait = ra * 1000;
    } catch (e) { detail = `${(e as Error).name} ${(e as any).cause?.code ?? ''}`; }
    // 4xx: elutasítás, nem próbáljuk újra (kivéve 429, ha rövid a várakozás)
    const retry = status === 0 || status === 429 || status >= 500;
    if (!retry || attempt >= retries || wait > 8000) throw new UpstreamError(service, status, detail);
    await sleep(wait);
  }
}
/** Szolgáltatásonként legfeljebb egy kérés indul adott időközönként (egy futó példányon belül). */
const gates = new Map<string, Promise<void>>();
export async function gate(name: string, gapMs: number) {
  const prev = gates.get(name) ?? Promise.resolve();
  gates.set(name, prev.then(() => sleep(gapMs)));
  await prev;
}
export const chunk = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
export async function pool<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>): Promise<(R | null)[]> {
  const out: (R | null)[] = new Array(items.length).fill(null); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; try { out[k] = await fn(items[k]); } catch { out[k] = null; } } }));
  return out;
}
export const today = () => new Date().toISOString().slice(0, 10);
export function distance(aLat: number, aLon: number, bLat: number, bLon: number) {
  const r = Math.PI / 180, x = (bLon - aLon) * r * Math.cos(((aLat + bLat) / 2) * r), y = (bLat - aLat) * r;
  return Math.sqrt(x * x + y * y) * 6371000;
}
