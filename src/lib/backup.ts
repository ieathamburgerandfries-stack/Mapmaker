import type { Folder } from './library';
import type { MapDoc } from './types';
import { madeOf } from './uploads';

/** Everything needed to rebuild the library: one file, pictures included. */
export type Backup = {
  app: 'mapmaker';
  version: 1;
  savedAt: number;
  folders: Folder[];
  maps: MapDoc[];
  /** By map id (and `<id>~legend` for its legend): file ending and the picture itself as base64. */
  pictures: Record<string, { type: string; data: string }>;
};

const isPoint = (p: unknown) => !!p && typeof p === 'object';
const TYPES = ['jpg', 'jpeg', 'png', 'webp', 'heic', 'gif'];
/** Under what name a map's legend goes, wherever pictures are listed by map. */
export const legendOf = (id: string) => `${id}~legend`;
/** Ids become file names, so only what the app itself produces is let through. */
export const goodId = (id: unknown): id is string => typeof id === 'string' && /^[\w-]{1,64}$/.test(id);

/** Reads a backup file. Throws, in plain words, on anything that is not one. */
export function parseBackup(text: string): Backup {
  let b: Partial<Backup>;
  try { b = JSON.parse(text) as Partial<Backup>; } catch { throw new Error('This is not a Mapmaker backup, or it is incomplete.'); }
  if (!b || b.app !== 'mapmaker' || !Array.isArray(b.maps)) throw new Error('This is not a Mapmaker backup.');
  if (b.version !== 1) throw new Error('This backup was made by a newer version of Mapmaker. Update the app first.');
  const maps = b.maps.filter((m) => m && goodId(m.id) && typeof m.name === 'string' && m.width > 0 && m.height > 0
    && [m.controlPoints, m.nodes, m.edges].every((l) => Array.isArray(l) && l.every(isPoint)));
  if (b.maps.length && !maps.length) throw new Error('No usable maps in this backup.');
  const pictures: Backup['pictures'] = {};
  for (const m of maps) {
    for (const k of [m.id, legendOf(m.id)]) {
      const p = b.pictures?.[k];
      if (p && TYPES.includes(p.type) && typeof p.data === 'string' && p.data) pictures[k] = p;
    }
  }
  const folders = (Array.isArray(b.folders) ? b.folders : []).filter((f) => f && goodId(f.id) && typeof f.name === 'string');
  return { app: 'mapmaker', version: 1, savedAt: Number(b.savedAt) || 0, folders, maps, pictures };
}

/** A map as it goes into a backup: without the files that only exist on this phone. */
export function portable(m: MapDoc): MapDoc {
  const { source: _source, plain: _plain, batch: _batch, base: _base, corners: _corners, due: _due, next: _next, from: _from, shots: _shots, ...rest } = m;
  const made = madeOf(m);
  return made ? { ...rest, made } : rest;
}

const age = (m: MapDoc) => m.changedAt ?? m.createdAt ?? 0;

/**
 * What the library becomes. A map only in the backup is added; one in both keeps whichever was changed last;
 * one only on the phone stays. `take` lists the maps that come from the backup.
 */
export function merge(now: { maps: MapDoc[]; folders: Folder[] }, b: Pick<Backup, 'maps' | 'folders'>) {
  const mine = new Map(now.maps.map((m) => [m.id, m]));
  const folders = [...now.folders], moved = new Map<string, string>();
  for (const f of b.folders) {
    if (folders.some((g) => g.id === f.id)) continue;
    // Made again by hand under the same name: file into that one.
    const same = folders.find((g) => g.name === f.name);
    if (same) moved.set(f.id, same.id); else folders.push(f);
  }
  // Folders within folders: point at the one actually used, and at nothing if it did not come along.
  const fresh = new Set(b.folders.map((f) => f.id));
  for (let i = now.folders.length; i < folders.length; i++) {
    const f = folders[i], parent = f.parent && (moved.get(f.parent) ?? f.parent);
    if (fresh.has(f.id)) folders[i] = { id: f.id, name: f.name, ...(parent && parent !== f.id && folders.some((g) => g.id === parent) ? { parent } : {}) };
  }
  const incoming = b.maps.filter((m) => !mine.has(m.id) || age(m) > age(mine.get(m.id)!));
  const take = incoming.map((m) => m.id);
  const fixed = new Map(incoming.map((m) => {
    const folder = m.folder && (moved.get(m.folder) ?? m.folder);
    return [m.id, { ...m, folder: folder && folders.some((f) => f.id === folder) ? folder : undefined }];
  }));
  const added = incoming.filter((m) => !mine.has(m.id));
  const maps = [...now.maps.map((m) => fixed.get(m.id) ?? m), ...added.map((m) => fixed.get(m.id)!)];
  return { maps, folders, take, added: added.length };
}
