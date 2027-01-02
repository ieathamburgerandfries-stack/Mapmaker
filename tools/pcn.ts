/**
 * Makes src/lib/pcnData.ts: the lines of Singapore's park connectors, by name.
 *
 *   npx esbuild tools/pcn.ts --bundle --platform=node --outfile=/tmp/pcn.js && node /tmp/pcn.js nparks.geojson osm.json
 *
 * nparks.geojson: NParks' "Park Connector Loop" from data.gov.sg (d_a69ef89737379f231d2ae93fd1c5707f).
 * osm.json: from Overpass, [out:json];relation(1.2,103.6,1.48,104.06)[route~"^(bicycle|foot)$"][name];out geom;
 * NParks' file comes first. It leaves out connectors that its own signs show, and the long routes on the public road: those are
 * OpenStreetMap's.
 */
import fs from 'fs';
import path from 'path';

import { haversine, toLocal } from '../src/lib/geo';
import type { LatLng } from '../src/lib/types';

type Named = { name: string; loop?: string; lines: LatLng[][] };
const [nparks, osm] = process.argv.slice(2).map((f) => JSON.parse(fs.readFileSync(f, 'utf8')) as unknown);
const tidy = (s: string) => s.replace(/\s+/g, ' ').replace(/^Lower Seletar Res Park.*/, 'Lower Seletar Reservoir Park').replace(/^Interim RIR.*/, 'Sengkang West Way').replace(/^Singapore River RIR$/, 'Singapore River Promenade').replace(/^(Bishan)[- ]Ang Mo Kio Park.*/, '$1-Ang Mo Kio Park').replace(/^(East Coast Park|Pasir Ris Park|Sengkang Riverside Park) ?(\(|Bridge).*/, '$1').replace(/^Hougang Avenue/, 'Hougang Ave').replace(/^Clementi Wood /, 'Clementi Woods ').replace(/ \((btwn|KJE|TPE|PIE|BKE|Potong|Stagmont|Woodlands R|Brickland|Ulu Sembawang PC|Opposite|opp)[^)]*\)?/gi, '').replace(/^Chua Chu/, 'Choa Chu').replace(/(Ang Mo Kio|Punggol|Sengkang|Pasir Ris|Jurong|West Coast|Sembawang)( [A-Z][\w ]*?)? Park \d$/, '$1$2 Park').replace(/\b(Park Connector|PC)\b.*$/, 'PC').replace(/Ang Mo Kio (Ave(nue)?) /, 'Ang Mo Kio Ave ').trim();

function simplify(l: LatLng[], most: number): LatLng[] {
  if (l.length < 3) return l;
  const o = l[0], p = l.map((g) => toLocal(o, g)), a = p[0], b = p[p.length - 1], dx = b.e - a.e, dy = b.s - a.s, L = dx * dx + dy * dy; let far = 0, at = 0;
  for (let i = 1; i < p.length - 1; i++) { const t = L ? Math.max(0, Math.min(1, ((p[i].e - a.e) * dx + (p[i].s - a.s) * dy) / L)) : 0, d = Math.hypot(a.e + t * dx - p[i].e, a.s + t * dy - p[i].s); if (d > far) { far = d; at = i; } }
  return far <= most ? [l[0], l[l.length - 1]] : [...simplify(l.slice(0, at + 1), most).slice(0, -1), ...simplify(l.slice(at), most)];
}
/** Lines that go on where another ends, as one. */
function joined(lines: LatLng[][]): LatLng[][] {
  const left = lines.filter((l) => l.length > 1), out: LatLng[][] = [], near = (a: LatLng, b: LatLng) => haversine(a, b) < 2;
  while (left.length) {
    let l = left.pop()!;
    for (let more = true; more;) { more = false; for (let i = 0; i < left.length; i++) { const q = left[i], a = l[0], z = l[l.length - 1]; if (near(z, q[0])) l = [...l, ...q.slice(1)]; else if (near(z, q[q.length - 1])) l = [...l, ...[...q].reverse().slice(1)]; else if (near(a, q[q.length - 1])) l = [...q.slice(0, -1), ...l]; else if (near(a, q[0])) l = [...[...q].reverse().slice(0, -1), ...l]; else continue; left.splice(i, 1); more = true; break; } }
    out.push(l);
  }
  return out;
}
function encode(l: LatLng[]): string {
  let out = '', lat = 0, lng = 0;
  const put = (d: number) => { let v = d < 0 ? ~(d << 1) : d << 1; while (v >= 32) { out += String.fromCharCode((32 | (v & 31)) + 63); v >>= 5; } out += String.fromCharCode(v + 63); };
  for (const p of l) { const a = Math.round(p.lat * 1e5), b = Math.round(p.lng * 1e5); put(a - lat); put(b - lng); lat = a; lng = b; }
  return out;
}

