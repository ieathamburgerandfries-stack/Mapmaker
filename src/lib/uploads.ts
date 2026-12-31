import { goodId } from './backup';
import type { MapDoc, Upload } from './types';

/**
 * The photos a map was made from, as they came. They are copied to one's own computer beside the map, so that a change to
 * how maps are made can be tried on every photo there is (tools/check).
 */
const TYPE = /\.(jpe?g|png|webp|heic|heif)$/i;
/** What a photo is called on the computer: its file's name on the phone, which never changes. Null for one that is no file of the app's. */
export const uploadId = (u: { image: string }) => { const id = u.image.replace(TYPE, ''); return TYPE.test(u.image) && goodId(id) ? id : null; };

/** All photos of a map, the one it is made on first. Maps from before they were kept have that one, and what others were joined to. */
export function uploadsOf(m: MapDoc): Upload[] {
  const own: Upload[] = m.shots ?? (m.source ? [{ ...m.source, takenAt: m.takenAt }] : []), lead = m.source?.image;
  const list = [...own].sort((a, b) => Number(b.image === lead) - Number(a.image === lead));
  return m.base && !m.shots ? [...list, { image: m.base.image, width: m.base.width, height: m.base.height, joined: true, flat: m.base.flat, cover: m.base.cover }] : list;
}

/** The photos of two maps of one place together, none twice. */
export const pooled = (a: Upload[], b: Upload[]): Upload[] => [...a, ...b.filter((u) => !a.some((v) => v.image === u.image))];

/** What goes with a map to say how it was made: which photos, and what was set by hand on them. */
export function madeOf(m: MapDoc): MapDoc['made'] {
  const photos = uploadsOf(m).filter(uploadId).map(({ sent: _sent, image, ...u }) => ({ id: uploadId({ image })!, ...u }));
  if (!photos.length) return m.made;
  const on = m.base ?? m.source;
  return { photos, ...(m.corners && on ? { corners: { ...m.corners, width: on.width, height: on.height } } : {}) };
}
