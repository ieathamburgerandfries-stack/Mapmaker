import { useSyncExternalStore } from 'react';

import { quick, run } from './engine';
import type { LookInfo, PhotoRef, Sought, StraightInfo, Work } from './engine/core';
import { carry } from './lib/carry';
import { refOf } from './lib/levels';
import { breathe, savePicture, showPicture } from './imageio';
import { applyH, H, invertH } from './lib/homography';
import type { Parts } from './lib/plan';
import type { Settings } from './lib/prepare';
import { fetchFootpaths, fetchParks, fetchRegion, fetchRoads, fetchWorld, inSingapore } from './lib/osm';
import { connectorsNear } from './lib/pcn';
import type { ParkFit } from './lib/parks';
import type { OnPath } from './lib/pathplace';
import { anyRoads, OnStreets, RoadsAs, World } from './lib/roadslide';
import { realNet } from './lib/net';
import type { Network } from './lib/raster';
import type { LatLng, MapDoc, Px } from './lib/types';
import { pxToGeo } from './lib/georef';
import { current, fileUri, imageUri, newId, setPicture, updateMap } from './store';

/**
 * Preparing pictures in the background, one at a time, while the user goes on. A photo is straightened first, which takes
 * seconds and is all that placing it needs. Once that is agreed, the rest follows by itself behind the next step: its
 * paper is whitened, and it is drawn at full sharpness.
 */
export type Job = {
  phase: /** Not straight yet. */ 'straightening' | /** Straight; the user is asked. */ 'straight' | 'drawing' | 'done' | 'failed';
  /** 0..1, while drawing. */ share: number;
  straight?: StraightInfo; /** The straightened photo, to show. */ uri?: string;
  /** The first look at the clean print, when there. */ look?: LookInfo; /** The print as it will be, small. */ clean?: string; /** That is being made anew. */ painting?: boolean;
  /** A park map whose printed colours were recognised. */ printed?: boolean;
  /** Found on a floor plan on the way, in pixels of the straightened photo. */ walls?: Px[]; here?: Px;
  error?: string;
  /** Agreed to: draw as soon as the look is there. */ go?: boolean;
  /** This very straightening is what the map's picture was made from. */ agreed?: boolean;
};
const jobs = new Map<string, Job>(), turn = new Map<string, number>(), listeners = new Set<() => void>();
const queue: { id: string; run: () => Promise<void> }[] = [];
let running = false;

function say(id: string, change: Partial<Job>) {
  const was = jobs.get(id);
  jobs.set(id, { ...(was ?? { phase: 'straightening', share: 0 }), ...change });
  listeners.forEach((l) => l());
}
export const jobOf = (id: string) => jobs.get(id);
export const useJob = (id: string) => useSyncExternalStore((l) => (listeners.add(l), () => { listeners.delete(l); }), () => jobs.get(id), () => jobs.get(id));

const mapOf = (id: string) => current().maps.find((m) => m.id === id);
/** Everything measured on the old picture means nothing on a new one. */
export const fresh = (m: MapDoc): MapDoc => ({ ...m, from: undefined, next: undefined, controlPoints: [], roads: undefined, outline: undefined, nodes: [], edges: [], routes: undefined, north: undefined, metersPerPx: undefined, osm: undefined, outlineBy: undefined, sheet: undefined, here: undefined, walls: undefined, ring: undefined, ringBy: undefined });

/** Something was measured on this map's picture, or drawn on it. */
export const measured = (m: MapDoc) => m.controlPoints.length + m.nodes.length > 0 || !!m.roads || !!m.outline;

