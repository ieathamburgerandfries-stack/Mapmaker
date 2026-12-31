/** @jest-environment node */
import { createHash } from 'crypto';
import fs from 'fs';
import type { AddressInfo } from 'net';
import os from 'os';
import path from 'path';

import { findComputer, hostOf, pair, proofOf } from '../pair';
import { sha256 } from '../sha256';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { sync } = require('../../../tools/sync');

test('sha256 is the standard one', () => {
  for (const t of ['', 'abc', 'Bishan é 碧山', 'x'.repeat(55), 'x'.repeat(56), 'x'.repeat(200)]) expect(sha256(t)).toBe(createHash('sha256').update(t).digest('hex'));
});

test('only a paired phone gets its maps onto the computer', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'maps-')), s = sync(root);
  await new Promise<void>((ok) => { s.server.listen(0, '127.0.0.1', ok); });
  const host = `127.0.0.1:${(s.server.address() as AddressInfo).port}`, url = `http://${host}/mapmaker/maps/m1`;
  const body = JSON.stringify({ app: 'mapmaker', version: 1, savedAt: 1, folders: [], maps: [{ id: 'm1', name: 'Park', width: 1, height: 1 }], pictures: { m1: { type: 'png', data: 'QUJD' } } });
  const post = (headers: Record<string, string>) => fetch(url, { method: 'POST', body, headers: { 'X-Mapmaker': '1', ...headers } });
  try {
    await expect(pair(host, '000000')).rejects.toThrow('No code');
    const code = s.newCode() as string;
    await expect(pair(host, code === '111111' ? '222222' : '111111')).rejects.toThrow('not the code');
    const me = { ...(await pair(host, code)), hosts: [host] };
    await expect(pair(host, code)).rejects.toThrow('No code'); // one phone for each code
    expect(await findComputer(me)).toBe(`http://${host}`);
    expect(await findComputer({ ...me, key: 'another' })).toBeNull(); // not the computer it was paired with
    expect((await post({})).status).toBe(403);
    expect((await post(proofOf({ ...me, key: 'guess' }, 'POST', '/mapmaker/maps/m1'))).status).toBe(403);
    expect((await post(proofOf(me, 'POST', '/mapmaker/maps/m2'))).status).toBe(403);
    expect((await post(proofOf(me, 'POST', '/mapmaker/maps/m1'))).status).toBe(200);
    expect(fs.readFileSync(path.join(root, 'Park [m1]', 'picture.png'), 'utf8')).toBe('ABC');
  } finally {
    await new Promise((ok) => { s.server.close(ok); s.server.closeAllConnections(); });
    fs.rmSync(root, { recursive: true });
  }
});

test('only addresses on a home network are taken', () => {
  expect(hostOf(' http://192.168.1.20/ ')).toBe('192.168.1.20');
  expect(hostOf('My-Mac.local')).toBe('My-Mac.local');
  expect(hostOf('example.com')).toBeNull();
  expect(hostOf('8.8.8.8')).toBeNull();
});
