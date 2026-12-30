import { describe, expect, it } from 'vitest';
import { grounded } from '../server/ai.js';
import { foodCategory, sightCategory, toPlace } from '../server/osm.js';
import { dedupe, parseListings } from '../server/places.js';
import { decode } from '../server/route.js';
import { handle } from '../server/router.js';
import { freeTimes, isFree, parsePrice, plain, sections, templates, trimWords } from '../server/text.js';

const wv = `==See==
===Museums===
* {{see
| name=Teszt Museum | alt=Prueba | url=example.org | lat=39.47 | long=-0.37
| hours=Tu-Su 10:00-18:00 | price={{EUR|8}}, reduced €4, free on Sundays | lastedit=2025-04-01 | wikidata=Q42
| content=A [[Museum|fine]] '''collection''' near {{marker|type=see|name=Gate}} with a nice view.
}}
==Eat==
===Budget===
* {{eat|name=Kis Bar|lat=39.4701|long=-0.3701|price=|content=Traditional rice dishes served since 1950.}}`;
describe('Wikivoyage', () => {
  it('beágyazott sablonokat is olvas', () => {
    const l = parseListings([{ title: 'Teszt', text: wv, date: '2026-01-01' }]); expect(l).toHaveLength(2); const m = l[0].place;
    expect(m).toMatchObject({ name: 'Teszt Museum', category: 'museum', fee: 'paid', price: { min: 8, max: 8, currency: 'EUR' }, website: 'https://example.org/', wikidata: 'Q42', freeTimes: 'free on Sundays' });
    expect(m.desc!.text).toBe('A fine collection near Gate with a nice view.'); expect(m.sources[0].date).toBe('2025-04-01');
    expect(l[1].place).toMatchObject({ priceLevel: 1, price: null, fee: null, priceText: null }); expect(l[1].place.tags).toContain('local');
  });
  it('szakaszok és jelölések', () => { expect(sections(wv).map((s) => s.path.join('/'))).toEqual(['', 'See', 'See/Museums', 'Eat', 'Eat/Budget']); expect(templates('{{a|b={{c|d}}|e}}')[0].args).toEqual({ b: '{{c|d}}', '1': 'e' }); expect(plain('[https://x.y Link] és [[File:a.jpg|x]]vége')).toBe('Link és vége'); });
});
describe('árak', () => {
  it.each([['€12', 12, 12, 'EUR'], ['12.50 €', 12.5, 12.5, 'EUR'], ['€10-15', 10, 15, 'EUR'], ['3500 Ft', 3500, 3500, 'HUF'], ['¥1,200', 1200, 1200, 'JPY'], ['HUF 4 500', 4500, 4500, 'HUF'], ['Adults £9, children £4', 9, 9, 'GBP']])('%s', (t, min, max, currency) => expect(parsePrice(t as string)).toEqual({ min, max, currency }));
  it('nem talál ki árat', () => { expect(parsePrice('12')).toBeNull(); expect(parsePrice('Free')).toBeNull(); expect(parsePrice('')).toBeNull(); });
  it('ingyenesség', () => { expect(isFree('Free')).toBe(true); expect(isFree('Free for children')).toBe(false); expect(freeTimes('€8. Free first Sunday of the month.')).toBe('Free first Sunday of the month.'); });
});
describe('OSM', () => {
  const el = (id: number, tags: Record<string, string>, lat = 39.47, lon = -0.37) => ({ type: 'node' as const, id, lat, lon, tags });
  it('kategóriák', () => { expect(sightCategory({ tourism: 'museum' })).toBe('museum'); expect(sightCategory({ historic: 'castle' })).toBe('castle'); expect(sightCategory({ amenity: 'place_of_worship', tourism: 'attraction' })).toBe('church'); expect(foodCategory({ shop: 'bakery' })).toBe('bakery'); });
  it('hiányzó adat null marad', () => { const p = toPlace(el(1, { name: 'A' }), 'museum')!; expect(p).toMatchObject({ fee: null, price: null, hours: null, fame: null, address: null, website: null }); expect(toPlace(el(2, {}), 'museum')).toBeNull(); });
  it('duplikátumok összevonása', () => { const a = toPlace(el(1, { name: 'Museu de Prova', wikidata: 'Q1' }), 'museum')!, b = toPlace(el(2, { name: 'Museu de Prova', website: 'https://a.b' }, 39.4702), 'museum')!, c = toPlace(el(3, { name: 'Museu de Prova', wikidata: 'Q2' }, 39.4701), 'museum')!, d = toPlace(el(4, { name: 'Museu de Prova' }, 39.6), 'museum')!; const r = dedupe([a, b, c, d]); expect(r).toHaveLength(3); expect(r[0].website).toBe('https://a.b/'); });
});
describe('egyéb', () => {
  it('útvonalgeometria', () => expect(decode('_p~iF~ps|U_ulLnnqC', 5)).toEqual([[-120.2, 38.5], [-120.95, 40.7]]));
  it('mondatnál vág', () => expect(trimWords('Egy két három. Négy öt hat. Hét nyolc.', 6)).toBe('Egy két három. Négy öt hat.'));
  it('AI-szöveg számai csak a forrásból jöhetnek', () => { expect(grounded('1900-ban épült, 12 m', 'Built in 1900, 12 m')).toBe(true); expect(grounded('1901-ben', 'Built in 1900')).toBe(false); });
  it('hibás paraméterek', async () => { const s = async (u: string) => (await handle(new Request(`http://x/api/${u}`))).status; expect(await s('city?q=Q1;drop')).toBe(400); expect(await s('route?pts=1,2')).toBe(400); expect(await s('stops?lat=&lon=1')).toBe(400); expect(await s('nincs')).toBe(404); });
});

describe('útbaigazítás', () => {
  it('magyarul, értelmetlen utcanév nélkül', async () => {
    const { guidance } = await import('../server/route');
    expect(guidance({ type: 10, street_names: ['walkway'] })).toBe('Fordulj jobbra');
    expect(guidance({ type: 15, street_names: ['Carrer de Moratín', 'Calle de Moratín'] })).toBe('Fordulj balra: Carrer de Moratín');
    expect(guidance({ type: 5, street_names: ['X'] })).toBe('Megérkeztél, a cél jobbra van');
  });
});

describe('városi idő', () => {
  it('a megadott helyi időt a város időzónájában érti', async () => {
    const { cityTime } = await import('../src/lib');
    expect(cityTime('2027-03-15T09:30', 'Asia/Tokyo').toISOString()).toBe('2027-03-15T00:30:00.000Z');
    expect(cityTime('2027-07-15T09:30', 'Europe/Budapest').toISOString()).toBe('2027-07-15T07:30:00.000Z');
  });
});
