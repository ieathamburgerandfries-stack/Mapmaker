import { File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import jpeg from 'jpeg-js';
import { Platform } from 'react-native';

import type { Reader } from './lib/prepare';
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

/**
 * Reads part of a photo at its own sharpness, or at most `most` pixels of it. The phone's own code opens the photo, no
 * larger than needed; the pixels come over in strips, so that the screen is never frozen for long.
 */
export const photoReader = (uri: string, width: number, height: number): Reader => async (box, most, note) => {
  const x0 = Math.max(0, Math.floor(box.x0)), y0 = Math.max(0, Math.floor(box.y0)), bw = Math.min(width, Math.ceil(box.x1)) - x0, bh = Math.min(height, Math.ceil(box.y1)) - y0;
  const k = Math.max(1, Math.sqrt((bw * bh) / most)), W = Math.max(1, Math.round(width / k)), H = Math.max(1, Math.round(height / k));
  const whole = await ImageManipulator.manipulate(uri, k > 1 ? { maxWidth: W, maxHeight: H } : undefined).renderAsync();
  // What came may be a pixel off what was asked for.
  const kx = width / whole.width, w = Math.max(1, Math.min(whole.width, Math.round(bw / kx))), h = Math.max(1, Math.min(whole.height, Math.round(bh / kx)));
  const left = Math.min(whole.width - w, Math.round(x0 / kx)), top = Math.min(whole.height - h, Math.round(y0 / kx)), data = new Uint8ClampedArray(w * h * 4), N = Math.max(64, Math.round(900000 / w));
  for (let y = 0; y < h; y += N) {
    const n = Math.min(N, h - y), part = await (await ImageManipulator.manipulate(whole).crop({ originX: left, originY: top + y, width: w, height: n }).renderAsync()).saveAsync({ format: SaveFormat.JPEG, compress: 0.96, base64: true });
    if (!part.base64) throw new Error('Could not read the picture.');
    const img = jpeg.decode(fromBase64(part.base64), { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 1024 });
    data.set(img.data.subarray(0, Math.min(img.data.length, w * n * 4)), y * w * 4);
    note?.((y + n) / h);
    await breathe();
  }
  return { raster: { w, h, data }, x: left * kx, y: top * kx, k: kx };
};

/** Bytes, or the same as base64 the way they came from the engine. */
type Bytes = Uint8Array | string;
async function put(file: File, bytes: Bytes) {
  if (file.exists) file.delete();
  file.create();
  if (typeof bytes === 'string') file.write(bytes, { encoding: 'base64' }); else file.write(bytes);
}
const dataUri = (type: string, bytes: Bytes) => `data:image/${type};base64,` + (typeof bytes === 'string' ? bytes : toBase64(bytes));

/** A picture the screen can show for now. Not kept: the phone clears such files by itself. */
export async function showPicture(bytes: Bytes, id: string): Promise<string> {
  if (Platform.OS === 'web') return dataUri('jpeg', bytes);
  const file = new File(Paths.cache, `look-${id}.jpg`);
  await put(file, bytes);
  return file.uri;
}

/** Saves a finished picture in app storage. Returns what to keep in MapDoc.image. */
export async function savePicture(bytes: Bytes, id: string, type: 'png' | 'jpg'): Promise<string> {
  if (Platform.OS === 'web') return dataUri(type === 'png' ? 'png' : 'jpeg', bytes);
  const name = `map-${id}.${type}`;
  await put(new File(Paths.document, name), bytes);
  return name;
}
export const savePng = (bytes: Bytes, id: string) => savePicture(bytes, id, 'png');

function jpegBytes(r: Raster, quality: number): Uint8Array {
  // jpeg-js's encoder calls Buffer.from, which React Native does not have. Lend it a
  // stand-in for the duration of the call rather than defining a global for good.
  const g = globalThis as { Buffer?: unknown };
  const lent = !g.Buffer;
  if (lent) g.Buffer = { from: (a: ArrayLike<number>) => Uint8Array.from(a) };
  try {
    return jpeg.encode({ data: r.data as Uint8Array, width: r.w, height: r.h }, quality).data as Uint8Array;
  } finally {
    if (lent) delete g.Buffer;
  }
}

/** Saves pixels as a JPEG in app storage. Returns what to keep in MapDoc.image. */
export async function savePixels(r: Raster, id: string, quality = 90): Promise<string> {
  const bytes = jpegBytes(r, quality);
  if (Platform.OS === 'web') return remember('data:image/jpeg;base64,' + toBase64(bytes), r);
  const name = `map-${id}.jpg`;
  const file = new File(Paths.document, name);
  if (file.exists) file.delete();
  file.create();
  await file.write(bytes); // finished before anything refers to the picture
  return remember(name, r);
}
