import { run } from './engine';
import { savePicture } from './imageio';
import type { MapDoc } from './lib/types';
import { getPictures } from './pick';
import { fileUri, newId } from './store';
import { notify } from './ui';
import { photoOf, workOf } from './work';

/**
 * More photos of the same board, as many as wanted: from the side against reflections, close-ups for detail, neighbouring
 * parts. The app tells which is which. Null: none were chosen. `say`: what is going on.
 */
export async function addPhotos(map: MapDoc, from: 'camera' | 'library', say: (what: string) => void): Promise<Pick<MapDoc, 'base' | 'corners'> | null> {
  const shots = await getPictures(from, true);
  if (!shots.length) return null;
  const what = `Combining ${shots.length + 1} photos…`, p = photoOf(map), refs = shots.map((b) => ({ uri: b.uri, width: b.width, height: b.height }));
  say(what);
  let base = { uri: fileUri(p.image), width: p.width, height: p.height }, settings = workOf(map).settings, done: MapDoc['base'], corners = map.corners;
  const kinds = await run('sort', { base, others: refs }), of = (k: string) => refs.filter((_, i) => kinds[i] === k);
  const add = async (mode: 'angles' | 'closeups', others: typeof refs) => {
    // Close-ups are joined to the straightened board: joined to the slanted photo, the result could no longer be straightened.
    const r = others.length ? await run('join', { mode, base, others, look: mode === 'closeups' ? { photo: base, settings } : undefined }, (v) => say(`${what} ${Math.round(v * 100)}%`)) : null;
    if (!r) return;
    const k = r.image.w / base.width;
    corners = r.flat ? undefined : corners && { ...corners, quad: corners.quad.map((q) => ({ x: q.x * k, y: q.y * k })) };
    done = { image: await savePicture(r.image.bytes, newId(), 'jpg'), width: r.image.w, height: r.image.h, cover: r.cover, ...(r.flat ? { flat: true } : {}) };
    base = { uri: fileUri(done.image), width: done.width, height: done.height };
    settings = { ...settings, width: base.width, height: base.height, corners, cover: r.cover, flat: r.flat || settings.flat };
  };
  await add('angles', of('angle'));
  await add('closeups', of('closeup'));
  if (!done) throw new Error('None of those photos could be matched. Each has to show some lines or names of this same board.');
  const used = kinds.filter(Boolean).length;
  if (used < shots.length) notify('Some were left out', `${used} of ${shots.length} photos could be matched and were used.`);
  return { base: done, corners };
}
