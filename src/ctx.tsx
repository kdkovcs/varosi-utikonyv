import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { Place, Program, Specialty } from '../shared/types';
import { minutesFor } from './lib';
import { addStop, useStore, type CityState } from './store';

export type Page = 'home' | 'sights' | 'map' | 'local' | 'food' | 'programs' | 'transport' | 'stats' | 'favs' | 'plan';
export interface RouteReq { from: string; to: string }
interface Ctx { page: Page; go: (p: Page) => void; open: (id: string) => void; focus: (id: string) => void; focused: string | null; route: (to: string, from?: string) => void; routeReq: RouteReq | null; editLodging: () => void; c: CityState; places: Map<string, Place>; specs: Map<string, Specialty>; progs: Map<string, Program>; plan: (id: string) => void }
export const Context = createContext<Ctx>(null as any); export const useCtx = () => useContext(Context);
export const progPlace = (p: Program): Place => ({ id: p.id, name: p.name, altNames: [], category: p.kind === 'daytrip' ? 'daytrip' : 'program', lat: p.lat, lon: p.lon, desc: p.desc, image: p.image, address: p.start, hours: null, hoursText: p.hoursText, fee: p.price ? 'paid' : null, priceText: p.priceText, price: p.price, priceLevel: null, freeTimes: null, access: null, wheelchair: null, website: p.url, ticketUrl: null, menuUrl: null, reservation: null, phone: null, fame: null, editorial: true, cuisine: [], tags: [], wikidata: null, sources: p.sources, checked: p.checked });
export function useMaps() {
  const { data } = useStore();
  const places = useMemo(() => { const m = new Map<string, Place>(); for (const l of [data.transport.data ? [...data.transport.data.stations, ...data.transport.data.airports] : [], (data.programs.data?.items ?? []).map(progPlace), data.shops.data ?? [], data.food.data ?? [], data.sights.data ?? []]) for (const p of l) m.set(p.id, p); return m; }, [data.sights.data, data.food.data, data.shops.data, data.transport.data, data.programs.data]);
  const specs = useMemo(() => new Map((data.specialties.data?.items ?? []).map((s) => [s.id, s])), [data.specialties.data]);
  const progs = useMemo(() => new Map((data.programs.data?.items ?? []).map((s) => [s.id, s])), [data.programs.data]);
  return { places, specs, progs };
}
export const stopOf = (p: Place, c: CityState) => ({ ref: p.id, title: p.name, lat: p.lat, lon: p.lon, dur: minutesFor(p, c) });
export const planPlace = (p: Place, c: CityState, day?: string) => addStop(stopOf(p, c), day);
export const Provider = ({ value, children }: { value: Ctx; children: ReactNode }) => <Context.Provider value={value}>{children}</Context.Provider>;
