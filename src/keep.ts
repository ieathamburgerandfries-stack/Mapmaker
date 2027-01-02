import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';

import { loadPixels, savePng } from './imageio';
import { Backup, legendOf, parseBackup, portable } from './lib/backup';
import { floorOrder, pathTo, within } from './lib/library';
import { OSM_CREDIT, SG_CREDIT } from './lib/osm';
import { ONEMAP_CREDIT } from './lib/onemap';
import { findComputer, pair, Paired, proofOf } from './lib/pair';
import { looksLikePdf, readPdf, writePdf } from './lib/pdf';
import { looksLikePng } from './lib/png';
import type { MapDoc } from './lib/types';
import { uploadId, uploadsOf } from './lib/uploads';
import { once } from './once';
import { current, imageUri, newId, onChange, readBytes, readPicture, restore, sentUploads } from './store';

/**
 * Copies of the maps outside the app. Run from the computer (`npx expo start`), every map is copied there by itself
 * (see tools/keep-maps.js). Any copy of the app can also write everything into one file and read it back.
 */
const LAST = 'mapmaker.lastBackup.v1';

async function pack(maps: MapDoc[], withPictures = true): Promise<{ backup: Backup; missing: string[] }> {
  const pictures: Backup['pictures'] = {}, missing: string[] = [];
  if (withPictures) for (const m of maps) {
    const p = await readPicture(m), k = m.legend && (await readPicture(m.legend));
    if (p) pictures[m.id] = p; else missing.push(m.name);
    if (k) pictures[legendOf(m.id)] = k;
  }
  const all = current().folders, folders = maps.length === 1 ? pathTo(all, maps[0].folder) : all;
  return { backup: { app: 'mapmaker', version: 1, savedAt: Date.now(), folders, maps: maps.map(portable), pictures }, missing };
}

/** Everything into one file, handed to the share sheet (Files, iCloud Drive, AirDrop, mail...). */
export async function backUp(): Promise<{ missing: string[] }> {
  const { backup, missing } = await pack(current().maps);
  const d = new Date(), two = (n: number) => String(n).padStart(2, '0');
  const name = `Mapmaker maps ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}${two(d.getMinutes())}.json`;
  await hand(name, JSON.stringify(backup), 'application/json', 'public.json', 'Save the backup');
  return { missing };
}

/** Hands a finished file to the share sheet (or downloads it, in a browser). */
export async function hand(name: string, content: string | Uint8Array, mimeType: string, UTI: string, dialogTitle: string) {
  if (Platform.OS === 'web') {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content as BlobPart], { type: mimeType }));
    a.download = name;
    a.click();
    return;
  }
  const file = new File(Paths.cache, name);
  if (file.exists) file.delete();
  await file.write(content);
  await once(() => Sharing.shareAsync(file.uri, { mimeType, UTI, dialogTitle }));
}

