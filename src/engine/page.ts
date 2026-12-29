import type { Building } from '../lib/footprint';
import { mapsOf } from '../lib/known';
import { KNOWN } from '../lib/known.generated';
import type { Reader } from '../lib/prepare';
import type { LatLng } from '../lib/types';
import { core, Host, PhotoRef } from './core';
import { bytes, pack, PIECE, unpack } from './wire';

/**
 * The page the engine runs in. The phone's browser engine turns JavaScript into machine code, which apps in Expo Go may
 * not: the same work is done several times as fast, for as much less of the battery, and in a process of its own, so that
 * the app never stutters. Bundled into page.generated.ts by tools/engine.js.
 */
declare const window: Window & { ReactNativeWebView?: { postMessage(s: string): void }; mapmaker: unknown };
const send = (s: string) => window.ReactNativeWebView!.postMessage(s);

// ---- Asking the app for something --------------------------------------------
let asked = 0;
const waiting = new Map<number, { parts: string[][]; done: (json: string, bins: string[]) => void; fail: (why: string) => void }>();
const ask = <T>(what: string, args: unknown, raw = false) => new Promise<T>((resolve, reject) => {
  const id = ++asked;
  waiting.set(id, { parts: [], done: (json, bins) => resolve(unpack<T>({ json, bins }, raw)), fail: (why) => reject(new Error(why)) });
  send(`A|${id}|${what}|${JSON.stringify(args)}`);
});

// ---- Photos --------------------------------------------------------------------
type Shown = { image: CanvasImageSource; w: number; h: number; close: () => void };
const files = new Map<string, Promise<Blob>>(), shown = new Map<string, Promise<Shown>>();
/** Photos are kept packed; unpacked, only so many pixels' worth. */
const KEEP = 60e6;
let last = 0;
/** Lets messages in, and says that the page is alive. */
const pause = () => new Promise<void>((r) => { if (Date.now() - last > 1500) { last = Date.now(); send('L'); } const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); });

async function unpackPhoto(b: Blob): Promise<Shown> {
  if (typeof createImageBitmap === 'function') try { const i = await createImageBitmap(b); return { image: i, w: i.width, h: i.height, close: () => i.close() }; } catch { /* as a picture, then */ }
  const i = new Image(), url = URL.createObjectURL(b);
  i.src = url;
  await i.decode();
  return { image: i, w: i.naturalWidth, h: i.naturalHeight, close: () => URL.revokeObjectURL(url) };
}
async function photo(p: PhotoRef, most: number): Promise<Reader> {
  const k = Math.max(1, Math.sqrt((p.width * p.height) / most)), key = `${p.uri} ${k.toFixed(3)}`;
  if (!files.has(key)) {
    const f = ask<{ jpeg: string }>('photo', { ...p, most }, true).then((r) => new Blob([bytes(r.jpeg) as BlobPart], { type: 'image/jpeg' }));
    files.set(key, f);
    f.catch(() => files.delete(key));
    while (files.size > 24) files.delete(files.keys().next().value!);
  }
  const open = async (): Promise<Shown> => {
    let s = shown.get(key);
    if (s) shown.delete(key); else { s = files.get(key)!.then(unpackPhoto); s.catch(() => shown.delete(key)); }
    shown.set(key, s);
    const now = await s;
    let sum = 0;
    for (const [name, one] of [...shown].reverse()) { const o = await one.catch(() => null); if (!o) continue; sum += o.w * o.h; if (sum > KEEP && name !== key) { shown.delete(name); o.close(); } }
    return now;
  };
  await files.get(key);
  return async (box, limit, note) => {
    const s = await open(), f = p.width / s.w, x0 = Math.max(0, Math.floor(box.x0 / f)), y0 = Math.max(0, Math.floor(box.y0 / f)), bw = Math.max(1, Math.min(s.w, Math.ceil(box.x1 / f)) - x0), bh = Math.max(1, Math.min(s.h, Math.ceil(box.y1 / f)) - y0);
    const q = Math.max(1, Math.sqrt((bw * bh) / limit)), w = Math.max(1, Math.round(bw / q)), h = Math.max(1, Math.round(bh / q)), data = new Uint8ClampedArray(w * h * 4);
    // Phones limit how large a canvas may be: in bands.
    const rows = Math.max(1, Math.min(h, Math.floor(4e6 / w))), c = document.createElement('canvas');
    c.width = w; c.height = rows;
    const x = c.getContext('2d', { willReadFrequently: true })!;
    x.imageSmoothingEnabled = q > 1.001; x.imageSmoothingQuality = 'high';
    for (let y = 0; y < h; y += rows) {
      const n = Math.min(rows, h - y);
      x.drawImage(s.image, x0, y0, bw, bh, 0, -y, w, h);
      data.set(x.getImageData(0, 0, w, n).data, y * w * 4);
      note?.((y + n) / h);
      await pause();
    }
    c.width = c.height = 0;
    return { raster: { w, h, data }, x: x0 * f, y: y0 * f, k: (bw * f) / w };
  };
}

const host: Host = {
  photo, pause, most: 24e6, rows: 512, known: mapsOf(KNOWN),
  get: async (url) => (await ask<{ body: Uint8Array }>('get', { url })).body,
  buildings: (at: LatLng, radius: number) => ask<Building[]>('buildings', { at, radius }),
};
const work = core(host);

// ---- Being asked by the app ----------------------------------------------------
const parts = new Map<number, string[]>(); // text arriving in pieces
window.mapmaker = {
  /** One more piece of text `id`. */
  piece(id: number, s: string) { const p = parts.get(id); if (p) p.push(s); else parts.set(id, [s]); },
  run(id: number, op: string, json: string) {
    let told = 0;
    const note = (share: number) => { if (Date.now() - told > 200) { told = Date.now(); send(`N|${id}|${share.toFixed(3)}`); } };
    void (async () => {
      try {
        const f = (work as unknown as Record<string, (a: unknown, n: typeof note) => Promise<unknown>>)[op], r = pack(await f(unpack({ json: json || (parts.get(id) ?? []).join(''), bins: [] }), note));
        for (const [n, b] of r.bins.entries()) for (let i = 0; i < b.length; i += PIECE) send(`B|${id}|${n}|${b.slice(i, i + PIECE)}`);
        for (let i = 0; i < r.json.length; i += PIECE) send(`J|${id}|${r.json.slice(i, i + PIECE)}`);
        send(`E|${id}`);
      } catch (e) { send(`F|${id}|${String((e as Error)?.message ?? e)}`); } finally { parts.delete(id); }
    })();
  },
  /** The app's answer to `ask`. */
  part(id: number, n: number, s: string) { const w = waiting.get(id); if (w) (w.parts[n] ??= []).push(s); },
  answer(id: number, json: string) { const w = waiting.get(id); waiting.delete(id); w?.done(json, w.parts.map((p) => p.join(''))); },
  refuse(id: number, why: string) { const w = waiting.get(id); waiting.delete(id); w?.fail(why); },
};
send('R');
