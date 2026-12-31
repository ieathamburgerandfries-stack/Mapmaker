/** @jest-environment node */
import fs from 'fs';
import http from 'http';
import type { AddressInfo } from 'net';
import os from 'os';
import path from 'path';

import { orientation, turned } from '../../../tools/check/pictures';
import { casesIn, compare } from '../../../tools/check/cases';
import { parseBackup, portable } from '../backup';
import type { MapDoc } from '../types';
import { madeOf, pooled, uploadsOf } from '../uploads';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const keepMaps = require('../../../tools/keep-maps');
const at = { lat: 1.35, lng: 103.85 }, map = (id: string, more: Partial<MapDoc>): MapDoc => ({ id, name: id, kind: 'outdoor', image: `map-${id}.png`, width: 10, height: 10, controlPoints: [], nodes: [], edges: [], createdAt: 1, takenAt: at, ...more });
const photo = (n: string, more = {}) => ({ image: `map-${n}.jpg`, width: 40, height: 30, takenAt: at, ...more });

test('a map says which photos it was made from, the one it stands on first', () => {
  const m = map('a', { source: { image: 'map-p2.jpg', width: 40, height: 30 }, shots: [photo('p1', { sent: true }), photo('p2')], corners: { quad: [] }, base: { image: 'map-b.jpg', width: 80, height: 60 } });
  expect(portable(m)).toMatchObject({ made: { photos: [{ id: 'map-p2' }, { id: 'map-p1' }], corners: { width: 80 } } });
  expect(JSON.stringify(portable(m))).not.toMatch(/"shots"|"sent"|"source"/);
  // From before every photo was kept: its own, and what others had been joined to.
  expect(uploadsOf({ ...m, shots: undefined }).map((u) => [u.image, !!u.joined])).toEqual([['map-p2.jpg', false], ['map-b.jpg', true]]);
  // Back from a backup it has no photos, but still knows them.
  const back = parseBackup(JSON.stringify({ app: 'mapmaker', version: 1, maps: [portable(m)], pictures: {} })).maps[0];
  expect(madeOf(back)!.photos).toHaveLength(2);
  expect(pooled([photo('1'), photo('2')], [photo('2'), photo('3')])).toHaveLength(3);
});

test('photos reach the computer once each, and maps of one place are also made from all of theirs', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'maps-')), keep = keepMaps(root), s = http.createServer((q, r) => keep(q, r, () => { r.statusCode = 404; r.end(); }));
  await new Promise<void>((ok) => { s.listen(0, '127.0.0.1', ok); });
  const call = (p: string, b?: object, h: Record<string, string> = { 'X-Mapmaker': '1' }) => fetch(`http://127.0.0.1:${(s.address() as AddressInfo).port}/mapmaker/${p}`, { method: b ? 'POST' : 'GET', body: b && JSON.stringify(b), headers: h });
  const put = (m: MapDoc) => call(`maps/${m.id}`, { app: 'mapmaker', maps: [portable(m)], folders: [], pictures: {} });
  try {
    for (const [id, p, n] of [['one', 'A', 1], ['two', 'B', 2], ['copy', 'A', 3]] as const) { expect((await put(map(id, { shots: [photo(id)], createdAt: n }))).status).toBe(200); expect((await call(`photos/map-${id}`, { type: 'jpg', data: btoa(p) })).status).toBe(200); }
    await put(map('far', { shots: [photo('far')], takenAt: { lat: 1.4, lng: 103.9 } }));
    await put(map('old', {}));
    expect(await (await call('photos')).json()).toEqual(['map-one', 'map-two', 'map-copy']);
    expect(fs.readdirSync(path.join(root, 'photos')).filter((f) => f.endsWith('.jpg'))).toHaveLength(2);
    expect((await call('photos/map-x', { type: 'exe', data: 'QQ==' })).status).toBe(400);
    expect((await call('photos/..%2Fx', { type: 'jpg', data: 'QQ==' })).status).toBe(400);
    expect((await call('photos', undefined, {})).status).toBe(403);
    const { cases, without } = casesIn(root);
    expect(cases.map((c) => [c.id, c.photos.length])).toEqual([['one', 1], ['two', 1], ['all-one', 2]]);
    expect(without.sort()).toEqual(['far', 'old']); // its photo has not come yet; it has none
  } finally {
    await new Promise((ok) => { s.close(ok); s.closeAllConnections(); });
    fs.rmSync(root, { recursive: true });
  }
});

test('better and worse are told by what can be measured', () => {
  const r = { id: 'a', name: 'a', photos: 1, place: 'park', centre: at, roads: { on: 0.9, median: 4 }, circle: true, size: [10, 10] as [number, number] };
  expect(compare(r, r, 0).verdict).toBe('same');
  expect(compare(r, { ...r, roads: { on: 0.9, median: 2 } }, 0).verdict).toBe('better');
  expect(compare(r, { ...r, place: 'not placed', centre: undefined, roads: undefined }, 0)).toMatchObject({ verdict: 'worse', why: ['no longer placed'] });
  expect(compare(r, { ...r, place: 'could not look', offline: true, centre: undefined }, 0).verdict).toBe('same');
  expect(compare(r, { ...r, circle: false }, 0).verdict).toBe('changed');
});

test('photos are turned the way the phone notes', () => {
  const jpg = (o: number) => Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, o, 0, 0, 0, 0, 0, 0, 0xff, 0xda, 0, 0]);
  expect([1, 6, 8].map((o) => orientation(jpg(o)))).toEqual([1, 6, 8]);
  // Two pixels side by side, A B. Turned by a quarter to the right, A is above B; to the left, below.
  const r = { w: 2, h: 1, data: Uint8ClampedArray.from([1, 1, 1, 255, 2, 2, 2, 255]) }, look = (o: number) => { const t = turned(r, jpg(o)); return [t.w, t.h, t.data[0], t.data[4]]; };
  expect([look(1), look(3), look(6), look(8)]).toEqual([[2, 1, 1, 2], [2, 1, 2, 1], [1, 2, 1, 2], [1, 2, 2, 1]]);
});
