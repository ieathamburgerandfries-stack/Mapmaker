import { averageFixes, Fix } from './filter';
import { fromLocal, toLocal } from './geo';
import { GeoRef, pxToGeo } from './georef';
import type { LatLng, Px } from './types';

/**
 * Checking how far off a map's blue dot is: somebody stands on a spot they can point out on the map, and what the GPS
 * said there is compared with where that spot is. Readings from several people and phones can be put together.
 */
export type Check = {
  id: string; /** Milliseconds. */ at: number;
  map: string; mapName: string;
  who: string; phone: string;
  /** The spot on the picture, and where the map says that is. */ px: Px; spot: LatLng;
  /** The GPS there, averaged. */ gps: LatLng;
  /** Its own idea of how good it is, metres. */ said: number | null;
  /** How many readings, and how far they lay apart (metres, typically). */ fixes: number; spread: number;
  /** Degrees the compass was off, clockwise positive, if that was checked. */ turn?: number;
};

export const SECONDS = 10;

export function reading(fixes: Fix[]): Pick<Check, 'gps' | 'said' | 'fixes' | 'spread'> | null {
  const m = averageFixes(fixes);
  if (!m) return null;
  const said = fixes.map((f) => f.accuracy).filter((v): v is number => v != null), off = fixes.map((f) => { const { e, s } = toLocal(m, f); return Math.hypot(e, s); });
  return { gps: { lat: m.lat, lng: m.lng }, said: said.length ? middle(said) : null, fixes: fixes.length, spread: middle(off) };
}

/** Metres the GPS was east and north of the spot. */
export function miss(c: Pick<Check, 'spot' | 'gps'>): { e: number; n: number; off: number } {
  const { e, s } = toLocal(c.spot, c.gps);
  return { e, n: -s, off: Math.hypot(e, s) };
}
/** Degrees from `want` to `got`, clockwise positive, -180 to 180. */
export const turned = (want: number, got: number) => ((((got - want) % 360) + 540) % 360) - 180;
/** The way from one place to another, degrees clockwise from north. */
export function bearing(a: LatLng, b: LatLng): number { const { e, s } = toLocal(a, b); return ((Math.atan2(e, -s) * 180) / Math.PI + 360) % 360; }
/** Judged by where the map is placed now, which may have changed since. */
export const against = (ref: GeoRef | null, c: Check): Check => (ref ? { ...c, spot: pxToGeo(ref, c.px) } : c);

function middle(v: number[]): number { const s = [...v].sort((a, b) => a - b), k = s.length >> 1; return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; }

export type Summary = {
  n: number; /** Metres: half of the readings were closer than this, and nine in ten. */ usual: number; most: number;
  /** What nearly all readings are off by in the same direction: metres, and the way. Null if there is no such thing. */ shift: { m: number; to: LatLng; from: LatLng } | null;
  /** Metres left without that. */ scatter: number;
  /** Share of readings within what the phone itself said. */ honest: number | null;
  /** Degrees the compass was usually off, either way. */ turn: number | null; turns: number;
};
export function summary(all: Check[]): Summary | null {
  if (!all.length) return null;
  const m = all.map(miss), off = m.map((v) => v.off).sort((a, b) => a - b), e = middle(m.map((v) => v.e)), n = middle(m.map((v) => v.n)), left = middle(m.map((v) => Math.hypot(v.e - e, v.n - n)));
  const said = all.map((c, i) => ({ said: c.said, off: m[i].off })).filter((v) => v.said != null), turns = all.flatMap((c) => (c.turn == null ? [] : [Math.abs(c.turn)])), shift = Math.hypot(e, n);
  // One person at one spot proves nothing about the map: buildings push the GPS aside too.
  return {
    n: all.length, usual: middle(off), most: off[Math.min(off.length - 1, Math.ceil(0.9 * off.length) - 1)],
    shift: all.length >= 5 && shift > 2 && shift > (2.5 * left) / Math.sqrt(all.length) ? { m: shift, from: all[0].spot, to: fromLocal(all[0].spot, e, -n) } : null, scatter: left,
    honest: said.length ? said.filter((v) => v.off <= v.said!).length / said.length : null, turn: turns.length ? middle(turns) : null, turns: turns.length,
  };
}

