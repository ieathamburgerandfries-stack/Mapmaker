import AsyncStorage from '@react-native-async-storage/async-storage';
import { File, Paths } from 'expo-file-system';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import type { MapDoc } from './lib/types';

/**
 * All maps live in one small in-memory list that is mirrored to AsyncStorage.
 * Map images are copied into the app's document directory so they survive
 * the photo being deleted from the camera roll.
 */
const KEY = 'routemaker.maps.v1';

type State = { maps: MapDoc[]; loaded: boolean };
let state: State = { maps: [], loaded: false };
const listeners = new Set<() => void>();
let saveTimer: ReturnType<typeof setTimeout> | null = null;

function set(maps: MapDoc[], save = true) {
  state = { maps, loaded: true };
  listeners.forEach((l) => l());
  if (!save) return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    AsyncStorage.setItem(KEY, JSON.stringify(state.maps)).catch((e) =>
      console.warn('Routemaker: could not save maps', e),
    );
  }, 250);
}

export async function loadMaps() {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    set(raw ? (JSON.parse(raw) as MapDoc[]) : [], false);
  } catch (e) {
    console.warn('Routemaker: could not load maps', e);
    set([], false);
  }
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
      console.warn('Routemaker: could not delete image', e);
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