/** The photo a map is made from. */
export const photoOf = (m: MapDoc) => m.base ?? m.source ?? { image: m.image, width: m.width, height: m.height };
/** Its photo and how to treat it, the way the engine wants them. */
export const workOf = (m: MapDoc): Work => { const p = photoOf(m); return { photo: { uri: fileUri(p.image), width: p.width, height: p.height }, settings: settingsOf(m) }; };
export const pictureOf = (m: MapDoc): PhotoRef => ({ uri: imageUri(m), width: m.width, height: m.height });
const settingsOf = (m: MapDoc): Settings => { const p = photoOf(m); return { width: p.width, height: p.height, lens: m.source?.lens, indoor: m.kind === 'floorplan', corners: m.corners, flat: m.base?.flat, matte: m.matte, whole: m.whole, asPhoto: m.asPhoto, cover: m.base?.cover }; };

async function next() {
  if (running) return;
  running = true;
  while (queue.length) {
    const job = queue.shift()!;
    try { await job.run(); } catch (e) { say(job.id, { phase: 'failed', error: String((e as Error)?.message ?? e) }); }
    await breathe();
  }
  running = false;
}
function add(id: string, run: () => Promise<void>, first: boolean) {
  for (let i = queue.length - 1; i >= 0; i--) if (queue[i].id === id) queue.splice(i, 1);
  if (first) queue.unshift({ id, run }); else queue.push({ id, run });
  void next();
}

/** Straightens a map's photo with its present settings, and goes on to clean a small copy. `first`: the user is waiting for this one. */
export function look(id: string, first = true, go = false) {
  const me = (turn.get(id) ?? 0) + 1;
  turn.set(id, me);
  // Pictures in memory are large: only the last few looks are kept.
  const old = [...jobs].filter(([k, j]) => k !== id && j.look && j.phase !== 'drawing' && !j.go && !queue.some((q) => q.id === k)).map(([k]) => k);
  for (const k of old.slice(0, Math.max(0, old.length - 1))) jobs.delete(k);
  jobs.delete(id);
  say(id, { phase: 'straightening', share: 0, go });
  drafts.delete(id);
  add(id, async () => {
    const m = mapOf(id), mine = () => turn.get(id) === me; // not asked again meanwhile, with other settings
    if (!m || !mine()) return;
    try {
      const s = await run('straighten', workOf(m)), uri = await showPicture(s.image.bytes, newId());
      if (!mine()) return;
      say(id, { phase: 'straight', straight: s.info, uri });
      if (s.info.known && /^Park map \d+$/.test(mapOf(id)?.name ?? '')) updateMap(id, (x) => ({ ...x, name: s.info.known!.name }));
      const { info } = await run('look', workOf(m));
      if (!mine()) return;
      say(id, { look: info });
      if (jobs.get(id)?.go) paintThenDraw(id); else {
        paint(id);
        // The final picture is begun while the user looks: it is nearly always what comes next.
        if (quick() && (info.how !== 'unsure' || info.cut)) draft(id);
      }
    } catch (e) {
      if (mine()) say(id, { phase: 'failed', error: String((e as Error)?.message ?? e) });
    }
  }, first);
}

/** What belongs to the map, to the legend, or to neither, as changed by the user. Drawn when the user agrees. */
export function setParts(id: string, parts: Parts) {
  const l = jobs.get(id)?.look;
  if (l) { say(id, { look: { ...l, parts } }); paint(id); }
}

/** Shows the print the way the final picture will be. */
function paint(id: string, then?: () => void) {
  const l = jobs.get(id)?.look;
  if (!l) return;
  say(id, { painting: true });
  add(id, async () => {
    const m = mapOf(id);
    if (!m || jobs.get(id)?.look !== l) return; // changed again meanwhile
    try {
      const { image: seen, printed, walls, here } = await run('preview', { ...workOf(m), parts: l.parts }), clean = await showPicture(seen.bytes, newId());
      if (jobs.get(id)?.look === l) say(id, { clean, painting: false, printed, walls, here });
    } catch { say(id, { painting: false }); }
    if (then) then(); else if (jobs.get(id)?.go) draw(id);
  }, true);
}
/** A floor plan's walls are found on the print, and wanted for placing it before the long work starts. */
const paintThenDraw = (id: string) => paint(id, () => draw(id));

