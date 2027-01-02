import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import React, { useEffect, useState } from 'react';
import { AppState, Platform, View } from 'react-native';
import { WebView } from 'react-native-webview';

import { breathe, photoReader } from '../imageio';
import { fetchBuildings } from '../lib/footprint';
import { get } from '../lib/onemap';
import { MOST } from '../lib/prepare';
import type { LatLng } from '../lib/types';
import { core, Core, Op, PhotoRef } from './core';
import { known } from './known';
import { PAGE } from './page.generated';
import { pack, Packed, PIECE, unpack } from './wire';

/**
 * Where heavy work goes. On a phone: to a hidden page in the browser engine every phone has, which runs the same code
 * several times as fast as Expo Go may, and beside the app rather than in it. If there is no such page, or it stops,
 * the work is done here instead: slower, and on up to 12.5 million pixels rather than 24. In a browser there is no
 * difference, so there it is always done here.
 */
type Args<O extends Op> = Parameters<Core[O]>[0];
type Out<O extends Op> = Awaited<ReturnType<Core[O]>>;

/** When the screen last had its turn: each takes 30 ms, so not at every asking. */
let rested = 0;
const local = core({
  photo: async (p) => photoReader(p.uri, p.width, p.height), get, buildings: fetchBuildings, pause: async () => { if (Date.now() - rested > 120) { await breathe(); rested = Date.now(); } },
  most: Platform.OS === 'web' ? 6e6 : MOST, rows: 4096, known, // a browser has 5 MB to keep maps in
});

type Call = { op: Op; json: string; note?: (share: number) => void; done: (r: Packed) => void; fail: (e: Error) => void; out: Packed; sent: boolean };
const calls = new Map<number, Call>();
let next = 0, page: { injectJavaScript(s: string): void } | null = null, state: 'off' | 'starting' | 'ready' | 'given up' = 'off', crashes = 0, heard = 0, restart: (() => void) | null = null;
const arrivals = new Set<() => void>();

const js = (s: string) => page?.injectJavaScript(s + ';true;');
/** Text of any length, in pieces that fit. */
function pour(s: string, piece: (p: string) => string) { for (let i = 0; i < s.length; i += PIECE) js(piece(s.slice(i, i + PIECE))); }

function lost(why: string) {
  if (state === 'given up') return;
  crashes++;
  state = crashes > 2 ? 'given up' : 'starting';
  const open = [...calls.values()];
  calls.clear();
  open.forEach((c) => c.fail(new Error(why)));
  arrivals.forEach((f) => f());
  arrivals.clear();
  restart?.();
}

/** What the page asks for: photos, and things from the internet. */
async function serve(id: number, what: string, args: { url?: string; at?: LatLng; radius?: number } & Partial<PhotoRef> & { most?: number }) {
  try {
    let r: Packed;
    if (what === 'photo') {
      const w = args.width!, h = args.height!, k = Math.max(1, Math.sqrt((w * h) / args.most!));
      const img = await ImageManipulator.manipulate(args.uri!, k > 1 ? { maxWidth: Math.round(w / k), maxHeight: Math.round(h / k) } : undefined).renderAsync(), s = await img.saveAsync({ format: SaveFormat.JPEG, compress: 0.96, base64: true });
      if (!s.base64) throw new Error('Could not read the picture.');
      r = { json: '{"jpeg":{"$bin":0}}', bins: [s.base64] };
    } else if (what === 'get') r = pack({ body: await get(args.url!) });
    else r = pack(await fetchBuildings(args.at!, args.radius));
    for (const [n, b] of r.bins.entries()) pour(b, (p) => `mapmaker.part(${id},${n},"${p}")`);
    js(`mapmaker.answer(${id},${JSON.stringify(r.json)})`);
  } catch (e) { js(`mapmaker.refuse(${id},${JSON.stringify(String((e as Error)?.message ?? e))})`); }
}

