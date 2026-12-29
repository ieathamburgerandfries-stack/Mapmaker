/**
 * How results cross between the app and the page its engine runs in: as text, the only thing that fits through. Bytes go
 * separately, as base64, in pieces; grids of small numbers as runs, since long stretches of them are alike.
 */
export type Packed = { json: string; bins: string[] };

export function base64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x6000) s += btoa(String.fromCharCode(...b.subarray(i, i + 0x6000))); // 0x6000 is a multiple of 3: the pieces join up
  return s;
}
export function bytes(s: string): Uint8Array {
  const bin = atob(s), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function pack(value: unknown): Packed {
  const bins: string[] = [];
  const json = JSON.stringify(value ?? null, (_k, v) => {
    if (v instanceof Uint8Array) return { $bin: bins.push(base64(v)) - 1 };
    if (v instanceof Int16Array) { const runs: number[] = []; for (let i = 0; i < v.length; ) { let n = 1; while (i + n < v.length && v[i + n] === v[i]) n++; runs.push(v[i], n); i += n; } return { $runs: runs, n: v.length }; }
    return v;
  });
  return { json, bins };
}
/** `raw`: leave bytes as base64, for writing to a file as they are. */
export function unpack<T>({ json, bins }: Packed, raw = false): T {
  return JSON.parse(json, (_k, v) => {
    if (v && typeof v === 'object') {
      if (typeof v.$bin === 'number') return raw ? bins[v.$bin] : bytes(bins[v.$bin]);
      if (Array.isArray(v.$runs)) { const out = new Int16Array(v.n); for (let i = 0, at = 0; i < v.$runs.length; i += 2) { out.fill(v.$runs[i], at, at + v.$runs[i + 1]); at += v.$runs[i + 1]; } return out; }
    }
    return v;
  });
}
/** Largest piece of text sent at once. */
export const PIECE = 1 << 20;
