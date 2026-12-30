import { carry } from '../carry';
import type { MapDoc } from '../types';

const doc = (o: Partial<MapDoc>): MapDoc => ({ id: 'a', name: 'A', image: 'a.jpg', width: 1000, height: 800, controlPoints: [], nodes: [], edges: [], ...o }) as MapDoc;

test('what was put on the first picture lands on the same spot of the final one', () => {
  // First the whole straightened photo at 1000 across; then the same cut 50, 40 in, and twice as large.
  const m = doc({ controlPoints: [{ id: 'p', px: { x: 250, y: 140 }, geo: { lat: 1.3, lng: 103.8 } }], nodes: [{ id: 'n', x: 50, y: 40 }], metersPerPx: 2, from: { x: 0, y: 0, k: 1, w: 1000 } });
  const to = { x: 50, y: 40, k: 2, w: 1000 }, c = carry(m, to);
  expect(c.controlPoints[0].px).toEqual({ x: 400, y: 200 });
  expect(c.nodes[0]).toMatchObject({ x: 0, y: 0 });
  expect(c.metersPerPx).toBe(1);
  // And back again.
  const back = carry({ ...m, ...c } as MapDoc, m.from!);
  expect(back.controlPoints[0].px).toEqual(m.controlPoints[0].px);
  expect(back.metersPerPx).toBe(2);
});