function hear(s: string) {
  heard = Date.now();
  const t = s[0];
  if (t === 'R') { state = 'ready'; arrivals.forEach((f) => f()); arrivals.clear(); return; }
  if (t === 'L') return;
  const a = s.indexOf('|', 2), id = Number(s.slice(2, a < 0 ? undefined : a)), rest = a < 0 ? '' : s.slice(a + 1);
  if (t === 'A') { const b = rest.indexOf('|'); void serve(id, rest.slice(0, b), JSON.parse(rest.slice(b + 1))); return; }
  const c = calls.get(id);
  if (!c) return;
  if (t === 'N') c.note?.(Number(rest));
  else if (t === 'B') { const b = rest.indexOf('|'), n = Number(rest.slice(0, b)); c.out.bins[n] = (c.out.bins[n] ?? '') + rest.slice(b + 1); }
  else if (t === 'J') c.out.json += rest;
  else { calls.delete(id); if (t === 'E') c.done(c.out); else c.fail(new Error(rest)); }
}

/** Waits for the page to be there, for a while, and only once: after that it is used as soon as it turns up. */
let waited = false;
const ready = () => new Promise<boolean>((resolve) => {
  if (state !== 'starting' || waited) return resolve(state === 'ready');
  const f = () => { clearTimeout(t); resolve(state === 'ready'); }, t = setTimeout(() => { arrivals.delete(f); waited = true; resolve(false); }, 8000);
  arrivals.add(f);
});

/** Large pictures take seconds here rather than minutes. */
export const quick = () => Platform.OS === 'web' || state === 'ready';

/** How the last few operations went: shown to the user on asking, since only a real phone can tell. */
export type Timing = { op: Op; ms: number; /** In the browser engine, not here. */ fast: boolean };
const timings: Timing[] = [];
export const lastTimings = () => timings;

export async function run<O extends Op>(op: O, args: Args<O>, note?: (share: number) => void): Promise<Out<O>> {
  const t0 = Date.now(), told = (fast: boolean) => { timings.push({ op, ms: Date.now() - t0, fast }); if (timings.length > 12) timings.shift(); };
  if (Platform.OS !== 'web' && state !== 'off' && (await ready())) {
    try {
      const r = await new Promise<Packed>((done, fail) => {
        const id = ++next, json = pack(args).json;
        heard = Date.now();
        calls.set(id, { op, json, note, done, fail, out: { json: '', bins: [] }, sent: true });
        pour(json, (p) => `mapmaker.piece(${id},${JSON.stringify(p)})`);
        js(`mapmaker.run(${id},"${op}","")`);
      });
      told(true);
      return unpack<Out<O>>(r, true);
    } catch { /* Here, then. Whatever really cannot be done will say so again. */ }
  }
  const work = local[op] as (a: Args<O>, n: (share: number) => void) => Promise<Out<O>>, r = await work(args, note ?? (() => {}));
  told(false);
  return r;
}

/** The page itself. Once, at the top of the app; never seen, but it has to be on screen or some phones put it to sleep. */
export function Engine() {
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    if (state === 'off') state = 'starting';
    restart = () => setTurn((n) => n + 1);
    // A page that has gone quiet in the middle of something is gone. Time asleep in the background does not count.
    const t = setInterval(() => { if (AppState.currentState !== 'active') heard = Date.now(); else if (calls.size && Date.now() - heard > 90000) lost('no answer'); }, 5000);
    const sub = AppState.addEventListener('change', () => { heard = Date.now(); });
    return () => { clearInterval(t); sub.remove(); restart = null; };
  }, []);
  if (Platform.OS === 'web') return null;
  return (
    <View style={{ position: 'absolute', left: 0, bottom: 0, width: 2, height: 2, opacity: 0.02, pointerEvents: 'none' }}>
      <WebView key={turn} ref={(r: unknown) => { page = r as typeof page; }} source={{ html: PAGE, baseUrl: 'https://localhost/' }} originWhitelist={['*']} javaScriptEnabled
        onMessage={(e: { nativeEvent: { data: string } }) => hear(e.nativeEvent.data)} onContentProcessDidTerminate={() => lost('stopped')} onRenderProcessGone={() => { lost('stopped'); }}
        onError={() => lost('did not load')} setSupportMultipleWindows={false} scrollEnabled={false} />
    </View>
  );
}
