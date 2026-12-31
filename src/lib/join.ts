import { blur, greyAt, Layer, lay, read, realign, settle, Shift, weighAngles } from './clean';
import { applyH, H, invertH, warp } from './homography';
import { alike, Fingerprint, fingerprint, prints, registerAny, registerPart, Shade, shadeOf, sureness } from './match';
import type { Reader } from './prepare';
import type { Raster } from './raster';
import { byShape, held, settleOn } from './shape';
import type { Px } from './types';

/**
 * Several photos of one board made into one picture, from the originals and as sharp as they are.
 *
 * What goes where is decided on small copies; the picture itself is then put together a strip at a time, reading only the
 * part of each photo that strip needs. Two uses: the same view from other angles, against reflections, and close-ups or
 * neighbouring views, for detail and reach. Photos may cover any shape: what none of them shows is reported (`cover`).
 */
export type Photo = { id: string; w: number; h: number; read: Reader };
export type Joined = {
  raster: Raster;
  /** Which of the others were recognised and used. */ used: boolean[];
  /** The outlines of the photos on the picture, if together they leave parts of it bare. */ cover?: Px[][];
};
type Pause = () => Promise<void>;
const nothing: Pause = async () => {};
/** From here on a match is believed. Between 152 pairs of different signs not one came near; the weakest right ones are at 0.65. */
const SURE = 0.6;
const DECIDE = 1500; // edge of the small copy

