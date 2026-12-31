import type { Fill } from './fill';
import type { Raster } from './raster';

/**
 * NParks' printed colours, for park maps.
 *
 * NParks does not use one palette. The roles are always the same (dark green for park connectors, one or two greens for
 * parks and reserves, blue for water, greys for roads and buildings), but the 40 maps it publishes have 37 different sets
 * of colours between them (measured Dec 2026, from the PDFs on nparks.gov.sg). So all of them are kept here, the set is
 * chosen that fits the flat colours in the photo best, and only colours with a close match in it are replaced. Anything
 * else (routes, pins, icons) keeps the colour it was photographed in.
 *
 * c connector, p park, n nature reserve or darker park, l lawn, w water, g garden, r road, b building.
 */
const PRINTED: [string, string][] = [
  ['admiralty', 'pa5cf63 w59cceb rb2b2b2 b86898e'],
  ['ann-siang-hill', 'pa3cf62 rd2d3d5 b77787a'],
  ['bukit-batok', 'c046538 n789b3d la6d27b wc0e8f4 b565a5d'],
  ['bukit-batok-town', 'c006838 p7a9a3d wc0e7f4 b808285 b58595b'],
  ['bukit-gombak', 'c1c5630 p799a01 rb6b2af b8a898e'],
  ['bukit-timah, dairy-farm, hindhede', 'c1b5c28 n80c428 pbfe365 wc5ecf6 rc8c7c7 b7b7979'],
  ['central-catchment', 'c1e602f n7fc42b pbfe167 gfeef7e w99dde1 b7a7f87'],
  ['changi-beach', 'c1a5b1c p6ea31b wcbeef3 rbfbebe'],
  ['chestnut', 'p80a93f ra9adb0 b848c8f'],
  ['chestnut', 'c006330 p7ea831 ra8adb1'],
  ['coney-island', 'c305d34 p7fce52 w59c9e3'],
  ['duxton-plain', 'c204523 p77a22f rbfc0c2 b949494'],
  ['east-coast', 'p71ab2d w89d7d3 w3d8e9f rb5b5b6 b898b8e'],
  ['eastern-coastal-loop', 'c006225 pcfdd45 wabe1fa rbec0c2 ra1a1a4'],
  ['jurong-lake', 'c1f4926 p749c2a w55c9e8 rc1bec1 b83858b'],
  ['kent-ridge', 'c006330 n799a05 la3d55f rb2b2b2 b898b8e'],
  ['kranji-marshes', 'n85a34d p99b85a w4dabd7'],
  ['labrador', 'c1e602f n80c428 pbfe365 w5e7dc7'],
  ['lower-peirce', 'c036434 p8ebe3f wc0e7f4 b808285 b58595b'],
  ['mount-faber', 'c006330 p799900 w5bcae7 rb3b2b1 b8a8a8d'],
  ['pcn-overall', 'p799a3d wabe4f3'],
  ['pasir-ris', 'c1a5632 n77980f la1d45e w42c6e5 rb2b2b2 b87888c'],
  ['pcn-cul, pcn-nel', 'c006225 n78a22f pcfdd45 wabe1fa rbec0c2 ra1a1a4'],
  ['pcn-nerl', 'c1f6a38 n94b45b pd0de50 waee2fa wc8ebfb rc1c2c4 ra4a5a8'],
  ['pcn-wal', 'c006225 n78a22e pcedd45 wace1fa rbec0c2 ra1a1a4'],
  ['rifle-range', 'c2b512f n8dbe41 pc7de80 wc1e7f3 rc7c8c9 b818285'],
  ['sembawang-hot-spring', 'c1e622f p6b9d2d w689eca rafafae b84868a'],
  ['sembawang', 'c1f612f p6c9e2d w55c9e8 rbdbcbc b898b8e'],
  ['sengkang-riverside', 'c1b5633 p789a3d w54c8e7 rb2b2b2 b898a8d'],
  ['springleaf', 'c014a1b p7ea831 w4dc6e5 ra7adb1 b868c90'],
  ['thomson', 'c0f4d2a n8dbe25 pcdde77 b898989 b595757'],
  ['upper-peirce', 'c036434 p8ebe3f wc0e7f4 rdcddde b58595b'],
  ['upper-seletar', 'p6c8f01 n029a01 la3d862 w6acbe4 b959490'],
  ['windsor', 'c006330 n94c019 pbbe26d'],
  ['woodlands-healing-garden', 'c195b37 p7a9e3c rbfbfc1 b8d8c92'],
  ['woodlands-waterfront', 'c006624 pafde52 w43ace5 rdccdd0'],
  ['zhenghua', 'n85b640 pc3d87b b787878 b636363'],
];
const ROLES: Record<string, string> = { c: 'connector', p: 'park', n: 'nature', l: 'lawn', w: 'water', g: 'garden', r: 'road', b: 'building' };
type Swatch = [name: string, colour: string];
export const SETS: { name: string; swatches: Swatch[] }[] = PRINTED.map(([name, s]) => ({ name, swatches: s.split(' ').map((q) => [ROLES[q[0]], q.slice(1)]) }));

