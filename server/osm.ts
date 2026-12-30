import type { Category, Place } from '../shared/types.js';
import { gate, getJson, today, UpstreamError } from './http.js';
import { safeUrl } from './text.js';

export interface El { type: 'node' | 'way' | 'relation'; id: number; lat?: number; lon?: number; center?: { lat: number; lon: number }; tags?: Record<string, string> }
/**
 * Overpass-kiszolgálók sorrendben. Az overpass-api.de szándékosan hiányzik: az üzemeltető appok kiszolgálására nem ajánlja.
 * Az ovp.dresel.systems földrészenként külön címen fut, ezért a hely alapján választunk közülük.
 */
const region = (lat: number, lon: number) => (lat > 34 && lon > -32 && lon < 45 ? '' : lon < -30 ? (lat > 24 ? '-na' : lat > 7 && lon < -58 ? '-ca' : '-sa') : lon < 55 && lat < 37.5 && !(lat > 12 && lon > 34.2) && !(lat > 29 && lon > 34) ? '-af' : lat < -8 && lon > 110 ? '-oc' : '-as');
const hosts = (lat: number, lon: number) => (process.env.OVERPASS_URLS || `https://overpass.private.coffee/api/interpreter,https://ovp.dresel.systems/api${region(lat, lon)}/interpreter,https://maps.vk.com/osm/tools/overpass/api/interpreter`).split(',');
const SVC = 'OpenStreetMap (Overpass)';
/** Az első kiszolgáló kap előnyt; ha hibázik vagy lassú, a következő is elindul, és a gyorsabb válasz számít. */
export async function overpass(ql: string, lat: number, lon: number, timeout = 28000, lead = 9000): Promise<El[]> {
  const HOSTS = hosts(lat, lon);
  const one = async (h: string) => {
    await gate(h, 300);
    const r = await getJson<any>(h, { service: SVC, timeout, retries: 0, init: { method: 'POST', body: new URLSearchParams({ data: ql }) } });
    if (r.remark && /error/i.test(r.remark) && !r.elements?.length) throw new UpstreamError(SVC, 504, r.remark.slice(0, 120));
    // Kontinenskivonatnál az üres válasz azt is jelentheti, hogy a város másik kivonatban van.
    if (h.includes('dresel') && !r.elements?.length) throw new UpstreamError(SVC, 404, 'üres kivonat');
    return r.elements as El[];
  };
  return new Promise((ok, bad) => {
    let i = 0, live = 0, done = false; let timer: ReturnType<typeof setTimeout> | undefined;
    const next = () => {
      clearTimeout(timer); if (done || i >= HOSTS.length) return; const h = HOSTS[i++]; live++;
      timer = setTimeout(next, lead);
      one(h).then((r) => { if (!done) { done = true; clearTimeout(timer); ok(r); } }, (e) => { console.error(new URL(h).host, (e as Error).message); live--; if (done) return; if (i < HOSTS.length) next(); else if (!live) { done = true; clearTimeout(timer); bad(e); } });
    };
    next();
  });
}
/** Téglalap a középpont körül: az Overpass ezt jóval gyorsabban szűri, mint a kör alakú (around) keresést. */
const box = (r: number, lat: number, lon: number) => { const a = r / 111320, o = a / Math.max(0.2, Math.cos((lat * Math.PI) / 180)); return `(${[lat - a, lon - o, lat + a, lon + o].map((x) => x.toFixed(4)).join(',')})`; };
const V = (t: Record<string, string>, ...k: string[]) => { for (const x of k) if (t[x]) return t[x]; return null; };
export function address(t: Record<string, string>): string | null {
  if (t['addr:full']) return t['addr:full'];
  const st = V(t, 'addr:street', 'addr:place'); if (!st) return null;
  return [[st, t['addr:housenumber']].filter(Boolean).join(' '), [t['addr:postcode'], t['addr:city']].filter(Boolean).join(' ')].filter(Boolean).join(', ');
}
export function sightCategory(t: Record<string, string>): Category {
  const { tourism: to, historic: h, amenity: a, leisure: l, man_made: m, natural: n, building: b } = t;
  if (to === 'museum' || to === 'gallery') return 'museum';
  if (/^(castle|fort|palace|manor|citywalls|city_gate)$/.test(h ?? '') || /^(palace|castle)$/.test(b ?? '')) return 'castle';
  if (a === 'place_of_worship' || /^(church|monastery|wayside)/.test(h ?? '') || /^(cathedral|church|chapel|mosque|synagogue|temple|basilica|monastery)$/.test(b ?? '')) return 'church';
  if (to === 'viewpoint') return 'viewpoint';
  if (/^(zoo|aquarium|theme_park)$/.test(to ?? '') || l === 'water_park') return 'fun';
  if (/^(park|garden)$/.test(l ?? '')) return 'park';
  if (n || l === 'nature_reserve') return 'nature';
  if (a === 'marketplace') return 'market';
  if (/^(theatre|arts_centre|planetarium|concert_hall)$/.test(a ?? '')) return 'culture';
  if (t.place === 'square' || t.highway) return 'square';
  if (m || b || t.architect || to === 'artwork') return h ? 'historic' : 'architecture';
  return 'historic';
}
export function foodCategory(t: Record<string, string>): Category {
  const c = t.cuisine ?? '';
  if (/^(pastry|confectionery|chocolate)$/.test(t.shop ?? '') || t.amenity === 'ice_cream' || /cake|ice_cream|dessert|pastry/.test(c)) return 'pastry';
  if (t.shop === 'bakery') return 'bakery';
  if (t.amenity === 'cafe') return 'cafe';
  if (t.amenity === 'fast_food' || t.street_vendor === 'yes') return 'streetfood';
  if (/^(bar|pub|biergarten)$/.test(t.amenity ?? '')) return 'bar';
  if (t.shop || t.craft) return 'shop';
  return 'restaurant';
}
export function toPlace(e: El, category: Category): Place | null {
  const t = e.tags ?? {}, lat = e.lat ?? e.center?.lat, lon = e.lon ?? e.center?.lon, name = V(t, 'name', 'name:hu', 'name:en');
  if (lat == null || lon == null || !name) return null;
  const checked = t['check_date:opening_hours'] ?? t.check_date ?? undefined;
  const wiki = t.wikipedia?.includes(':') ? t.wikipedia : null;
  const tags: string[] = [];
  if (t['diet:vegan'] === 'yes' || t['diet:vegan'] === 'only') tags.push('vegan');
  if (/^(yes|only)$/.test(t['diet:vegetarian'] ?? '')) tags.push('vegetarian');
  if (/breakfast|brunch/.test(t.cuisine ?? '') || t.breakfast === 'yes') tags.push('breakfast');
  if (/regional|local/.test(t.cuisine ?? '')) tags.push('local');
  if (t.rooftop === 'yes' || t['location'] === 'rooftop' || t.view === 'yes') tags.push('panorama');
  if (t.historic || t.heritage) tags.push('interior');
  if (t.shop) tags.push(`shop:${t.shop}`); if (t.craft) tags.push(`craft:${t.craft}`);
  if (wiki) tags.push(`wp:${wiki}`);
  const img = t.wikimedia_commons?.startsWith('File:') ? t.wikimedia_commons : /commons\.wikimedia\.org\/wiki\/File:/.test(t.image ?? '') ? t.image : null;
  if (img) tags.push(`img:${img}`);
  const fee = t.fee === 'no' ? 'free' : t.fee === 'yes' || t.charge ? 'paid' : null;
  return {
    id: `osm-${e.type[0]}${e.id}`, name, altNames: [...new Set([t['name:hu'], t['name:en'], t.alt_name, t.official_name].filter((x): x is string => Boolean(x) && x !== name))],
    category, lat, lon, desc: null, image: null, address: address(t), hours: t.opening_hours ?? null, hoursText: null,
    fee, priceText: t.charge ?? null, price: null, priceLevel: null, freeTimes: null,
    access: t.access && !/^(yes|permissive|public)$/.test(t.access) ? t.access : null, wheelchair: t.wheelchair ?? null,
    website: safeUrl(V(t, 'website', 'contact:website', 'url')), ticketUrl: safeUrl(V(t, 'website:booking', 'website:tickets', 'tickets:website', 'booking')),
    menuUrl: safeUrl(V(t, 'website:menu', 'menu:url')), reservation: V(t, 'reservation'), phone: V(t, 'phone', 'contact:phone'),
    fame: null, editorial: false, cuisine: (t.cuisine ?? '').split(/[;,]/).map((x) => x.trim()).filter(Boolean), tags,
    wikidata: /^Q\d+$/.test(t.wikidata ?? '') ? t.wikidata : null,
    sources: [{ name: 'OpenStreetMap', url: `https://www.openstreetmap.org/${e.type}/${e.id}`, date: checked }], checked: today(),
  };
}
export const sightsQuery = (r: number, lat: number, lon: number) => { const a = box(r, lat, lon); return `[out:json][timeout:25];(
nwr["tourism"~"^(museum|gallery|viewpoint|zoo|aquarium|theme_park|attraction)$"]["name"]${a};
nwr["historic"]["wikidata"]["name"]${a};
nwr["amenity"="place_of_worship"]["wikidata"]["name"]${a};
nwr["leisure"~"^(park|garden|nature_reserve|water_park)$"]["wikidata"]["name"]${a};
nwr["amenity"~"^(marketplace|planetarium)$"]["name"]${a};
nwr["amenity"~"^(theatre|arts_centre|concert_hall)$"]["wikidata"]["name"]${a};
nwr["place"="square"]["wikidata"]["name"]${a};
nwr["man_made"~"^(tower|bridge|lighthouse|obelisk)$"]["wikidata"]["name"]${a};
nwr["building"]["wikidata"]["architect"]["name"]${a};
nwr["natural"~"^(beach|peak|cave_entrance|hot_spring)$"]["wikidata"]["name"]${a};
way["highway"="pedestrian"]["wikidata"]["name"]${a};
);out tags center 5000;`; };
export const foodQuery = (r: number, lat: number, lon: number) => { const a = box(r, lat, lon); return `[out:json][timeout:25];(
nwr["amenity"~"^(restaurant|cafe|fast_food|ice_cream)$"]["name"]["opening_hours"]["website"]${a};
nwr["amenity"~"^(restaurant|cafe|bar|pub)$"]["name"]["wikidata"]${a};
nwr["amenity"="restaurant"]["name"]["cuisine"~"regional|local"]${a};
nwr["amenity"~"^(restaurant|cafe|fast_food)$"]["name"]["diet:vegan"~"^(yes|only)$"]["opening_hours"]${a};
nwr["shop"~"^(bakery|pastry|confectionery)$"]["name"]["opening_hours"]${a};
);out tags center 3000;`; };
export const shopQuery = (r: number, lat: number, lon: number) => { const a = box(r, lat, lon); return `[out:json][timeout:25];(
nwr["shop"~"^(gift|craft|art|jewelry|pottery|chocolate|deli|cheese|wine|spices|tea|leather|antiques|glass|porcelain|crafts|farm)$"]["name"]["opening_hours"]${a};
nwr["craft"~"^(pottery|jeweller|glassblower|basket_maker|handicraft|bookbinder|leather|goldsmith|distillery|winery|brewery|weaver|embroiderer|shoemaker|luthier|confectionery)$"]["name"]${a};
nwr["amenity"="marketplace"]["name"]${a};
);out tags center 1200;`; };
export const transportQuery = (lat: number, lon: number) => `[out:json][timeout:25];
(rel["type"="route"]["route"~"^(subway|tram|light_rail|monorail|trolleybus|ferry|funicular|bus)$"]["ref"]${box(4000, lat, lon)};);out tags 2500;
(nwr["railway"="station"]["name"]${box(9000, lat, lon)};nwr["amenity"="bus_station"]["name"]${box(9000, lat, lon)};);out tags center 400;
nwr["aeroway"="aerodrome"]["iata"]${box(70000, lat, lon)};out tags center 12;`;
export const stopsQuery = (lat: number, lon: number) => `[out:json][timeout:20];(node["highway"="bus_stop"]["name"]${box(700, lat, lon)};node["railway"~"^(tram_stop|station|subway_entrance)$"]["name"]${box(700, lat, lon)};);out tags 200;`;
