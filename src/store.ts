import AsyncStorage from '@react-native-async-storage/async-storage';
import { File, Paths } from 'expo-file-system';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import { Backup, merge, legendOf } from './lib/backup';
import { dropTiles } from './tiles';
import { pxToGeo } from './lib/georef';
import { autoFile, Folder, within } from './lib/library';
import { onParkConnector } from './lib/pcn';
import { over } from './lib/level';
import { refOf } from './lib/levels';
import type { MapDoc } from './lib/types';
import { pooled, uploadsOf } from './lib/uploads';
import { toBase64 } from './imageio';

/**
 * All maps live in one small in-memory list that is mirrored to AsyncStorage.
 * Map images are copied into the app's document directory so they survive
 * the photo being deleted from the camera roll.
 */
const KEY = 'mapmaker.maps.v1';
const FOLDER_KEY = 'mapmaker.folders.v1';

type State = {
  maps: MapDoc[]; folders: Folder[]; loaded: boolean;
  /** Set when saved maps could not be read. Nothing is written while it is, so they are not replaced by an empty list. */
  trouble?: string;
};
let state: State = { maps: [], folders: [], loaded: false };
const listeners = new Set<() => void>();
const timers: Record<string, ReturnType<typeof setTimeout>> = {};

/** Writes shortly after the last change, so dragging or typing does not write on every step. */
function saveSoon(key: string, value: () => unknown) {
  if (state.trouble) return;
  clearTimeout(timers[key]);
  timers[key] = setTimeout(() => {
    AsyncStorage.setItem(key, JSON.stringify(value())).catch((e) => console.warn('Mapmaker: could not save', key, e));
  }, 250);
}

function change(next: Partial<State>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}
function set(maps: MapDoc[]) {
  change({ maps });
  saveSoon(KEY, () => state.maps);
}
function setFolders(folders: Folder[]) {
  change({ folders });
  saveSoon(FOLDER_KEY, () => state.folders);
}

/** The saved list was read but is broken beyond its spare copy (as opposed to storage not answering). */
let damaged = false;

/** A list as saved. Each good read leaves a spare copy, used if the list is ever found damaged. */
async function read<T>(key: string): Promise<T[]> {
  const parse = (text: string | null) => { const v: unknown = JSON.parse(text ?? '[]'); if (!Array.isArray(v)) throw new Error('not a list'); return v as T[]; };
  const text = await AsyncStorage.getItem(key);
  try {
    const list = parse(text);
    if (list.length) await AsyncStorage.setItem(`${key}.spare`, text!).catch(() => {});
    return list;
  } catch (e) {
    console.warn('Mapmaker: damaged list, using the spare copy', key, e);
    await AsyncStorage.setItem(`${key}.damaged`, text!).catch(() => {}); // kept, in case it can be mended by hand
    const spare = await AsyncStorage.getItem(`${key}.spare`);
    damaged = true;
    const list = parse(spare);
    damaged = false;
    return list;
  }
}

/** Earlier versions kept the streets of half a city with each map, to show while placing it. All of that was written again at every change. */
function slim(m: MapDoc): MapDoc {
  if (!m.osm || m.kind === 'floorplan' || m.osm.reduce((t, l) => t + l.length, 0) < 4000) return m;
  const ref = refOf(m, [m]);
  return { ...m, osm: ref ? over(m.osm, ref, m.width, m.height) : undefined };
}

export async function loadMaps() {
  try {
    change({ maps: (await read<MapDoc>(KEY)).map(slim), folders: await read<Folder>(FOLDER_KEY), loaded: true, trouble: undefined });
  } catch (e) {
    change({ loaded: true, trouble: String((e as Error)?.message ?? e) });
  }
}

/** The state right now, for code outside the screens. */
export const current = () => state;
export const onChange = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