type Lab = [number, number, number];
const lin = Float32Array.from({ length: 256 }, (_, i) => (i > 10 ? ((i / 255 + 0.055) / 1.055) ** 2.4 : i / 3294.6)), cube = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
export function labOf(r: number, g: number, b: number): Lab {
  const R = lin[r | 0], G = lin[g | 0], B = lin[b | 0], x = cube((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.9505), y = cube(0.2126 * R + 0.7152 * G + 0.0722 * B), z = cube((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.089);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
const rgb = (s: string): Lab => [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16)) as Lab;
const apart = (a: Lab, b: Lab) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** One flat colour of the map: as photographed, and as it is to be drawn. */
export type Ink = { seen: Lab; lab: Lab; share: number; /** Part of it that lies along the picture's rim. */ rim: number; to: Lab; name?: string };
export type Inks = { set: string | null; /** Paper first, black second. */ list: Ink[] };

/** Is this pixel of one colour with its neighbours? */
function even(d: Raster['data'], w: number, p: number, most: number): boolean {
  for (let c = 0; c < 3; c++) { const v = d[p * 4 + c]; if (Math.abs(v - d[(p - 1) * 4 + c]) > most || Math.abs(v - d[(p + 1) * 4 + c]) > most || Math.abs(v - d[(p - w) * 4 + c]) > most || Math.abs(v - d[(p + w) * 4 + c]) > most) return false; }
  return true;
}

/** The dark green of a connector is the first to lose its colour in poor light. Dark and a little green is enough. */
const dim = (a: Lab) => a[0] > 14 && a[0] < 50 && a[1] < -3 && Math.hypot(a[1], a[2]) < 30;
/**
 * How far a photographed colour is from a printed one. Brightness and strength drift most on a photo, hue least.
 * A grey is never taken for a colour, nor a colour for a grey: a road must not turn into a river.
 */
function unlike(a: Lab, b: Lab): number {
  const ca = Math.hypot(a[1], a[2]), cb = Math.hypot(b[1], b[2]), turn = Math.abs(Math.atan2(a[1] * b[2] - a[2] * b[1], a[1] * b[1] + a[2] * b[2])), dark = b[0] < 40 && cb > 14;
  if (cb < 9) return ca > 13 || dim(a) ? 99 : Math.hypot(0.6 * (a[0] - b[0]), 0.5 * (ca - cb));
  if (dark && dim(a)) return Math.hypot(0.4 * (a[0] - b[0]), 0.3 * (ca - cb));
  if (ca < 7 || turn > 0.62) return 99;
  return Math.hypot(0.6 * (a[0] - b[0]), 0.5 * (ca - cb), 2.6 * Math.sqrt(ca * cb) * Math.sin(turn / 2));
}

/** The flat colours of a cleaned map, and which NParks set they belong to, if any. `only`: the set, if it is known which map this is. */
export function readInks(r: Raster, want: (p: number) => boolean = () => true, only?: string): Inks {
  const { w, h, data: d } = r, bins = new Map<number, number[]>(), rim = 0.03 * Math.min(w, h); let all = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1, p = y * w + 1; x < w - 1; x++, p++) {
    if (!want(p)) continue;
    const R = d[p * 4], G = d[p * 4 + 1], B = d[p * 4 + 2];
    if (Math.min(R, G, B) > 235) continue;
    if (!even(d, w, p, 9)) continue;
    all++;
    const k = ((R >> 3) << 10) | ((G >> 3) << 5) | (B >> 3), b = bins.get(k);
    const e = x < rim || y < rim || x > w - rim || y > h - rim ? 1 : 0;
    if (b) { b[0]++; b[1] += R; b[2] += G; b[3] += B; b[4] += e; } else bins.set(k, [1, R, G, B, e]);
  }
  // Rare shades cannot be a colour of the map, only noise around one: left out, which saves nearly all of the comparing.
  const cells = [...bins.values()].filter((b) => b[0] > Math.max(2, 2e-5 * all)).sort((a, b) => b[0] - a[0]).slice(0, 1200).map(([n, R, G, B, e]) => ({ n, e, c: [R / n, G / n, B / n] as Lab, lab: labOf(R / n, G / n, B / n), used: false }));
  const list: Ink[] = [{ seen: [255, 255, 255], lab: [100, 0, 0], share: 1, rim: 0, to: [255, 255, 255], name: 'paper' }, { seen: [20, 20, 20], lab: labOf(20, 20, 20), share: 1, rim: 0, to: [0, 0, 0], name: 'black' }];
  // The commonest colour takes in what is close to it; then the next.
  while (list.length < 24) {
    let best = null as { n: number; at: Lab } | null;
    for (const c of cells) { if (c.used) continue; let n = 0; for (const o of cells) if (!o.used && apart(o.lab, c.lab) < 6) n += o.n; if (n > (best?.n ?? 0)) best = { n, at: c.lab }; }
    if (!best || best.n < 0.0025 * all || best.n < 25) break;
    let n = 0, e = 0; const s: Lab = [0, 0, 0];
    for (const c of cells) if (!c.used && apart(c.lab, best.at) < 10) { c.used = true; n += c.n; e += c.e; for (let i = 0; i < 3; i++) s[i] += c.c[i] * c.n; }
    const seen = s.map((v) => v / n) as Lab, lab = labOf(...seen);
    if (lab[0] < 22 && Math.hypot(lab[1], lab[2]) < 12) continue; // lettering
    list.push({ seen, lab, share: n / Math.max(1, all), rim: e / n, to: seen });
  }
  const inks = list.slice(2);
  // Which set explains the most?
  let set: string | null = null, top = -Infinity, found = new Map<Ink, Swatch>();
  for (const S of SETS) {
    if (only && S.name !== only) continue; // which map this is, is known
    const pairs = inks.flatMap((k) => S.swatches.map((s) => ({ k, s, d: unlike(k.lab, labOf(...rgb(s[1]))) }))).filter((q) => q.d < LIKE && (q.s[0] !== 'lawn' || q.k.lab[0] > 72) && (TELLS[q.s[0]] < 1 || Math.hypot(q.k.lab[1], q.k.lab[2]) > 30)).sort((a, b) => a.d - b.d), got = new Map<Ink, Swatch>(), first = new Map<Swatch, Ink>();
    let score = 0;
    // A printed colour stands for one colour of the photo, and shades of it; two that differ clearly stay two.
    for (const { k, s, d: far } of pairs) { if (got.has(k)) continue; const o = first.get(s); if (o && apart(o.lab, k.lab) > 17) continue; got.set(k, s); if (o) continue; first.set(s, k); score += TELLS[s[0]] * (0.12 + Math.sqrt(k.share)) * (1 - far / LIKE); }
    // What it leaves unexplained counts against it, and so does what it has and the photo has not.
    for (const k of inks) if (!got.has(k) && Math.hypot(k.lab[1], k.lab[2]) > 14 && k.rim < 0.12) score -= 0.7 * (0.05 + Math.sqrt(k.share));
    for (const s of S.swatches) if (!first.has(s) && TELLS[s[0]] >= 0.4) score -= 0.08;
    if (score > top) { top = score; set = S.name; found = got; }
  }
  const names = new Set([...found.values()].map((s) => s[0])), coloured = inks.filter((k) => Math.hypot(k.lab[1], k.lab[2]) > 14 && (found.has(k) || k.rim < 0.12)) /* not the sign's frame */, part = (l: Ink[]) => l.reduce((a, k) => a + k.share, 0);
  // Two of green, water and connector have to be there, and be most of what is coloured: otherwise it is someone else's map.
  const greens = ['park', 'nature', 'lawn'].filter((n) => names.has(n)).length;
  if (!(greens > 1 || (greens && (names.has('water') || names.has('connector'))) || (names.has('connector') && names.has('water'))) || part(coloured.filter((k) => found.has(k))) < 0.6 * part(coloured)) return { set: null, list };
  for (const [k, s] of found) { k.to = rgb(s[1]); k.name = s[0]; }
  return { set, list };
}
const LIKE = 20;
/** Greens and water tell the sets apart; a connector's green and the greys are much alike in all. */
const TELLS: Record<string, number> = { park: 1, nature: 1, lawn: 1, garden: 1, water: 0.4, road: 0.15, building: 0.15, connector: 0.1 };

/** The nearest known colour for every colour there is, to a step of 8; 255 where none is near. */
function nearest(inks: Inks): Uint8Array {
  let near = tables.get(inks);
  if (near) return near;
  near = new Uint8Array(32768).fill(255);
  const { list } = inks;
  for (let k = 0; k < 32768; k++) {
    const c = labOf(((k >> 10) << 3) + 4, (((k >> 5) & 31) << 3) + 4, ((k & 31) << 3) + 4); let best = 13;
    for (let i = 0; i < list.length; i++) { const a = apart(c, list[i].lab) * (list[i].name === 'connector' && dim(c) ? 0.65 : 1); if (a < best) { best = a; near[k] = i; } }
  }
  tables.set(inks, near);
  return near;
}
const tables = new WeakMap<Inks, Uint8Array>();
export const inkAt = ({ data: d }: Raster, inks: Inks, p: number) => nearest(inks)[((d[p * 4] >> 3) << 10) | ((d[p * 4 + 1] >> 3) << 5) | (d[p * 4 + 2] >> 3)];

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
export type Painted = { w: number; h: number; s: number; strip: (y0: number, y1: number) => Uint8ClampedArray };

/**
 * Draws the map in those colours, `s` times larger, with a sharp edge wherever two of them meet.
 * Only what is known is touched: a pixel of a known colour, or a blend of two known colours that both lie next to it.
 * Thin lines and small icons have no flat middle to tell their colour by, so they stay as photographed.
 * `fill`: what each printed area as a whole was found to be (see fill.ts), which then goes before what a single pixel looks like.
 */
export async function paint(r: Raster, inks: Inks, s = 1, pause: () => Promise<void> = async () => {}, fill?: Fill | null): Promise<Painted> {
  const { w, h, data: d } = r, { list } = inks, n = list.length;
  const near = nearest(inks);
  const at = (p: number) => near[((d[p * 4] >> 3) << 10) | ((d[p * 4 + 1] >> 3) << 5) | (d[p * 4 + 2] >> 3)];
  // Which colours have a flat middle, and where. A large photo is looked at in steps: that needs far less memory, and is quicker.
  const step = Math.max(1, Math.round(Math.max(w, h) / 1400)), gw = Math.ceil(w / step), gh = Math.ceil(h / step), R = 2;
  let mask = new Uint32Array(gw * gh), next = new Uint32Array(gw * gh);
  for (let y = 1; y < gh - 1; y++) for (let x = 1; x < gw - 1; x++) {
    const p = Math.min(h - 1, y * step + (step >> 1)) * w + Math.min(w - 1, x * step + (step >> 1)), o = at(p), down = y * step + (step >> 1) + step < h ? step * w : 0, on = x * step + (step >> 1) + step < w ? step : 0;
    if (o < 32 && at(p - step) === o && at(p + on) === o && at(p - step * w) === o && at(p + down) === o) mask[y * gw + x] = 1 << o;
  }
  await pause();
  // A patch no larger than a letter proves nothing: black print on a light green looks like a connector's dark green where it blurs.
  const least = Math.max(12, (Math.max(gw, gh) / 130) ** 2), done = new Uint8Array(gw * gh), stack = new Int32Array(gw * gh);
  for (let p0 = 0; p0 < done.length; p0++) {
    const m = mask[p0]; if (!m || m === 1 || done[p0]) continue;
    let top = 0, end = 0; stack[end++] = p0; done[p0] = 1;
    while (top < end) { const p = stack[top++]; for (const q of [p - 1, p + 1, p - gw, p + gw]) if (!done[q] && mask[q] === m) { done[q] = 1; stack[end++] = q; } }
    if (end < least) for (let i = 0; i < end; i++) mask[stack[i]] = 0;
  }
  await pause();
  // Then everything within reach of one.
  for (let y = 0; y < gh; y++) for (let x = 0, p = y * gw; x < gw; x++, p++) { let m = 0; for (let X = Math.max(0, x - R), e = Math.min(gw - 1, x + R); X <= e; X++) m |= mask[y * gw + X]; next[p] = m; }
  [mask, next] = [next, mask];
  for (let y = 0; y < gh; y++) { const a = Math.max(0, y - R), e = Math.min(gh - 1, y + R); for (let x = 0, p = y * gw; x < gw; x++, p++) { let m = 0; for (let Y = a, q = a * gw + x; Y <= e; Y++, q += gw) m |= mask[q]; next[p] = m; } }
  mask = next;
  await pause();
  // Which inks fill the areas round an edge: the edge is drawn between those, and no others.
  const fw = fill?.w ?? 0, fh = fill?.h ?? 0, round = fill ? new Uint32Array(fw * fh) : null;
  if (fill) for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) {
    const p = y * fw + x; if (fill.ink[p] !== 254) continue;
    let m = 0, open = false;
    for (let Y = Math.max(0, y - 4); Y <= Math.min(fh - 1, y + 4); Y++) for (let X = Math.max(0, x - 4); X <= Math.min(fw - 1, x + 4); X++) { const k = fill.ink[Y * fw + X]; if (k === 255) open = true; else if (k < 32) m |= 1 << k; }
    round![p] = open ? 0 : m;
  }
  const W = w * s, H = h * s, dark = list.reduce((t, k, i) => (k.name === 'connector' || (i > 1 && k.lab[0] < 45) ? t | (1 << i) : t), 0); // dark inks other than black
  return { w: W, h: H, s, strip: (y0, y1) => {
    const out = new Uint8ClampedArray((y1 - y0) * W * 4), c = [0, 0, 0], steep = 1.6 * s, cand = new Uint8Array(33), nine = (p: number, i: number) => { const x = p % w, y = (p / w) | 0; if (!x || !y || x === w - 1 || y === h - 1) return d[p * 4 + i]; let a = 4 * d[p * 4 + i]; for (const q of [p - 1, p + 1, p - w, p + w]) a += 2 * d[q * 4 + i]; for (const q of [p - w - 1, p - w + 1, p + w - 1, p + w + 1]) a += d[q * 4 + i]; return a / 16; };
    for (let y = y0, o = 0; y < y1; y++) {
      const fy = Math.max(0, Math.min(h - 1, (y + 0.5) / s - 0.5)), Y = Math.min(h - 2, fy | 0), v = fy - Y, sy = Math.min(h - 1, (y / s) | 0), frow = fill ? Math.min(fh - 1, ((sy * fh) / h) | 0) * fw : 0, near0 = sy * w, row = ((sy / step) | 0) * gw;
      for (let x = 0; x < W; x++, o += 4) {
        const sx = Math.min(w - 1, (x / s) | 0), p = near0 + sx, fp = fill ? frow + Math.min(fw - 1, ((sx * fw) / w) | 0) : 0, own = fill ? fill.ink[fp] : 255, mine = at(p);
        let m = mask[row + ((sx / step) | 0)];
        out[o + 3] = 255;
        if (own < 32) {
          // Inside one printed area: its colour, all of it, but for what is written there.
          // Bare paper is wiped of stains, but never of anything in a colour of the map: a faded road has hardly an edge.
          if (!fill!.mark[fp] && (own || mine > 31 || !list[mine].name)) { const t = list[own].to; out[o] = t[0]; out[o + 1] = t[1]; out[o + 2] = t[2]; continue; }
          if (own) m = 1 << own;
        } else if (own === 254 && round![fp]) m = round![fp];
        const held = own < 32 ? own > 0 : own === 254 && round![fp] > 0 && !(m & (m - 1));
        // Deep inside one colour: nothing to work out.
        if (mine < 32 && m === 1 << mine) { const t = list[mine].to; out[o] = t[0]; out[o + 1] = t[1]; out[o + 2] = t[2]; continue; }
        if (s === 1) { c[0] = d[p * 4]; c[1] = d[p * 4 + 1]; c[2] = d[p * 4 + 2]; }
        else { const fx = Math.max(0, Math.min(w - 1, (x + 0.5) / s - 0.5)), X = Math.min(w - 2, fx | 0), u = fx - X, q = (Y * w + X) * 4; for (let i = 0; i < 3; i++) c[i] = (d[q + i] * (1 - u) + d[q + 4 + i] * u) * (1 - v) + (d[q + w * 4 + i] * (1 - u) + d[q + w * 4 + 4 + i] * u) * v; }
        // Which two of the colours close by does it lie between? Black and white may always be one of them: lettering.
        let k = 0; for (let i = 0; i < n; i++) if ((m >>> i) & 1) cand[k++] = i;
        // On the edge between two known areas, nothing else.
        const edge = own === 254 && round![fp] > 0; let A = -1, B = -1, T = 0, off = edge ? Infinity : 15 * 15;
        for (let i = 0; i < k; i++) for (let j = i; j < (edge ? k : k + 2); j++) {
          const a = cand[i], b = j < k ? cand[j] : j - k; if (j >= k && (m >>> b) & 1) continue;
          const f = list[a].seen, g = list[b].seen, e0 = g[0] - f[0], e1 = g[1] - f[1], e2 = g[2] - f[2], len = e0 * e0 + e1 * e1 + e2 * e2, q0 = c[0] - f[0], q1 = c[1] - f[1], q2 = c[2] - f[2];
          const t = len ? Math.max(0, Math.min(1, (q0 * e0 + q1 * e1 + q2 * e2) / len)) : 0, r0 = q0 - t * e0, r1 = q1 - t * e1, r2 = q2 - t * e2, z = (r0 * r0 + r1 * r1 + r2 * r2) * (j >= k ? 1.7 : 1) + (a === b ? 0 : 12);
          if (z < off) { off = z; A = a; B = b; T = t; }
        }
        if (A < 0 && held) { // a thin stroke of a letter, or a shade that is not print
          const k = list[31 - Math.clz32(m)], t = k.to, left = own < 32 && fill!.mark[fp] === 1 ? Math.max(0, Math.min(1, (Math.max(c[0], c[1], c[2]) / Math.max(...k.seen) - 0.5) / 0.32)) : 1;
          out[o] = t[0] * left; out[o + 1] = t[1] * left; out[o + 2] = t[2] * left; continue;
        }
        if (A < 0 && mine < 32 && list[mine].name && list[mine].lab[0] > 50) { const t = list[mine].to; out[o] = t[0]; out[o + 1] = t[1]; out[o + 2] = t[2]; continue; } // plainly that colour, only too grainy to have a flat middle
        // Lettering under haze is a dark grey that lies on no line between two colours. Still lettering.
        if (A < 0 && !(m & dark)) { const hi = Math.max(c[0], c[1], c[2]); if (hi < 105 && hi - Math.min(c[0], c[1], c[2]) < 34) { const t = Math.max(0, (hi - 70) / 35); out[o] = c[0] * t; out[o + 1] = c[1] * t; out[o + 2] = c[2] * t; continue; } }
        if (A < 0) { out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2]; continue; }
        // Two flat colours: one or the other. Thin lettering: only made clearer, since it may never reach full black.
        if (A !== B && (m >>> B) & 1) { // grain would fray the edge: ask the neighbours too
          const f = list[A].seen, g = list[B].seen; let a = 0, b = 0;
          for (let i = 0; i < 3; i++) { const e = g[i] - f[i]; a += (0.4 * c[i] + 0.6 * nine(p, i) - f[i]) * e; b += e * e; }
          T = Math.max(0, Math.min(1, a / b));
        }
        const t = (m >>> B) & 1 ? smooth((T - 0.5) * steep + 0.5) : Math.max(0, Math.min(1, (T - 0.12) * 1.6)), f = list[A].to, g = list[B].to;
        out[o] = f[0] + (g[0] - f[0]) * t; out[o + 1] = f[1] + (g[1] - f[1]) * t; out[o + 2] = f[2] + (g[2] - f[2]) * t;
      }
    }
    return out;
  } };
}
