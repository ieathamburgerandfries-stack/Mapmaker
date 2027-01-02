import { haversine } from './geo';
import { Park, parksQuery, parseParks } from './parks';
import { connectorsNear, longRoutes } from './pcn';
import type { World } from './roadslide';
import type { LatLng } from './types';

/**
 * Footpaths come from OpenStreetMap through the public Overpass API. The data
 * is open (ODbL): anywhere it is shown, credit "© OpenStreetMap contributors".
 */
/** OpenStreetMap's services ask every app to say who it is. */
export const APP_NAME = 'Mapmaker/1.0 (https://github.com/ieathamburgerandfries-stack/Mapmaker)';
export const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';
/** The same data, on a server of someone else's: asked when the first one is down or busy, which happens daily. */
export const OVERPASS_SPARE = 'https://overpass.kumi.systems/api/interpreter';

/** Asks OpenStreetMap, and if that server does not answer, the spare one. */
export async function overpass(query: string): Promise<unknown> {
  let why: Error | undefined;
  for (const url of [OVERPASS_URL, OVERPASS_SPARE]) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json', 'User-Agent': APP_NAME },
        body: 'data=' + encodeURIComponent(query),
      });
      if (res.ok) return await res.json();
      why ??= new Error(`OpenStreetMap server replied ${res.status}. Try again in a minute.`);
      if (res.status < 429) break; // the question is at fault, not the server
    } catch (e) { why ??= e as Error; }
  }
  throw why;
}
export const OSM_CREDIT = '© OpenStreetMap contributors';

/** Everything a visitor can walk along within `radius` metres of `centre`; with `roads`, streets too. */
export function overpassQuery(centre: LatLng, radius: number, roads = false): string {
  const around = `(around:${Math.round(radius)},${centre.lat.toFixed(6)},${centre.lng.toFixed(6)})`;
  return (
    `[out:json][timeout:25];(` +
    `way${around}[highway~"^(footway|path|pedestrian|steps|track|cycleway|bridleway|living_street|corridor)$"];` +
    `way${around}[highway=service][foot!=no];` +
    (roads ? `way${around}[highway~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential)(_link)?$"];` : '') +
    `);out geom;`
  );
}

/** Streets only: what a sign draws in grey. */
export function roadsQuery(centre: LatLng, radius: number): string {
  // Far out, small streets are too many to fetch and too fine to have been drawn.
  const kinds = radius > 4500 ? '(motorway|trunk|primary|secondary|tertiary|unclassified)(_link)?' : '(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street)(_link)?';
  return `[out:json][timeout:25];way(around:${Math.round(radius)},${centre.lat.toFixed(6)},${centre.lng.toFixed(6)})[highway~"^${kinds}$"];out geom;`;
}

export async function fetchRoads(centre: LatLng, radius: number): Promise<LatLng[][]> {
  return parseOverpass(await overpass(roadsQuery(centre, radius)));
}