const mul = (a: H, b: H): H => [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]));
const zoom = (k: number, x = 0, y = 0): H => [k, 0, x, 0, k, y, 0, 0, 1];
const outline = (w: number, h: number): Px[] => [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
const area = (q: Px[]) => Math.abs(q.reduce((t, p, i) => { const n = q[(i + 1) % q.length]; return t + p.x * n.y - n.x * p.y; }, 0)) / 2;

/** Fingerprints, kept between calls: a photo is compared more than once. */
const known = new Map<string, Promise<{ coarse: Fingerprint[]; all: Fingerprint[] }>>();
async function look(p: Photo): Promise<{ coarse: Fingerprint[]; all: Fingerprint[] }> {
  let f = known.get(p.id);
  if (!f) {
    f = (async () => {
      const { raster, k } = await p.read({ x0: 0, y0: 0, x1: p.w, y1: p.h }, 5e6), all = prints(raster).map((q) => ({ ...q, k: q.k / k }));
      return { all, coarse: all.slice(0, 2) };
    })();
    known.set(p.id, f);
    f.catch(() => known.delete(p.id));
    while (known.size > 40) known.delete(known.keys().next().value!);
  }
  return f;
}
export const forgetPrints = () => { known.clear(); parts.clear(); places.clear(); };
/** Where a photo lies on a board, once found: photos are first sorted, then joined, and a search can take many seconds. */
const places = new Map<string, H | null>();
/** What the search for a small part needs of the board, and of the photo that shows it. */
const parts = new Map<string, Promise<{ prints: Fingerprint[]; shade: Shade }>>();
function closely(p: Photo, board: boolean): Promise<{ prints: Fingerprint[]; shade: Shade }> {
  const key = `${board ? 'b' : 'p'} ${p.id}`;
  let f = parts.get(key);
  if (!f) {
    f = (async () => {
      const { raster, k } = await p.read({ x0: 0, y0: 0, x1: p.w, y1: p.h }, board ? 12e6 : 1.2e6), sizes = board ? [3600] : [260, 420, 680];
      return { prints: sizes.map((e) => fingerprint(raster, board ? 9000 : 700, e)).map((q) => ({ ...q, k: q.k / k })), shade: ((s) => ({ ...s, k: s.k / k }))(shadeOf(raster, board ? 2880 : 1100)) };
    })();
    parts.set(key, f);
    f.catch(() => parts.delete(key));
    while (parts.size > 8) parts.delete(parts.keys().next().value!);
  }
  return f;
}

/** Where each photo lies on the first one, in pixels of that one. Those that only touch another find their place through it. */
export async function place(base: Photo, others: Photo[], pause: Pause = nothing, note: (share: number) => void = () => {}): Promise<(H | null)[]> {
  const at: (H | null)[] = others.map(() => null), B = await look(base), tried = new Set<string>();
  await pause();
  const compare = async (i: number, j: number): Promise<H | null> => {
    if (j >= 0) return search(i, j);
    const key = `${base.id} ${base.w} ${others[i].id}`;
    if (!places.has(key)) { places.set(key, await search(i, j)); if (places.size > 60) places.delete(places.keys().next().value!); }
    return places.get(key)!;
  };
  const search = async (i: number, j: number): Promise<H | null> => {
    const key = i + '-' + j;
    if (tried.has(key)) return null;
    tried.add(key);
    const F = await look(others[i]), T = j < 0 ? B : await look(others[j]);
    let r = registerAny(T.all, F.coarse);
    // The other way round: this one may be the wider view.
    if (!r || sureness(r) < 0.9) { const back = registerAny(F.all, T.coarse); if (back && (!r || sureness(back) > sureness(r))) r = { ...back, h: invertH(back.h) }; }
    await pause();
    let sure = !!r && sureness(r) >= SURE;
    // A few pairs, or none: perhaps it shows only a small part of the board. That is looked for piece by piece, and checked on the pictures.
    if (j < 0 && (!r || sureness(r) < 1)) {
      const A = await closely(base, true), P = await closely(others[i], false);
      await pause();
      const part = registerPart(A.prints[0], A.shade, P.prints, P.shade);
      await pause();
      let h = part?.h ?? null, like = h ? alike(A.shade, P.shade, h) : 0;
      if (like < 0.8 && held(P.shade) > 0.12) { const s = byShape(A.shade, P.shade); if (s && s.like > like) ({ h, like } = s); }
      await pause();
      if (h && (!r || alike(A.shade, P.shade, r.h) < like)) { r = { h: settleOn(A.shade, P.shade, h), inliers: 0, pairs: 0, spread: 0, across: 0 }; sure = true; }
    }
    if (!r || !sure) return null;
    const h = j < 0 ? r.h : mul(at[j]!, r.h), n = h[8] || 1, m = h.map((v) => v / n), q = outline(others[i].w, others[i].h).map((p) => applyH(m, p));
    // A photo that would be hundreds of times larger or smaller, or turned inside out, was not matched.
    // People hold a phone upright, and photos know which way up they are: two of one sign are never upside down to each other.
    const turn = Math.abs(Math.atan2(q[1].y - q[0].y + q[2].y - q[3].y, q[1].x - q[0].x + q[2].x - q[3].x));
    if (turn > 1) return null;
    const f = area(q) / (base.w * base.h);
    return f > 0.0002 && f < 60 && q.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)) ? m : null;
  };
  let steps = 0;
  for (let i = 0; i < others.length; i++) { at[i] = await compare(i, -1); note(++steps / (others.length + 1)); }
  for (let more = true; more; ) {
    more = false;
    for (let i = 0; i < others.length; i++) for (let j = 0; j < others.length && !at[i]; j++) if (j !== i && at[j]) { at[i] = await compare(i, j); if (at[i]) more = true; }
  }
  note(1);
  return at;
}

/** What each photo is good for: the same view again, against reflections; or closer by or beside it, for detail and reach. Null: it was not recognised. */
export async function tellApart(base: Photo, others: Photo[], pause: Pause = nothing): Promise<('angle' | 'closeup' | null)[]> {
  return (await place(base, others, pause)).map((h, i) => {
    if (!h) return null;
    const { w, h: t } = others[i], size = Math.sqrt(area(outline(w, t).map((p) => applyH(h, p))) / (base.w * base.h)), back = invertH(h); let seen = 0;
    for (let y = 1; y < 20; y += 2) for (let x = 1; x < 20; x += 2) { const q = applyH(back, { x: (x / 20) * base.w, y: (y / 20) * base.h }); if (q.x > 0 && q.y > 0 && q.x < w && q.y < t) seen++; }
    return seen > 60 && size < 1.8 ? 'angle' : 'closeup';
  });
}

