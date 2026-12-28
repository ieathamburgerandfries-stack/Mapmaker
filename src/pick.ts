import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { Image } from 'react-native';

import { exifLens, exifLocation } from './lib/osm';
import type { LatLng } from './lib/types';
import { once } from './once';
import { notify } from './ui';

export type Shot = { uri: string; width: number; height: number; /** Where it was taken, if known. */ takenAt?: LatLng; /** 35 mm-equivalent focal length, if it says. */ lens?: number; fileName?: string };

export const imageSize = (uri: string) =>
  new Promise<{ width: number; height: number }>((resolve, reject) => Image.getSize(uri, (width, height) => resolve({ width, height }), reject));

/** Pictures from the camera (one) or the library (as many as wanted, in the order they were tapped), with where each was taken. */
export async function getPictures(from: 'camera' | 'library', several = false): Promise<Shot[]> {
  if (from === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      notify('Camera access needed', 'Allow camera access in Settings to photograph a map.');
      return [];
    }
  }
  const res = await once(() => from === 'camera'
    ? ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.9, exif: true })
    : ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9, exif: true, allowsMultipleSelection: several, orderedSelection: several, selectionLimit: several ? 0 : 1 }));
  if (!res || res.canceled) return [];
  const out: Shot[] = [];
  for (const a of res.assets ?? []) {
    // Ask the image itself for its size: the picker's numbers ignore EXIF rotation on some phones.
    const size = await imageSize(a.uri).catch(() => ({ width: a.width, height: a.height }));
    // Where was this taken? The photo's own location tag, or for a fresh photo, where the phone is now.
    let takenAt = exifLocation(a.exif) ?? undefined;
    if (!takenAt && from === 'camera') {
      const last = await Location.getLastKnownPositionAsync({ maxAge: 60000 }).catch(() => null);
      if (last) takenAt = { lat: last.coords.latitude, lng: last.coords.longitude };
    }
    out.push({ uri: a.uri, ...size, takenAt, lens: exifLens(a.exif), fileName: a.fileName ?? undefined });
  }
  return out;
}