/** Adds what a backup has and the phone lacks, or has in an older version. Nothing on the phone is removed. */
export async function restore(backup: Backup, ready = new Map<string, string>()): Promise<{ added: number; updated: number }> {
  if (state.trouble) await loadMaps();
  if (state.trouble && !damaged) throw new Error('The phone\'s storage is not answering. Close the app, open it again, and retry.');
  // Damaged for good, and put aside: a backup is the way out, so saving starts again from it.
  if (state.trouble) { damaged = false; change({ trouble: undefined }); }
  const m = merge(state, backup);
  // Pictures first, so no map is ever listed without the picture that belongs to it.
  const image = new Map<string, string>();
  for (const id of m.take) {
    const doc = backup.maps.find((d) => d.id === id)!, pic = backup.pictures[id];
    if (ready.has(id)) image.set(id, ready.get(id)!);
    else if (pic) image.set(id, await writePicture(id, pic.type, pic.data));
    else if (!state.maps.some((d) => d.id === id)) throw new Error(`The picture of "${doc.name}" is missing from the backup.`);
  }
  const mine = new Map(state.maps.map((d) => [d.id, d.image])), keys = new Map<string, string>();
  for (const id of m.take) {
    const k = legendOf(id), pic = backup.pictures[k];
    if (ready.has(k)) keys.set(id, ready.get(k)!); else if (pic) keys.set(id, await writePicture(`${id}-legend`, pic.type, pic.data));
  }
  const key = (d: MapDoc): MapDoc['legend'] => { const f = d.legend && (keys.get(d.id) ?? state.maps.find((x) => x.id === d.id)?.legend?.image); return f ? { ...d.legend!, image: f } : undefined; };
  setFolders(m.folders);
  set(m.maps.map((d) => (m.take.includes(d.id) ? { ...d, image: image.get(d.id) ?? mine.get(d.id)!, legend: key(d) } : d)));
  return { added: m.added, updated: m.take.length - m.added };
}

export function useMaps(): State {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => state,
    () => state,
  );
}

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export function addMap(doc: MapDoc) {
  set([{ ...doc, changedAt: Date.now() }, ...state.maps]);
}

export function addFolder(name: string, parent?: string | null): string {
  const id = newId();
  setFolders([...state.folders, { id, name, ...(parent ? { parent } : {}) }]);
  return id;
}

export function renameFolder(id: string, name: string) {
  setFolders(state.folders.map((f) => (f.id === id ? { ...f, name } : f)));
}

/** Puts a folder inside another, or at the top. Never inside itself. */
export function moveFolder(id: string, parent: string | null) {
  if (parent && within(state.folders, id).has(parent)) return;
  setFolders(state.folders.map((f) => (f.id === id ? { id, name: f.name, ...(parent ? { parent } : {}) } : f)));
}

/** Removes the folder only: what was in it moves up to where the folder was. */
export function removeFolder(id: string) {
  const parent = state.folders.find((f) => f.id === id)?.parent;
  setFolders(state.folders.filter((f) => f.id !== id).map((f) => (f.parent === id ? { id: f.id, name: f.name, ...(parent ? { parent } : {}) } : f)));
  set(state.maps.map((m) => (m.folder === id ? { ...m, folder: parent, changedAt: Date.now() } : m)));
}

/** Names and files a finished map by what is known about it (see autoFile). Returns the folder it went to, if any. */
export function fileAway(id: string): string | undefined {
  const doc = state.maps.find((m) => m.id === id);
  if (!doc) return undefined;
  const ref = refOf(doc, state.maps), stands = doc.takenAt ?? doc.controlPoints.find((c) => c.id.startsWith('here'))?.geo ?? doc.controlPoints[0]?.geo ?? (ref ? pxToGeo(ref, { x: doc.width / 2, y: doc.height / 2 }) : null);
  const r = autoFile(id, state.maps, state.folders, doc.kind === 'outdoor' && onParkConnector(doc.name, stands), newId);
  if (r.folders !== state.folders) setFolders(r.folders);
  if (r.maps !== state.maps) set(r.maps.map((m, i) => (m === state.maps[i] ? m : { ...m, changedAt: Date.now() })));
  return r.into;
}

const filesOf = (m: MapDoc) => [m.image, m.plain, m.source?.image, m.base?.image, m.legend?.image, m.next?.image, m.next?.plain, m.next?.legend?.image, ...(m.shots ?? []).filter((u) => !u.sent).map((u) => u.image)];
/** Deletes a picture file, unless some map still uses it. */
function dropFile(name: string | undefined) {
  if (!name || Platform.OS === 'web' || name.includes(':')) return;
  if (state.maps.some((m) => filesOf(m).includes(name))) return;
  try {
    const f = new File(Paths.document, name);
    if (f.exists) f.delete();
    dropTiles(name);
  } catch (e) {
    console.warn('Mapmaker: could not delete image', e);
  }
}

