import fs from 'fs';
import path from 'path';

import { haversine } from '../../src/lib/geo';
import { sameBuilding } from '../../src/lib/library';
import { twinsOf } from '../../src/lib/levels';
import type { LatLng, MapDoc, Px, Upload } from '../../src/lib/types';

export type Corners = NonNullable<NonNullable<MapDoc['made']>['corners']>;
export type Case = { id: string; name: string; indoor: boolean; matte?: boolean; whole?: boolean; asPhoto?: boolean; photos: (Omit<Upload, 'image' | 'sent' | 'joined'> & { file: string; corners?: Corners })[] };
export type Result = {
  id: string; name: string; photos: number; /** Of several photos, how many could be joined. */ used?: number; failed?: string;
  straight?: string; known?: string; circle?: boolean; legend?: boolean; recoloured?: boolean; shine?: number; size?: [number, number];
  place?: string; match?: number; centre?: LatLng; here?: Px; offline?: true;
  /** Share of the drawn roads within 25 m of a real one, and how far those typically are, in metres. */ roads?: { on: number; median: number };
  seconds?: number;
};

/** Everything on this computer that can be made anew: each map from its own photos, and each place that has several maps from all of theirs. */
export function casesIn(root: string): { cases: Case[]; without: string[] } {
  const maps: MapDoc[] = [], without: string[] = [], album = path.join(root, 'photos');
  for (const d of fs.existsSync(root) ? fs.readdirSync(root) : []) try { maps.push((JSON.parse(fs.readFileSync(path.join(root, d, 'map.json'), 'utf8')) as { map: MapDoc }).map); } catch { /* not a map's folder */ }
  let index: Record<string, string> = {};
  try { index = JSON.parse(fs.readFileSync(path.join(album, 'index.json'), 'utf8')) as Record<string, string>; } catch { /* no photos yet */ }
  const fileOf = (id: string) => { const f = index[id] && path.join(album, index[id]); if (!f) return null; const j = f.replace(/\.hei[cf]$/i, '.jpg'); return fs.existsSync(j) && /\.(jpe?g|png)$/i.test(j) ? j : null; };
  const own = new Map<string, Case>(), seen = new Map<string, string>();
  for (const m of maps.sort((a, b) => a.createdAt - b.createdAt)) {
    const all = m.made?.photos ?? [], there = all.filter((p) => fileOf(p.id)), raw = there.filter((p) => !p.joined);
    // Several made into one, from before each was kept, stand in for them.
    const use = there.some((p) => p.joined) ? there.filter((p) => p.joined) : raw;
    if (!use.length) { without.push(m.name); continue; }
    const photos = use.map((p, i) => { const { id, joined: _joined, ...q } = p; return { ...q, takenAt: q.takenAt ?? m.takenAt, file: fileOf(id)!, ...(i === 0 && m.made!.corners ? { corners: m.made!.corners } : {}) }; });
    const same = photos.map((p) => p.file).sort().join();
    // Floors cut from one sheet, or the same photo made into a map twice: once is enough.
    if (seen.has(same)) continue;
    seen.set(same, m.id);
    own.set(m.id, { id: m.id, name: m.name, indoor: m.kind === 'floorplan', matte: m.matte, whole: m.whole, asPhoto: m.asPhoto, photos });
  }
  // One place, several maps: also from all their photos at once. Whether they do show one sign is seen when they are joined.
  const cases = [...own.values()], done = new Set<string>();
  for (const m of maps) {
    if (!own.has(m.id) || done.has(m.id)) continue;
    const twins = new Set(twinsOf(m, maps).map((n) => n.map.id)), group = maps.filter((o) => own.has(o.id) && !done.has(o.id) && (o === m || (o.kind === m.kind && (o.kind === 'floorplan' ? !!o.building && sameBuilding(o.building, m.building) && !!o.floor && o.floor === m.floor : twins.has(o.id) || (!!o.takenAt && !!m.takenAt && haversine(o.takenAt, m.takenAt) < 30)))));
    if (group.length < 2) continue;
    group.forEach((o) => done.add(o.id));
    const first = own.get(group[0].id)!, files = new Set<string>(), photos = group.flatMap((o) => own.get(o.id)!.photos).filter((p) => !files.has(p.file) && !!files.add(p.file));
    if (photos.length > 1) cases.push({ ...first, id: `all-${group[0].id}`, name: `${first.name}, all ${group.length} maps together`, photos });
  }
  return { cases, without };
}

const gone = (r: Result) => !!r.failed || r.place === 'not placed';
/** What became of a map since last time. Better or worse goes by what can be measured; how it looks is for the eye. */
export function compare(a: Result | undefined, b: Result, changed: number): { verdict: 'new' | 'same' | 'changed' | 'better' | 'worse'; why: string[] } {
  if (!a) return { verdict: 'new', why: [] };
  const worse: string[] = [], better: string[] = [], other: string[] = [], put = (d: number, text: string) => (d > 0 ? better : worse).push(text), pct = (v: number) => `${Math.round(100 * v)}%`;
  if (!!a.failed !== !!b.failed) put(a.failed ? 1 : -1, b.failed ? `failed: ${b.failed}` : 'works now');
  if (!a.failed && !b.failed) {
    const online = !a.offline && !b.offline;
    if (online && gone(a) !== gone(b)) put(gone(a) ? 1 : -1, gone(b) ? 'no longer placed' : 'placed now');
    else if (online && a.centre && b.centre) {
      const moved = haversine(a.centre, b.centre);
      if (a.roads && b.roads && Math.abs(b.roads.on - a.roads.on) > 0.04) put(b.roads.on - a.roads.on, `roads on real ones ${pct(a.roads.on)} → ${pct(b.roads.on)}`);
      if (a.roads && b.roads && Math.abs(b.roads.median - a.roads.median) > Math.max(0.5, 0.15 * a.roads.median)) put(a.roads.median - b.roads.median, `typically ${a.roads.median.toFixed(1)} → ${b.roads.median.toFixed(1)} m off`);
      if (moved > 15) other.push(`moved by ${Math.round(moved)} m`);
    }
    if (a.used !== undefined && b.used !== undefined && a.used !== b.used) put(b.used - a.used, `${a.used} → ${b.used} photos joined`);
    if (a.circle !== b.circle) other.push(b.circle ? 'cut to a circle now' : 'no longer cut to its circle');
    if (a.legend !== b.legend) other.push(b.legend ? 'has a legend now' : 'its legend is gone');
    if (a.straight !== b.straight) other.push(`straightened: ${a.straight} → ${b.straight}`);
    if (a.size && b.size && Math.abs(Math.log((b.size[0] * b.size[1]) / (a.size[0] * a.size[1]))) > 0.05) other.push(`${a.size.join('×')} → ${b.size.join('×')} pixels`);
    if (changed > 0.004) other.push(`${(100 * changed).toFixed(1)}% of the picture looks different`);
  }
  const why = [...worse, ...better, ...other];
  return { verdict: worse.length ? 'worse' : better.length ? 'better' : other.length ? 'changed' : 'same', why };
}
