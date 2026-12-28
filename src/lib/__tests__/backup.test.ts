import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';

import { merge, parseBackup } from '../backup';
import type { MapDoc } from '../types';

const map = (id: string, changedAt: number, extra: Partial<MapDoc> = {}): MapDoc =>
  ({ id, name: `Map ${id}`, kind: 'outdoor', image: `map-${id}.jpg`, width: 10, height: 10, controlPoints: [], nodes: [], edges: [], createdAt: 1, changedAt, ...extra });
const file = (maps: MapDoc[], folders = [{ id: 'f1', name: 'Parks' }]) =>
  ({ app: 'mapmaker', version: 1, savedAt: 5, folders, maps, pictures: Object.fromEntries(maps.map((m) => [m.id, { type: 'jpg', data: Buffer.from(`pic ${m.id}`).toString('base64') }])) });

describe('restoring', () => {
  test('adds what is missing, keeps the newer of two, removes nothing', () => {
    const now = { maps: [map('a', 10), map('b', 10), map('mine', 10)], folders: [] };
    const m = merge(now, parseBackup(JSON.stringify(file([map('a', 5, { name: 'old' }), map('b', 20, { name: 'newer' }), map('c', 1, { folder: 'f1' })]))));
    expect(m.maps.map((x) => x.name)).toEqual(['Map a', 'newer', 'Map mine', 'Map c']);
    expect(m).toMatchObject({ take: ['b', 'c'], added: 1, folders: [{ id: 'f1' }] });
  });
  test('a folder of the same name is reused, and a missing one is dropped', () => {
    const m = merge({ maps: [], folders: [{ id: 'x', name: 'Parks' }] }, parseBackup(JSON.stringify(file([map('a', 1, { folder: 'f1' }), map('b', 1, { folder: 'gone' })]))));
    expect(m.folders).toHaveLength(1);
    expect(m.maps.map((x) => x.folder)).toEqual(['x', undefined]);
  });
  test('refuses what is not a backup, and ids that could reach other files', () => {
    expect(() => parseBackup('{"app":"mapmaker","ver')).toThrow(/incomplete/);
    expect(() => parseBackup('{"a":1}')).toThrow(/not a Mapmaker backup/);
    expect(() => parseBackup(JSON.stringify({ ...file([map('a', 1)]), version: 2 }))).toThrow(/newer version/);
    expect(() => parseBackup(JSON.stringify(file([map('../../x', 1)])))).toThrow(/No usable maps/);
  });
});

describe('the copy on the computer', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'keep-'));
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const keep = require('../../../tools/keep-maps')(root);
  const server = http.createServer((q, r) => keep(q, r, () => { r.statusCode = 418; r.end(); }));
  let port = 0;
  beforeAll(() => new Promise<void>((ok) => { server.listen(0, () => { port = (server.address() as { port: number }).port; ok(); }); }));
  afterAll(() => { server.close(); fs.rmSync(root, { recursive: true }); });
  const call = (at: string, body?: unknown, headers: Record<string, string> = {}) => new Promise<{ code: number; json: any }>((ok, no) => {
    const q = http.request({ port, path: at, method: body ? 'POST' : 'GET', headers: { host: `192.168.1.5:${port}`, 'x-mapmaker': '1', ...headers } }, (r) => {
      let t = ''; r.on('data', (d) => (t += d)); r.on('end', () => ok({ code: r.statusCode!, json: t ? JSON.parse(t) : null }));
    });
    q.on('error', no); q.end(body ? JSON.stringify(body) : undefined);
  });

  test('keeps a map, follows a rename, keeps the version before, and gives it back whole', async () => {
    expect((await call('/mapmaker/maps/a', file([map('a', 1, { name: 'Bishan / Level 1', folder: 'f1' })]))).code).toBe(200);
    expect((await call('/mapmaker/maps/a', file([map('a', 2, { name: 'Bishan', folder: 'f1' })]))).code).toBe(200);
    expect(fs.readdirSync(root)).toEqual(['Bishan [a]']);
    expect(fs.readdirSync(path.join(root, 'Bishan [a]')).sort()).toEqual(['map.json', 'map.previous.json', 'picture.jpg']);
    expect((await call('/mapmaker/maps')).json).toEqual([{ id: 'a', name: 'Bishan', changedAt: 2 }]);
    const back = parseBackup(JSON.stringify((await call('/mapmaker/maps/a')).json));
    expect(back.maps[0]).toMatchObject({ name: 'Bishan', folder: 'f1' });
    expect(Buffer.from(back.pictures.a.data, 'base64').toString()).toBe('pic a');
  });
  test('stays inside its folder and answers only the app, at home', async () => {
    expect((await call('/mapmaker/maps/..%2F..%2Fx', file([map('x', 1)]))).code).toBe(400);
    expect((await call('/mapmaker/maps/b', file([map('a', 1)]))).code).toBe(400);
    expect((await call('/mapmaker/maps', undefined, { host: 'abc.exp.direct' })).code).toBe(403);
    expect((await call('/mapmaker/maps', undefined, { 'x-forwarded-for': '1.2.3.4' })).code).toBe(403);
    expect((await call('/mapmaker/maps', undefined, { 'x-mapmaker': '' })).code).toBe(403);
    expect((await call('/index.bundle')).code).toBe(418);
  });
});