/**
 * The straightened photo is right: it becomes the map's picture for now, to be placed on, and the final one is made
 * behind it.
 */
export async function agree(id: string) {
  const j = jobs.get(id), s = j?.straight, m = mapOf(id);
  if (!j || !s || !m) return;
  const got = await run('straighten', workOf(m)), image = await savePicture(got.image.bytes, newId(), 'jpg'), from = { x: 0, y: 0, k: 1, w: s.w };
  // The next step works on this view. A final picture that is ready already must not take its place before that has begun.
  hold(id);
  setPicture(id, { image, width: s.w, height: s.h2, plain: image, legend: undefined }, (x) => ({ ...fresh(x), from, due: true }));
  sharpen(id);
  say(id, { go: true, agreed: true });
  if (jobs.get(id)?.look && !jobs.get(id)?.painting) draw(id);
  // Where it belongs can be looked up right away.
  const now = mapOf(id);
  if (now?.kind !== 'floorplan' && now?.takenAt) void seekRoads(now, now.takenAt).catch(() => {});
}
/** The same picture again with more pixels, for zooming into while placing. Its coordinates stay. Only where that is quick. */
function sharpen(id: string) {
  const me = turn.get(id), was = mapOf(id)?.image;
  if (!quick()) return;
  void (async () => {
    const m = mapOf(id);
    if (!m) return;
    const p = await run('sharp', { ...workOf(m), most: 8e6 }), image = await savePicture(p.bytes, newId(), 'jpg'), now = mapOf(id);
    if (turn.get(id) !== me || !now || now.image !== was || !now.due) return;
    setPicture(id, { image, width: now.width, height: now.height, plain: now.plain }, (x) => x);
  })().catch(() => {});
}

/** Final pictures begun before anyone asked for them. */
const drafts = new Map<string, { look: LookInfo; done: ReturnType<typeof drawing>; share: number; note?: (share: number) => void }>();
const drawing = (m: MapDoc, l: LookInfo, note: (share: number) => void) => run('draw', { ...workOf(m), parts: l.parts }, note);
function draft(id: string) {
  const m = mapOf(id), look = jobs.get(id)?.look;
  if (!m || !look) return;
  const d: NonNullable<ReturnType<typeof drafts.get>> = { look, share: 0, done: drawing(m, look, (share) => { d.share = share; d.note?.(share); }) };
  d.done.catch(() => { if (drafts.get(id) === d) drafts.delete(id); });
  for (const k of drafts.keys()) drafts.delete(k); // one is large enough
  drafts.set(id, d);
}

/** Draws the final picture. If the first look is not there yet, as soon as it is. */
export function draw(id: string) {
  const j = jobs.get(id), l = j?.look;
  if (!mapOf(id)?.due) updateMap(id, (m) => ({ ...m, due: true }));
  if (!l) { say(id, { go: true }); if (!j || j.phase === 'failed') look(id, true, true); return; }
  const me = turn.get(id);
  say(id, { phase: 'drawing', share: 0, go: false, error: undefined });
  add(id, async () => {
    const m = mapOf(id);
    if (!m || turn.get(id) !== me || jobs.get(id)?.look !== l) return;
    try {
      const begun = drafts.get(id), early = begun?.look === l ? begun : null;
      if (early) { say(id, { share: early.share }); early.note = (share) => { if (turn.get(id) === me) say(id, { share }); }; }
      const d = await (early?.done ?? drawing(m, l, (share) => say(id, { share }))); drafts.delete(id);
      let from = { ...d.from, w: l.w }, ring = l.parts.ring?.map((p) => ({ x: (p.x - from.x) * from.k, y: (p.y - from.y) * from.k })), pic = d.map, small = d.plain;
      // Cropped by hand before: again the same way.
      const own = m.ringBy === 'user' && m.from && m.ring ? carry(m, from).ring! : null;
      if (own) {
        const t = await run('trim', { image: await asPhotoRef(d.map.bytes, d.map.w, d.map.h), ring: own });
        from = { ...from, x: from.x + t.x / from.k, y: from.y + t.y / from.k }; ring = own.map((p) => ({ x: p.x - t.x, y: p.y - t.y })); pic = t.image; small = t.plain;
      }
      const image = await savePicture(pic.bytes, newId(), 'png'), plain = await savePicture(small.bytes, newId(), 'jpg');
      const legend = d.legend ? { image: await savePicture(d.legend.bytes, newId(), 'png'), width: d.legend.w, height: d.legend.h } : undefined;
      if (!mapOf(id) || turn.get(id) !== me || jobs.get(id)?.look !== l) return;
      updateMap(id, (x) => ({ ...x, due: undefined, next: { image, width: pic.w, height: pic.h, plain, legend, from, here: own ? undefined : d.here, walls: own ? undefined : d.outline, ring } }));
      say(id, { phase: 'done', share: 1 });
      if (held !== id) putInPlace(id);
    } catch (e) {
      if (turn.get(id) === me) say(id, { phase: 'failed', error: String((e as Error)?.message ?? e) });
    }
  }, true);
}

