import { execFileSync } from 'child_process';
import path from 'path';

import { pack, unpack } from '../../engine/wire';

describe('the engine', () => {
  it('sends pictures and grids across as text, and gets them back as they were', () => {
    const v = { a: new Uint8Array([0, 255, 7, 9, 200]), grid: new Int16Array([3, 3, 3, -1, -1, 0]), n: [1, { x: 2.5 }], none: null };
    expect(unpack(pack(v))).toEqual(v);
    expect(unpack<{ a: string }>(pack(v), true).a).toBe(Buffer.from(v.a).toString('base64'));
  });
  it('has a page that was made from the code as it is now', () => {
    execFileSync('node', [path.join(__dirname, '../../../tools/engine.js'), '--check'], { stdio: 'pipe' });
  });
});
