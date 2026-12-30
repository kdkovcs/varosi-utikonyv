import type { RouteLeg, RouteOption, RouteResult } from '../shared/types.js';
import { gate, getJson, hasContact, UpstreamError } from './http.js';

export function decode(s: string, precision: number): [number, number][] {
  const out: [number, number][] = [], f = 10 ** precision; let i = 0, lat = 0, lon = 0;
  const next = () => { let r = 0, m = 1, b: number; do { b = s.charCodeAt(i++) - 63; r += (b & 31) * m; m *= 32; } while (b >= 32); return r % 2 ? -(r + 1) / 2 : r / 2; };
  while (i < s.length) { lat += next(); lon += next(); out.push([lon / f, lat / f]); } return out;
}
type Pt = { lat: number; lon: number };
const COST: Record<string, string> = { walk: 'pedestrian', bike: 'bicycle', car: 'auto' };
export async function streets(mode: string, pts: Pt[]): Promise<RouteResult> {
  await gate('valhalla', 1000);
  const r = await getJson<any>(`${process.env.VALHALLA_URL || 'https://valhalla1.openstreetmap.de'}/route`, { service: 'Valhalla', timeout: 20000, init: { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ locations: pts.map((p) => ({ lat: p.lat, lon: p.lon, type: 'break' })), costing: COST[mode], ...(pts.length === 2 ? { alternates: 2 } : {}), directions_options: { units: 'kilometers', language: 'hu-HU' } }) } });
  const opt = (t: any): RouteOption => ({ duration: Math.round(t.summary.time), distance: Math.round(t.summary.length * 1000), transfers: null, walkDistance: mode === 'walk' ? Math.round(t.summary.length * 1000) : null, fare: null,
    legs: t.legs.map((l: any): RouteLeg => ({ mode, from: '', to: '', duration: Math.round(l.summary.time), distance: Math.round(l.summary.length * 1000), steps: l.maneuvers.map((m: any) => ({ text: m.instruction, distance: Math.round(m.length * 1000) })), geometry: decode(l.shape, 6) })) });
  return { mode, options: [r.trip, ...(r.alternates ?? []).map((a: any) => a.trip)].map(opt), source: { name: 'Valhalla (FOSSGIS), OpenStreetMap', url: 'https://www.openstreetmap.org/fixthemap' } };
}
export const transitOn = () => process.env.TRANSIT_DISABLED !== '1' && hasContact();
export async function transit(a: Pt, b: Pt, o: { time?: string; arriveBy?: boolean; maxTransfers?: number }): Promise<RouteResult> {
  if (!transitOn()) throw new UpstreamError('Transitous', 501, 'A járattervező nincs bekapcsolva.');
  const qs = new URLSearchParams({ fromPlace: `${a.lat},${a.lon}`, toPlace: `${b.lat},${b.lon}`, numItineraries: '5', withFares: 'true', detailedTransfers: 'true', language: 'hu', ...(o.time ? { time: o.time } : {}), ...(o.arriveBy ? { arriveBy: 'true' } : {}), ...(o.maxTransfers != null ? { maxTransfers: String(o.maxTransfers) } : {}) });
  const r = await getJson<any>(`https://api.transitous.org/api/v6/plan?${qs}`, { service: 'Transitous', timeout: 25000 });
  const opt = (it: any): RouteOption => {
    const legs = (it.legs as any[]).map((l): RouteLeg => ({ mode: l.mode === 'WALK' ? 'walk' : String(l.mode).toLowerCase(), line: l.displayName || l.routeShortName || l.tripShortName || undefined, color: l.routeColor ? `#${String(l.routeColor).replace('#', '')}` : undefined, headsign: l.headsign, from: l.from.name, to: l.to.name, depart: l.startTime, arrive: l.endTime, duration: l.duration, distance: l.distance ? Math.round(l.distance) : null, stops: l.intermediateStops?.map((s: any) => s.name), agency: l.agencyName, agencyUrl: l.agencyUrl, ticketUrl: l.ticketUrls?.web ?? l.agencyFareUrl, steps: (l.steps ?? []).filter((s: any) => s.streetName).map((s: any) => ({ text: `${DIR[s.relativeDirection] ?? 'Tovább'}: ${s.streetName}`, distance: Math.round(s.distance) })), geometry: decode(l.legGeometry.points, l.legGeometry.precision ?? 6) }));
    // Ár csak akkor, ha a menetrendi adat minden szakaszhoz tartalmaz viteldíjat.
    const f = (it.fareTransfers ?? []).map((t: any) => t.transferProducts?.[0] ?? t.effectiveFareLegProducts?.[0]?.[0]?.[0]); const fare = f.length && f.every(Boolean) && new Set(f.map((x: any) => x.currency)).size === 1 ? `${f.reduce((s: number, x: any) => s + x.amount, 0).toFixed(2)} ${f[0].currency}` : null;
    return { duration: it.duration, distance: legs.every((l) => l.distance != null) ? legs.reduce((s, l) => s + l.distance!, 0) : null, transfers: it.transfers, walkDistance: legs.filter((l) => l.mode === 'walk').reduce((s, l) => s + (l.distance ?? 0), 0), depart: it.startTime, arrive: it.endTime, fare, legs };
  };
  return { mode: 'transit', options: (r.itineraries ?? []).map(opt), source: { name: 'Transitous', url: 'https://transitous.org/sources/' } };
}
const DIR: Record<string, string> = { DEPART: 'Indulás', LEFT: 'Balra', RIGHT: 'Jobbra', SLIGHTLY_LEFT: 'Enyhén balra', SLIGHTLY_RIGHT: 'Enyhén jobbra', HARD_LEFT: 'Élesen balra', HARD_RIGHT: 'Élesen jobbra', CONTINUE: 'Egyenesen', STAIRS: 'Lépcső', ELEVATOR: 'Lift' };

export async function geocode(q: string, lat: number, lon: number) {
  const r = await getJson<any>(`https://photon.komoot.io/api/?${new URLSearchParams({ q, lat: String(lat), lon: String(lon), zoom: '11', location_bias_scale: '0.1', limit: '10' })}`, { service: 'Photon' });
  return (r.features ?? []).map((f: any) => { const p = f.properties; const ad = [[p.street, p.housenumber].filter(Boolean).join(' '), [p.postcode, p.city].filter(Boolean).join(' '), p.country].filter(Boolean).join(', '); return { name: p.name || ad, address: ad, lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0], hotel: p.osm_key === 'tourism' }; });
}
/** Google-értékelés egyetlen helyhez, kérésre. A felület térképtől külön jeleníti meg (EGT-feltétel), és nem tároljuk. */
export async function rating(name: string, lat: number, lon: number) {
  const key = process.env.GOOGLE_MAPS_API_KEY; if (!key) throw new UpstreamError('Google Places', 501, 'Nincs beállított kulcs.');
  const r = await getJson<any>('https://places.googleapis.com/v1/places:searchText', { service: 'Google Places', init: { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': 'places.displayName,places.rating,places.userRatingCount,places.googleMapsUri' }, body: JSON.stringify({ textQuery: name, languageCode: 'hu', maxResultCount: 1, locationBias: { circle: { center: { latitude: lat, longitude: lon }, radius: 200 } } }) } });
  const p = r.places?.[0]; return p ? { name: p.displayName?.text ?? name, rating: p.rating ?? null, count: p.userRatingCount ?? null, url: p.googleMapsUri ?? null } : null;
}
