import { fromLocal, haversine, toLocal } from './geo';
import { fitGeoRef, geoToPx, GeoRef, pxToGeo } from './georef';
import { APP_NAME, OVERPASS_URL } from './osm';
import type { ControlPoint, LatLng, Px } from './types';

/**
 * Calibrating a floor plan from the building itself. The plan's outline (from
 * its wall lines) has the same shape as the building's footprint on the real
 * map, just turned, scaled and moved. Find the building from where the photo
 * was taken, then find the turn and scale that lay one outline on the other.
 */
export type Building = { name?: string; ring: LatLng[] };

export function overpassBuildings(centre: LatLng, radius = 150): string {
  return `[out:json][timeout:25];way(around:${Math.round(radius)},${centre.lat.toFixed(6)},${centre.lng.toFixed(6)})[building];out tags geom;`;
}

export function parseBuildings(json: unknown): Building[] {
  const els = (json as { elements?: { type: string; tags?: Record<string, string>; geometry?: { lat: number; lon: number }[] }[] })?.elements ?? [];
  return els
    .filter((e) => e.type === 'way' && (e.geometry?.length ?? 0) >= 4)
    .map((e) => ({ name: e.tags?.name, ring: e.geometry!.map((g) => ({ lat: g.lat, lng: g.lon })) }));
}

const inside = (ring: LatLng[], p: LatLng) => {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if (a.lat > p.lat !== b.lat > p.lat && p.lng < ((b.lng - a.lng) * (p.lat - a.lat)) / (b.lat - a.lat) + a.lng) hit = !hit;
  }
  return hit;
};

/** The building the user is in: the one containing `at`, else the one with the nearest corner. */
export function pickBuilding(list: Building[], at: LatLng): Building | null {
  const holding = list.filter((b) => inside(b.ring, at));
  const pool = holding.length ? holding : list;
  let best: Building | null = null, bd = Infinity;
  for (const b of pool) {
    // Among several that contain the point (a mall and a kiosk inside it), prefer the largest.
    const d = holding.length ? -b.ring.length - haversine(b.ring[0], b.ring[Math.floor(b.ring.length / 2)]) : Math.min(...b.ring.map((v) => haversine(v, at)));
    if (d < bd) { bd = d; best = b; }
  }
  return best;
}

/** Everything built around a spot. */
export async function fetchBuildings(at: LatLng, radius = 150): Promise<Building[]> {
  const res = await fetch(OVERPASS_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json', 'User-Agent': APP_NAME },
    body: 'data=' + encodeURIComponent(overpassBuildings(at, radius)),
  });
  if (!res.ok) throw new Error(`OpenStreetMap server replied ${res.status}. Try again in a minute.`);
  return parseBuildings(await res.json());
}
export const fetchBuilding = async (at: LatLng): Promise<Building | null> => pickBuilding(await fetchBuildings(at), at);

// ---- Finding a building by name -------------------------------------------------

export const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';
export type NamedBuilding = Building & { name: string; where: string };

/** Search address. One request per press of the button, as the service's usage policy asks. */
export function nominatimQuery(name: string, near?: LatLng | null): string {
  const q = [`q=${encodeURIComponent(name)}`, 'format=jsonv2', 'polygon_geojson=1', 'limit=8'];
  if (near) q.push(`viewbox=${near.lng - 0.25},${near.lat + 0.25},${near.lng + 0.25},${near.lat - 0.25}`); // prefers, does not restrict to
  return `${NOMINATIM_URL}?${q.join('&')}`;
}

/** Search results that have an outline (shops and bus stops do not). */
export function parseNamed(json: unknown): NamedBuilding[] {
  type G = { type: string; coordinates: number[][][] | number[][][][] };
  const list = (Array.isArray(json) ? json : []) as { name?: string; display_name?: string; category?: string; geojson?: G }[];
  return list.flatMap((r) => {
    const g = r.geojson;
    const rings = g?.type === 'Polygon' ? [(g.coordinates as number[][][])[0]] : g?.type === 'MultiPolygon' ? (g.coordinates as number[][][][]).map((p) => p[0]) : [];
    if (!rings.length || r.category === 'boundary' || r.category === 'place') return [];
    const ring = rings.sort((a, b) => b.length - a.length)[0].map(([lng, lat]) => ({ lat, lng }));
    const parts = (r.display_name ?? '').split(', ');
    return [{ name: r.name || parts[0], where: parts.slice(1, 4).join(', '), ring }];
  });
}

