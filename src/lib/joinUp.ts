import type { Core, PhotoRef } from '../engine/core';
import type { Settings } from './prepare';
import type { MapDoc, Px } from './types';

export type Kind = 'angle' | 'closeup' | null;
type Join = (a: Parameters<Core['join']>[0]) => Promise<Awaited<ReturnType<Core['join']>>>;

/**
 * Several photos of one board into one, in the order that works: first those from other sides, onto the photo as it is, then
 * close-ups, onto the board once straightened. Shared by the app and by tools/check. Null: none could be joined.
 */
export async function joinUp(base: PhotoRef, settings: Settings, others: PhotoRef[], kinds: Kind[], join: Join, save: (bytes: Uint8Array) => Promise<string>): Promise<{ width: number; height: number; flat: boolean; cover?: Px[][]; corners: MapDoc['corners']; uri: string } | null> {
  let done: Awaited<ReturnType<typeof joinUp>> = null, corners = settings.corners;
  const add = async (mode: 'angles' | 'closeups', list: PhotoRef[]) => {
    // Close-ups are joined to the straightened board: joined to the slanted photo, the result could no longer be straightened.
    const r = list.length ? await join({ mode, base, others: list, look: mode === 'closeups' ? { photo: base, settings } : undefined }) : null;
    if (!r) return;
    const k = r.image.w / base.width;
    corners = r.flat ? undefined : corners && { ...corners, quad: corners.quad.map((q) => ({ x: q.x * k, y: q.y * k })) };
    done = { uri: await save(r.image.bytes), width: r.image.w, height: r.image.h, cover: r.cover, flat: r.flat, corners };
    base = { uri: done.uri, width: done.width, height: done.height };
    settings = { ...settings, width: base.width, height: base.height, corners, cover: r.cover, flat: r.flat || settings.flat };
  };
  await add('angles', others.filter((_, i) => kinds[i] === 'angle'));
  await add('closeups', others.filter((_, i) => kinds[i] === 'closeup'));
  return done;
}
