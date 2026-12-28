/**
 * One system screen at a time: the photo picker, the camera, the file chooser, the share sheet.
 *
 * While the app is busy with a picture, taps wait in a queue and arrive together afterwards. Two of them on "Choose
 * picture" used to open the picker twice. iOS shows one, and the picker keeps track of only the last request, so neither the
 * tick nor the cross in the one on show did anything. Now every further request is ignored while one is open.
 */
const BEAT = 250;
let open: { stop: () => void; /** Since when the app has answered without delay. */ calm: () => number } | null = null;

/** Runs `show` unless a system screen is open already; then it answers null. */
export async function once<T>(show: () => Promise<T>): Promise<T | null> {
  if (open) {
    // Taps cannot reach the app through a screen that covers it. One that arrives while the app has not been busy for
    // a while is therefore a real one: that screen never appeared, or was lost. Without this, no picker would open again.
    if (Date.now() - open.calm() < 1500) return null;
    open.stop();
  }
  let last = Date.now(), since = last;
  // A late beat means the app was busy. Asked right after such a stretch, before the beat itself, the answer must be the same.
  const beat = () => { const now = Date.now(); if (now - last > BEAT * 2.5) since = now; last = now; return since; };
  const timer = setInterval(beat, BEAT), mine = { stop: () => clearInterval(timer), calm: beat };
  open = mine;
  try {
    return await show();
  } finally {
    mine.stop();
    if (open === mine) open = null;
  }
}
