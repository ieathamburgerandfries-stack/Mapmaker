import { applyH, H, homographyLsq, invertH } from './homography';
import { Feature, Fingerprint, fingerprint, prints, registerPrints, sureness } from './match';
import type { Raster } from './raster';
import type { Px } from './types';

/**
 * The park maps that NParks publishes, recognised on a photo of the sign.
 *
 * Only fingerprints of them are kept (see match.ts): where a few hundred corners lie and what surrounds them, not a picture.
 * That is enough to say which map a photo shows, where the corners of its sheet are, even those hidden by a reflection or
 * outside the photo, and so to straighten it exactly and to know its printed colours.
 */
export type KnownMap = { id: string; name: string; /** Its colours in parkColours.ts. */ set?: string; /** The sheet, in the fingerprint's pixels. */ w: number; h: number; print: () => Fingerprint };
export type Recognised = { name: string; set?: string; /** The sheet's four corners on the photo, from the top left, clockwise. */ quad: Px[]; /** Width over height. */ aspect: number; sure: number };

const BYTES = 36, ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function unpack(s: string): DataView {
  const at = new Uint8Array(128); for (let i = 0; i < 64; i++) at[ABC.charCodeAt(i)] = i;
  const out = new Uint8Array(Math.floor((s.length * 3) / 4));
  for (let i = 0, o = 0; i < s.length; i += 4) { const v = (at[s.charCodeAt(i)] << 18) | (at[s.charCodeAt(i + 1)] << 12) | (at[s.charCodeAt(i + 2)] << 6) | at[s.charCodeAt(i + 3)]; out[o++] = v >> 16; out[o++] = v >> 8; out[o++] = v; }
  return new DataView(out.buffer);
}
/** For tools/known.ts, which makes known.generated.ts. A multiple of 3 bytes, so without padding. */
export function pack(f: Feature[]): string {
  const d = new DataView(new ArrayBuffer(f.length * BYTES));
  f.forEach((q, i) => { d.setUint16(i * BYTES, Math.round(q.x * 32)); d.setUint16(i * BYTES + 2, Math.round(q.y * 32)); for (let k = 0; k < 8; k++) d.setUint32(i * BYTES + 4 + k * 4, q.desc[k]); });
  let s = ''; for (let i = 0; i < d.byteLength; i += 3) { const v = (d.getUint8(i) << 16) | (d.getUint8(i + 1) << 8) | d.getUint8(i + 2); s += ABC[v >> 18] + ABC[(v >> 12) & 63] + ABC[(v >> 6) & 63] + ABC[v & 63]; }
  return s;
}
/** One line of known.generated.ts. */
export type Row = [id: string, name: string, set: string, w: number, h: number, data: string];
export const mapsOf = (rows: Row[]): KnownMap[] => rows.map(([id, name, set, w, h, data]) => {
  let made: Fingerprint | null = null;
  return { id, name, set: set || undefined, w, h, print: () => {
    if (made) return made;
    const d = unpack(data), features: Feature[] = [];
    for (let i = 0; i < d.byteLength; i += BYTES) features.push({ x: d.getUint16(i) / 32, y: d.getUint16(i + 2) / 32, desc: Uint32Array.from({ length: 8 }, (_, k) => d.getUint32(i + 4 + k * 4)) });
    return (made = { features, k: 1, w, h });
  } };
});