/** Photos taken of one board, in no order: the one to join the others onto, the widest view there is, and what each is good for. */
export async function together(photos: Photo[], pause: Pause = nothing): Promise<{ lead: number; kinds: ('angle' | 'closeup' | null)[] }> {
  const at = await place(photos[0], photos.slice(1), pause), size = [photos[0].w * photos[0].h, ...at.map((h, i) => (h ? area(outline(photos[i + 1].w, photos[i + 1].h).map((p) => applyH(h, p))) : 0))], widest = size.indexOf(Math.max(...size)), lead = size[widest] > 2.2 * size[0] ? widest : 0; // about the same view: the first, which is to be the straight one
  const rest = photos.filter((_, i) => i !== lead), kinds = await tellApart(photos[lead], rest, pause);
  return { lead, kinds: photos.map((_, i) => (i === lead ? null : kinds[i - (i > lead ? 1 : 0)])) };
}

export type JoinOptions = {
  mode: 'angles' | 'closeups';
  /** The picture's own frame: from pixels of the first photo to it, and its size. For close-ups: the straightened board. */ frame?: { h: H; w: number; h2: number };
  /** Most pixels, and longest side, of the result. */ most: number; longest: number;
  /** Rows put together at a time. */ rows?: number;
  pause?: Pause; note?: (share: number) => void;
};

