import { fromLocal, toLocal } from './geo';
import { fitGeoRef, GeoRef, withTies } from './georef';
import { applyH, H, homography, homographyLsq, invertH } from './homography';
import { placeByRoads, RoadField, roadField, RoadFit, roughFromPin, SURE_TIES } from './junctions';
import type { Raster } from './raster';
import type { ControlPoint, LatLng, Px } from './types';

/**
 * Straightening a photo by the real roads, with no frame to go by. Matched junctions say where points of the picture
 * really are, and four or more of those fix how the board was tilted. The catch is that a strongly tilted picture finds
 * no matches in the first place, so if the plain attempt fails, the ways the phone may have been held are tried in turn.
 */
export type Squared = {
  fit: RoadFit;
  /** Picture as it was -> picture squared up. Null if it was square enough. */
  h: H | null;
  w: number; h2: number;
};

/** Junctions needed before a tilt is believed: in trials, tilts with 19 or fewer could be far off. */
const SURE_TILTED = 22;
/** The usual phone camera, as a 35 mm-equivalent focal length. */
const LENS = 26;
const mul = (a: H, b: H): H => [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]));

/** Undoes a camera turned `yaw` sideways and `pitch` up: picture -> as if photographed square-on, fitted into the same frame. */
export function untilt(w: number, h: number, yaw: number, pitch: number, lens = LENS): H | null {
  const f = (lens / 36) * Math.max(w, h), cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const from = [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
  // Each corner's line of sight, met by the plane of the board.
  const to = from.map((p) => {
    const x = p.x - w / 2, y = p.y - h / 2, y1 = y * cp - f * sp, z1 = y * sp + f * cp, x2 = x * cy - z1 * sy, z2 = x * sy + z1 * cy;
    return z2 > 0.2 * f ? { x: (x2 * f) / z2, y: (y1 * f) / z2 } : null;
  });
  if (to.some((p) => !p)) return null;
  return frame(from, to as Px[], Math.max(w, h));
}

/** A homography through these four corners, shifted and sized so that everything fits in a square of `edge`. */
function frame(from: Px[], to: Px[], edge: number): H | null {
  const x0 = Math.min(...to.map((p) => p.x)), y0 = Math.min(...to.map((p) => p.y)), k = edge / Math.max(Math.max(...to.map((p) => p.x)) - x0, Math.max(...to.map((p) => p.y)) - y0);
  return homography(from, to.map((p) => ({ x: (p.x - x0) * k, y: (p.y - y0) * k })));
}
const sizeAfter = (h: H, w: number, h0: number) => {
  const c = [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h0 }, { x: 0, y: h0 }].map((p) => applyH(h, p));
  return { w: Math.max(8, Math.ceil(Math.max(...c.map((p) => p.x)))), h: Math.max(8, Math.ceil(Math.max(...c.map((p) => p.y)))) };
};

/** The road field seen through a homography. Outside the picture nothing is known, which counts neither way. */
function warpField(f: RoadField, h: H, shrink = 1): RoadField {
  const s = sizeAfter(h, f.w, f.h), w = Math.ceil(s.w / shrink), hh = Math.ceil(s.h / shrink), back = invertH(h), d = new Float32Array(w * hh);
  let far = 0;
  for (let i = 0; i < f.d.length; i += 11) far += f.d[i];
  far /= Math.ceil(f.d.length / 11);
  for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
    const p = applyH(back, { x: x * shrink, y: y * shrink }), X = Math.round(p.x), Y = Math.round(p.y);
    d[y * w + x] = X < 0 || Y < 0 || X >= f.w || Y >= f.h ? far : f.d[Y * f.w + X] / shrink;
  }
  return { w, h: hh, d, share: f.share };
}

