import { sha256 } from './sha256';

/** The one computer this phone copies its maps to (see tools/sync.js). */
export type Paired = { id: string; key: string; /** Where it was last, and by what name it can be found again. */ hosts: string[] };
type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
const PORT = 8788;

const at = (host: string) => `http://${host.includes(':') ? host : `${host}:${PORT}`}`;
/** An answer within `ms`, or an error. */
export const within = <T>(p: Promise<T>, ms: number): Promise<T> => new Promise((ok, no) => { const t = setTimeout(() => no(new Error('No answer.')), ms); p.then((v) => { clearTimeout(t); ok(v); }, (e) => { clearTimeout(t); no(e); }); });

/** What the user typed, as a host: only addresses on a home network. */
export function hostOf(text: string): string | null {
  const t = text.trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
  return /^(10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|127\.0\.0\.1|[\w-]+\.local)(:\d+)?$/i.test(t) ? t : null;
}

export async function pair(address: string, code: string, get: Fetch = fetch): Promise<Paired> {
  const host = hostOf(address);
  if (!host) throw new Error('That does not look like the address the computer shows, such as 192.168.1.20.');
  let r: Response;
  try { r = await within(get(`${at(host)}/mapmaker/pair`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: code.replace(/\D/g, '') }) }), 8000); } catch {
    throw new Error('The computer did not answer. Is it awake, on the same Wi-Fi, and has npm run sync been run on it? If the phone asked about devices on your local network, that has to be allowed.');
  }
  const b = (await r.json()) as { id?: string; key?: string; name?: string; error?: string };
  if (!r.ok || !b.id || !b.key) throw new Error(b.error ?? 'The computer said no.');
  return { id: b.id, key: b.key, hosts: [...new Set([host, ...(b.name && hostOf(b.name) ? [b.name] : [])])] };
}

/** Finds the computer, and makes sure it is the right one before anything is sent. Null: not here now. */
export async function findComputer(p: Paired, get: Fetch = fetch): Promise<string | null> {
  for (const host of p.hosts) {
    const n = sha256(`${p.key}|${Date.now()}|${Math.random()}`).slice(0, 32);
    try {
      const r = await within(get(`${at(host)}/mapmaker/who?phone=${p.id}&n=${n}`), 4000);
      if (r.ok && ((await r.json()) as { proof?: string }).proof === sha256(`${p.key}|${n}|computer|${p.key}`)) return at(host);
    } catch { /* not there */ }
  }
  return null;
}

/** The headers that show a request comes from this phone. */
export function proofOf(p: Paired, method: string, path: string): Record<string, string> {
  const time = String(Date.now());
  return { 'X-Mapmaker-Phone': p.id, 'X-Mapmaker-Time': time, 'X-Mapmaker-Proof': sha256(`${p.key}|${time}|${method}|${path}|${p.key}`) };
}