/** Null: none of the others could be matched. */
export async function join(base: Photo, others: Photo[], o: JoinOptions): Promise<Joined | null> {
  const pause = o.pause ?? nothing, note = o.note ?? (() => {}), at = await place(base, others, pause, (v) => note(0.3 * v)), used = at.map((h) => !!h);
  if (!used.some(Boolean)) return null;
  const frame = o.frame ?? { h: zoom(1), w: base.w, h2: base.h };
  // Every photo's own pixels -> the frame.
  const all = [{ p: base, h: frame.h }, ...others.flatMap((p, i) => (at[i] ? [{ p, h: mul(frame.h, at[i]!) }] : []))].map(({ p, h }) => ({ p, h: h.map((v) => v / h[8]) as H, quad: outline(p.w, p.h).map((c) => applyH(h, c)) }));
  let x0 = 0, y0 = 0, x1 = frame.w, y1 = frame.h2;
  // A photo that lies mostly on the frame only adds detail. One that lies mostly beside it makes the picture larger.
  if (o.mode === 'closeups') for (const { quad } of all.slice(1)) {
    const bx = [Math.min(...quad.map((q) => q.x)), Math.min(...quad.map((q) => q.y)), Math.max(...quad.map((q) => q.x)), Math.max(...quad.map((q) => q.y))];
    const inside = (Math.max(0, Math.min(frame.w, bx[2]) - Math.max(0, bx[0])) * Math.max(0, Math.min(frame.h2, bx[3]) - Math.max(0, bx[1]))) / ((bx[2] - bx[0]) * (bx[3] - bx[1]));
    if (inside > 0.8) continue;
    x0 = Math.max(-1.5 * frame.w, Math.min(x0, bx[0])); y0 = Math.max(-1.5 * frame.h2, Math.min(y0, bx[1])); x1 = Math.min(2.5 * frame.w, Math.max(x1, bx[2])); y1 = Math.min(2.5 * frame.h2, Math.max(y1, bx[3]));
  }
  const fw = x1 - x0, fh = y1 - y0;
  // Photo pixels to one unit of the frame, in the middle of the photo.
  const fine = all.map(({ p, quad }) => Math.sqrt((p.w * p.h) / Math.max(1, area(quad)))), best = o.mode === 'angles' ? fine[0] : Math.max(...fine);
  const g = Math.min(best, o.longest / Math.max(fw, fh), Math.sqrt((1.03 * o.most) / (fw * fh))) /* a "24 megapixel" photo has 24.5 */, W = Math.round(fw * g), H_ = Math.round(fh * g);

  // The small copies, all in the frame of the result.
  const d = Math.min(1, DECIDE / Math.max(W, H_)), sw = Math.max(1, Math.round(W * d)), sh = Math.max(1, Math.round(H_ * d)), small: { r: Raster; k: number }[] = [], toSmall = mul(zoom(g * d), zoom(1, -x0, -y0));
  for (const { p, quad } of all) {
    const want = Math.min(4e6, Math.max(2e5, area(quad) * (g * d) ** 2 * 1.4)), piece = await p.read({ x0: 0, y0: 0, x1: p.w, y1: p.h }, want);
    small.push({ r: piece.raster, k: piece.k });
    await pause();
  }
  note(0.4);
  // small result pixel -> small photo pixel
  const back = all.map(({ h }, i) => mul(zoom(1 / small[i].k), invertH(mul(toSmall, h))));
  const front = warp(small[0].r, back[0], sw, sh, false);
  await pause();

  let k = 1, gw = sw, gh = sh, layers: (Layer & { i: number })[];
  if (o.mode === 'angles') {
    const a = opaque(front), w = weighAngles(a, small.slice(1).map((s, i) => ({ raster: s.r, reg: { h: invertH(back[i + 1]) } })));
    k = w.k; gw = w.sw; gh = w.sh;
    const left = new Float32Array(gw * gh).fill(1);
    for (const l of w.layers) for (let p = 0; p < left.length; p++) left[p] -= l.share[p];
    layers = [{ i: 0, to: through(back[0]), gain: [1, 1, 1], share: left }, ...w.layers.map((l, i) => ({ ...l, i: i + 1 }))];
  } else layers = await stack(front, small.map((s) => s.r), back, fine, sw, sh, pause);
  note(0.5);

  // And the picture itself. Where only the first photo is used it is copied as it is: most of the board, when it is about a reflection.
  const same = o.mode === 'angles' && W === base.w && H_ === base.h && !o.frame, B = 16, mixed = same ? new Uint8Array(Math.ceil(W / B) * Math.ceil(H_ / B)) : null, across = Math.ceil(W / B);
  if (mixed) for (let Y = 0; Y < gh; Y++) for (let X = 0; X < gw; X++) {
    if (!layers.some((l) => l.i && l.share[Y * gw + X] > 0)) continue;
    const s = k / d, bx1 = Math.min(across - 1, Math.floor(((X + 1.6) * s) / B)), by1 = Math.min(Math.ceil(H_ / B) - 1, Math.floor(((Y + 1.6) * s) / B));
    for (let y = Math.max(0, Math.floor(((Y - 0.6) * s) / B)); y <= by1; y++) for (let x = Math.max(0, Math.floor(((X - 0.6) * s) / B)); x <= bx1; x++) mixed[y * across + x] = 1;
  }
  const out = new Uint8ClampedArray(W * H_ * 4), N = Math.max(16, (o.rows ?? 384) - ((o.rows ?? 384) % B));
  for (let y = 0; y < H_; y += N) {
    const n = Math.min(N, H_ - y), took = new Float32Array(W * n), add = new Float32Array(W * n * 3);
    for (const { i, to, gain, share, light } of layers as (Layer & { i: number; light?: Float32Array })[]) {
      const { p } = all[i], sk = small[i].k, sees: Shift = (X, Y) => { const q = to((X + 0.5) * d - 0.5, (Y + 0.5) * d - 0.5); return { x: (q.x + 0.5) * sk, y: (q.y + 0.5) * sk }; };
      // Which part of the photo is it about?
      const c0 = Math.max(0, Math.floor((y * d) / k) - 1), c1 = Math.min(gh - 1, Math.ceil(((y + n) * d) / k) + 1); let a0 = gw, a1 = -1;
      for (let Y = c0; Y <= c1; Y++) for (let X = 0; X < gw; X++) if (share[Y * gw + X] > 0) { if (X < a0) a0 = X; if (X > a1) a1 = X; }
      if (a1 < 0) continue;
      const X0 = Math.max(0, Math.floor(((a0 - 1) * k) / d)), X1 = Math.min(W, Math.ceil(((a1 + 2) * k) / d)), pts: Px[] = [];
      for (let t = 0; t <= 8; t++) pts.push(sees(X0 + ((X1 - X0) * t) / 8, y), sees(X0 + ((X1 - X0) * t) / 8, y + n));
      const box = { x0: Math.max(0, Math.floor(Math.min(...pts.map((q) => q.x)) - 12)), y0: Math.max(0, Math.floor(Math.min(...pts.map((q) => q.y)) - 12)), x1: Math.min(p.w, Math.ceil(Math.max(...pts.map((q) => q.x)) + 12)), y1: Math.min(p.h, Math.ceil(Math.max(...pts.map((q) => q.y)) + 12)) };
      if (box.x1 - box.x0 < 2 || box.y1 - box.y0 < 2) continue;
      if (mixed && !i) { box.x0 = 0; box.y0 = y; box.x1 = W; box.y1 = y + n; }
      // No finer than the result can show.
      const piece = await p.read(box, Math.max(4e4, ((box.x1 - box.x0) * (box.y1 - box.y0)) / Math.max(1, (fine[i] / g) ** 2 / 1.3))), s = piece.raster.data, bw = piece.raster.w, mx = bw - 1.001, my = piece.raster.h - 1.001;
      const copy = !!mixed && !i && bw === W && piece.raster.h === n;
      if (copy) out.set(s.subarray(0, W * n * 4), y * W * 4);
      for (let Y0 = 0; Y0 < n; Y0 += B) for (let Xb = X0 - (X0 % B); Xb < X1; Xb += B) {
        if (mixed && !mixed[((y + Y0) / B) * across + Xb / B] && (copy || i)) continue;
        const q = [sees(Xb, y + Y0), sees(Xb + B, y + Y0), sees(Xb, y + Y0 + B), sees(Xb + B, y + Y0 + B)].map((v) => ({ x: (v.x - piece.x) / piece.k - 0.5, y: (v.y - piece.y) / piece.k - 0.5 })), [a, b, c, e] = q;
        for (let Y = Y0; Y < Math.min(n, Y0 + B); Y++) {
          const t = (Y - Y0) / B, lx = a.x + (c.x - a.x) * t, ly = a.y + (c.y - a.y) * t, stepX = (b.x + (e.x - b.x) * t - lx) / B, stepY = (b.y + (e.y - b.y) * t - ly) / B, fy = Math.min(gh - 1.001, Math.max(0, ((y + Y + 0.5) * d) / k - 0.5)), cy = fy | 0, v = fy - cy;
          for (let X = Xb, x = lx, yy = ly, P = Y * W + Xb; X < Xb + B && X < W; X++, x += stepX, yy += stepY, P++) {
            if (!(x >= -0.5 && yy >= -0.5 && x <= mx + 0.5 && yy <= my + 0.5)) continue;
            const fx = Math.min(gw - 1.001, Math.max(0, ((X + 0.5) * d) / k - 0.5)), cx = fx | 0, u = fx - cx, C = cy * gw + cx, wa = (1 - u) * (1 - v), wb = u * (1 - v), wc = (1 - u) * v, wd = u * v;
            const m = share[C] * wa + share[C + 1] * wb + share[C + gw] * wc + share[C + gw + 1] * wd;
            if (m < 1e-4) continue;
            const L = light ? (light[C] * wa + light[C + 1] * wb + light[C + gw] * wc + light[C + gw + 1] * wd) * m : m;
            const qx = x < 0 ? 0 : x > mx ? mx : x, qy = yy < 0 ? 0 : yy > my ? my : yy, ix = qx | 0, iy = qy | 0, U = qx - ix, V = qy - iy, I = (iy * bw + ix) * 4, J = I + bw * 4, A_ = (1 - U) * (1 - V) * L, B_ = U * (1 - V) * L, C_ = (1 - U) * V * L, D_ = U * V * L, O = P * 3;
            took[P] += m;
            add[O] += (s[I] * A_ + s[I + 4] * B_ + s[J] * C_ + s[J + 4] * D_) * gain[0];
            add[O + 1] += (s[I + 1] * A_ + s[I + 5] * B_ + s[J + 1] * C_ + s[J + 5] * D_) * gain[1];
            add[O + 2] += (s[I + 2] * A_ + s[I + 6] * B_ + s[J + 2] * C_ + s[J + 6] * D_) * gain[2];
          }
        }
      }
    }
    for (let P = 0, i = y * W * 4, O = 0; P < took.length; P++, i += 4, O += 3) if (took[P] > 1e-4) { const f = 1 / took[P]; out[i] = add[O] * f; out[i + 1] = add[O + 1] * f; out[i + 2] = add[O + 2] * f; out[i + 3] = 255; }
    note(0.5 + (0.5 * (y + n)) / H_);
    await pause();
  }
  // Bare parts take the board's colour, so that a compressed copy has no hard edge there.
  let bare = 0;
  for (let i = 3; i < out.length; i += 4) if (!out[i]) bare++;
  if (bare) {
    const mid = [0, 1, 2].map((c) => { const v: number[] = []; for (let i = 0; i < out.length; i += 4 * 997) if (out[i + 3]) v.push(out[i + c]); v.sort((a, b) => a - b); return v[v.length >> 1] ?? 255; });
    for (let i = 0; i < out.length; i += 4) if (!out[i + 3]) { out[i] = mid[0]; out[i + 1] = mid[1]; out[i + 2] = mid[2]; out[i + 3] = 255; }
  }
  const onto = mul(zoom(g), zoom(1, -x0, -y0));
  return { raster: { w: W, h: H_, data: out }, used, cover: bare > 0.0005 * W * H_ ? all.map(({ quad }) => quad.map((q) => applyH(onto, q))) : undefined };
}

