import { once } from '../../once';

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());
const never = () => new Promise<string>(() => {});

test('a second request while one is open is ignored, and later ones work', async () => {
  let close: (v: string) => void = () => {};
  const first = once(() => new Promise<string>((r) => { close = r; })), show = jest.fn(async () => 'b');
  expect(await once(show)).toBeNull();
  expect(show).not.toHaveBeenCalled();
  close('a');
  expect(await first).toBe('a');
  expect(await once(show)).toBe('b');
});
test('taps queued behind a long stretch of work are ignored too', async () => {
  void once(never);
  jest.setSystemTime(Date.now() + 9000); // busy for nine seconds: no timer ran
  const show = jest.fn(async () => 'b');
  expect(await once(show)).toBeNull(); // before any timer has had its turn
  jest.advanceTimersByTime(250);
  expect(await once(show)).toBeNull();
  jest.advanceTimersByTime(3000); // calm, and yet a tap: nothing is covering the app
  expect(await once(show)).toBe('b');
});
test('a failure lets go', async () => {
  await expect(once(async () => { throw new Error('no camera'); })).rejects.toThrow('no camera');
  expect(await once(async () => 1)).toBe(1);
});