/** The tilt the junctions speak for: picture -> square picture, or null if a plain turn and scale explains them as well. */
export function tiltFromTies(ties: ControlPoint[], w: number, h: number): H | null {
  if (ties.length < 8) return null;
  const o = ties[0].geo, ground = ties.map((t) => { const l = toLocal(o, t.geo); return { x: l.e, y: l.s }; }), px = ties.map((t) => t.px);
  let use = ties.map((_t, i) => i), H1: H | null = null;
  for (let round = 0; round < 4; round++) {
    const next1: H | null = homographyLsq(use.map((i) => px[i]), use.map((i) => ground[i]));
    if (!next1) return null;
    H1 = next1;
    const off = ties.map((_t, i) => { const q = applyH(next1, px[i]); return Math.hypot(q.x - ground[i].x, q.y - ground[i].y); });
    const mid = [...off].sort((a, b) => a - b)[off.length >> 1], next = off.flatMap((v, i) => (v <= 2.5 * mid + 1e-6 ? [i] : []));
    if (next.length < 8) return null;
    use = next;
  }
  const err = (ref: (i: number) => Px) => use.reduce((t, i) => { const q = ref(i); return t + (q.x - ground[i].x) ** 2 + (q.y - ground[i].y) ** 2; }, 0);
  const plain = fitGeoRef(use.map((i) => ({ ...ties[i], id: `p${i}` })));
  if (!plain) return null;
  const e1 = err((i) => applyH(H1 as H, px[i]));
  const e0 = use.reduce((t, i) => { const g = toLocal(o, ties[i].geo), q = straightBack(plain, px[i], o); return t + (q.x - g.e) ** 2 + (q.y - g.s) ** 2; }, 0);
  // Four more numbers always fit better. They must do so by far more than luck.
  if (e1 <= 0 || (e0 - e1) / 4 / (e1 / Math.max(1, 2 * use.length - 8)) < 6) return null;
  const c = [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }], to = c.map((p) => applyH(H1 as H, p));
  // Back to the way the picture was turned: only the tilt is taken out.
  const a = applyH(H1 as H, { x: w / 2, y: h / 2 }), b = applyH(H1 as H, { x: w / 2 + 1, y: h / 2 }), t = -Math.atan2(b.y - a.y, b.x - a.x);
  if (to.some((p) => !isFinite(p.x) || !isFinite(p.y))) return null;
  const out = frame(c, to.map((p) => ({ x: p.x * Math.cos(t) - p.y * Math.sin(t), y: p.x * Math.sin(t) + p.y * Math.cos(t) })), Math.max(w, h));
  if (!out) return null;
  // A sane view of a flat board only: every corner in front, nothing blown up out of proportion.
  const q = c.map((p) => applyH(out, p)), side = q.map((p, i) => Math.hypot(q[(i + 1) % 4].x - p.x, q[(i + 1) % 4].y - p.y));
  return Math.max(side[0], side[2]) < 3 * Math.min(side[0], side[2]) && Math.max(side[1], side[3]) < 3 * Math.min(side[1], side[3]) ? out : null;
}
/** How the camera was turned, from the junctions: the yaw and pitch that let one plain turn and scale explain them best. */
export function lookFromTies(ties: ControlPoint[], w: number, h: number, from: { yaw: number; pitch: number }, lens = LENS): { yaw: number; pitch: number } {
  const o = ties[0].geo, ground = ties.map((t) => { const l = toLocal(o, t.geo); return { x: l.e, y: l.s }; });
  const cost = (v: { yaw: number; pitch: number }) => {
    const H1 = untilt(w, h, v.yaw, v.pitch, lens);
    if (!H1 || Math.abs(v.yaw) > 1 || Math.abs(v.pitch) > 1) return Infinity;
    // Ground = turn and scale of the squared-up picture, in closed form; then the typical miss, which a few bad ties cannot sway.
    const q = ties.map((t) => applyH(H1, t.px));
    let use = q.map((_p, i) => i), off: number[] = [];
    for (let round = 0; round < 3; round++) {
      const n = use.length, mx = use.reduce((t, i) => t + q[i].x, 0) / n, my = use.reduce((t, i) => t + q[i].y, 0) / n, gx = use.reduce((t, i) => t + ground[i].x, 0) / n, gy = use.reduce((t, i) => t + ground[i].y, 0) / n;
      let a = 0, b = 0, d = 0;
      for (const i of use) { const x = q[i].x - mx, y = q[i].y - my, X = ground[i].x - gx, Y = ground[i].y - gy; a += x * X + y * Y; b += x * Y - y * X; d += x * x + y * y; }
      a /= d; b /= d;
      off = q.map((p, i) => Math.hypot(a * (p.x - mx) - b * (p.y - my) + gx - ground[i].x, b * (p.x - mx) + a * (p.y - my) + gy - ground[i].y));
      const order = [...off].sort((x, y) => x - y);
      use = off.flatMap((v2, i) => (v2 <= order[Math.floor(order.length * 0.8)] ? [i] : []));
    }
    return use.reduce((t, i) => t + off[i], 0) / use.length;
  };
  let best = { ...from, c: cost(from) };
  for (let step = 0.12; step > 0.004; ) {
    let better = false;
    for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const v = { yaw: best.yaw + i * step, pitch: best.pitch + j * step }, c = cost(v); if (c < best.c - 1e-9) { best = { ...v, c }; better = true; } }
    if (!better) step /= 2;
  }
  return { yaw: best.yaw, pitch: best.pitch };
}
function straightBack(ref: GeoRef, p: Px, o: LatLng): Px {
  const det = ref.a * ref.d - ref.b * ref.c, x = p.x - ref.tx, y = p.y - ref.ty;
  const g = fromLocal(ref.origin, (ref.d * x - ref.b * y) / det, (-ref.c * x + ref.a * y) / det), l = toLocal(o, g);
  return { x: l.e, y: l.s };
}