/**
 * A better way to straighten the photo was found while placing it: `h` takes the present picture to a frame of w x h2.
 * As corners on the photo, so that the final picture is made that way too. Null for a map without its photo.
 */
export async function cornersFor(id: string, h: number[], w: number, h2: number): Promise<MapDoc['corners'] | null> {
  const m = mapOf(id);
  if (!m?.source && !m?.base) return null;
  const { info } = await run('straighten', workOf(m)), f = m.from ?? { x: 0, y: 0, k: m.width / info.w, w: info.w }, back = invertH(h as H), photo = invertH(info.h);
  return { quad: [[0, 0], [w, 0], [w, h2], [0, h2]].map(([x, y]) => { const p = applyH(back, { x, y }); return applyH(photo, { x: p.x / f.k + f.x, y: p.y / f.k + f.y }); }), aspect: w / h2 };
}

/** What was found on a floor plan while its print was cleaned. Waits for it, for a while. */
export async function foundOn(id: string): Promise<{ walls?: Px[]; here?: Px }> {
  for (let i = 0; i < 240; i++) {
    const j = jobs.get(id);
    if (!j || j.phase === 'failed' || j.phase === 'done' || (j.clean && !j.painting)) return { walls: j?.walls, here: j?.here };
    await new Promise((r) => setTimeout(r, 250));
  }
  return {};
}

/** The map whose picture must not change just now, because it is being placed. */
let held: string | null = null;
export function hold(id: string | null) {
  const was = held;
  held = id;
  if (was && was !== id) putInPlace(was);
  if (id === null) current().maps.forEach((m) => { if (m.next) putInPlace(m.id); });
}
/** The final picture takes the place of the straightened photo, and everything measured on that moves along. */
function putInPlace(id: string) {
  const n = mapOf(id)?.next;
  if (!n || held === id) return;
  setPicture(id, { image: n.image, width: n.width, height: n.height, plain: n.plain, legend: n.legend }, (m) => {
    const c = carry(m, n.from);
    return { ...m, ...c, next: undefined, here: n.here ?? c.here, walls: n.walls ?? c.walls, ring: n.ring };
  });
}

const asPhotoRef = async (bytes: Uint8Array, width: number, height: number): Promise<PhotoRef> => ({ uri: await showPicture(bytes, newId()), width, height });
/** Cuts a finished map down to what lies inside `ring`. Pins, paths and placement stay where they are on the ground. */
export async function crop(id: string, ring: Px[]) {
  const m = mapOf(id);
  if (!m) return;
  const t = await run('trim', { image: pictureOf(m), plain: undefined, ring }), image = await savePicture(t.image.bytes, newId(), 'png'), plain = await savePicture(t.plain.bytes, newId(), 'jpg'), now = mapOf(id);
  if (!now || now.image !== m.image) return;
  const was = now.from ?? { x: 0, y: 0, k: 1, w: now.width }, from = { ...was, x: was.x + t.x / was.k, y: was.y + t.y / was.k };
  setPicture(id, { image, width: t.image.w, height: t.image.h, plain, legend: now.legend }, (x) => ({ ...x, ...carry({ ...x, from: was, ring }, from), ringBy: 'user' }));
}

