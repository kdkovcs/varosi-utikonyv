/** A kliens és a szerver közös adatmodellje. A hiányzó adat mindig null vagy hiányzó mező, sosem nulla. */
export interface Source { name: string; url: string; date?: string }
export interface Img { thumb: string; large: string; page: string; credit: string }
export interface Text { text: string; lang: string; source: string; url: string; ai?: boolean }
export interface Price { min: number; max: number; currency: string }

export type Category =
  | 'museum' | 'castle' | 'church' | 'historic' | 'architecture' | 'park' | 'nature' | 'viewpoint'
  | 'square' | 'market' | 'culture' | 'fun' | 'hidden'
  | 'restaurant' | 'cafe' | 'pastry' | 'bakery' | 'streetfood' | 'bar' | 'shop'
  | 'bus' | 'train' | 'airport' | 'program' | 'daytrip';

export interface Place {
  id: string; name: string; altNames: string[]; category: Category;
  lat: number | null; lon: number | null;
  desc: Text | null; image: Img | null; address: string | null;
  hours: string | null; hoursText: string | null;
  fee: 'free' | 'paid' | null; priceText: string | null; price: Price | null; priceLevel: 1 | 2 | 3 | null;
  freeTimes: string | null; access: string | null; wheelchair: string | null;
  website: string | null; ticketUrl: string | null; menuUrl: string | null; reservation: string | null; phone: string | null;
  /** Hány nyelvű Wikipédiában van szócikke. Ismertségi mutató, nem értékelés. */
  fame: number | null; editorial: boolean;
  cuisine: string[]; tags: string[];
  wikidata: string | null; sources: Source[]; checked: string;
}
export interface CityHit { q: string; name: string; desc: string; country: string; lat: number; lon: number; population: number | null }
export interface City {
  q: string; name: string; localName: string; country: string; countryCode: string | null; countryQ: string | null;
  lat: number; lon: number; radius: number; population: number | null; image: Img | null;
  languages: string[]; currency: { name: string; code: string } | null; timezone: string | null; tz: string | null;
  intro: Text | null; sections: { key: string; title: string; body: Text }[];
  website: string | null; sources: Source[]; checked: string; aiAvailable: boolean;
}
export type SpecGroup = 'food' | 'product' | 'culture';
export interface Specialty {
  id: string; group: SpecGroup; type: string; name: string; original: string; nameHu: string | null;
  level: 'city' | 'region' | 'country'; mentioned: boolean; desc: Text | null; image: Img | null;
  ingredients: string[]; origin: string | null; placeIds: string[]; fame: number; sources: Source[];
}
export interface TransportLine { mode: string; refs: string[]; operators: string[]; networks: string[] }
export interface Transport {
  lines: TransportLine[]; stations: Place[]; airports: Place[];
  sections: { key: string; title: string; body: Text }[]; passes: { name: string; body: Text; price: Price | null }[];
  links: { name: string; url: string }[]; sources: Source[]; checked: string;
}
export interface Program {
  id: string; name: string; kind: 'bus' | 'guided' | 'daytrip' | 'boat' | 'theme' | 'food' | 'workshop' | 'culture' | 'other';
  provider: string | null; image: Img | null; desc: Text | null; duration: string | null; price: Price | null; priceText: string | null;
  rating: number | null; reviews: number | null; start: string | null; stops: string[]; languages: string[]; url: string | null;
  lat: number | null; lon: number | null; hoursText: string | null; sources: Source[]; checked: string;
}
export interface RouteLeg {
  mode: string; line?: string; color?: string; headsign?: string; from: string; to: string; depart?: string; arrive?: string;
  duration: number; distance: number | null; stops?: string[]; agency?: string; agencyUrl?: string; ticketUrl?: string;
  steps: { text: string; distance: number }[]; geometry: [number, number][];
}
export interface RouteOption { duration: number; distance: number | null; transfers: number | null; walkDistance: number | null; depart?: string; arrive?: string; fare: string | null; legs: RouteLeg[] }
export interface RouteResult { mode: string; options: RouteOption[]; source: Source }
export interface Config { transit: boolean; ai: boolean; viator: boolean; googleRatings: boolean }
