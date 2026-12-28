import { haversine } from '../geo';
import { pxToGeo } from '../georef';
import type { Building } from '../footprint';
import { fromTilePx, toTilePx } from '../onemap';
import { encodePng } from '../png';
import { certain, groundFromOneMap, placeByShape } from '../slide';
import type { LatLng, Px } from '../types';

const HOME: LatLng = { lat: 1.35, lng: 103.85 }, AWAY: LatLng = { lat: 51.5, lng: -0.12 };
const put = (o: LatLng, x: number, y: number): LatLng => ({ lat: o.lat - y / 111320, lng: o.lng + x / (111320 * Math.cos((o.lat * Math.PI) / 180)) });
/** An L with a notch, in metres; and some plain neighbours. */
const L: Px[] = [{ x: 0, y: 0 }, { x: 70, y: 0 }, { x: 70, y: 28 }, { x: 40, y: 28 }, { x: 40, y: 34 }, { x: 28, y: 34 }, { x: 28, y: 60 }, { x: 0, y: 60 }];
const box = (x: number, y: number, w: number, h: number): Px[] => [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];
const shift = (s: Px[], x: number, y: number) => s.map((p) => ({ x: p.x + x, y: p.y + y }));
/** The L as a plan: turned 200 degrees, 8 px a metre, on a sheet. */
const T = (200 * Math.PI) / 180, W = 900, H = 900;
const draw = (p: Px): Px => { const x = (p.x - 30) * 8, y = (p.y - 25) * 8; return { x: 450 + Math.cos(T) * x - Math.sin(T) * y, y: 450 + Math.sin(T) * x + Math.cos(T) * y }; };
const plan = L.map(draw), closed = (o: LatLng, s: Px[]): Building => { const r = s.map((p) => put(o, p.x, p.y)); return { ring: [...r, r[0]] }; };
const missed = (ref: Parameters<typeof pxToGeo>[0], o: LatLng, dx = 0, dy = 0) => Math.max(...L.map((p) => haversine(pxToGeo(ref, draw(p)), put(o, p.x + dx, p.y + dy))));

describe('placing by shape around the phone', () => {
  const street = [box(-90, -10, 40, 70), box(95, 0, 30, 45), box(0, 90, 80, 20), box(10, -60, 50, 30)];

  it('finds the building, the way round and the size, from a position that is 25 m off', async () => {
    const all = [L, ...street].map((s) => closed(AWAY, s)), r = await placeByShape(plan, W, H, put(AWAY, 50, 50), 60, { buildings: async () => all });
    expect(missed(r[0].ref, AWAY)).toBeLessThan(1.5);
    expect(r[0].match).toBeGreaterThan(0.95);
    expect(certain(r)).toBe(true);
  });

  it('is not sure when the same building stands next door as well', async () => {
    const all = [L, shift(L, 100, 5), ...street.slice(2)].map((s) => closed(AWAY, s)), r = await placeByShape(plan, W, H, put(AWAY, 82, 20), 60, { buildings: async () => all });
    expect(certain(r)).toBe(false);
    expect(Math.min(...r.map((p) => missed(p.ref, AWAY)))).toBeLessThan(2);
    expect(Math.min(...r.map((p) => missed(p.ref, AWAY, 100, 5)))).toBeLessThan(2);
  });

  it('lets "You are here" tell twins apart', async () => {
    const all = [L, shift(L, 100, 5)].map((s) => closed(AWAY, s)), r = await placeByShape(plan, W, H, put(AWAY, 110, 40), 60, { buildings: async () => all, here: draw({ x: 10, y: 35 }) });
    expect(missed(r[0].ref, AWAY, 100, 5)).toBeLessThan(2);
  });

  it('finds nothing worth offering where no such building stands', async () => {
    const r = await placeByShape(plan, W, H, AWAY, 60, { buildings: async () => street.map((s) => closed(AWAY, s)) });
    expect(certain(r)).toBe(false);
    expect((await placeByShape(plan, W, H, AWAY, 60, { buildings: async () => [] })).length).toBe(0);
  });

  // The official map, painted: ground, buildings with a thin edge, and a name across one of them.
  const within = (s: Px[], x: number, y: number) => { let hit = false; for (let i = 0, j = s.length - 1; i < s.length; j = i++) { const a = s[i], b = s[j]; if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) hit = !hit; } return hit; };
  const painted = async (url: string) => {
    const [z, X, Y] = /HD\/(\d+)\/(\d+)\/(\d+)/.exec(url)!.slice(1).map(Number), data = new Uint8ClampedArray(256 * 256 * 4), o = toTilePx(HOME, z), per = haversine(HOME, fromTilePx({ x: o.x + 100, y: o.y }, z)) / 100, shapes = [L, ...street];
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
      const mx = (X * 256 + x + 0.5 - o.x) * per, my = (Y * 256 + y + 0.5 - o.y) * per, name = Math.abs(my - 14) < 3 && mx > 8 && mx < 60;
      const c = name && (x + y) % 5 < 2 ? [64, 64, 64] : name ? [255, 255, 255] : shapes.some((s) => within(s, mx, my)) ? [230, 223, 215] : [251, 248, 243], i = (y * 256 + x) * 4;
      data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = 255;
    }
    return encodePng({ w: 256, h: 256, data });
  };

  it('sees buildings through the lettering on the official map', async () => {
    const g = await groundFromOneMap(HOME, 120, painted), v = (x: number, y: number) => { const p = g.toPx(put(HOME, x, y)); return g.b[Math.round(p.y) * g.w + Math.round(p.x)]; };
    expect([v(20, 14), v(50, 14), v(10, 50), v(60, 50), v(-20, 20)]).toEqual([1, 1, 1, 0, 0]);
  });

  it('places a plan on the official map', async () => {
    const r = await placeByShape(plan, W, H, put(HOME, 20, 20), 60, { load: painted });
    expect(r[0].official).toBe(true);
    expect(missed(r[0].ref, HOME)).toBeLessThan(2);
  });
});