/** What a sign draws that stays where it is: streets, and the edges of rivers, lakes and the sea. */
export function worldQuery(centre: LatLng, radius: number): string {
  const a = `(around:${Math.round(radius)},${centre.lat.toFixed(6)},${centre.lng.toFixed(6)})`;
  return roadsQuery(centre, radius).replace(';way(', ';(way(').replace(/;out geom;$/, `;way${a}[natural~"^(water|coastline)$"];relation${a}[natural=water];way${a}[waterway~"^(river|canal|stream|drain)$"];);out tags geom;`);
}
type Way = { type: string; tags?: Record<string, string>; geometry?: { lat: number; lon: number }[]; members?: { geometry?: { lat: number; lon: number }[] }[] };
/** Park connectors come from NParks' own lines, which the app carries with it. */
export function parseWorld(json: unknown, centre: LatLng, radius: number, green: LatLng[][] = [], listed?: LatLng[][]): World {
  const w: Required<World> = { roads: [], big: [], green, listed: listed ?? green, water: [], wide: [], rims: [] };
  // A reservoir's outline, or the coast, goes on for miles: only what is near is of use.
  const near = (g: { lat: number; lon: number }[]) => { const out: LatLng[][] = []; let run: LatLng[] = []; for (const p of g) { const q = { lat: p.lat, lng: p.lon }; run.push(q); if (haversine(q, centre) > 1.15 * radius) { if (run.length > 2) out.push(run); run = [q]; } } if (run.length > 1) out.push(run); return out; };
  for (const e of (json as { elements?: Way[] })?.elements ?? []) {
    const lines = (e.geometry ? [e.geometry] : (e.members ?? []).map((m) => m.geometry ?? [])).filter((g) => g.length > 1);
    for (const g of lines) {
      const l = near(g);
      if (e.tags?.highway) { w.roads.push(...l); if (/^(motorway|trunk|primary)/.test(e.tags.highway)) w.big.push(...l); continue; }
      w.water.push(...l);
      let long = 0; for (let i = 1; i < g.length && long < 900; i++) long += haversine({ lat: g[i - 1].lat, lng: g[i - 1].lon }, { lat: g[i].lat, lng: g[i].lon });
      if (e.tags?.natural && long >= 900) w.wide.push(...l);
    }
  }
  return w;
}
/** Park connectors, and the long routes that signs pick out in a colour of their own; and those of them that NParks lists. */
const paths = (at: LatLng, radius: number): [LatLng[][], LatLng[][]] => (inSingapore(at) ? [[...connectorsNear(at, radius), ...longRoutes().flatMap((r) => r.lines.filter((l) => l.some((p) => haversine(p, at) < radius)))], connectorsNear(at, radius, true)] : [[], []]);
export const fetchWorld = async (centre: LatLng, radius: number): Promise<World> =>
  parseWorld(await overpass(worldQuery(centre, radius)), centre, radius, ...paths(centre, radius));

/** For a map of a whole region, such as the overview of the Park Connector Network: expressways, the coast and the large lakes. */
export const WIDE = 22000;
export async function fetchRegion(centre: LatLng): Promise<World> {
  const a = `(around:${WIDE},${centre.lat.toFixed(6)},${centre.lng.toFixed(6)})`;
  return parseWorld(await overpass(`[out:json][timeout:60];(way${a}[highway~"^(motorway|trunk)$"];way${a}[natural=coastline];relation${a}[natural=water][name];);out tags geom;`), centre, WIDE, ...paths(centre, WIDE));
}

/** Parks and reserves around, as outlines. */
export async function fetchParks(centre: LatLng, radius: number): Promise<Park[]> {
  return parseParks(await overpass(parksQuery(centre, radius)));
}

/** Overpass JSON -> one list of points per path. */
export function parseOverpass(json: unknown): LatLng[][] {
  const els = (json as { elements?: { type: string; geometry?: { lat: number; lon: number }[] }[] })?.elements ?? [];
  return els
    .filter((e) => e.type === 'way' && Array.isArray(e.geometry) && e.geometry.length >= 2)
    .map((e) => e.geometry!.map((g) => ({ lat: g.lat, lng: g.lon })));
}

export async function fetchFootpaths(centre: LatLng, radius: number, roads = false): Promise<LatLng[][]> {
  return parseOverpass(await overpass(overpassQuery(centre, radius, roads)));
}

// ---- Singapore: NParks open data ----------------------------------------------

/**
 * NParks publishes the Park Connector Network and park tracks as GeoJSON on
 * data.gov.sg under Singapore's Open Data Licence. These are the official
 * lines the park signs are drawn from, so they are the best reference for
 * aligning a photographed PCN sign.
 */
export const SG_DATASETS = {
  parkConnectorLoop: 'd_a69ef89737379f231d2ae93fd1c5707f',
  nparksTracks: 'd_306cc1018cb733346681883ee6d73054',
};
export const SG_CREDIT = 'Contains information from NParks via data.gov.sg (Singapore Open Data Licence)';
export const inSingapore = (p: LatLng) => p.lat > 1.15 && p.lat < 1.48 && p.lng > 103.59 && p.lng < 104.1;

