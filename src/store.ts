import AsyncStorage from '@react-native-async-storage/async-storage';
import { File, Paths } from 'expo-file-system';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import type { Folder } from './lib/library';
import type { MapDoc } from './lib/types';

/**
 * All maps live in one small in-memory list that is mirrored to AsyncStorage.
 * Map images are copied into the app's document directory so they survive
 * the photo being deleted from the camera roll.
 */
const KEY = 'mapmaker.maps.v1';
const FOLDER_KEY = 'mapmaker.folders.v1';

type State = { maps: MapDoc[]; folders: Folder[]; loaded: boolean };
let state: State = { maps: [], folders: [], loaded: false };
const listeners = new Set<() => void>();
const timers: Record<string, ReturnType<typeof setTimeout>> = {};

/** Writes shortly after the last change, so dragging or typing does not write on every step. */
function saveSoon(key: string, value: () => unknown) {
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

export async function loadMaps() {
  const read = async <T,>(key: string): Promise<T[]> => {
    try {
      return JSON.parse((await AsyncStorage.getItem(key)) ?? '[]') as T[];
    } catch (e) {
      console.warn('Mapmaker: could not load', key, e);
      return [];
    }
  };
  change({ maps: await read<MapDoc>(KEY), folders: await read<Folder>(FOLDER_KEY), loaded: true });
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
  set([doc, ...state.maps]);
}

export function addFolder(name: string): string {
  const id = newId();
  setFolders([...state.folders, { id, name }]);
  return id;
}

export function renameFolder(id: string, name: string) {
  setFolders(state.folders.map((f) => (f.id === id ? { ...f, name } : f)));
}

/** Removes the folder only: the maps in it stay, unfiled. */
export function removeFolder(id: string) {
  setFolders(state.folders.filter((f) => f.id !== id));
  set(state.maps.map((m) => (m.folder === id ? { ...m, folder: undefined } : m)));
}

export function updateMap(id: string, change: (m: MapDoc) => MapDoc) {
  set(state.maps.map((m) => (m.id === id ? change(m) : m)));
}

export function removeMap(id: string) {
  const doc = state.maps.find((m) => m.id === id);
  set(state.maps.filter((m) => m.id !== id));
  if (doc && Platform.OS !== 'web' && !doc.image.includes(':')) {
    try {
      const f = new File(Paths.document, doc.image);
      if (f.exists) f.delete();
    } catch (e) {
      console.warn('Mapmaker: could not delete image', e);
    }
  }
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

export function imageUri(doc: MapDoc): string {
  if (doc.image.includes(':')) return doc.image; // already a full URI (web, or bundled asset)
  return new File(Paths.document, doc.image).uri;
}
