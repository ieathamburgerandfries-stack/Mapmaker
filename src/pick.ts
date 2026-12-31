import * as ImagePicker from 'expo-image-picker';
import { Image } from 'react-native';

import { exifLens, exifLocation } from './lib/osm';
import type { LatLng } from './lib/types';
import { once } from './once';

export type Shot = { uri: string; width: number; height: number; /** Where it was taken, if known. */ takenAt?: LatLng; /** 35 mm-equivalent focal length, if it says. */ lens?: number; fileName?: string };

export const imageSize = (uri: string) =>
  new Promise<{ width: number; height: number }>((resolve, reject) => Image.getSize(uri, (width, height) => resolve({ width, height }), reject));

/**
 * Pictures from the library, as many as wanted, in the order they were tapped, with where each was taken. Not from the camera
 * inside the app: that gives half the pixels the phone's own Camera app does.
 */
export async function getPictures(several = false): Promise<Shot[]> {
  const res = await once(() => ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1, exif: true, allowsMultipleSelection: several, orderedSelection: several, selectionLimit: several ? 0 : 1 }));
  if (!res || res.canceled) return [];
  const out: Shot[] = [];
  for (const a of res.assets ?? []) {
    // Ask the image itself for its size: the picker's numbers ignore EXIF rotation on some phones.
    const size = await imageSize(a.uri).catch(() => ({ width: a.width, height: a.height }));
    out.push({ uri: a.uri, ...size, takenAt: exifLocation(a.exif) ?? undefined, lens: exifLens(a.exif), fileName: a.fileName ?? undefined });
  }
  return out;
}
