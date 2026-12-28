import type { LatLng } from './types';

const R = 6371008.8; // mean Earth radius, metres
const RAD = Math.PI / 180;

/** Great-circle distance in metres. */
export function haversine(a: LatLng, b: LatLng): number {
  const dLat = (b.lat - a.lat) * RAD;
  const dLng = (b.lng - a.lng) * RAD;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Local flat-earth projection around `origin`: metres east and metres SOUTH.
 * South (not north) so the axes have the same handedness as image pixels
 * (x right, y down). Accurate to well under GPS noise over a few kilometres,
 * which is the scale of a park or a building.
 */
export function toLocal(origin: LatLng, p: LatLng): { e: number; s: number } {
  return {
    e: (p.lng - origin.lng) * RAD * R * Math.cos(origin.lat * RAD),
    s: -(p.lat - origin.lat) * RAD * R,
  };
}

export function fromLocal(origin: LatLng, e: number, s: number): LatLng {
  return {
    lat: origin.lat - s / (RAD * R),
    lng: origin.lng + e / (RAD * R * Math.cos(origin.lat * RAD)),
  };
}

/** Position reached by walking `metres` from `p` on compass bearing `deg` (0 = north, 90 = east). */
export function offset(p: LatLng, deg: number, metres: number): LatLng {
  const b = deg * RAD;
  return fromLocal(p, Math.sin(b) * metres, -Math.cos(b) * metres);
}

/** Parses "1.2540, 103.8238" (the format map apps copy to the clipboard). */
export function parseLatLng(text: string): LatLng | null {
  const m = text.trim().match(/^\(?\s*(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)\s*\)?$/);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

export function formatDistance(m: number): string {
  if (!isFinite(m)) return '–';
  if (m < 100) return `${Math.round(m)} m`;
  if (m < 1000) return `${Math.round(m / 5) * 5} m`;
  return `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`;
}

/** Walking time at 1.3 m/s (about 4.7 km/h). */
export function formatWalkTime(m: number): string {
  const min = Math.max(1, Math.round(m / 1.3 / 60));
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
}

/** Which way `b` lies from `a`, in words: "north", "south-west". */
export function compassPoint(a: LatLng, b: LatLng): string {
  const { e, s } = toLocal(a, b), names = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
  return names[Math.round(Math.atan2(e, -s) / (Math.PI / 4) + 8) % 8];
}