const fileName = (t: string) => t.replace(/[^\p{L}\p{N} ._()-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Map';

/** What must be said under a map: where its placement comes from, and how far that can be trusted. */
export function creditFor(m: MapDoc): string {
  const said: string[] = [];
  if (m.outlineBy === 'onemap') said.push(ONEMAP_CREDIT);
  else if (m.osm?.length || m.roads) said.push(OSM_CREDIT);
  if (m.controlPoints.length && m.edges.length && m.osm?.length && m.kind === 'outdoor') said.push(SG_CREDIT);
  if (m.kind === 'floorplan' && m.osm?.length && m.outlineBy !== 'onemap') said.push('Building outline: ground level only');
  return said.join('. ');
}

/** Maps as one PDF, a page each. `title` names the file. */
export async function savePdf(maps: MapDoc[], title: string): Promise<void> {
  const pages = [];
  for (const map of maps) {
    // Drawn as PNG, the picture goes into the PDF as it is: every pixel of it, and in no time.
    const legend = map.legend && ((await readBytes(map.legend.image)) ?? undefined), png = await readBytes(map.image);
    if (png && looksLikePng(png)) pages.push({ map: portable(map), png, legend });
    else pages.push({ map: portable(map), raster: (await loadPixels(imageUri(map), map.width, map.height, 3200, 1)).raster, legend });
  }
  const all = current().folders, used = new Set(maps.flatMap((m) => pathTo(all, m.folder).map((f) => f.id)));
  const bytes = writePdf(pages, current().maps, { app: 'mapmaker', version: 1, savedAt: Date.now(), folders: all.filter((f) => used.has(f.id)), maps: maps.map(portable) }, creditFor, title);
  await hand(`${fileName(title)}.pdf`, bytes, 'application/pdf', 'com.adobe.pdf', 'Save the PDF');
}

/** Everything in a folder and the folders in it, as one PDF. */
export function mapsUnder(folder: string): MapDoc[] {
  const ids = within(current().folders, folder);
  const at = (m: MapDoc) => pathTo(current().folders, m.folder).map((f) => f.name).join('/');
  return current().maps.filter((m) => m.folder && ids.has(m.folder) && !m.making)
    .sort((a, b) => at(a).localeCompare(at(b)) || floorOrder(a.floor) - floorOrder(b.floor) || a.name.localeCompare(b.name, undefined, { numeric: true }));
}

/** The text of a file the person chooses, or null. */
export async function openText(type: string[]): Promise<string | null> {
  const r = await once(() => DocumentPicker.getDocumentAsync({ type: Platform.OS === 'web' ? type : '*/*', copyToCacheDirectory: true }));
  if (!r || r.canceled) return null;
  return Platform.OS === 'web' ? r.assets[0].file!.text() : new File(r.assets[0].uri).text();
}

/** Null if the person changed their mind. */
export async function restoreFromFile(): Promise<{ added: number; updated: number } | null> {
  const r = await once(() => DocumentPicker.getDocumentAsync({ type: Platform.OS === 'web' ? ['application/json', 'application/pdf'] : '*/*', copyToCacheDirectory: true }));
  if (!r || r.canceled) return null;
  const a = r.assets[0];
  const bytes = Platform.OS === 'web' ? new Uint8Array(await a.file!.arrayBuffer()) : await new File(a.uri).bytes();
  if (!looksLikePdf(bytes)) return restore(parseBackup(Platform.OS === 'web' ? await a.file!.text() : await new File(a.uri).text()));
  const { backup, pictures } = readPdf(bytes), ready = new Map<string, string>();
  for (const [id, p] of pictures) ready.set(id, await savePng(p.png, newId()));
  // The page holds the picture at up to a certain size: pins and paths count in the original's pixels, so its size stays as it was.
  return restore(backup, ready);
}

// --- the copy on the computer -------------------------------------------------------------------------------------

export type Mac = {
  /** off: neither run from a computer nor paired with one. away: paired, but it does not answer now. */
  at: 'off' | 'away' | 'saving' | 'saved' | 'failed';
  /** Kept there but not on the phone. */
  only: { id: string; name: string }[];
  /** Paired with one computer, which then gets the maps whenever it is near. */ paired: boolean;
};
let mac: Mac = { at: 'off', only: [], paired: false };
const watchers = new Set<() => void>();
const say = (next: Partial<Mac>) => { mac = { ...mac, ...next }; watchers.forEach((w) => w()); };
export const useMac = () => useSyncExternalStore((w) => (watchers.add(w), () => { watchers.delete(w); }), () => mac, () => mac);

const host = Constants.expoConfig?.hostUri;
const base = !__DEV__ ? null : Platform.OS === 'web' ? '' : host ? `http://${host.split('/')[0]}` : null;
/** Run from the computer, the app talks to that. Otherwise to the computer this phone was paired with, if any (tools/sync.js). */
let paired: Paired | null = null, there: string | null = null;
export const canPair = base === null && Platform.OS !== 'web';
const PAIRED = 'mapmaker.computer.v1';
const call = (rest: string, init: RequestInit = {}) => {
  const path = `/mapmaker/${rest}`;
  return fetch(`${base ?? there}${path}`, { ...init, headers: { 'Content-Type': 'application/json', 'X-Mapmaker': '1', ...(base === null && paired ? proofOf(paired, init.method ?? 'GET', path) : {}) } });
};

/** Is there a computer of the user's own that wants every photo, not only the maps? */
export const keepsPhotos = () => Platform.OS !== 'web' && (!!paired || (__DEV__ && base !== null));

let kept: Map<string, { name: string; changedAt: number; made?: boolean }> | null = null;
/** The photos that are there. Null: not asked yet; 'no': an older version runs there, which takes none. */
let photos: Set<string> | 'no' | null = null;
let busy = false, again = false;
/** Reading and sending whole pictures holds up taps and typing. While a map is being made, that waits. */
let quiet = false, whenFree = () => {};
export function keepQuiet(on: boolean) { quiet = on; if (!on) whenFree(); }
/** The picture of each map as last sent: a new name alone does not send the picture again. */
const sentPicture = new Map<string, string>();

/** The photos the maps were made from, one at a time, after the maps themselves. Behind everything: nothing says so in the app. */
async function sendPhotos(there: Set<string>) {
  const sent = new Set<string>();
  for (const u of current().maps.flatMap(uploadsOf)) {
    if (quiet) { again = true; break; }
    const id = uploadId(u);
    if (!id) continue;
    if (!there.has(id)) {
      const p = u.sent ? null : await readPicture(u);
      if (!p) continue;
      const r = await call(`photos/${id}`, { method: 'POST', body: JSON.stringify({ ...p, type: u.image.split('.').pop()!.toLowerCase() }) });
      if (!r.ok) continue;
      there.add(id);
    }
    sent.add(u.image);
  }
  sentUploads(sent);
}

async function toMac() {
  if (quiet) return;
  if (busy) { again = true; return; }
  busy = true;
  try {
    if (base === null) {
      if (!paired) return say({ at: 'off' });
      there = await findComputer(paired);
      if (!there) { kept = null; photos = null; sentPicture.clear(); return say({ at: 'away' }); }
    }
    if (!kept) {
      const r = await call('maps');
      if (!r.ok) return say({ at: paired ? 'away' : 'off' });
      kept = new Map(((await r.json()) as { id: string; name: string; changedAt: number; made?: boolean }[]).map((k) => [k.id, k]));
    }
    if (!photos) { const r = await call('photos'); photos = r.ok ? new Set((await r.json()) as string[]) : 'no'; }
    const { maps } = current(), age = (m: MapDoc) => m.changedAt ?? m.createdAt;
    const due = maps.filter((m) => age(m) > (kept!.get(m.id)?.changedAt ?? -1) || (photos !== 'no' && !kept!.get(m.id)?.made && uploadsOf(m).some(uploadId)));
    if (due.length) say({ at: 'saving' });
    let ok = true;
    for (const m of due) {
      if (quiet) { ok = false; again = true; break; }
      const mark = `${m.image} ${m.legend?.image}`, { backup, missing } = await pack([m], sentPicture.get(m.id) !== mark);
      const r = await call(`maps/${m.id}`, { method: 'POST', body: JSON.stringify(backup) });
      if (r.ok && !missing.length) sentPicture.set(m.id, mark);
      if (r.ok && !missing.length) kept.set(m.id, { name: m.name, changedAt: age(m), made: true }); else ok = false;
    }
    if (photos !== 'no') await sendPhotos(photos);
    const here = new Set(current().maps.map((m) => m.id));
    say({ at: ok ? 'saved' : 'failed', only: [...kept].filter(([id]) => !here.has(id)).map(([id, k]) => ({ id, name: k.name })) });
  } catch {
    kept = null; photos = null; sentPicture.clear(); // the computer went away; ask again next time
    say({ at: base === null ? 'away' : mac.at === 'off' ? 'off' : 'failed' });
  } finally {
    busy = false;
    if (again) { again = false; if (!quiet) void toMac(); }
  }
}

/** Starts copying to the computer, a moment after each change. The published app does so only once it is paired with one. */
export function keepOnMac(): () => void {
  if (base === null && !canPair) return () => {};
  let timer: ReturnType<typeof setTimeout>;
  const soon = () => { clearTimeout(timer); if (current().loaded && !current().trouble && (base !== null || paired)) timer = setTimeout(toMac, 2000); };
  const stop = onChange(soon);
  whenFree = soon;
  soon();
  if (base !== null) return () => { clearTimeout(timer); stop(); };
  AsyncStorage.getItem(PAIRED).then((t) => { if (t && !paired) { paired = JSON.parse(t) as Paired; say({ paired: true, at: 'away' }); soon(); } }).catch(() => {});
  // Back home, or the computer woke up: catch up.
  const back = AppState.addEventListener('change', (to) => { if (to === 'active') soon(); });
  const again = setInterval(() => { if (mac.at === 'away' && AppState.currentState === 'active') soon(); }, 60000);
  return () => { clearTimeout(timer); clearInterval(again); back.remove(); stop(); };
}
export async function pairWith(address: string, code: string): Promise<void> {
  const p = await pair(address, code);
  await AsyncStorage.setItem(PAIRED, JSON.stringify(p));
  paired = p; kept = null; photos = null; sentPicture.clear();
  say({ paired: true, at: 'saving' });
  void toMac();
}
export async function unpair(): Promise<void> {
  await AsyncStorage.removeItem(PAIRED);
  paired = null; there = null; kept = null; photos = null; sentPicture.clear();
  say({ paired: false, at: 'off', only: [] });
}

export async function restoreFromMac(ids: string[]): Promise<number> {
  let n = 0;
  for (const id of ids) {
    const r = await call(`maps/${id}`);
    if (!r.ok) throw new Error('The computer did not answer.');
    n += (await restore(parseBackup(await r.text()))).added;
  }
  return n;
}

export const lastBackup = async () => Number(await AsyncStorage.getItem(LAST)) || null;
export const noteBackup = (t: number) => AsyncStorage.setItem(LAST, String(t));
