import { toLocal } from './geo';
import { LONG_ROUTES, STRETCHES } from './pcnData';
import type { LatLng } from './types';

/** A named piece of the Park Connector Network. `loop`: the NParks loop it belongs to; none for those only OpenStreetMap has. */
export type Stretch = { name: string; loop?: string; lines: LatLng[][] };

function decode(text: string): LatLng[] {
  const out: LatLng[] = [];
  let i = 0, lat = 0, lng = 0;
  const next = () => { let v = 0, s = 0, b: number; do { b = text.charCodeAt(i++) - 63; v |= (b & 31) << s; s += 5; } while (b >= 32); return v & 1 ? ~(v >> 1) : v >> 1; };
  while (i < text.length) { lat += next(); lng += next(); out.push({ lat: lat / 1e5, lng: lng / 1e5 }); }
  return out;
}
const open = (rows: typeof STRETCHES): Stretch[] => rows.map(([name, loop, lines]) => ({ name, loop: loop || undefined, lines: lines.split(' ').map(decode) }));
let some: Stretch[] | null = null, long: Stretch[] | null = null;
export const stretches = () => (some ??= open(STRETCHES));
/** The Round Island Route, Coast-to-Coast Trail, Rail Corridor and Eastern Corridor: partly on connectors, partly on the road. */
export const longRoutes = () => (long ??= open(LONG_ROUTES));

/** Metres from here to the nearest point of these lines. */
function away(at: LatLng, lines: LatLng[][]): number {
  let best = Infinity;
  for (const l of lines) {
    if (l.every((p) => Math.abs(p.lat - at.lat) > 0.03 || Math.abs(p.lng - at.lng) > 0.03)) continue;
    let a = toLocal(at, l[0]);
    for (let i = 1; i < l.length; i++) {
      const b = toLocal(at, l[i]), dx = b.e - a.e, dy = b.s - a.s, t = Math.max(0, Math.min(1, -(a.e * dx + a.s * dy) / (dx * dx + dy * dy || 1)));
      best = Math.min(best, Math.hypot(a.e + t * dx, a.s + t * dy));
      a = b;
    }
  }
  return best;
}

/** Metres from here to the nearest park connector. */
export const toParkConnector = (at: LatLng): number => Math.min(...stretches().map((s) => away(at, s.lines)));

/** The park connectors within `radius` metres or so. `own`: only those NParks itself lists, which its signs can be expected to show. */
export function connectorsNear(at: LatLng, radius: number, own = false): LatLng[][] {
  const near = (l: LatLng[]) => l.some((p) => { const q = toLocal(at, p); return Math.hypot(q.e, q.s) < radius; });
  return stretches().filter((s) => !own || s.loop).flatMap((s) => s.lines.filter(near));
}

/** A sign this close to a park connector counts as standing on the network. */
export const ON_NETWORK = 200;

/** Is this sign part of the Park Connector Network: by its own name, or by where it stands? */
export function onParkConnector(name: string, at: LatLng | null | undefined): boolean {
  return /\b(park connector|pcn|pc)\b/i.test(name) || (!!at && toParkConnector(at) <= ON_NETWORK);
}

/** The stretch a sign stands on, going by where that is: the nearest, if there is one close by. */
export function stretchAt(at: LatLng, most = 120): Stretch | null {
  let best: Stretch | null = null, d = most;
  for (const s of stretches()) { if (!s.name) continue; const v = away(at, s.lines); if (v < d - 8) { d = v; best = s; } }
  return best;
}
