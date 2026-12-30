import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Category, Img, Place, Text } from '../shared/types';
import { CATS, color, Icon, type IconName } from './icons';
import { useHungarian } from './translate';
import { getState, load, type Entry, type Key, KEY_LABEL } from './store';

export function Btn({ icon, children, kind = 'plain', onClick, href, active, label, disabled, small }: { icon?: IconName; children?: ReactNode; kind?: 'plain' | 'main' | 'ghost'; onClick?: () => void; href?: string | null; active?: boolean; label?: string; disabled?: boolean; small?: boolean }) {
  const cls = `btn ${kind} ${active ? 'on' : ''} ${children ? '' : 'sq'} ${small ? 'sm' : ''}`, inner = <>{icon && <Icon name={icon} size={18} fill={active && (icon === 'heart' || icon === 'star')} />}{children && <span>{children}</span>}</>;
  if (href) return <a className={cls} href={href} target="_blank" rel="noopener noreferrer" aria-label={label} title={label} onClick={onClick}>{inner}</a>;
  return <button type="button" className={cls} onClick={onClick} disabled={disabled} aria-label={label} title={label} aria-pressed={active}>{inner}</button>;
}
export function Photo({ img, cat, alt, big, credit }: { img: Img | null; cat?: Category; alt: string; big?: boolean; credit?: boolean }) {
  const [bad, setBad] = useState(0); useEffect(() => setBad(0), [img?.thumb]); const src = img && (big && !bad ? img.large : bad < 2 ? img.thumb : null);
  if (!src) return <div className="photo none" style={{ color: cat ? color(cat) : undefined }} role="img" aria-label={`${alt}: nincs szabadon felhasználható fénykép`}><Icon name={cat ? CATS[cat].icon : 'pin'} size={34} /><small>Nincs fénykép</small></div>;
  return <div className="photo"><img src={src} alt={alt} loading="lazy" decoding="async" onError={() => setBad((b) => (big && b === 0 ? 1 : 2))} />{credit && <a className="credit" href={img!.page} target="_blank" rel="noopener noreferrer">Fotó: {img!.credit}</a>}</div>;
}
export const Missing = ({ children = 'Nincs adat' }: { children?: ReactNode }) => <span className="missing">{children}</span>;
export function Prose({ t, lines }: { t: Text | null; lines?: number }) {
  const h = useHungarian(t);
  if (!t) return <p><Missing>Ehhez nem találtam leírást a forrásokban.</Missing></p>;
  return <div className="prose"><p lang={h.translated ? 'hu' : t.lang} style={lines ? { WebkitLineClamp: lines, display: '-webkit-box', WebkitBoxOrient: 'vertical', overflow: 'hidden' } : undefined}>{h.text}</p>{!lines && <p className="src">Forrás: <a href={t.url} target="_blank" rel="noopener noreferrer">{t.source}</a>{(t.ai || h.translated) && ', gépi magyar szöveg a forrás alapján'}{t.lang !== 'hu' && !h.translated && <>, eredeti nyelven. {h.busy ? 'Fordítás folyamatban…' : h.run ? <button type="button" className="link" onClick={h.run}>Fordítás magyarra</button> : <a href={h.link!} target="_blank" rel="noopener noreferrer">Fordítás magyarra</a>}</>}</p>}</div>;
}
export function Tabs<T extends string>({ value, onChange, items, label }: { value: T; onChange: (v: T) => void; items: { id: T; label: string; icon?: IconName; n?: number }[]; label: string }) {
  return <div className="tabs" role="group" aria-label={label}>{items.map((i) => <button key={i.id} type="button" aria-pressed={value === i.id} onClick={() => onChange(i.id)}>{i.icon && <Icon name={i.icon} size={17} />}{i.label}{i.n != null && <em>{i.n}</em>}</button>)}</div>;
}
export function Status({ e, k }: { e: Entry<any>; k: Key }) {
  if (e.status === 'error') return <div className="note bad" role="alert"><Icon name="warn" /><div><b>{KEY_LABEL[k]}: az adatok nem töltődtek be.</b><p>{e.error}</p><Btn small icon="refresh" onClick={() => load(k)}>Újra</Btn></div></div>;
  if (!e.data) return <div className="note" role="status"><span className="spin"><Icon name="loader" /></span><div><b>{KEY_LABEL[k]} összegyűjtése…</b><p>Új városnál ez akár egy percig is tarthat, utána azonnal megnyílik.</p></div></div>;
  const w: string[] = e.warnings ?? [];
  return <>{e.error && <div className="note bad"><Icon name="warn" /><div><b>A frissítés nem sikerült, a korábban mentett adatokat látod.</b><p>{e.error}</p><Btn small icon="refresh" onClick={() => load(k, true)}>Újra</Btn></div></div>}{w.length > 0 && <div className="note bad"><Icon name="warn" /><div><b>Hiányos adatok</b><p>Ezeket most nem adta vissza a forrás: {w.join(', ')}.</p><Btn small icon="refresh" onClick={() => load(k, true)}>Újra</Btn></div></div>}{e.translating && <p className="src" role="status">A magyar szövegek készülnek, addig az eredeti leírás látszik.</p>}</>;
}
export const Empty = ({ icon, title, children }: { icon: IconName; title: string; children?: ReactNode }) => <div className="empty"><Icon name={icon} size={30} /><h3>{title}</h3><div>{children}</div></div>;
export function Sheet({ open, onClose, title, children, side }: { open: boolean; onClose: () => void; title: string; children: ReactNode; side?: boolean }) {
  const ref = useRef<HTMLDivElement>(null), close = useRef(onClose); close.current = onClose;
  useEffect(() => { if (!open) return; const prev = document.activeElement as HTMLElement | null; ref.current?.focus(); const k = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current(); if (e.key === 'Tab' && ref.current) { const f = [...ref.current.querySelectorAll<HTMLElement>('a[href],button:not(:disabled),input,select,textarea')].filter((x) => x.offsetParent); if (!f.length) return; const a = f[0], z = f[f.length - 1]; if (e.shiftKey && (document.activeElement === a || document.activeElement === ref.current)) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); } } }; addEventListener('keydown', k); return () => { removeEventListener('keydown', k); prev?.focus?.(); }; }, [open]);
  if (!open) return null;
  return <div className={`scrim ${side ? 'side' : ''}`} onClick={(e) => e.target === e.currentTarget && onClose()}><div className="sheet" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref}><header><h2>{title}</h2><Btn icon="x" label="Bezárás" onClick={onClose} /></header><div className="body">{children}</div></div></div>;
}
export const CatTag = ({ c }: { c: Category }) => <span className="cat"><i style={{ background: color(c) }} />{CATS[c].label}</span>;
export const Fee = ({ p }: { p: Place }) => (p.fee === 'free' ? <span className="free">Ingyenes</span> : p.fee === 'paid' ? <span>Fizetős</span> : <Missing>Nincs adat</Missing>);
export const cc = () => getState().data.city.data?.countryCode ?? null;