/** Bits that differ between two fingerprints. */
function unlike(a: Uint32Array, b: Uint32Array): number {
  let n = 0;
  for (let i = 0; i < 8; i++) { let v = a[i] ^ b[i]; v -= (v >>> 1) & 0x55555555; v = (v & 0x33333333) + ((v >>> 2) & 0x33333333); n += (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24; }
  return n;
}
/**
 * Knowing the map and about where it lies, many more pairs can be told: each of its points is looked for only where it
 * should be, on copies of the photo that show the sheet at its fingerprint's own size. `h`: photo pixels to the sheet's.
 */
function closer(m: KnownMap, r: Raster, h: H): H {
  const back = invertH(h), q = [[0, 0], [m.w, 0], [m.w, m.h], [0, m.h]].map(([x, y]) => applyH(back, { x, y })), long = Math.max(...q.map((p, i) => Math.hypot(p.x - q[(i + 1) % 4].x, p.y - q[(i + 1) % 4].y)));
  const edge = (Math.max(m.w, m.h) * Math.max(r.w, r.h)) / long, seen: { x: number; y: number; desc: Uint32Array }[] = [];
  for (const f of [0.86, 1, 1.16]) { const P = fingerprint(r, 1600, Math.min(2400, edge * f)); for (const p of P.features) seen.push({ x: p.x / P.k, y: p.y / P.k, desc: p.desc }); }
  let now = h;
  for (const reach of [9, 5, 3, 2.2, 2]) {
    const cells = new Map<number, { x: number; y: number; at: (typeof seen)[number] }[]>(), key = (x: number, y: number) => Math.floor(y / 10) * 1000 + Math.floor(x / 10);
    for (const s of seen) { const p = applyH(now, s); if (p.x < -9 || p.y < -9 || p.x > m.w + 9 || p.y > m.h + 9) continue; const k = key(p.x, p.y), c = cells.get(k); if (c) c.push({ ...p, at: s }); else cells.set(k, [{ ...p, at: s }]); }
    const from: Px[] = [], to: Px[] = [];
    for (const f of m.print().features) {
      let best: (typeof seen)[number] | null = null, least = 72;
      for (let dy = -10; dy <= 10; dy += 10) for (let dx = -10; dx <= 10; dx += 10) for (const c of cells.get(key(f.x + dx, f.y + dy)) ?? []) { if (Math.hypot(c.x - f.x, c.y - f.y) > reach) continue; const d = unlike(c.at.desc, f.desc); if (d < least) { least = d; best = c.at; } }
      if (best) { from.push(best); to.push(f); }
    }
    if (from.length < 20) break;
    // In units of about 1, for a well-behaved solve.
    const S = Math.max(r.w, r.h), T = Math.max(m.w, m.h), n = homographyLsq(from.map((p) => ({ x: p.x / S, y: p.y / S })), to.map((p) => ({ x: p.x / T, y: p.y / T })));
    if (!n) break;
    const next = [(n[0] * T) / S, (n[1] * T) / S, n[2] * T, (n[3] * T) / S, (n[4] * T) / S, n[5] * T, n[6] / S, n[7] / S, 1] as H;
    if (!next.every(Number.isFinite)) break;
    now = next;
  }
  return now;
}

/** Which published map is this a photo of? Null unless one stands out. `r`: the photo, made smaller; `k`: its pixels to the photo's. */
export async function recognise(r: Raster, k: number, maps: KnownMap[], pause: () => Promise<void> = async () => {}): Promise<Recognised | null> {
  // At the size the whole sheet would have; then for a photo with much around the sign; then for one of only a part of it.
  for (const edge of [720, 1100, 460]) {
    const P = prints(r, [edge])[0];
    let best: { m: KnownMap; h: H; sure: number; n: number } | null = null, next = 0;
    for (const [i, m] of maps.entries()) {
      if (i % 8 === 7) await pause();
      const g = registerPrints(m.print(), P); if (!g) continue;
      const sure = sureness(g);
      if (!best || sure > best.sure) { next = best?.sure ?? 0; best = { m, h: g.h, sure, n: g.inliers }; } else next = Math.max(next, sure);
    }
    if (!best || best.sure < (edge < 700 ? 1.3 : 1.2) || best.n < 24 || best.sure < 1.35 * next) continue;
    const { m } = best, back = invertH(closer(m, r, best.h)), quad = [[0, 0], [m.w, 0], [m.w, m.h], [0, m.h]].map(([x, y]) => { const p = applyH(back, { x, y }); return { x: p.x * k, y: p.y * k }; });
    // A sheet seen from the front has four corners that all turn the same way.
    if (!quad.every((p, i) => { const a = quad[(i + 1) % 4], b = quad[(i + 2) % 4]; return (a.x - p.x) * (b.y - a.y) - (a.y - p.y) * (b.x - a.x) > 0; })) continue;
    return { name: m.name, set: m.set, quad, aspect: m.w / m.h, sure: best.sure };
  }
  return null;
}
