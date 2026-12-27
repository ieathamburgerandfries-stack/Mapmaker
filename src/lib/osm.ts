import type { LatLng } from './types';

/**
 * Footpaths come from OpenStreetMap through the public Overpass API. The data
 * is open (ODbL): anywhere it is shown, credit "© OpenStreetMap contributors".
 */
export const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';
export const OSM_CREDIT = '© OpenStreetMap contributors';

/** Everything a visitor can walk along within `radius` metres of `centre`. */
export function overpassQuery(centre: LatLng, radius: number): string {
  const around = `(around:${Math.round(radius)},${centre.lat.toFixed(6)},${centre.lng.toFixed(6)})`;
  return (
    `[out:json][timeout:25];(` +
    `way${around}[highway~"^(footway|path|pedestrian|steps|track|cycleway|bridleway|living_street|corridor)$"];` +
    `way${around}[highway=service][foot!=no];` +
    `);out geom;`
  );
}

/** Overpass JSON -> one list of points per path. */
export function parseOverpass(json: unknown): LatLng[][] {
  const els = (json as { elements?: { type: string; geometry?: { lat: number; lon: number }[] }[] })?.elements ?? [];
  return els
    .filter((e) => e.type === 'way' && Array.isArray(e.geometry) && e.geometry.length >= 2)
    .map((e) => e.geometry!.map((g) => ({ lat: g.lat, lng: g.lon })));
}

export async function fetchFootpaths(centre: LatLng, radius: number): Promise<LatLng[][]> {
  const res = await fetch(OVERPASS_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'data=' + encodeURIComponent(overpassQuery(centre, radius)),
  });
  if (!res.ok) throw new Error(`OpenStreetMap server replied ${res.status}. Try again in a minute.`);
  return parseOverpass(await res.json());
}
