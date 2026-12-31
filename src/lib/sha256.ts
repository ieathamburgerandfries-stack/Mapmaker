/** SHA-256 of a text, in hex. Written out because Expo Go's own version needs one more package, and this is all that is asked of it. */
export function sha256(text: string): string {
  const s = unescape(encodeURIComponent(text)), n = s.length, words = new Uint32Array((((n + 8) >> 6) + 1) * 16), w = new Uint32Array(64);
  for (let i = 0; i < n; i++) words[i >> 2] |= s.charCodeAt(i) << (24 - (i % 4) * 8);
  words[n >> 2] |= 0x80 << (24 - (n % 4) * 8);
  words[words.length - 1] = n * 8;
  const h = Uint32Array.from(START), turn = (v: number, k: number) => (v >>> k) | (v << (32 - k));
  for (let at = 0; at < words.length; at += 16) {
    for (let i = 0; i < 64; i++) {
      if (i < 16) { w[i] = words[at + i]; continue; }
      const a = w[i - 15], b = w[i - 2];
      w[i] = w[i - 16] + w[i - 7] + (turn(a, 7) ^ turn(a, 18) ^ (a >>> 3)) + (turn(b, 17) ^ turn(b, 19) ^ (b >>> 10));
    }
    let [a, b, c, d, e, f, g, z] = h;
    for (let i = 0; i < 64; i++) {
      const t = (z + (turn(e, 6) ^ turn(e, 11) ^ turn(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0, u = ((turn(a, 2) ^ turn(a, 13) ^ turn(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      z = g; g = f; f = e; e = (d + t) | 0; d = c; c = b; b = a; a = (t + u) | 0;
    }
    [a, b, c, d, e, f, g, z].forEach((v, i) => { h[i] += v; });
  }
  return [...h].map((v) => v.toString(16).padStart(8, '0')).join('');
}
// The first 32 bits of the fractional parts of the cube roots (and square roots) of the first primes, as the standard has it.
const primes: number[] = [];
for (let i = 2; primes.length < 64; i++) if (primes.every((p) => i % p)) primes.push(i);
const part = (v: number) => Math.floor((v - Math.floor(v)) * 2 ** 32);
const K = primes.map((p) => part(Math.cbrt(p))), START = primes.slice(0, 8).map((p) => part(Math.sqrt(p)));