// ---- As a file, for a spreadsheet and for putting several together ---------------------------------------------
const HEAD = ['id', 'time', 'map id', 'map', 'name', 'phone', 'error m', 'east m', 'north m', 'phone said m', 'readings', 'spread m', 'compass off deg', 'spot lat', 'spot lng', 'gps lat', 'gps lng', 'picture x', 'picture y'];
/** Quoted where needed. A cell that a spreadsheet would take for a formula gets a quote mark in front. */
const cell = (v: string | number) => { const t = typeof v === 'number' ? String(v) : /^[=+\-@\t]/.test(v) ? `'${v}` : v; return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
const to = (v: number, d: number) => Number(v.toFixed(d));
export function toCsv(all: Check[]): string {
  const row = (c: Check) => { const m = miss(c); return [c.id, new Date(c.at).toISOString(), c.map, c.mapName, c.who, c.phone, to(m.off, 2), to(m.e, 2), to(m.n, 2), c.said == null ? '' : to(c.said, 1), c.fixes, to(c.spread, 2), c.turn == null ? '' : to(c.turn, 1), to(c.spot.lat, 7), to(c.spot.lng, 7), to(c.gps.lat, 7), to(c.gps.lng, 7), to(c.px.x, 1), to(c.px.y, 1)]; };
  return '\ufeff' + [HEAD, ...all.map(row)].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

function rows(text: string): string[][] {
  const out: string[][] = [[]]; let now = '', quoted = false;
  const t = text.replace(/^\ufeff/, ''), sep = (t.split(/\r?\n/, 1)[0].match(/;/g)?.length ?? 0) > 5 ? ';' : ','; // some spreadsheets save with semicolons
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (quoted) { if (c !== '"') now += c; else if (t[i + 1] === '"') { now += '"'; i++; } else quoted = false; continue; }
    if (c === '"') quoted = true;
    else if (c === sep) { out[out.length - 1].push(now); now = ''; }
    else if (c === '\n') { out[out.length - 1].push(now); now = ''; out.push([]); }
    else if (c !== '\r') now += c;
  }
  out[out.length - 1].push(now);
  return out.filter((r) => r.length > 1);
}
/** Reads such a file. Throws if it is something else. */
export function fromCsv(text: string): Check[] {
  const [head, ...rest] = rows(text), at = Object.fromEntries((head ?? []).map((h, i) => [h.trim(), i]));
  if (HEAD.some((h) => at[h] === undefined)) throw new Error('This is not a file of accuracy checks from Mapmaker.');
  return rest.flatMap((r) => {
    const s = (h: string) => (r[at[h]] ?? '').replace(/^'(?=[=+\-@\t])/, ''), n = (h: string) => (s(h).trim() === '' ? NaN : Number(s(h))), time = Date.parse(s('time'));
    const c: Check = {
      id: s('id'), at: time, map: s('map id'), mapName: s('map'), who: s('name'), phone: s('phone'), px: { x: n('picture x'), y: n('picture y') }, spot: { lat: n('spot lat'), lng: n('spot lng') }, gps: { lat: n('gps lat'), lng: n('gps lng') },
      said: Number.isFinite(n('phone said m')) ? n('phone said m') : null, fixes: n('readings') || 1, spread: n('spread m') || 0, ...(Number.isFinite(n('compass off deg')) ? { turn: n('compass off deg') } : {}),
    };
    return c.id && [time, c.px.x, c.px.y, c.spot.lat, c.spot.lng, c.gps.lat, c.gps.lng].every(Number.isFinite) && Math.abs(c.gps.lat) <= 90 && Math.abs(c.spot.lat) <= 90 ? [c] : [];
  });
}
