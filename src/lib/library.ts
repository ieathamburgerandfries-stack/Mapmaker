import type { MapDoc } from './types';

/** A user-made group of maps, possibly inside another. A map is in at most one folder. */
export type Folder = { id: string; name: string; parent?: string };

const plain = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** The folder's name with those around it, outermost first. Stops at a loop rather than going round it. */
export function pathTo(folders: Folder[], id: string | null | undefined): Folder[] {
  const out: Folder[] = [], by = new Map(folders.map((f) => [f.id, f]));
  for (let f = id ? by.get(id) : undefined; f && !out.includes(f); f = f.parent ? by.get(f.parent) : undefined) out.unshift(f);
  return out;
}

/** Folders directly inside this one (null: at the top). One whose parent has gone counts as at the top. */
export function foldersIn(folders: Folder[], id: string | null): Folder[] {
  return folders.filter((f) => (f.parent && folders.some((p) => p.id === f.parent) ? f.parent : null) === id).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}

/** This folder and everything inside it, at any depth. */
export function within(folders: Folder[], id: string): Set<string> {
  const out = new Set([id]);
  for (let grew = true; grew; ) { grew = false; for (const f of folders) if (f.parent && out.has(f.parent) && !out.has(f.id)) { out.add(f.id); grew = true; } }
  return out;
}

/** Every folder in reading order with its depth, for choosing one. `except`: leave out this one and all in it (it cannot go inside itself). */
export function outline(folders: Folder[], except?: string): { folder: Folder; depth: number }[] {
  const skip = except ? within(folders, except) : new Set<string>(), out: { folder: Folder; depth: number }[] = [];
  const walk = (id: string | null, depth: number) => { for (const f of foldersIn(folders, id)) if (!skip.has(f.id) && depth < 20) { out.push({ folder: f, depth }); walk(f.id, depth + 1); } };
  walk(null, 0);
  return out;
}

/**
 * The maps to show on the home page. Without a search, those lying directly in the open folder (null: in none). With
 * one, every map in the open folder or anywhere below it whose name or folders contain every word typed, in any order.
 */
export function filterMaps(maps: MapDoc[], folders: Folder[], query: string, folder: string | null): MapDoc[] {
  const words = plain(query).split(/\s+/).filter(Boolean), ids = new Set(folders.map((f) => f.id));
  const below = folder ? within(folders, folder) : null;
  const shown = maps.filter((m) => {
    const f = m.folder && ids.has(m.folder) ? m.folder : null;
    if (!words.length) return f === folder;
    if (below && !(f && below.has(f))) return false;
    const text = plain([m.name, m.building ?? '', ...pathTo(folders, f).map((p) => p.name)].join(' '));
    return words.every((w) => text.includes(w));
  });
  // Floors in order of height; everything else newest first.
  const floor = (m: MapDoc) => (m.building ? floorOrder(m.floor) : null);
  return shown.sort((a, b) => { const x = floor(a), y = floor(b); return (a.building && a.building === b.building && x !== null && y !== null ? x - y : 0) || b.createdAt - a.createdAt; });
}

/** A park map still called what the app called it. */
export const UNNAMED = /^Park map \d+$/;
/** "Map 3": the first number not taken, so deleting maps never leads to two with the same name. */
export function nextName(maps: MapDoc[], stem: string): string {
  const used = new Set(maps.map((m) => m.name));
  let n = 1;
  while (used.has(`${stem} ${n}`)) n++;
  return `${stem} ${n}`;
}

// ---- Floors ---------------------------------------------------------------------

/** "Level 2", "L2", "2nd floor", "B1", "Basement 1", "ground" -> "2", "2", "2", "B1", "B1", "1". Null if it names no floor. */
export function parseFloor(text: string): string | null {
  const t = text.replace(/[_.]+/g, ' ').toLowerCase();
  if (/\b(ground|street)\s*(floor|level)?\b/.test(t)) return '1';
  const m = /\b(?:basement|b)\s*-?\s*0?(\d{1,2})\b/.exec(t);
  if (m) return `B${m[1]}`;
  if (/\bbasement\b/.test(t)) return 'B1';
  const n = /\b(?:level|lvl|floor|flr|storey|story|l)\s*-?\s*0?(\d{1,2})\b/.exec(t) ?? /\b0?(\d{1,2})(?:st|nd|rd|th)?\s*(?:floor|level|storey|story|flr)\b/.exec(t) ?? /^\s*0?(\d{1,2})\s*$/.exec(t);
  return n ? String(Number(n[1])) : /^\s*g\s*$/.test(t) ? '1' : null;
}
/** The floor that stands on the ground: the first, as Singapore counts. */
export const isGround = (floor?: string) => !!floor && parseFloor(floor) === '1';
/** Height order: B2, B1, 1, 2, 3; floors known only by a name ("Platform") last. */
export function floorOrder(floor?: string): number {
  const f = floor ? parseFloor(floor) : null;
  return f ? (f[0] === 'B' ? -Number(f.slice(1)) : Number(f)) : 999;
}
/** What the map is called: "Floor 2", "Floor B1", or a floor's own name as it is ("Concourse"). */
export const floorTitle = (floor: string) => { const f = parseFloor(floor); return f ? `Floor ${f}` : floor.trim(); };

