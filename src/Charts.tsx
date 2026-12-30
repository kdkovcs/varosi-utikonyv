import { useState } from 'react';
export interface Datum { label: string; value: number; color: string; text?: string }
/** Fánkdiagram: 2 px rés a szeletek közt, jelmagyarázat értékkel, táblázatos olvasat képernyőolvasónak. */
export function Donut({ data, unit, title }: { data: Datum[]; unit: string; title: string }) {
  const [h, setH] = useState<number | null>(null); const d = data.filter((x) => x.value > 0), sum = d.reduce((s, x) => s + x.value, 0); if (!sum) return <p className="missing">Ehhez még nincs elég adat.</p>;
  const R = 70, C = 2 * Math.PI * R; let at = 0; const cur = h != null ? d[h] : null;
  return <div className="donut"><svg viewBox="0 0 200 200" role="img" aria-label={`${title}: ${d.map((x) => `${x.label} ${x.value}`).join(', ')}`}>{d.map((x, i) => { const len = (x.value / sum) * C, o = at; at += len; return <circle key={x.label} cx="100" cy="100" r={R} fill="none" stroke={x.color} strokeWidth={h === i ? 32 : 26} strokeDasharray={`${Math.max(1, len - (d.length > 1 ? 2 : 0))} ${C}`} strokeDashoffset={-o} transform="rotate(-90 100 100)" onMouseEnter={() => setH(i)} onMouseLeave={() => setH(null)} />; })}<text x="100" y="100" textAnchor="middle" className="big">{cur ? cur.value : sum}</text><text x="100" y="120" textAnchor="middle" className="small">{cur ? `${Math.round((cur.value / sum) * 100)}%` : unit}</text></svg>
    <ul className="legend">{d.map((x, i) => <li key={x.label} onMouseEnter={() => setH(i)} onMouseLeave={() => setH(null)}><i style={{ background: x.color }} /><span>{x.label}</span><b>{x.value}</b></li>)}</ul></div>;
}
export function Bars({ data, fmt, onPick }: { data: (Datum & { id?: string })[]; fmt: (n: number) => string; onPick?: (id: string) => void }) {
  const max = Math.max(...data.map((d) => d.value), 0); if (!data.length || !max) return <p className="missing">Ehhez még nincs elég adat.</p>;
  return <ul className="bars">{data.map((d, i) => <li key={d.id ?? i} title={`${d.label}: ${d.text ?? fmt(d.value)}`}>{d.id && onPick ? <button type="button" onClick={() => onPick(d.id!)}>{d.label}</button> : <span>{d.label}</span>}<div><i style={{ width: `${Math.max(1, (d.value / max) * 100)}%`, background: d.color }} /></div><b>{d.text ?? fmt(d.value)}</b></li>)}</ul>;
}
export function Timeline({ rows, colorOf }: { rows: { label: string; items: { from: number; to: number; title: string; kind: string }[] }[]; colorOf: (k: string) => string }) {
  const all = rows.flatMap((r) => r.items); if (!all.length) return <p className="missing">Az útitervben még nincs program.</p>; const a = Math.floor(Math.min(...all.map((x) => x.from)) / 60) * 60, b = Math.max(a + 60, Math.ceil(Math.max(...all.map((x) => x.to)) / 60) * 60), span = b - a, step = span > 720 ? 180 : 120;
  return <div className="timeline">{rows.map((r) => <div key={r.label} className="row"><span>{r.label}</span><div>{r.items.map((x, i) => <i key={i} title={`${x.title}: ${t(x.from)}–${t(x.to)}`} style={{ left: `${((x.from - a) / span) * 100}%`, width: `calc(${((x.to - x.from) / span) * 100}% - 2px)`, background: colorOf(x.kind) }} />)}</div></div>)}<div className="axis"><span /><div>{Array.from({ length: Math.floor(span / step) + 1 }, (_, i) => <em key={i} style={{ left: `${((i * step) / span) * 100}%` }}>{t(a + i * step)}</em>)}</div></div></div>;
}
const t = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(Math.round(m % 60)).padStart(2, '0')}`;
