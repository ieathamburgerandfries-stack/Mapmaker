import { bearing, Check, fromCsv, miss, reading, summary, toCsv, turned } from '../checks';
import { fromLocal } from '../geo';

const spot = { lat: 1.3521, lng: 103.8198 };
/** A check whose GPS lay `e` metres east and `n` north of the spot. */
const check = (i: number, e: number, n: number, more: Partial<Check> = {}): Check => ({ id: `c${i}`, at: 1.79e12 + i * 1000, map: 'm', mapName: 'Kent Ridge Park', who: 'Ana', phone: 'iPhone 16', px: { x: 100, y: 200 }, spot, gps: fromLocal(spot, e, -n), said: 5, fixes: 10, spread: 1, ...more });

describe('checking how far off the GPS is', () => {
  it('measures the miss in metres and its direction', () => {
    const m = miss(check(1, 3, 4));
    expect(m.off).toBeCloseTo(5, 2); expect(m.e).toBeCloseTo(3, 2); expect(m.n).toBeCloseTo(4, 2);
    expect(bearing(spot, fromLocal(spot, 10, 0))).toBeCloseTo(90, 1);
    expect(turned(350, 10)).toBeCloseTo(20); expect(turned(10, 350)).toBeCloseTo(-20);
  });
  it('averages the readings taken on the spot', () => {
    const r = reading([[2, 0], [4, 0], [3, 1], [3, -1]].map(([e, s], i) => ({ ...fromLocal(spot, e, s), accuracy: 6, time: i })))!;
    expect(miss({ spot, gps: r.gps }).e).toBeCloseTo(3, 1); expect(r.said).toBe(6); expect(r.fixes).toBe(4);
    expect(reading([])).toBeNull();
  });
  it('tells a map placed wrongly from a GPS that wanders', () => {
    const moved = summary([[8, 1], [9, 0], [8, -1], [7, 0], [8, 2], [9, 1]].map(([e, n], i) => check(i, e, n)))!;
    expect(moved.shift!.m).toBeCloseTo(8, 0); expect(moved.scatter).toBeLessThan(2);
    const wanders = summary([[8, 0], [-8, 1], [0, 7], [1, -8], [5, -5], [-6, 5]].map(([e, n], i) => check(i, e, n)))!;
    expect(wanders.shift).toBeNull(); expect(wanders.usual).toBeGreaterThan(6);
    expect(summary([check(1, 8, 0)])!.shift).toBeNull(); // one spot proves nothing
    expect(summary([])).toBeNull();
  });
  it('goes through a file and back, whatever the names', () => {
    const all = [check(1, 3, 4, { who: 'Tan, "Bo"\nLee', turn: -12.5 }), check(2, -1, 2, { who: '=1+1', said: null })], back = fromCsv(toCsv(all));
    expect(back).toHaveLength(2);
    expect(back[0].who).toBe('Tan, "Bo"\nLee'); expect(back[0].turn).toBe(-12.5); expect(back[1].turn).toBeUndefined(); expect(back[1].said).toBeNull(); expect(back[1].who).toBe('=1+1');
    expect(miss(back[0]).off).toBeCloseTo(5, 1);
    expect(toCsv(all)).toContain("'=1+1"); // not a formula for whoever opens it
    expect(() => fromCsv('a,b\n1,2')).toThrow('not a file');
  });
});