export const sameBuilding = (a?: string, b?: string) => !!a && !!b && plain(a).replace(/[^\p{L}\p{N}]/gu, '') === plain(b).replace(/[^\p{L}\p{N}]/gu, '');

/** The lowest floor of this building that has no map yet, from the ground up. */
export function nextFloor(maps: MapDoc[], building?: string): string {
  const have = new Set(maps.filter((m) => sameBuilding(m.building, building)).map((m) => (m.floor ? parseFloor(m.floor) : null)));
  let n = 1;
  while (have.has(String(n))) n++;
  return String(n);
}

// ---- Filing by itself --------------------------------------------------------------

export const PCN_FOLDER = 'PCN';

/**
 * Files one map by what is known about it. Two or more floors of a building go into a folder named after it, each called
 * "Floor 2" and the like; a sign on the Park Connector Network goes into the PCN folder. Whatever the user has named or
 * filed by hand (`filed: 'user'`) is left alone.
 */
export function autoFile(id: string, maps: MapDoc[], folders: Folder[], pcn: boolean, newId: () => string): { maps: MapDoc[]; folders: Folder[]; into?: string } {
  const doc = maps.find((m) => m.id === id);
  if (!doc) return { maps, folders };
  const folderCalled = (name: string, prefer: (string | undefined)[] = []) => folders.find((f) => prefer.includes(f.id) && sameBuilding(f.name, name)) ?? folders.find((f) => sameBuilding(f.name, name));
  if (doc.kind === 'floorplan' && doc.building) {
    const family = maps.filter((m) => m.kind === 'floorplan' && sameBuilding(m.building, doc.building));
    const title = (m: MapDoc) => (m.floor ? floorTitle(m.floor) : null);
    if (family.length < 2) {
      const t = title(doc), name = t ? `${doc.building}: ${t}` : doc.building;
      return { maps: maps.map((m) => (m.id === id && m.filed !== 'user' ? { ...m, name } : m)), folders };
    }
    let folder = folderCalled(doc.building, family.map((m) => m.folder));
    if (!folder) {
      // Beside where its floors already are, if they agree on that.
      const at = new Set(family.filter((m) => m.id !== id).map((m) => m.folder));
      folder = { id: newId(), name: family.reduce((a, b) => (b.createdAt < a.createdAt ? b : a)).building!.trim(), ...(at.size === 1 && [...at][0] ? { parent: [...at][0] } : {}) };
      folders = [...folders, folder];
    }
    const into = folder.id, taken = new Set<string>();
    const next = new Map(family.filter((m) => m.filed !== 'user').sort((a, b) => a.createdAt - b.createdAt).map((m) => {
      const stem = title(m) ?? m.name;
      let name = stem;
      for (let n = 2; taken.has(name); n++) name = `${stem} (${n})`;
      taken.add(name);
      return [m.id, { ...m, folder: into, name }];
    }));
    return { maps: maps.map((m) => next.get(m.id) ?? m), folders, into };
  }
  if (doc.kind === 'outdoor' && pcn && doc.filed !== 'user') {
    let folder = folders.find((f) => f.name.trim().toUpperCase() === PCN_FOLDER);
    // Already in a folder inside PCN: as good as filed.
    if (folder && doc.folder && within(folders, folder.id).has(doc.folder)) return { maps, folders, into: doc.folder };
    if (!folder) { folder = { id: newId(), name: PCN_FOLDER }; folders = [...folders, folder]; }
    const into = folder.id;
    return { maps: maps.map((m) => (m.id === id ? { ...m, folder: into } : m)), folders, into };
  }
  return { maps, folders };
}
