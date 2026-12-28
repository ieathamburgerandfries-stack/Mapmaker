import type { MapDoc } from './types';

/** A user-made group of maps. A map is in at most one folder. */
export type Folder = { id: string; name: string };

const plain = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/**
 * The maps to show on the home page. Every word typed must appear somewhere in
 * the map's name or its folder's name, in any order. `folder` null means all maps.
 */
export function filterMaps(maps: MapDoc[], folders: Folder[], query: string, folder: string | null): MapDoc[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  const nameOf = new Map(folders.map((f) => [f.id, f.name]));
  return maps
    .filter((m) => folder === null || m.folder === folder)
    .filter((m) => {
      const text = plain(`${m.name} ${nameOf.get(m.folder ?? '') ?? ''}`);
      return words.every((w) => text.includes(w));
    })
    .sort((a, b) => b.createdAt - a.createdAt);
}

/** "Map 3": the first number not taken, so deleting maps never leads to two with the same name. */
export function nextName(maps: MapDoc[], stem: string): string {
  const used = new Set(maps.map((m) => m.name));
  let n = 1;
  while (used.has(`${stem} ${n}`)) n++;
  return `${stem} ${n}`;
}
