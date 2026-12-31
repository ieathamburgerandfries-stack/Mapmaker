import { run } from './engine';
import { savePicture } from './imageio';
import { keepsPhotos } from './keep';
import { joinUp, Kind } from './lib/joinUp';
import type { MapDoc } from './lib/types';
import { pooled, uploadsOf } from './lib/uploads';
import { getPictures, Shot } from './pick';
import { fileUri, importImage, newId } from './store';
import { notify } from './ui';
import { photoOf, workOf } from './work';

type Joined = Pick<MapDoc, 'base' | 'corners'> & Partial<Pick<MapDoc, 'shots'>>;

/**
 * More photos of the same board, as many as wanted: from the side against reflections, close-ups for detail, neighbouring
 * parts. The app tells which is which. Null: none were chosen. `say`: what is going on.
 */
export async function addPhotos(map: MapDoc, say: (what: string) => void): Promise<Joined | null> {
  const shots = await getPictures(true);
  return shots.length ? joinOnto(map, shots, say) : null;
}

async function joinOnto(map: MapDoc, shots: Shot[], say: (what: string) => void, told?: Kind[]): Promise<Joined> {
  const what = `Combining ${shots.length + 1} photos…`, p = photoOf(map), refs = shots.map((b) => ({ uri: b.uri, width: b.width, height: b.height }));
  say(what);
  const base = { uri: fileUri(p.image), width: p.width, height: p.height }, kinds = told ?? (await run('sort', { base, others: refs }));
  let image = '';
  const done = await joinUp(base, workOf(map).settings, refs, kinds, (a) => run('join', a, (v) => say(`${what} ${Math.round(v * 100)}%`)), async (bytes) => { image = await savePicture(bytes, newId(), 'jpg'); return fileUri(image); });
  if (!done) throw new Error('None of those photos could be matched. Each has to show some lines or names of this same board.');
  const used = kinds.filter(Boolean).length;
  if (used < shots.length) notify('Some were left out', `${used} of ${shots.length} photos could be matched and were used.`);
  // As they came, for the user's own computer: only what they were made into is needed here.
  const kept = keepsPhotos() ? { shots: pooled(uploadsOf(map), await Promise.all(shots.map(async (b) => ({ image: await importImage(b.uri, newId()), width: b.width, height: b.height, lens: b.lens, takenAt: b.takenAt })))) } : {};
  return { base: { image, width: done.width, height: done.height, cover: done.cover, ...(done.flat ? { flat: true } : {}) }, corners: done.corners, ...kept };
}

/** Photos chosen together that all show one sign: its corners, say, or the same view from two sides. Makes the map's first picture of them. */
export async function oneSign(shots: Shot[], start: (lead: Shot, image: string) => MapDoc, say: (what: string) => void): Promise<MapDoc> {
  say(`Comparing ${shots.length} photos…`);
  const { lead, kinds } = await run('together', { photos: shots.map((s) => ({ uri: s.uri, width: s.width, height: s.height })) });
  if (!kinds.some(Boolean)) throw new Error('These photos could not be matched to each other. Neighbouring ones have to share some lines or names, about a fifth of their width.');
  const map = start(shots[lead], await importImage(shots[lead].uri, newId()));
  return { ...map, ...(await joinOnto(map, shots.filter((_, i) => i !== lead), say, kinds.filter((_, i) => i !== lead))) };
}
