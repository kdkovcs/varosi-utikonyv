import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource, Map as M } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';

// A csomagoló átnevezi a fájlokat, ezért a térkép háttérszálának címét kézzel adjuk meg.
maplibregl.setWorkerUrl(workerUrl);
import { useEffect, useRef, useState } from 'react';
import type { Category, Place } from '../shared/types';
import { CATS, color, pinSvg } from './icons';
import type { Lodging } from './store';

const STYLE = 'https://tiles.openfreemap.org/styles/positron';
const HU: Record<string, string> = { 'NavigationControl.ZoomIn': 'Nagyítás', 'NavigationControl.ZoomOut': 'Kicsinyítés', 'NavigationControl.ResetBearing': 'Forgatás alaphelyzetbe', 'AttributionControl.ToggleAttribution': 'Források', 'GeolocateControl.FindMyLocation': 'Saját helyzetem', 'Map.Title': 'Térkép' };
export interface Line { coords: [number, number][]; color: string; dashed?: boolean }
interface Props { center: { lat: number; lon: number }; places: Place[]; selected?: string | null; onSelect?: (id: string) => void; lodging?: Lodging | null; lines?: Line[]; numbers?: { lat: number; lon: number; n: number }[]; onPick?: ((p: { lat: number; lon: number }) => void) | null; fit?: string; onMove?: (c: { lat: number; lon: number; zoom: number }) => void; still?: boolean }
const img = (svg: string) => new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`; });

export default function MapView({ center, places, selected, onSelect, lodging, lines, numbers, onPick, fit, onMove, still }: Props) {
  const el = useRef<HTMLDivElement>(null), map = useRef<M | null>(null), ready = useRef(false), marks = useRef<maplibregl.Marker[]>([]); const [up, setUp] = useState(0), [err, setErr] = useState(false); const cb = useRef({ onSelect, onPick, onMove }); cb.current = { onSelect, onPick, onMove };
  useEffect(() => {
    let m: M; try { m = new maplibregl.Map({ container: el.current!, style: STYLE, center: [center.lon, center.lat], zoom: 12.5, locale: HU, attributionControl: { compact: true }, cooperativeGestures: false, interactive: !still }); } catch { setErr(true); return; }
    map.current = m; if (!still) { m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right'); m.addControl(new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: false }), 'top-right'); }
    m.on('load', async () => {
      await Promise.all((Object.keys(CATS) as Category[]).flatMap((c) => [false, true].map(async (big) => m.addImage(`${c}${big ? '-big' : ''}`, await img(pinSvg(CATS[c].icon, color(c), big)), { pixelRatio: 2 }))));
      m.addSource('line', { type: 'geojson', data: fc([]) }); m.addLayer({ id: 'line-case', type: 'line', source: 'line', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#fff', 'line-width': 9 } });
      m.addLayer({ id: 'line', type: 'line', source: 'line', filter: ['!', ['get', 'dashed']], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': 5 } });
      m.addLayer({ id: 'line-dash', type: 'line', source: 'line', filter: ['get', 'dashed'], paint: { 'line-color': ['get', 'color'], 'line-width': 4, 'line-dasharray': [1, 1] } });
      m.addSource('p', { type: 'geojson', data: fc([]), cluster: true, clusterRadius: 46, clusterMaxZoom: 15 });
      m.addLayer({ id: 'cluster', type: 'circle', source: 'p', filter: ['has', 'point_count'], paint: { 'circle-color': '#16302b', 'circle-stroke-color': '#fff', 'circle-stroke-width': 3, 'circle-radius': ['step', ['get', 'point_count'], 16, 10, 20, 50, 25] } });
      m.addLayer({ id: 'count', type: 'symbol', source: 'p', filter: ['has', 'point_count'], layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-font': ['Noto Sans Bold'], 'text-size': 13, 'text-allow-overlap': true }, paint: { 'text-color': '#fff' } });
      m.addLayer({ id: 'pt', type: 'symbol', source: 'p', filter: ['!', ['has', 'point_count']], layout: { 'icon-image': ['get', 'c'], 'icon-allow-overlap': true, 'text-field': ['step', ['zoom'], '', 14.5, ['get', 'n']], 'text-font': ['Noto Sans Regular'], 'text-size': 12, 'text-offset': [0, 1.5], 'text-anchor': 'top', 'text-optional': true, 'text-max-width': 9 }, paint: { 'text-color': '#16302b', 'text-halo-color': '#fff', 'text-halo-width': 1.6 } });
      m.addSource('sel', { type: 'geojson', data: fc([]) }); m.addLayer({ id: 'sel', type: 'symbol', source: 'sel', layout: { 'icon-image': ['concat', ['get', 'c'], '-big'], 'icon-allow-overlap': true } });
      ready.current = true; setUp((x) => x + 1);
    });
    m.on('click', async (e) => {
      if (cb.current.onPick) return cb.current.onPick({ lat: e.lngLat.lat, lon: e.lngLat.lng }); if (!ready.current) return; const b = 8, box: [[number, number], [number, number]] = [[e.point.x - b, e.point.y - b], [e.point.x + b, e.point.y + b]];
      const pt = m.queryRenderedFeatures(box, { layers: ['pt'] })[0]; if (pt) return cb.current.onSelect?.(pt.properties.id);
      const cl = m.queryRenderedFeatures(box, { layers: ['cluster'] })[0]; if (cl) { const z = await (m.getSource('p') as GeoJSONSource).getClusterExpansionZoom(cl.properties.cluster_id); m.easeTo({ center: (cl.geometry as any).coordinates, zoom: z + 0.3 }); }
    });
    for (const l of ['pt', 'cluster']) { m.on('mouseenter', l, () => (m.getCanvas().style.cursor = 'pointer')); m.on('mouseleave', l, () => (m.getCanvas().style.cursor = '')); }
    m.on('moveend', () => cb.current.onMove?.({ lat: m.getCenter().lat, lon: m.getCenter().lng, zoom: m.getZoom() })); const ro = new ResizeObserver(() => m.resize()); ro.observe(el.current!);
    return () => { ro.disconnect(); m.remove(); map.current = null; ready.current = false; };
  }, []);
  useEffect(() => { map.current?.jumpTo({ center: [center.lon, center.lat], zoom: 12.5 }); }, [center.lat, center.lon]);
  useEffect(() => { if (ready.current) (map.current!.getSource('p') as GeoJSONSource).setData(fc(places.filter((p) => p.lat != null).map((p) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [p.lon!, p.lat!] }, properties: { id: p.id, c: p.category, n: p.name } })))); }, [places, up]);
  useEffect(() => { if (!ready.current) return; const p = places.find((x) => x.id === selected && x.lat != null); (map.current!.getSource('sel') as GeoJSONSource).setData(fc(p ? [{ type: 'Feature', geometry: { type: 'Point', coordinates: [p.lon!, p.lat!] }, properties: { c: p.category } }] : [])); if (p) map.current!.easeTo({ center: [p.lon!, p.lat!], zoom: Math.max(map.current!.getZoom(), 15), duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 500 }); }, [selected, up]);
  useEffect(() => {
    if (!ready.current) return; (map.current!.getSource('line') as GeoJSONSource).setData(fc((lines ?? []).map((l) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: l.coords }, properties: { color: l.color, dashed: Boolean(l.dashed) } }))));
    const pts = (lines ?? []).flatMap((l) => l.coords); if (pts.length > 1) box(map.current!, pts);
  }, [lines, up]);
  useEffect(() => { const pts = [...(numbers ?? []).map((n) => [n.lon, n.lat] as [number, number]), ...places.filter((p) => p.lat != null).map((p) => [p.lon!, p.lat!] as [number, number])]; if (fit && map.current && pts.length > 1) box(map.current, pts); }, [fit, up]);
  useEffect(() => {
    marks.current.forEach((x) => x.remove()); marks.current = []; if (!map.current) return; const add = (cls: string, html: string, label: string, lat: number, lon: number) => { const d = document.createElement('div'); d.className = cls; d.innerHTML = html; d.setAttribute('aria-label', label); marks.current.push(new maplibregl.Marker({ element: d, anchor: cls === 'mk-home' ? 'bottom' : 'center' }).setLngLat([lon, lat]).addTo(map.current!)); };
    if (lodging) add('mk-home', '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 4v16"/><path d="M2 8h18a2 2 0 0 1 2 2v10"/><path d="M2 17h20"/><path d="M6 8v9"/></svg>', 'Szállás', lodging.lat, lodging.lon); for (const n of numbers ?? []) add('mk-num', String(n.n), `${n.n}. állomás`, n.lat, n.lon);
  }, [lodging, numbers, up]);
  return <div className={`map ${onPick ? 'picking' : ''}`}><div ref={el} className="gl" />{err && <div className="maperr">A térkép nem indult el: a böngésző nem támogatja a WebGL-t.</div>}</div>;
}
const fc = (features: any[]): any => ({ type: 'FeatureCollection', features });
const box = (m: M, pts: [number, number][]) => { const b = new maplibregl.LngLatBounds(); pts.forEach((p) => b.extend(p)); m.fitBounds(b, { padding: 56, maxZoom: 16, duration: 0 }); };
