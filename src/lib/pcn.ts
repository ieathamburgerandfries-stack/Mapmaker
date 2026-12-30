import { toLocal } from './geo';
import { PCN_LINES } from './pcnData';
import type { LatLng } from './types';

let lines: LatLng[][] | null = null;
function decode(text: string): LatLng[] {
  const out: LatLng[] = [];
  let i = 0, lat = 0, lng = 0;
  const next = () => { let v = 0, s = 0, b: number; do { b = text.charCodeAt(i++) - 63; v |= (b & 31) << s; s += 5; } while (b >= 32); return v & 1 ? ~(v >> 1) : v >> 1; };
  while (i < text.length) { lat += next(); lng += next(); out.push({ lat: lat / 1e5, lng: lng / 1e5 }); }
  return out;
}

/** Metres from here to the nearest park connector. */
export function toParkConnector(at: LatLng): number {
  lines ??= PCN_LINES.split(' ').map(decode);
  let best = Infinity;
  for (const l of lines) {
    if (Math.abs(l[0].lat - at.lat) > 0.06 || Math.abs(l[0].lng - at.lng) > 0.06) continue;
    let a = toLocal(at, l[0]);
    for (let i = 1; i < l.length; i++) {
      const b = toLocal(at, l[i]), dx = b.e - a.e, dy = b.s - a.s, t = Math.max(0, Math.min(1, -(a.e * dx + a.s * dy) / (dx * dx + dy * dy || 1)));
      best = Math.min(best, Math.hypot(a.e + t * dx, a.s + t * dy));
      a = b;
    }
  }
  return best;
}

/** The park connectors within `radius` metres or so. */
export function connectorsNear(at: LatLng, radius: number): LatLng[][] {
  lines ??= PCN_LINES.split(' ').map(decode);
  return lines.filter((l) => l.some((p) => { const q = toLocal(at, p); return Math.hypot(q.e, q.s) < radius; }));
}

/** A sign this close to a park connector counts as standing on the network. */
export const ON_NETWORK = 200;

/** Is this sign part of the Park Connector Network: by its own name, or by where it stands? */
export function onParkConnector(name: string, at: LatLng | null | undefined): boolean {
  return /\b(park connector|pcn|pc)\b/i.test(name) || (!!at && toParkConnector(at) <= ON_NETWORK);
}