/** Lines from a GeoJSON FeatureCollection that come within `radius` metres of `centre`. */
export function parseGeoJsonLines(json: unknown, centre: LatLng, radius: number): LatLng[][] {
  type Geom = { type: string; coordinates: unknown };
  const feats = (json as { features?: { geometry?: Geom }[] })?.features ?? [];
  const out: LatLng[][] = [];
  for (const f of feats) {
    const g = f.geometry;
    if (!g) continue;
    const parts = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? (g.coordinates as unknown[]) : [];
    for (const part of parts as number[][][]) {
      const line = part.map(([lng, lat]) => ({ lat, lng }));
      if (line.length >= 2 && line.some((p) => haversine(p, centre) <= radius)) out.push(line);
    }
  }
  return out;
}

/** Downloads one data.gov.sg dataset (a few MB, islandwide) and keeps the lines near `centre`. */
export async function fetchSgLines(datasetId: string, centre: LatLng, radius: number): Promise<LatLng[][]> {
  const poll = await fetch(`https://api-open.data.gov.sg/v1/public/api/datasets/${datasetId}/poll-download`);
  const info = (await poll.json()) as { code: number; data?: { url?: string } };
  if (info.code !== 0 || !info.data?.url) throw new Error('data.gov.sg did not provide the dataset. Try again in a minute.');
  return parseGeoJsonLines(await (await fetch(info.data.url)).json(), centre, radius);
}

/**
 * Every NParks line near `centre`: park connectors (2 MB islandwide) and tracks inside parks and
 * reserves (25 MB).
 * Dataset ids do change (one did in 2026), so one that is missing is skipped; it is only an
 * error when none of them can be had.
 */
export async function fetchNParks(centre: LatLng, radius: number): Promise<LatLng[][]> {
  const got = await Promise.allSettled(Object.values(SG_DATASETS).map((id) => fetchSgLines(id, centre, radius)));
  const ok = got.flatMap((g) => (g.status === 'fulfilled' ? g.value : []));
  const failed = got.find((g) => g.status === 'rejected');
  if (!ok.length && failed) throw failed.reason;
  return ok;
}

// ---- Photo location -------------------------------------------------------------

/** The photo's lens, as a 35 mm-equivalent focal length (24-28 is a phone's main camera, 13-16 its ultra-wide). */
export function exifLens(exif: Record<string, unknown> | null | undefined): number | undefined {
  if (!exif) return undefined;
  const inner = (exif['{Exif}'] as Record<string, unknown> | undefined) ?? {};
  const v = Number(exif.FocalLengthIn35mmFilm ?? exif.FocalLenIn35mmFilm ?? inner.FocalLenIn35mmFilm ?? inner.FocalLengthIn35mmFilm);
  return v >= 8 && v <= 400 ? v : undefined;
}

/** Where a photo was taken, from its EXIF data. Handles the shapes iOS and Android report. */
export function exifLocation(exif: Record<string, unknown> | null | undefined): LatLng | null {
  if (!exif) return null;
  const gps = (exif['{GPS}'] as Record<string, unknown> | undefined) ?? {};
  const num = (v: unknown): number | null => {
    if (typeof v === 'number') return v;
    if (Array.isArray(v) && v.length === 3) return Number(v[0]) + Number(v[1]) / 60 + Number(v[2]) / 3600;
    if (typeof v === 'string') {
      const parts = v.split(',').map((t) => { const [n, d] = t.split('/').map(Number); return d ? n / d : n; });
      if (parts.length === 3 && parts.every(isFinite)) return parts[0] + parts[1] / 60 + parts[2] / 3600;
      if (parts.length === 1 && isFinite(parts[0])) return parts[0];
    }
    return null;
  };
  let lat = num(exif.GPSLatitude ?? gps.Latitude), lng = num(exif.GPSLongitude ?? gps.Longitude);
  if (lat === null || lng === null || (lat === 0 && lng === 0)) return null;
  if (String(exif.GPSLatitudeRef ?? gps.LatitudeRef ?? '').toUpperCase().startsWith('S')) lat = -Math.abs(lat);
  if (String(exif.GPSLongitudeRef ?? gps.LongitudeRef ?? '').toUpperCase().startsWith('W')) lng = -Math.abs(lng);
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}