/** "Funan Mall" -> "Funan": the name without its everyday ending. Null if there is nothing to drop. */
export function plainName(name: string): string | null {
  const t = name.trim(), cut = t.replace(/[\s,]+(shopping\s+)?(mall|centre|center|building|hotel|plaza|complex|singapore)$/i, '').trim();
  return cut && cut !== t ? cut : null;
}

export async function findBuildings(name: string, near?: LatLng | null): Promise<NamedBuilding[]> {
  const ask = async (q: string) => {
    const res = await fetch(nominatimQuery(q, near), { headers: { 'User-Agent': APP_NAME } });
    if (!res.ok) throw new Error(`OpenStreetMap search replied ${res.status}. Try again in a minute.`);
    return parseNamed(await res.json());
  };
  const found = await ask(name), plain = plainName(name);
  if (found.length || !plain) return found;
  await new Promise((r) => setTimeout(r, 1100)); // the service allows one request a second
  return ask(plain);
}

export type Exit = { name: string; at: LatLng };

/** The exits in a search reply, by letter or number: "Bishan (NSL/CCL) Exit B" -> "Exit B". */
export function parseExits(json: unknown): Exit[] {
  const list = (Array.isArray(json) ? json : []) as { name?: string; type?: string; lat?: string; lon?: string }[];
  const seen = new Set<string>();
  return list.filter((r) => r.type === 'subway_entrance' && r.name && r.lat && r.lon)
    .map((r) => ({ name: /exit\s+\w+/i.exec(r.name!)?.[0] ?? r.name!, at: { lat: Number(r.lat), lng: Number(r.lon) } }))
    .filter((e) => !seen.has(e.name) && seen.add(e.name)).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}

/**
 * A station's exits. An underground station has no outline to match: what is on the map at street level is another
 * shape altogether (often several lines' worth), while platforms are plain rectangles. Its exits, though, are on
 * both the concourse plan and the map, so each is a pin without having to go and stand in it.
 */
export async function findExits(station: string, near?: LatLng | null): Promise<Exit[]> {
  const name = station.trim().replace(/\s+(mrt|lrt|station)\b/gi, '');
  const res = await fetch(nominatimQuery(`${name} Exit`, near).replace('limit=8', 'limit=30').replace('&polygon_geojson=1', ''), { headers: { 'User-Agent': APP_NAME } });
  if (!res.ok) throw new Error(`OpenStreetMap search replied ${res.status}. Try again in a minute.`);
  return parseExits(await res.json());
}

type P = { x: number; y: number };
function shape(poly: P[]) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length], k = p.x * q.y - q.x * p.y;
    a += k; cx += (p.x + q.x) * k; cy += (p.y + q.y) * k;
  }
  return { size: Math.sqrt(Math.abs(a) / 2), c: { x: cx / (3 * a), y: cy / (3 * a) } };
}
function rim(poly: P[], n: number): P[] {
  const len = poly.map((p, i) => Math.hypot(poly[(i + 1) % poly.length].x - p.x, poly[(i + 1) % poly.length].y - p.y));
  const total = len.reduce((t, v) => t + v, 0), out: P[] = [];
  for (let k = 0; k < n; k++) {
    let d = (k / n) * total, i = 0;
    while (d > len[i]) { d -= len[i]; i++; }
    const p = poly[i], q = poly[(i + 1) % poly.length], t = len[i] ? d / len[i] : 0;
    out.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
  }
  return out;
}
/** The corners of a closed line as plain numbers: this is asked a great many times. */
const flatten = (poly: P[]) => { const f = new Float64Array(2 * poly.length + 2); poly.forEach((p, i) => { f[2 * i] = p.x; f[2 * i + 1] = p.y; }); f[2 * poly.length] = poly[0].x; f[2 * poly.length + 1] = poly[0].y; return f; };
function toEdge(f: Float64Array, x: number, y: number): number {
  let best = Infinity, ax = f[0], ay = f[1];
  for (let i = 2; i < f.length; i += 2) {
    const bx = f[i], by = f[i + 1], dx = bx - ax, dy = by - ay, u = x - ax, v = y - ay, l2 = dx * dx + dy * dy, t = u * dx + v * dy;
    const e = t <= 0 || !l2 ? u * u + v * v : t >= l2 ? (x - bx) * (x - bx) + (y - by) * (y - by) : ((u * dy - v * dx) * (u * dy - v * dx)) / l2;
    if (e < best) best = e;
    ax = bx; ay = by;
  }
  return Math.sqrt(best);
}

