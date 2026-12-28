import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import { Backup, parseBackup } from './lib/backup';
import type { MapDoc } from './lib/types';
import { current, onChange, readPicture, restore } from './store';

/**
 * Copies of the maps outside the app. Run from the computer (`npx expo start`), every map is copied there by itself
 * (see tools/keep-maps.js). Any copy of the app can also write everything into one file and read it back.
 */
const LAST = 'mapmaker.lastBackup.v1';

async function pack(maps: MapDoc[]): Promise<{ backup: Backup; missing: string[] }> {
  const pictures: Backup['pictures'] = {}, missing: string[] = [];
  for (const m of maps) {
    const p = await readPicture(m);
    if (p) pictures[m.id] = p; else missing.push(m.name);
  }
  const used = new Set(maps.map((m) => m.folder));
  const folders = current().folders.filter((f) => maps.length !== 1 || used.has(f.id));
  return { backup: { app: 'mapmaker', version: 1, savedAt: Date.now(), folders, maps, pictures }, missing };
}

/** Everything into one file, handed to the share sheet (Files, iCloud Drive, AirDrop, mail...). */
export async function backUp(): Promise<{ missing: string[] }> {
  const { backup, missing } = await pack(current().maps);
  const d = new Date(), two = (n: number) => String(n).padStart(2, '0');
  const name = `Mapmaker maps ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}${two(d.getMinutes())}.json`;
  const text = JSON.stringify(backup);
  if (Platform.OS === 'web') {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    a.download = name;
    a.click();
  } else {
    const file = new File(Paths.cache, name);
    await file.write(text);
    await Sharing.shareAsync(file.uri, { mimeType: 'application/json', UTI: 'public.json', dialogTitle: 'Save the backup' });
  }
  return { missing };
}

/** Null if the person changed their mind. */
export async function restoreFromFile(): Promise<{ added: number; updated: number } | null> {
  const r = await DocumentPicker.getDocumentAsync({ type: Platform.OS === 'web' ? 'application/json' : '*/*', copyToCacheDirectory: true });
  if (r.canceled) return null;
  const a = r.assets[0];
  const text = Platform.OS === 'web' ? await a.file!.text() : await new File(a.uri).text();
  return restore(parseBackup(text));
}

// --- the copy on the computer -------------------------------------------------------------------------------------

export type Mac = {
  /** off: not run from a computer, or through a tunnel. */
  at: 'off' | 'saving' | 'saved' | 'failed';
  /** Kept there but not on the phone. */
  only: { id: string; name: string }[];
};
let mac: Mac = { at: 'off', only: [] };
const watchers = new Set<() => void>();
const say = (next: Partial<Mac>) => { mac = { ...mac, ...next }; watchers.forEach((w) => w()); };
export const useMac = () => useSyncExternalStore((w) => (watchers.add(w), () => { watchers.delete(w); }), () => mac, () => mac);

const host = Constants.expoConfig?.hostUri;
const base = !__DEV__ ? null : Platform.OS === 'web' ? '' : host ? `http://${host.split('/')[0]}` : null;
const call = (path: string, init: RequestInit = {}) => fetch(`${base}/mapmaker/maps${path}`, { ...init, headers: { 'Content-Type': 'application/json', 'X-Mapmaker': '1' } });

let kept: Map<string, { name: string; changedAt: number }> | null = null;
let busy = false, again = false;

async function toMac() {
  if (busy) { again = true; return; }
  busy = true;
  try {
    if (!kept) {
      const r = await call('');
      if (!r.ok) return say({ at: 'off' });
      kept = new Map(((await r.json()) as { id: string; name: string; changedAt: number }[]).map((k) => [k.id, k]));
    }
    const { maps } = current(), age = (m: MapDoc) => m.changedAt ?? m.createdAt;
    const due = maps.filter((m) => age(m) > (kept!.get(m.id)?.changedAt ?? -1));
    if (due.length) say({ at: 'saving' });
    let ok = true;
    for (const m of due) {
      const { backup, missing } = await pack([m]);
      const r = await call(`/${m.id}`, { method: 'POST', body: JSON.stringify(backup) });
      if (r.ok && !missing.length) kept.set(m.id, { name: m.name, changedAt: age(m) }); else ok = false;
    }
    const here = new Set(current().maps.map((m) => m.id));
    say({ at: ok ? 'saved' : 'failed', only: [...kept].filter(([id]) => !here.has(id)).map(([id, k]) => ({ id, name: k.name })) });
  } catch {
    kept = null; // the computer went away; ask again next time
    say({ at: mac.at === 'off' ? 'off' : 'failed' });
  } finally {
    busy = false;
    if (again) { again = false; toMac(); }
  }
}

/** Starts copying to the computer, a moment after each change. Does nothing in the published app. */
export function keepOnMac(): () => void {
  if (base === null) return () => {};
  let timer: ReturnType<typeof setTimeout>;
  const soon = () => { clearTimeout(timer); if (current().loaded && !current().trouble) timer = setTimeout(toMac, 2000); };
  const stop = onChange(soon);
  soon();
  return () => { clearTimeout(timer); stop(); };
}

export async function restoreFromMac(ids: string[]): Promise<number> {
  let n = 0;
  for (const id of ids) {
    const r = await call(`/${id}`);
    if (!r.ok) throw new Error('The computer did not answer.');
    n += (await restore(parseBackup(await r.text()))).added;
  }
  return n;
}

export const lastBackup = async () => Number(await AsyncStorage.getItem(LAST)) || null;
export const noteBackup = (t: number) => AsyncStorage.setItem(LAST, String(t));
