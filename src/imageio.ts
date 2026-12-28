import { File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import jpeg from 'jpeg-js';
import { Platform } from 'react-native';

import type { Raster } from './lib/raster';

/**
 * Pixel access. React Native has no canvas, so the picture is shrunk natively,
 * handed over as JPEG bytes and decoded in JavaScript (jpeg-js). That keeps the
 * app runnable in Expo Go; the cost is a second or two on large pictures.
 */

function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/**
 * The picture saved last, kept as pixels. The next step nearly always starts by reading what the step before it wrote,
 * which takes seconds on a phone. Nothing changes pixels in place once they are saved.
 */
let recent: { name: string; r: Raster } | null = null;
const remember = (name: string, r: Raster) => { recent = { name, r }; return name; };

/** Lets the screen catch up between two stretches of heavy work. */
export const breathe = () => new Promise<void>((r) => setTimeout(r, 30));

/**
 * Loads the picture's pixels, shrunk so its longer side is at most `maxEdge`.
 * `scale` converts a coordinate in the returned raster back to the full-size picture.
 */
export async function loadPixels(
  uri: string,
  width: number,
  height: number,
  maxEdge: number,
  compress = 0.92,
): Promise<{ raster: Raster; scale: number }> {
  if (recent && (uri === recent.name || uri.endsWith('/' + recent.name)) && Math.max(recent.r.w, recent.r.h) <= maxEdge) return { raster: recent.r, scale: width / recent.r.w };
  const k = Math.min(1, maxEdge / Math.max(width, height));
  const ctx = ImageManipulator.manipulate(uri);
  if (k < 1) ctx.resize({ width: Math.max(1, Math.round(width * k)) });
  const saved = await (await ctx.renderAsync()).saveAsync({ format: SaveFormat.JPEG, compress, base64: true });
  if (!saved.base64) throw new Error('Could not read the picture.');
  const img = jpeg.decode(fromBase64(saved.base64), { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 1024 });
  return { raster: { w: img.width, h: img.height, data: img.data }, scale: width / img.width };
}

/** Saves pixels as a JPEG in app storage. Returns what to keep in MapDoc.image. */
export async function savePixels(r: Raster, id: string, quality = 90): Promise<string> {
  // jpeg-js's encoder calls Buffer.from, which React Native does not have. Lend it a
  // stand-in for the duration of the call rather than defining a global for good.
  const g = globalThis as { Buffer?: unknown };
  const lent = !g.Buffer;
  if (lent) g.Buffer = { from: (a: ArrayLike<number>) => Uint8Array.from(a) };
  let bytes: Uint8Array;
  try {
    bytes = jpeg.encode({ data: r.data as Uint8Array, width: r.w, height: r.h }, quality).data as Uint8Array;
  } finally {
    if (lent) delete g.Buffer;
  }
  if (Platform.OS === 'web') return remember('data:image/jpeg;base64,' + toBase64(bytes), r);
  const name = `map-${id}.jpg`;
  const file = new File(Paths.document, name);
  if (file.exists) file.delete();
  file.create();
  await file.write(bytes); // finished before anything refers to the picture
  return remember(name, r);
}