const through = (m: H): Shift => (x, y) => { const X = x + 0.5, Y = y + 0.5, q = m[6] * X + m[7] * Y + m[8]; return { x: (m[0] * X + m[1] * Y + m[2]) / q - 0.5, y: (m[3] * X + m[4] * Y + m[5]) / q - 0.5 }; };
const opaque = (r: Raster): Raster => { const d = r.data; for (let i = 3; i < d.length; i += 4) d[i] = 255; return r; };

/**
 * Close-ups laid over the wider view, coarse ones first, so that every spot comes from the photo that shows it finest, with
 * a soft edge. Except where a close-up has a reflection that the others do not.
 */
async function stack(front: Raster, small: Raster[], back: H[], fine: number[], w: number, h: number, pause: Pause): Promise<(Layer & { i: number; light: Float32Array })[]> {
  const n = w * h, edge = Math.max(w, h), R = Math.max(3, Math.round(edge / 60)), soft = Math.max(6, edge / 45);
  // What there is so far: its brightness, and where.
  const so = greyAt(front, 1).v, has = new Float32Array(n);
  for (let p = 0; p < n; p++) has[p] = front.data[p * 4 + 3] ? 1 : 0;
  const layers: (Layer & { i: number; light: Float32Array })[] = [{ i: 0, to: through(back[0]), gain: [1, 1, 1], share: has.slice(), light: new Float32Array(n).fill(1) }];
  const finest = new Float32Array(n); for (let p = 0; p < n; p++) finest[p] = has[p] ? fine[0] : 0;
  const colours = front.data.slice() as Uint8ClampedArray;
  // Those that touch what is there already first; of them, the coarser first.
  const rest = small.map((_, i) => i).slice(1);
  while (rest.length) {
    const share = (i: number) => { let t = 0, a = 0; const f = through(back[i]); for (let y = 5; y < h; y += 12) for (let x = 5; x < w; x += 12) { const q = f(x, y); if (q.x > 0 && q.y > 0 && q.x < small[i].w && q.y < small[i].h) { a++; t += has[y * w + x]; } } return a ? t / a : 0; };
    const ready = rest.filter((i) => share(i) > 0.02), i = (ready.length ? ready : rest).sort((a, b) => fine[a] - fine[b])[0];
    rest.splice(rest.indexOf(i), 1);
    const g = greyAt(small[i], 1); back[i] = realign({ v: so, w, h }, g, back[i]);
    const straight = through(back[i]), first = lay(g, w, h, straight), both = first.has.map((v, p) => v * has[p]);
    const move = settle(so, first.v, both, w, h), to: Shift = (x, y) => { const m = move(x, y); return straight(x + m.x, y + m.y); };
    const now = lay(g, w, h, to), over = now.has.map((v, p) => v * has[p]);
    // One exposure for the whole photo, each colour by itself; then a slow correction for uneven light.
    const q: number[][] = [[], [], []];
    for (let y = 2; y < h; y += 5) for (let x = 2; x < w; x += 5) {
      const p = y * w + x; if (!over[p]) continue;
      const s = to(x, y), I = (Math.round(s.y) * small[i].w + Math.round(s.x)) * 4;
      for (let c = 0; c < 3; c++) if (small[i].data[I + c] > 20) q[c].push(colours[p * 4 + c] / small[i].data[I + c]);
    }
    const gain = q.map((v) => { v.sort((a, b) => a - b); return v.length > 30 ? Math.min(3, Math.max(0.33, v[v.length >> 1])) : 1; }), bright = 0.299 * gain[0] + 0.587 * gain[1] + 0.114 * gain[2];
    const wide = blur(over, w, h, R), a = blur(so.map((v, p) => v * over[p]), w, h, R), b = blur(now.v.map((v, p) => v * over[p]), w, h, R), wt = new Float32Array(n), ratio = new Float32Array(n);
    // Clearly brighter than what is there, over a whole neighbourhood: a reflection in the close-up. Clearly darker: one in what is there.
    const glare = new Float32Array(n);
    for (let p = 0; p < n; p++) if (wide[p] > 0.3) { const A = a[p] / wide[p], B = (b[p] / wide[p]) * bright; glare[p] = Math.max(0, Math.min(1, (B - A - 14) / 22)); if (B > 5) { wt[p] = Math.exp(-(((B - A) / 18) ** 2)) * wide[p]; ratio[p] = Math.min(1.35, Math.max(0.74, A / B)) * wt[p]; } }
    const far = Math.round(edge / 9), wf = blur(wt, w, h, far), rf = blur(ratio, w, h, far), light = new Float32Array(n);
    for (let p = 0; p < n; p++) light[p] = (rf[p] + 0.02) / (wf[p] + 0.02);
    // How far inside the photo, for the soft edge.
    const W = small[i].w, H_ = small[i].h, per = Math.hypot(to(w / 2 + 1, h / 2).x - to(w / 2, h / 2).x, to(w / 2 + 1, h / 2).y - to(w / 2, h / 2).y) || 1, share_ = new Float32Array(n);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const p = y * w + x; if (!now.has[p]) continue;
      const s = to(x, y), t = Math.max(0, Math.min(1, Math.min(s.x, s.y, W - 1 - s.x, H_ - 1 - s.y) / per / soft)), smooth = t * t * (3 - 2 * t);
      // Over something as fine as itself it adds nothing but a second line a hair beside the first.
      const m = has[p] ? (read(move.trust, x, y) > 0.7 ? 1 : 0) * smooth * (1 - glare[p]) * (fine[i] > finest[p] * 1.12 || a[p] / Math.max(1e-6, wide[p]) - (b[p] / Math.max(1e-6, wide[p])) * bright > 30 ? 1 : 0) : 1;
      share_[p] = has[p] ? Math.max(m, 0) : 1;
      if (m > 0.5) finest[p] = fine[i];
    }
    // Being finer or not switches from one spot to the next: soften that too.
    const soften = blur(share_, w, h, 3);
    for (let p = 0; p < n; p++) {
      const m = has[p] && now.has[p] ? Math.min(soften[p], 1) : share_[p];
      share_[p] = m;
      if (!m) continue;
      for (const l of layers) l.share[p] *= 1 - m;
      const L = light[p], I = p * 4, s = to(p % w, (p / w) | 0), J = (Math.min(H_ - 1, Math.max(0, Math.round(s.y))) * W + Math.min(W - 1, Math.max(0, Math.round(s.x)))) * 4;
      so[p] = has[p] ? so[p] * (1 - m) + now.v[p] * bright * L * m : now.v[p] * bright * L;
      for (let c = 0; c < 3; c++) colours[I + c] = has[p] ? colours[I + c] * (1 - m) + small[i].data[J + c] * gain[c] * L * m : small[i].data[J + c] * gain[c] * L;
      has[p] = 1;
    }
    // A trace of every photo to its very rim, for pixels between the small copy's.
    layers.push({ i, to, gain, share: share_, light });
    await pause();
  }
  for (const l of layers) { const t = lay({ w: small[l.i].w, h: small[l.i].h, v: new Float32Array(small[l.i].w * small[l.i].h) }, w, h, l.to).has, near = blur(t, w, h, 1); for (let p = 0; p < n; p++) if (near[p] > 0) l.share[p] = Math.max(l.share[p], 0.0004); }
  return layers;
}
