import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

import { Level, levelsOf, TILE } from './lib/tiling';

/**
 * A map at its full sharpness. A phone does not show a large picture sharply when it is laid out small and enlarged, or laid out
 * large and shrunk: iPhones then draw from a shrunken copy. So the picture is cut into squares, once, and those in view are laid
 * out at just the size they have on the screen. The squares are files the phone may throw away; they are then cut again.
 */
export type Tiles = { levels: Level[]; /** For each level its squares, row by row; null: not cut yet. */ uris: (string | null)[][] };
type Entry = { tiles: Tiles; listeners: Set<() => void>; gone: boolean };
const all = new Map<string, Entry>();
let queue: Promise<unknown> = Promise.resolve();

const nameOf = (uri: string) => uri.split('?')[0].split('/').pop()!.replace(/[^\w.-]/g, '');
const folderOf = (name: string) => new Directory(Paths.cache, 'tiles', name);

function start(uri: string, width: number, height: number): Entry {
  const key = `${uri} ${width}`, had = all.get(key);
  if (had) { all.delete(key); all.set(key, had); return had; }
  const levels = levelsOf(width, height), e: Entry = { tiles: { levels, uris: levels.map((l) => Array<string | null>(l.cols * l.rows).fill(null)) }, listeners: new Set(), gone: false };
  all.set(key, e);
  while (all.size > 6) all.delete(all.keys().next().value!);
  // One picture at a time: each is large in memory while it is cut.
  queue = queue.then(() => cut(uri, width, height, e)).catch((x) => { all.delete(key); console.warn('Mapmaker: could not cut the picture', x); });
  return e;
}

async function cut(uri: string, width: number, height: number, e: Entry) {
  const { levels } = e.tiles, web = Platform.OS === 'web', png = /\.png$|^data:image\/png/i.test(web ? uri.slice(0, 200) : uri), kind = png ? 'png' : 'jpg', dir = web ? null : folderOf(`${nameOf(uri)}-${width}`);
  const tell = () => { e.tiles = { ...e.tiles, uris: e.tiles.uris.map((u) => [...u]) }; e.listeners.forEach((l) => l()); };
  const file = (l: number, n: number) => new File(dir!, `${l}-${n}.${kind}`);
  if (dir) {
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
    levels.forEach((l, i) => { for (let n = 0; n < l.cols * l.rows; n++) { const f = file(i, n); if (f.exists) e.tiles.uris[i][n] = f.uri; } });
    if (e.tiles.uris.every((u) => u.every(Boolean))) return tell();
  }
  // The smaller size first: it is there soonest, and is what is looked at first.
  for (let i = levels.length - 1; i >= 0; i--) {
    const l = levels[i], ctx = ImageManipulator.manipulate(uri);
    if (e.tiles.uris[i].every(Boolean)) continue;
    if (l.f < 1) ctx.resize({ width: l.w, height: l.h });
    const whole = await ctx.renderAsync();
    // What came is what counts, should the file be another size than was noted.
    const kx = whole.width / l.w, ky = whole.height / l.h;
    for (let n = 0; n < l.cols * l.rows && !e.gone; n++) {
      if (e.tiles.uris[i][n]) continue;
      const x = (n % l.cols) * TILE, y = Math.floor(n / l.cols) * TILE, x0 = Math.round(x * kx), y0 = Math.round(y * ky);
      const part = await ImageManipulator.manipulate(whole).crop({ originX: x0, originY: y0, width: Math.max(1, Math.min(whole.width, Math.round((x + TILE) * kx)) - x0), height: Math.max(1, Math.min(whole.height, Math.round((y + TILE) * ky)) - y0) }).renderAsync();
      const saved = await part.saveAsync(png ? { format: SaveFormat.PNG } : { format: SaveFormat.JPEG, compress: 0.95 });
      part.release?.();
      if (dir) { const to = file(i, n); if (to.exists) to.delete(); await new File(saved.uri).move(to); e.tiles.uris[i][n] = file(i, n).uri; } else e.tiles.uris[i][n] = saved.uri;
      if (n % 4 === 3) tell();
    }
    whole.release?.();
    tell();
  }
}

/** The squares of a picture, as they become ready. Null: not needed. */
export function useTiles(uri: string, width: number, height: number, needed: boolean): Tiles | null {
  const [tiles, setTiles] = useState<{ of: string; tiles: Tiles } | null>(null);
  useEffect(() => {
    if (!needed) return;
    const e = start(uri, width, height), l = () => setTiles({ of: uri, tiles: e.tiles });
    e.listeners.add(l);
    const t = setTimeout(l, 0);
    return () => { clearTimeout(t); e.listeners.delete(l); };
  }, [uri, width, height, needed]);
  return needed && tiles?.of === uri ? tiles.tiles : null;
}

/** The picture is being deleted: so are its squares. */
export function dropTiles(name: string) {
  if (Platform.OS === 'web') return;
  for (const [k, e] of all) if (k.includes(name)) { e.gone = true; all.delete(k); }
  try {
    const root = new Directory(Paths.cache, 'tiles');
    if (root.exists) for (const d of root.list()) if (d.name.startsWith(`${name}-`)) d.delete();
  } catch { /* the phone clears them itself */ }
}