/** Where a map lies, in short: ways fetched for another placement are of no use. */
export const lieOf = (m: MapDoc) => { const ref = refOf(m, current().maps); if (!ref) return ''; const c = pxToGeo(ref, { x: m.width / 2, y: m.height / 2 }); return [c.lat.toFixed(5), c.lng.toFixed(5), ref.metersPerPx.toPrecision(3)].join(); };

/** The real roads and paths under a map that is placed, for planning routes on it. Null: none could be fetched, or it covers half an island. */
export async function waysOn(m: MapDoc): Promise<Network | null> {
  const ref = refOf(m, current().maps);
  if (!ref || m.kind === 'floorplan') return null;
  const at = pxToGeo(ref, { x: m.width / 2, y: m.height / 2 }), reach = 0.5 * Math.hypot(m.width, m.height) * ref.metersPerPx;
  if (reach > 3500) return null;
  const none = () => [] as LatLng[][], [roads, paths] = await Promise.all([(sameRoads(at) ?? fetchRoads(at, Math.max(500, reach))).catch(none), fetchFootpaths(at, reach).catch(none)]);
  if (!roads.length && !paths.length) return null;
  return realNet([...roads, ...paths, ...(inSingapore(at) ? connectorsNear(at, reach) : [])], ref, m.width, m.height, m.ring);
}

/** The picture is used some other way: whatever is under way for it no longer counts. */
export function forget(id: string) {
  turn.set(id, (turn.get(id) ?? 0) + 1);
  jobs.delete(id);
  updateMap(id, (m) => ({ ...m, due: undefined, next: undefined }));
  listeners.forEach((l) => l());
}

/** A photo taken indoors says where it was to within about this many metres. */
export const PHOTO_REACH = 60;
export type { Sought };
let sought: { key: string; done: Promise<Sought> } | null = null;

/** Slides a floor plan over everything built around a position. Asked twice for the same, it is worked out once. */
export function seek(m: MapDoc, at: LatLng, reach: number): Promise<Sought> {
  const key = [m.id, m.image, at.lat.toFixed(5), at.lng.toFixed(5), Math.round(reach)].join();
  if (sought?.key === key) return sought.done;
  const done = run('seek', { image: pictureOf(m), walls: m.walls, here: m.here, takenHere: !!m.takenAt, at, reach });
  sought = { key, done };
  done.catch(() => { if (sought?.key === key) sought = null; });
  return done;
}

let around: { key: string; done: Promise<World> } | null = null;
/** The roads and the water round a sign, fetched once: both its lines and its park's outline are laid on them. */
function worldAround(at: LatLng): Promise<World> {
  const key = [at.lat.toFixed(3), at.lng.toFixed(3)].join();
  if (around?.key === key) return around.done;
  const done = fetchWorld(at, 4500);
  around = { key, done };
  done.catch(() => { if (around?.key === key) around = null; });
  return done;
}

/** Those, if they were fetched for about this place. */
const sameRoads = (at: LatLng) => { if (!around) return null; const [lat, lng] = around.key.split(',').map(Number); return Math.hypot(lat - at.lat, lng - at.lng) < 0.018 ? around.done.then((w) => w.roads) : null; };

/** The cleaned print of a map, recoloured: its picture if that is finished, else the small copy made on the way. */
async function cleanOf(m: MapDoc): Promise<PhotoRef | null> {
  if (!mapOf(m.id)?.due && !m.due) return m.plain && m.plain !== m.image ? pictureOf(m) : null;
  await foundOn(m.id);
  const j = jobs.get(m.id);
  return j?.clean && j.look && j.printed ? { uri: j.clean, width: j.look.w, height: j.look.h2 } : null;
}

