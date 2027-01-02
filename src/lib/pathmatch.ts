import { toLocal } from './geo';
import type { Guess, Stroke } from './roadslide';
import type { LatLng, Px } from './types';

/**
 * Where on a whole network of paths does a drawn piece of it belong, with no idea of the place? Any one bit of the drawing must
 * lie on SOME bit of the network, running the same way. So a few bits are tried on every spot of it, which settles place and
 * turn for each size, and the rest of the drawing then says yes or no. Just as telling is what is not drawn: paths that would
 * run through the picture and are not on it.
 */
const WAYS = 12, wayOf = (a: number) => ((Math.round((a / Math.PI) * WAYS) % WAYS) + WAYS) % WAYS;
/** `frame`: the map's border on the picture. */
export async function slidePath(r: { w: number; h: number }, strokes: Stroke[], net: LatLng[][], range: [number, number], { frame, best = 12, pause = async () => {}, note = () => {} }: { frame?: Px[]; best?: number; pause?: () => Promise<void>; note?: (share: number) => void } = {}): Promise<{ guess: Guess; /** Where the picture's middle then is. */ at: LatLng }[]> {
  const n = Math.min(160, strokes.length), pts = strokes.slice(0, n), side = Math.max(r.w, r.h);
  if (n < 30 || !net.length) return [];
  const o = net[0][0], flat = net.map((l) => l.map((g) => { const q = toLocal(o, g); return { x: q.e, y: q.s }; })), all = flat.flat(), x0 = Math.min(...all.map((p) => p.x)), y0 = Math.min(...all.map((p) => p.y)), W = Math.max(...all.map((p) => p.x)) - x0, H = Math.max(...all.map((p) => p.y)) - y0;
  // The network as evenly spaced spots, with the way it runs there.
  const spots: { x: number; y: number; a: number }[] = [], STEP = 25;
  for (const l of flat) { let left = 0; for (let i = 1; i < l.length; i++) { const a = l[i - 1], b = l[i], d = Math.hypot(b.x - a.x, b.y - a.y); if (!d) continue; const t = Math.atan2(b.y - a.y, b.x - a.x); for (; left < d; left += STEP) spots.push({ x: a.x + ((b.x - a.x) * left) / d, y: a.y + ((b.y - a.y) * left) / d, a: t }); left -= d; } }
  // How much path there is around: in squares of 150 m, summed up so that any rectangle is four look-ups.
  const Q = 150, qw = Math.ceil(W / Q) + 2, qh = Math.ceil(H / Q) + 2, sum = new Float64Array((qw + 1) * (qh + 1));
  for (const p of spots) sum[(Math.floor((p.y - y0) / Q) + 1) * (qw + 1) + Math.floor((p.x - x0) / Q) + 1] += STEP;
  for (let y = 1; y <= qh; y++) for (let x = 1, t = 0; x <= qw; x++) { const p = y * (qw + 1) + x; t += sum[p]; sum[p] = t + sum[p - qw - 1]; }
  const into = (v: number, m: number) => Math.max(0, Math.min(m, v)), inside = (X: number, Y: number, R: number) => { const a = into(Math.round((X - R - x0) / Q), qw), b = into(Math.round((X + R - x0) / Q), qw), c = into(Math.round((Y - R - y0) / Q), qh), d = into(Math.round((Y + R - y0) / Q), qh); return sum[d * (qw + 1) + b] - sum[c * (qw + 1) + b] - sum[d * (qw + 1) + a] + sum[c * (qw + 1) + a]; };
  const fx = frame ? frame.map((p) => p.x) : [0, r.w], fy = frame ? frame.map((p) => p.y) : [0, r.h], mid = { x: (Math.min(...fx) + Math.max(...fx)) / 2, y: (Math.min(...fy) + Math.max(...fy)) / 2 }, half = (Math.max(...fx) - Math.min(...fx) + Math.max(...fy) - Math.min(...fy)) / 4;
  const drawn = 0.006 * side * strokes.length; // strokes lie about this far apart
  // Trial bits: far from each other, so that one badly drawn corner does not spoil them all.
  const trial = [pts[0]]; while (trial.length < 5) trial.push(pts.reduce((b, p) => (Math.min(...trial.map((t) => Math.hypot(t.x - p.x, t.y - p.y))) > Math.min(...trial.map((t) => Math.hypot(t.x - b.x, t.y - b.y))) ? p : b), pts[1]));
  const found: { x: number; y: number; turn: number; m: number; v: number; share: number }[] = [], RATIO = 1.08, sizes = Math.ceil(Math.log(range[1] / range[0]) / Math.log(RATIO));
  for (let q = 0; q <= sizes; q++) {
    note(q / (sizes + 1)); await pause();
    const m = (range[0] * RATIO ** q) / side, cell = Math.max(8, 0.008 * side * m), R = 2, gw = Math.ceil(W / cell) + 2 * R + 3, gh = Math.ceil(H / cell) + 2 * R + 3, g = new Uint16Array(gw * gh);
    for (const p of spots) { const w = wayOf(((p.a % Math.PI) + Math.PI) % Math.PI), bits = (1 << w) | (1 << (w + 1) % WAYS) | (1 << (w + WAYS - 1) % WAYS), X = Math.round((p.x - x0) / cell) + R + 1, Y = Math.round((p.y - y0) / cell) + R + 1; for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) g[(Y + y) * gw + X + x] |= bits; }
    const every = Math.max(1, Math.round((2.5 * cell) / STEP));
    for (const t of trial) for (let i = 0; i < spots.length; i += every) {
      const s = spots[i];
      if (i % 4000 < every) await pause();
      for (const back of [0, Math.PI]) for (const bend of [-0.12, 0, 0.12]) {
        const turn = s.a - t.a + back + bend, c = Math.cos(turn) * m, d = Math.sin(turn) * m, Y0 = s.y - y0 - d * t.x - c * t.y, X0 = s.x - x0 - c * t.x + d * t.y;
        let hit = 0, k = 0;
        for (; k < n; k++) {
          const p = pts[k], X = Math.round((X0 + c * p.x - d * p.y) / cell) + R + 1, Y = Math.round((Y0 + d * p.x + c * p.y) / cell) + R + 1;
          if (X >= 0 && Y >= 0 && X < gw && Y < gh && g[Y * gw + X] & (1 << wayOf((((p.a + turn) % Math.PI) + Math.PI) % Math.PI))) hit++;
          if ((k === 11 && hit < 6) || (k === 39 && hit < 20)) break;
        }
        if (k < n) continue;
        const X = X0 + x0 + c * mid.x - d * mid.y, Y = Y0 + y0 + d * mid.x + c * mid.y, there = inside(X, Y, 0.886 * half * m), share = hit / n, v = Math.sqrt(share * Math.min(1, (drawn * m * share) / Math.max(1, there)));
        found.push({ x: X, y: Y, turn, m, v, share });
      }
    }
  }
  found.sort((a, b) => b.v - a.v);
  const out: typeof found = [];
  for (const f of found) { if (out.length >= best) break; if (!out.some((p) => Math.abs(Math.log(p.m / f.m)) < 0.15 && Math.cos(p.turn - f.turn) > 0.97 && Math.hypot(p.x - f.x, p.y - f.y) < 0.15 * side * f.m)) out.push(f); }
  const k = 111195 * Math.cos((o.lat * Math.PI) / 180);
  return out.map((f) => ({ at: { lat: o.lat - f.y / 111195, lng: o.lng + f.x / k }, guess: { x: mid.x, y: mid.y, turn: -f.turn, m: f.m, z: f.v, share: f.share } }));
}