/** Gives a map a new version of its picture. `change` carries along whatever is measured on it. */
export function setPicture(id: string, pic: { image: string; width: number; height: number; plain?: string; legend?: MapDoc['legend'] }, change: (m: MapDoc) => MapDoc = (m) => m) {
  const old = state.maps.find((m) => m.id === id);
  updateMap(id, (m) => ({ ...change(m), ...pic, plain: pic.plain, legend: pic.legend }));
  // Not at once: the screen may still be showing it.
  if (old) setTimeout(() => filesOf(old).forEach(dropFile), 4000);
}

export function updateMap(id: string, change: (m: MapDoc) => MapDoc) {
  set(state.maps.map((m) => (m.id === id ? { ...change(m), changedAt: Date.now() } : m)));
}

/** `into`: the map of the same place that stays. The photos of both are then kept together. */
export function removeMap(id: string, into?: string) {
  const doc = state.maps.find((m) => m.id === id);
  if (doc && into && (doc.shots || state.maps.find((m) => m.id === into)?.shots)) updateMap(into, (m) => ({ ...m, shots: pooled(uploadsOf(m), uploadsOf(doc)) }));
  set(state.maps.filter((m) => m.id !== id));
  if (doc) for (const f of filesOf(doc)) dropFile(f);
}

/**
 * Copies a picked image into app storage and returns what to keep in MapDoc.image.
 * On native that is a bare file name: the absolute path of the document
 * directory can change between app updates, so it is resolved at display time.
 */
export async function importImage(sourceUri: string, id: string): Promise<string> {
  if (Platform.OS === 'web') return sourceUri;
  const ext = (sourceUri.split('?')[0].match(/\.(\w{3,4})$/)?.[1] ?? 'jpg').toLowerCase();
  const name = `map-${id}.${ext}`;
  await new File(sourceUri).copy(new File(Paths.document, name));
  return name;
}

export const imageUri = (doc: { image: string }): string => fileUri(doc.image);
export function fileUri(name: string): string {
  if (name.includes(':')) return name; // already a full URI (web, or bundled asset)
  return new File(Paths.document, name).uri;
}

/** These photos are on the user's computer now: the phone lets go of those no map is being made on. No change to the maps. */
export function sentUploads(names: Set<string>) {
  if (!state.maps.some((m) => m.shots?.some((u) => names.has(u.image) && !u.sent))) return;
  set(state.maps.map((m) => (m.shots ? { ...m, shots: m.shots.map((u) => (names.has(u.image) ? { ...u, sent: true as const } : u)) } : m)));
  names.forEach(dropFile);
}

/** A picture file as it is. Null if it has gone. */
export async function readBytes(name: string): Promise<Uint8Array | null> {
  try {
    if (Platform.OS === 'web') return new Uint8Array(await (await fetch(name)).arrayBuffer());
    return await new File(fileUri(name)).bytes();
  } catch (e) {
    console.warn('Mapmaker: could not read a picture', e);
    return null;
  }
}

/** A map's picture as text, for a backup. Null if the file has gone. */
export async function readPicture(doc: { image: string }): Promise<{ type: string; data: string } | null> {
  try {
    if (Platform.OS === 'web') {
      const blob = await (await fetch(imageUri(doc))).blob();
      return { type: (blob.type.split('/')[1] || 'jpeg').replace('jpeg', 'jpg'), data: toBase64(new Uint8Array(await blob.arrayBuffer())) };
    }
    return { type: (doc.image.match(/\.(\w{3,4})$/)?.[1] ?? 'jpg').toLowerCase(), data: await new File(imageUri(doc)).base64() };
  } catch (e) {
    console.warn('Mapmaker: could not read picture', doc.image, e);
    return null;
  }
}

/** A new file each time: an open screen may still be showing the old one. */
async function writePicture(id: string, type: string, data: string): Promise<string> {
  if (Platform.OS === 'web') return `data:image/${type === 'jpg' ? 'jpeg' : type};base64,${data}`;
  const name = `map-${id}-${newId()}.${type}`;
  await new File(Paths.document, name).write(data, { encoding: 'base64' });
  return name;
}