export type OnRoads = { /** Null: the drawn roads lie nowhere beyond doubt. */ fit: OnStreets | null; lines: LatLng[][]; world: World };
let sign: { key: string; done: Promise<OnRoads>; heard: Set<(share: number) => void> } | null = null;

/** Slides a park sign's roads over the real ones round a position on it. Asked twice for the same, it is worked out once. */
export function seekRoads(m: MapDoc, at: LatLng, note?: (share: number) => void): Promise<OnRoads> {
  // A step to the side makes no difference to a sign several kilometres across.
  const key = [m.id, m.image, at.lat.toFixed(3), at.lng.toFixed(3), m.north?.toFixed(2)].join();
  if (sign?.key === key) { if (note) sign.heard.add(note); return sign.done; }
  const heard = new Set<(share: number) => void>(note ? [note] : []);
  const done = (async (): Promise<OnRoads> => {
    // Roads show best before the paper was made white.
    const world = await worldAround(at);
    const plain: PhotoRef = { uri: fileUri(m.plain ?? m.image), width: m.width, height: m.height }, north = m.north === undefined ? undefined : m.north + Math.PI / 2;
    const slide = (image: PhotoRef, as: RoadsAs, i: number) => run('roads', { image, width: m.width, as, lines: world, at, photo: m.takenAt ? plain : undefined, north, ring: m.ring }, (v) => heard.forEach((h) => h((i + v) / 3)));
    return { lines: world.roads, world, fit: await anyRoads(plain, await cleanOf(m), slide) };
  })();
  sign = { key, done, heard };
  done.catch(() => { if (sign?.key === key) sign = null; });
  return done;
}

/** Places a park connector's sign by its path alone: needs no connection. `at`: where the photo was taken or the phone is; null: anywhere. */
export async function seekPath(m: MapDoc, at: LatLng | null, note: (share: number) => void): Promise<OnPath | null> {
  const plain: PhotoRef = { uri: fileUri(m.plain ?? m.image), width: m.width, height: m.height };
  return run('path', { image: (await cleanOf(m)) ?? plain, photo: plain, width: m.width, at: at ?? undefined, here: !!m.takenAt, ring: m.ring }, note);
}

/** The same for a map of a whole region: when there is nothing like it close by. */
export async function seekRegion(m: MapDoc, at: LatLng, note: (share: number) => void): Promise<OnRoads> {
  const world = await fetchRegion(at), plain: PhotoRef = { uri: fileUri(m.plain ?? m.image), width: m.width, height: m.height }, clean = await cleanOf(m);
  const fit = await run('roads', { image: clean ?? plain, width: m.width, as: clean ? 'grey' : 'dark', lines: world, at, photo: m.takenAt ? plain : undefined, ring: m.ring, wide: true }, note);
  return { world, lines: world.roads, fit };
}

export type InParks = { fits: ParkFit[]; sure: boolean };
let parks: { key: string; done: Promise<InParks> } | null = null;
/** Lays the green areas of a park sign on the real parks round a position. Asked twice for the same, it is worked out once. */
export function seekParks(m: MapDoc, at: LatLng): Promise<InParks> {
  const key = [m.id, m.plain ?? m.image, at.lat.toFixed(3), at.lng.toFixed(3)].join();
  if (parks?.key === key) return parks.done;
  const done = (async () => {
    // The few roads on it help to settle it, but it can do without.
    const [green, lines] = await Promise.all([fetchParks(at, 2500), worldAround(at).catch((): World => ({ roads: [] }))]);
    return run('parks', { image: { uri: fileUri(m.plain ?? m.image), width: m.width, height: m.height }, parks: green, lines, at });
  })();
  parks = { key, done };
  done.catch(() => { if (parks?.key === key) parks = null; });
  return done;
}