export type OutlineFit = {
  controlPoints: ControlPoint[];
  ref: GeoRef;
  /** 1 = the two outlines coincide; below about 0.9 the shapes do not really agree. */
  match: number;
};

/**
 * Ways of laying the plan's outline on the building's footprint, best first.
 * A near-symmetrical building fits almost as well turned round, so several
 * candidates are returned for the user to choose between.
 */
export function fitOutline(outlinePx: Px[], ring: LatLng[], width: number, height: number, /** Only ways turned about this much. */ turned?: number): OutlineFit[] {
  if (outlinePx.length < 3 || ring.length < 4) return [];
  const origin: LatLng = { lat: ring.reduce((t, p) => t + p.lat, 0) / ring.length, lng: ring.reduce((t, p) => t + p.lng, 0) / ring.length };
  // True shapes, not wrapped ones: the notches of an L-shaped or stepped building are what
  // tell one way round from another. Drop the ring's repeated last point.
  const open = <T,>(l: T[], same: (a: T, b: T) => boolean) => (same(l[0], l[l.length - 1]) ? l.slice(0, -1) : l);
  const M: P[] = open(ring, (a, b) => a.lat === b.lat && a.lng === b.lng).map((g) => { const l = toLocal(origin, g); return { x: l.e, y: l.s }; });
  const Pp: P[] = outlinePx;
  const sm = shape(M), sp = shape(Pp), Mf = flatten(M);
  const rimP = rim(Pp, 90), rimM = rim(M, 90);
  // Picture pixel -> metres: scale k, turn r, centroid to centroid plus a shift.
  // `st` and `sk` are a slight stretch and skew, for a plan photographed a little off square.
  type V = { k: number; r: number; sx: number; sy: number; st: number; sk: number };
  const place = ({ k, r, sx, sy, st, sk }: V) => {
    const c = Math.cos(r), s = Math.sin(r);
    return (p: P) => {
      const u = (1 + st) * (p.x - sp.c.x) + sk * (p.y - sp.c.y), v = (1 - st) * (p.y - sp.c.y);
      return { x: k * (c * u - s * v) + sm.c.x + sx, y: k * (s * u + c * v) + sm.c.y + sy };
    };
  };
  // `cap` limits what any one spot can count for: a recess that this floor does not have should
  // not drag the rest of the walls out of line.
  const cost = (v: V, cap = Infinity) => {
    const fwd = place(v);
    const inPlan = flatten(Pp.map(fwd));
    let t = 0;
    for (const p of rimP) { const q = fwd(p); t += Math.min(cap, toEdge(Mf, q.x, q.y)); }
    for (const q of rimM) t += Math.min(cap, toEdge(inPlan, q.x, q.y));
    return t / (rimP.length + rimM.length) / sm.size;
  };
  const k0 = sm.size / sp.size;
  const still = { sx: 0, sy: 0, st: 0, sk: 0 };
  const coarse = Array.from({ length: 180 }, (_, i) => { const r = (i * 2 * Math.PI) / 180; return { r, c: cost({ k: k0, r, ...still }) }; });
  const minima = coarse.filter((v) => turned === undefined || Math.abs(Math.atan2(Math.sin(v.r - turned), Math.cos(v.r - turned))) < 0.2).filter((v) => { const i = coarse.indexOf(v); return v.c <= coarse[(i + 179) % 180].c && v.c <= coarse[(i + 1) % 180].c; }).sort((a, b) => a.c - b.c).slice(0, turned === undefined ? 4 : 1);
  const fits = minima.map((m) => {
    const v = { k: k0, r: m.r, ...still };
    const settle = (cap: number, bend: boolean) => {
      // Stretch and skew cost a little, so they are used only where they earn it.
      const score = (t: V) => cost(t, cap) + 0.03 * (Math.abs(t.st) + Math.abs(t.sk));
      let c = score(v), f = 1;
      for (let round = 0; round < 60 && f > 0.01; round++) {
        let better = false;
        const tries: Partial<V>[] = [
          { k: v.k * (1 + 0.05 * f) }, { k: v.k / (1 + 0.05 * f) }, { r: v.r + 0.03 * f }, { r: v.r - 0.03 * f },
          { sx: v.sx + 0.06 * f * sm.size }, { sx: v.sx - 0.06 * f * sm.size }, { sy: v.sy + 0.06 * f * sm.size }, { sy: v.sy - 0.06 * f * sm.size },
          ...(bend ? [{ st: Math.min(0.12, v.st + 0.03 * f) }, { st: Math.max(-0.12, v.st - 0.03 * f) }, { sk: Math.min(0.15, v.sk + 0.03 * f) }, { sk: Math.max(-0.15, v.sk - 0.03 * f) }] : []),
        ];
        for (const t of tries) { const w = { ...v, ...t }, cw = score(w); if (cw < c - 1e-9) { Object.assign(v, w); c = cw; better = true; } }
        if (!better) f /= 2;
      }
    };
    settle(Infinity, false);
    settle(0.06 * sm.size, true);
    const fwd = place(v);
    const controlPoints = [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: height }, { x: 0, y: height }].map((p, i) => ({
      id: `auto${i}`, px: p,
      geo: ((q) => fromLocal(origin, q.x, q.y))(fwd(p)),
    }));
    return { controlPoints, ref: fitGeoRef(controlPoints)!, match: Math.max(0, 1 - cost(v) * 4), turn: v.r };
  });
  // Two starting angles can settle into the same answer: keep one of each.
  const turnBetween = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  return fits.filter((f) => f.ref).sort((a, b) => b.match - a.match)
    .filter((f, i, all) => !all.slice(0, i).some((g) => turnBetween(f.turn, g.turn) < 0.12))
    .map(({ controlPoints, ref, match }) => ({ controlPoints, ref, match }));
}