const all = new Map<string, Named>(), add = (name: string, loop: string | undefined, lines: LatLng[][]) => { const k = `${name}|${loop ?? ''}`, n = all.get(k); if (n) n.lines.push(...lines); else all.set(k, { name, loop, lines: [...lines] }); };
for (const f of (nparks as { features: { properties: { PARK: string; PCN_LOOP: string }; geometry: { type: string; coordinates: number[][] | number[][][] } }[] }).features) {
  const g = f.geometry, c = (g.type === 'LineString' ? [g.coordinates] : g.coordinates) as number[][][];
  add(tidy(f.properties.PARK ?? ''), (f.properties.PCN_LOOP ?? '').replace('Urban Central', 'Central Urban'), c.map((l) => l.map(([lng, lat]) => ({ lat, lng }))));
}
// Where NParks has a line already, within 30 m, OpenStreetMap's adds nothing.
const grid = new Set<string>(), cell = (g: LatLng, x = 0, y = 0) => `${Math.round(g.lat / 0.00027) + y},${Math.round(g.lng / 0.00027) + x}`, along = (l: LatLng[], each: (g: LatLng) => void) => { for (let i = 1; i < l.length; i++) { const n = Math.max(1, Math.ceil(haversine(l[i - 1], l[i]) / 12)); for (let s = 0; s <= n; s++) each({ lat: l[i - 1].lat + ((l[i].lat - l[i - 1].lat) * s) / n, lng: l[i - 1].lng + ((l[i].lng - l[i - 1].lng) * s) / n }); } };
const mark = (l: LatLng[]) => along(l, (g) => { for (let y = -1; y < 2; y++) for (let x = -1; x < 2; x++) grid.add(cell(g, x, y)); });
for (const n of all.values()) n.lines.forEach(mark);
const LONG = /^(Round Island Route|Coast-to-Coast Trail|Rail Corridor|Eastern Corridor)$/, PATHS = /Park Connector|Connector$|Promenade|Waterway|Linear Park|Canal/, long: Named[] = [];
type Rel = { t?: string; type?: string; n?: string; tags?: { name?: string }; l?: number[][][]; members?: { geometry?: { lat: number; lon: number }[] }[] };
const els = (Array.isArray(osm) ? osm : (osm as { elements: Rel[] }).elements) as Rel[], rest = (e: Rel) => Number(/^Park Connector Network$/.test(e.n ?? e.tags?.name ?? ''));
// Those with a name of their own first; then what only belongs to the network as a whole.
for (const e of els.sort((a, b) => rest(a) - rest(b))) {
  const name = e.n ?? e.tags?.name ?? '', lines = e.l?.map((l) => l.map(([lat, lng]) => ({ lat, lng }))) ?? (e.members ?? []).map((m) => (m.geometry ?? []).map((p) => ({ lat: p.lat, lng: p.lon })));
  if ((e.t ?? e.type) !== 'relation') continue;
  if (LONG.test(name)) long.push({ name, lines });
  if (!PATHS.test(name)) continue;
  const fresh: LatLng[][] = [];
  for (const l of joined(lines)) { let run: LatLng[] = []; const push = () => { let d = 0; for (let i = 1; i < run.length; i++) d += haversine(run[i - 1], run[i]); if (d > 150) fresh.push(run); run = []; }; along(l, (g) => { if (grid.has(cell(g))) push(); else run.push(g); }); push(); }
  if (fresh.length) { add(rest(e) ? '' : tidy(name), undefined, fresh); fresh.forEach(mark); }
}
const length = (n: Named[]) => n.reduce((t, v) => t + v.lines.reduce((s, l) => s + l.reduce((q, p, i) => q + (i ? haversine(l[i - 1], p) : 0), 0), 0), 0) / 1000;
const own = [...all.values()].filter((n) => n.loop), more = [...all.values()].filter((n) => !n.loop), row = (n: Named) => `  [${JSON.stringify(n.name)}, ${JSON.stringify(n.loop ?? '')}, ${JSON.stringify(joined(n.lines).map((l) => encode(simplify(l, 4))).join(' '))}],`;
const text = `/**
 * Made by tools/pcn.ts. Park connectors as short encoded lines (Google's polyline format, simplified to 4 m): name, loop, lines.
 * NParks' "Park Connector Loop" dataset, data.gov.sg, ${new Date().toISOString().slice(0, 7)}: contains information from NParks accessed under the Singapore Open
 * Data Licence. Those without a loop, and the long routes: © OpenStreetMap contributors (ODbL).
 */
type Row = [name: string, loop: string, lines: string];
export const STRETCHES: Row[] = [
${[...own, ...more].map(row).join('\n')}
];
export const LONG_ROUTES: Row[] = [
${long.map(row).join('\n')}
];
`;
fs.writeFileSync(path.join(process.cwd(), 'src/lib/pcnData.ts'), text);
console.log(`${own.length} stretches of NParks (${length(own).toFixed(0)} km), ${more.length} more from OpenStreetMap (${length(more).toFixed(0)} km), ${long.length} long routes (${length(long).toFixed(0)} km), ${(text.length / 1000).toFixed(0)} kB`);
console.log(own.map((n) => n.name).sort().join('; ')); console.log('+', more.map((n) => n.name).join('; '));
