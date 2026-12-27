import { fromLocal, toLocal } from './geo';
import type { LatLng } from './types';

export type Fix = LatLng & {
  /** 68% radius in metres, as reported by the phone. */
  accuracy: number | null;
  /** Milliseconds. */
  time: number;
  /** Direction of travel from GPS, degrees from north, if the phone reports one. */
  course?: number | null;
  /** Metres per second. */
  speed?: number | null;
};

/**
 * Steadies raw GPS. Each new fix is blended with the running estimate in
 * proportion to how much each can be trusted: a fix with a 4 m radius moves the
 * dot a lot, one with a 40 m radius barely at all. Between fixes the estimate
 * grows less certain at walking pace, so the dot still follows real movement.
 * (A one-dimensional Kalman filter applied to the position.)
 */
export class PositionFilter {
  private est: LatLng | null = null;
  private variance = 0; // metres squared
  private time = 0;
  /** How fast the user can plausibly be moving, metres per second. */
  constructor(private pace = 2) {}

  update(fix: Fix): LatLng & { accuracy: number } {
    const acc = Math.max(fix.accuracy ?? 25, 2);
    if (!this.est || fix.time - this.time > 30000) {
      this.est = { lat: fix.lat, lng: fix.lng };
      this.variance = acc * acc;
    } else {
      const dt = Math.max(0, fix.time - this.time) / 1000;
      const pace = Math.max(this.pace, fix.speed ?? 0);
      this.variance += dt * pace * pace;
      const k = this.variance / (this.variance + acc * acc);
      const { e, s } = toLocal(this.est, fix);
      this.est = fromLocal(this.est, k * e, k * s);
      this.variance *= 1 - k;
    }
    this.time = fix.time;
    return { ...this.est, accuracy: Math.sqrt(this.variance) };
  }

  reset() {
    this.est = null;
  }
}

/** Moves `prev` a fraction `alpha` of the way to `next` round the compass (handles 359 -> 1). */
export function blendAngle(prev: number | null, next: number, alpha: number): number {
  if (prev === null) return next;
  const diff = ((next - prev + 540) % 360) - 180;
  return (prev + alpha * diff + 360) % 360;
}

/**
 * Which way is the user facing? The compass says where the phone points and is
 * right when standing still, but is thrown off by metal and magnets. GPS course
 * says where the user is travelling and is right only when moving. Use the
 * course when clearly walking and the compass is unsure; the compass otherwise.
 * `compassAccuracy` is expo-location's 0 (none) .. 3 (high).
 */
export function chooseHeading(o: {
  compass: number | null;
  compassAccuracy: number | null;
  course: number | null | undefined;
  speed: number | null | undefined;
}): { heading: number | null; source: 'compass' | 'course' | 'none' } {
  const moving = (o.speed ?? 0) > 1.0 && o.course != null && o.course >= 0;
  const compassGood = o.compass !== null && (o.compassAccuracy ?? 0) >= 2;
  if (moving && !compassGood) return { heading: o.course!, source: 'course' };
  if (o.compass !== null) return { heading: o.compass, source: 'compass' };
  if (moving) return { heading: o.course!, source: 'course' };
  return { heading: null, source: 'none' };
}

/** Accuracy-weighted average of several fixes taken while standing still (for calibration pins). */
export function averageFixes(fixes: Fix[]): (LatLng & { accuracy: number }) | null {
  if (!fixes.length) return null;
  let sw = 0, e = 0, s = 0;
  const o = fixes[0];
  for (const f of fixes) {
    const w = 1 / Math.max(f.accuracy ?? 25, 2) ** 2;
    const l = toLocal(o, f);
    sw += w; e += w * l.e; s += w * l.s;
  }
  // Fixes a second apart share most of their error, so averaging helps less than 1/sqrt(n) suggests.
  const best = Math.min(...fixes.map((f) => Math.max(f.accuracy ?? 25, 2)));
  return { ...fromLocal(o, e / sw, s / sw), accuracy: best / Math.sqrt(Math.min(fixes.length, 3)) };
}