const make = (p: ControlPoint, north: number, metersPerPx: number) => fitGeoRef([p], { north, metersPerPx });
const straight = (p: ControlPoint[]) => fitGeoRef(p);

/**
 * Places a picture by its roads and squares it up at the same time. `scale` = picture pixels per raster pixel; the
 * result's homography and size are in picture pixels, and the fit's pins are on the squared picture. This can take a while on
 * a phone: `pause` is called between steps, so the screen can breathe.
 */
export async function squareByRoads(r: Raster, scale: number, lines: LatLng[][], pin: ControlPoint | null, known: GeoRef | null = null, lens?: number, north?: number, pause: () => Promise<void> = async () => {}): Promise<Squared | null> {
  const field = roadField(r), S: H = [scale, 0, 0, 0, scale, 0, 0, 0, 1], S1: H = [1 / scale, 0, 0, 0, 1 / scale, 0, 0, 0, 1];
  /** A look at the field with the camera turned so, and what it matched there. */
  type Look = { h: H | null; yaw: number; pitch: number; fit: RoadFit };
  const back = (h: H | null, t: ControlPoint) => { const p = { x: t.px.x / scale, y: t.px.y / scale }; return h ? applyH(invertH(h), p) : p; };
  const again = (h: H, ties: ControlPoint[]): RoadFit | null => {
    const moved = ties.map((t, i) => { const p = applyH(h, t.px); return { id: `auto${i}`, px: { x: p.x * scale, y: p.y * scale }, geo: t.geo }; }), start = fitGeoRef(moved);
    return start && placeByRoads(warpField(field, h), scale, lines, start, null, make, straight, withTies);
  };
  /** The junctions show how the camera was turned; seen squarely, more junctions match; and so on until nothing is gained. */
  const refine = (first: Look): Look => {
    let cur = first;
    for (let round = 0; round < 4; round++) {
      const ties = cur.fit.ties.map((t) => ({ ...t, px: back(cur.h, t) })), v = lookFromTies(ties, field.w, field.h, cur, lens);
      if (Math.hypot(v.yaw - cur.yaw, v.pitch - cur.pitch) < 0.03) break;
      const h = untilt(field.w, field.h, v.yaw, v.pitch, lens), fit = h && again(h, ties);
      if (!h || !fit || fit.ties.length < cur.fit.ties.length) break;
      cur = { ...v, h, fit };
    }
    // With plenty of junctions, what is left (a zoomed or cropped photo has another lens than it says) can be read off freely.
    if (cur.fit.ties.length >= 2 * SURE_TIES) {
      const seen = cur.h ? sizeAfter(cur.h, field.w, field.h) : field, more = tiltFromTies(cur.fit.ties.map((t) => ({ ...t, px: { x: t.px.x / scale, y: t.px.y / scale } })), seen.w, seen.h);
      const h = more && (cur.h ? mul(more, cur.h) : more), fit = h && again(h, cur.fit.ties.map((t) => ({ ...t, px: back(cur.h, t) })));
      if (h && fit && fit.ties.length >= cur.fit.ties.length) cur = { ...cur, h, fit };
    }
    return cur;
  };
  const answer = (v: { h: H | null; fit: RoadFit }): Squared => {
    if (!v.h) return { fit: v.fit, h: null, w: r.w * scale, h2: r.h * scale };
    const s = sizeAfter(v.h, field.w, field.h);
    return { fit: v.fit, h: mul(S, mul(v.h, S1)), w: Math.round(s.w * scale), h2: Math.round(s.h * scale) };
  };

  const flat = placeByRoads(field, scale, lines, known, pin, make, straight, withTies, undefined, north);
  let best: Look | null = flat && flat.ties.length >= SURE_TIES ? refine({ h: null, yaw: 0, pitch: 0, fit: flat }) : null;
  // A tilted picture can still match in part: enough to be accepted, too little to be good. More than this is good.
  const PLENTY = 26;
  if (!pin || (best && best.fit.ties.length >= PLENTY)) return best ? answer(best) : flat && answer({ h: null, fit: flat });

  // Try the ways it may have been held. A small copy is enough to see which are promising: coarsely first, then around the best.
  const small = 2.5, range: [number, number] = [300, 9000], looks: { h: H; yaw: number; pitch: number; score: number }[] = [];
  const at = { x: pin.px.x / scale, y: pin.px.y / scale }, deg = Math.PI / 180, done = new Set<string>();
  const look = (yaw: number, pitch: number) => {
    if (done.has(`${yaw},${pitch}`) || Math.abs(yaw) > 40 || Math.abs(pitch) > 32) return;
    done.add(`${yaw},${pitch}`);
    const h = untilt(field.w, field.h, yaw * deg, pitch * deg, lens);
    if (!h) return;
    const p = applyH(h, at), there = { ...pin, px: { x: p.x / small, y: p.y / small } };
    const top = roughFromPin(warpField(field, h, small), there, lines, 1, (n, m) => make(there, n, m), range, north, true)[0];
    if (top) looks.push({ h, yaw: yaw * deg, pitch: pitch * deg, score: top.score });
  };
  for (const yaw of [0, -16, 16, -32, 32]) for (const pitch of [0, -16, 16]) { look(yaw, pitch); await pause(); }
  looks.sort((a, b) => b.score - a.score);
  for (const l of looks.slice(0, 5)) for (const [dy, dp] of [[8, 0], [-8, 0], [0, 8], [0, -8]]) { look(Math.round(l.yaw / deg) + dy, Math.round(l.pitch / deg) + dp); await pause(); }
  looks.sort((a, b) => b.score - a.score);
  for (const { h, yaw, pitch } of looks.slice(0, 8)) {
    const p = applyH(h, at), fit = placeByRoads(warpField(field, h), scale, lines, null, { ...pin, px: { x: p.x * scale, y: p.y * scale } }, make, straight, withTies, range, north);
    await pause();
    if (!fit || fit.ties.length < SURE_TIES) continue;
    const v = refine({ h, yaw, pitch, fit });
    // A made-up tilt gives chance two more ways in than a flat fit has, so it has to show more for itself.
    if (v.fit.ties.length < SURE_TILTED) continue;
    await pause();
    if (!best || v.fit.ties.length > best.fit.ties.length) best = v;
    if (best.fit.ties.length >= PLENTY) break;
  }
  return best ? answer(best) : flat && answer({ h: null, fit: flat });
}
