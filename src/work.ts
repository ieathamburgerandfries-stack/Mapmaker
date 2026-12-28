import { useSyncExternalStore } from 'react';

import { breathe, photoReader, savePixels, savePng, showPixels } from './imageio';
import type { Parts } from './lib/plan';
import { drawIt, Look, lookAt, Settings } from './lib/prepare';
import type { MapDoc } from './lib/types';
import { current, fileUri, newId, setPicture, updateMap } from './store';

/**
 * Preparing pictures in the background, one at a time, while the user goes on. Each map gets a first look (straightened,
 * cleaned, sorted; seconds), and once that is agreed, or if nobody objects, its final picture at full sharpness.
 */
export type Job = {
  phase: 'looking' | 'ready' | 'drawing' | 'done' | 'failed';
  /** 0..1, while busy. */ share: number;
  look?: Look; /** The first look, to show. */ uri?: string;
  error?: string;
  /** Which of the two failed. */ at?: 'look' | 'draw';
  /** Agreed to in advance: draw as soon as the look is there. */ go?: boolean;
};
const jobs = new Map<string, Job>(), turn = new Map<string, number>(), listeners = new Set<() => void>();
const queue: { id: string; run: () => Promise<void> }[] = [];
let running = false;

function say(id: string, change: Partial<Job>) {
  const was = jobs.get(id);
  jobs.set(id, { ...(was ?? { phase: 'looking', share: 0 }), ...change });
  listeners.forEach((l) => l());
}
export const jobOf = (id: string) => jobs.get(id);
export const useJob = (id: string) => useSyncExternalStore((l) => (listeners.add(l), () => { listeners.delete(l); }), () => jobs.get(id), () => jobs.get(id));

const mapOf = (id: string) => current().maps.find((m) => m.id === id);
/** Everything measured on the old picture means nothing on a new one. */
export const fresh = (m: MapDoc): MapDoc => ({ ...m, controlPoints: [], roads: undefined, outline: undefined, nodes: [], edges: [], routes: undefined, north: undefined, metersPerPx: undefined, osm: undefined, outlineBy: undefined, sheet: undefined });

/** The photo a map is made from. */
export const photoOf = (m: MapDoc) => m.base ?? m.source ?? { image: m.image, width: m.width, height: m.height };
export const readerOf = (m: MapDoc) => { const p = photoOf(m); return photoReader(fileUri(p.image), p.width, p.height); };
const settingsOf = (m: MapDoc): Settings => { const p = photoOf(m); return { width: p.width, height: p.height, lens: m.source?.lens, indoor: m.kind === 'floorplan', corners: m.corners, flat: m.base?.flat, matte: m.matte }; };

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

/** Takes a first look at a map's photo, with its present settings. `first`: the user is waiting for this one. */
export function look(id: string, first = true) {
  const me = (turn.get(id) ?? 0) + 1;
  turn.set(id, me);
  // Pictures in memory are large: only the last few looks are kept.
  const old = [...jobs].filter(([k, j]) => k !== id && j.look && j.phase !== 'drawing' && !queue.some((q) => q.id === k)).map(([k]) => k);
  for (const k of old.slice(0, Math.max(0, old.length - 1))) jobs.delete(k);
  say(id, { phase: 'looking', share: 0, look: undefined, uri: undefined, error: undefined, at: undefined });
  add(id, async () => {
    const m = mapOf(id);
    if (!m || turn.get(id) !== me) return;
    try {
      const l = await lookAt(readerOf(m), settingsOf(m), breathe), uri = await showPixels(l.clean, newId());
      if (turn.get(id) !== me) return; // asked again meanwhile, with other settings
      say(id, { phase: 'ready', look: l, uri });
      if (jobs.get(id)?.go) draw(id);
    } catch (e) {
      if (turn.get(id) === me) say(id, { phase: 'failed', at: 'look', error: String((e as Error)?.message ?? e) });
    }
  }, first);
}

/** What belongs to the map, to the legend, or to neither, as changed by the user. */
export function setParts(id: string, parts: Parts) {
  const l = jobs.get(id)?.look;
  if (l) say(id, { look: { ...l, parts }, phase: 'ready' });
}

/** Agreed: draws the final picture. If the first look is not there yet, as soon as it is. */
export function draw(id: string) {
  const j = jobs.get(id), l = j?.look;
  updateMap(id, (m) => ({ ...m, due: true }));
  if (!l) { say(id, { go: true }); if (!j || j.phase === 'failed') look(id); return; }
  const me = turn.get(id);
  say(id, { phase: 'drawing', share: 0, go: false, error: undefined, at: undefined });
  add(id, async () => {
    const m = mapOf(id);
    if (!m || turn.get(id) !== me) return;
    try {
      const d = await drawIt(readerOf(m), l, breathe, (share) => say(id, { share })), image = await savePng(d.map.png, newId()), plain = await savePixels(d.plain, newId(), 90);
      const legend = d.legend ? { image: await savePng(d.legend.png, newId()), width: d.legend.w, height: d.legend.h } : undefined;
      if (!mapOf(id) || turn.get(id) !== me) return;
      setPicture(id, { image, width: d.map.w, height: d.map.h, plain, legend }, (x) => ({ ...fresh(x), due: undefined }));
      say(id, { phase: 'done', share: 1 });
    } catch (e) {
      if (turn.get(id) === me) say(id, { phase: 'failed', at: 'draw', error: String((e as Error)?.message ?? e) });
    }
  }, true);
}

/** The picture is used some other way: whatever is under way for it no longer counts. */
export function forget(id: string) {
  turn.set(id, (turn.get(id) ?? 0) + 1);
  jobs.delete(id);
  updateMap(id, (m) => ({ ...m, due: undefined }));
  listeners.forEach((l) => l());
}