// ---- Ground floor: walls onto the real outline -----------------------------------

export type Stretch = {
  /** Spots on the plan's outer walls and where the real outline has them: what `withTies` bends the plan with. */
  pins: ControlPoint[]; reach: number; noise: number;
  /** How far the walls had to move, typically, and what share of the outline found its wall. */
  meters: number; share: number;
};

/**
 * Once a ground-floor plan lies on its building, what is left between its outer walls and the real outline is the
 * plan's own error (or the photo's), so each stretch of wall is pulled onto the outline and the inside follows. Only for
 * the ground floor: the outline on the map is where the building meets the ground, and says nothing of floors above.
 * A wall with no outline near it that runs the same way (a recess, a canopy) is left where it is.
 */
export function stretchToOutline(outlinePx: Px[], ring: LatLng[], ref: GeoRef, width: number, height: number): Stretch | null {
  const real = ring.map((g) => geoToPx(ref, g)), side = Math.max(width, height), limit = 0.06 * side, n = 72;
  if (real.length < 4 || outlinePx.length < 3) return null;
  const walk = (poly: P[]) => { const r = rim(poly, n * 4); return r.map((p, i) => { const a = r[(i + r.length - 3) % r.length], b = r[(i + 3) % r.length], l = Math.hypot(b.x - a.x, b.y - a.y) || 1; return { p, dx: (b.x - a.x) / l, dy: (b.y - a.y) / l }; }); };
  const turn = (poly: P[]) => poly.reduce((t, p, i) => { const q = poly[(i + 1) % poly.length]; return t + p.x * q.y - q.x * p.y; }, 0) > 0;
  const closed = (l: P[]) => (Math.hypot(l[0].x - l[l.length - 1].x, l[0].y - l[l.length - 1].y) < 1e-6 ? l.slice(0, -1) : l);
  const same = turn(closed(real)) === turn(outlinePx), W = walk(outlinePx), pins: ControlPoint[] = [], moved: number[] = [];
  const R = walk(same ? closed(real) : closed(real).slice().reverse());
  for (let i = 0; i < R.length; i += 4) {
    const r = R[i];
    let best: (typeof W)[number] | null = null, bd = Infinity;
    for (const w of W) {
      const along = r.dx * w.dx + r.dy * w.dy; // walls facing the same way only
      if (along < 0.8) continue;
      const d = Math.hypot(w.p.x - r.p.x, w.p.y - r.p.y);
      if (d < bd) { bd = d; best = w; }
    }
    if (!best || bd > limit) continue;
    pins.push({ id: `auto-w${i}`, px: best.p, geo: pxToGeo(ref, r.p) });
    moved.push(bd);
  }
  if (pins.length < n / 2) return null;
  moved.sort((a, b) => a - b);
  return { pins, reach: 0.09 * side, noise: 0.004 * side, meters: moved[moved.length >> 1] * ref.metersPerPx, share: pins.length / n };
}
