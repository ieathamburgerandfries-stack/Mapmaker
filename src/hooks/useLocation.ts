import * as Location from 'expo-location';
import { useEffect, useState } from 'react';

import { blendAngle, chooseHeading, Fix, PositionFilter } from '../lib/filter';
import type { LatLng } from '../lib/types';

export type LocationState = {
  status: 'starting' | 'ok' | 'denied' | 'unavailable';
  /** Smoothed position. `accuracy` is the filter's own estimate of its error radius, in metres. */
  coords: (LatLng & { accuracy: number | null }) | null;
  /** The latest unsmoothed fix, for averaging while standing on a calibration spot. */
  raw: Fix | null;
  /** Which way the user is facing, degrees clockwise from true north. */
  heading: number | null;
  /** Where `heading` came from: the compass, or the direction of travel while walking. */
  headingSource: 'compass' | 'course' | 'none';
  /** The compass's own confidence, 0 (none) to 3 (high); null if there is no compass. */
  compassAccuracy: number | null;
};

const NOTHING: LocationState = { status: 'starting', coords: null, raw: null, heading: null, headingSource: 'none', compassAccuracy: null };
let recent: { at: number; state: LocationState } | null = null;

/** Live, smoothed GPS position and facing direction while the screen is open (foreground only). `calm`: the direction matters little, and is passed on about once a second; each time redraws the screen. */
export function useLocation(calm = false): LocationState {
  // Stepping from one map to another starts this afresh. Begin from a moments-old position rather than none.
  const [state, setState] = useState<LocationState>(() => (recent && Date.now() - recent.at < 15000 ? recent.state : NOTHING));
  useEffect(() => {
    if (state.raw) recent = { at: state.raw.time, state: { ...state, raw: null } };
  }, [state]);

  useEffect(() => {
    let cancelled = false;
    const subs: { remove(): void }[] = [];
    const filter = new PositionFilter();
    let compass: number | null = null;
    let compassAccuracy: number | null = null;
    let last: Fix | null = null;
    let shown: number | null = null, told = 0;

    /** Works out the facing direction from the freshest compass and GPS readings. */
    const facing = () => {
      const pick = chooseHeading({ compass, compassAccuracy, course: last?.course, speed: last?.speed });
      // Only re-render on a visible change: the compass fires many times a second.
      const moved = pick.heading !== null && (shown === null || Math.abs(((pick.heading - shown + 540) % 360) - 180) >= 2);
      if (moved) shown = pick.heading;
      return { heading: shown, headingSource: pick.source, changed: moved };
    };

    (async () => {
      try {
        const perm = await Location.requestForegroundPermissionsAsync();
        if (cancelled) return;
        if (!perm.granted) return setState((s) => ({ ...s, status: 'denied' }));

        const pos = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.BestForNavigation, timeInterval: 1000, distanceInterval: 0 },
          (l) => {
            last = {
              lat: l.coords.latitude, lng: l.coords.longitude, accuracy: l.coords.accuracy,
              time: l.timestamp, course: l.coords.heading, speed: l.coords.speed,
            };
            const est = filter.update(last);
            const f = facing();
            setState((s) => ({ ...s, status: 'ok', coords: est, raw: last, heading: f.heading, headingSource: f.headingSource, compassAccuracy }));
          },
        );
        if (cancelled) return pos.remove();
        subs.push(pos);

        // Not every platform has a compass (web browsers, some tablets). The app works without it.
        try {
          const head = await Location.watchHeadingAsync((h) => {
            const deg = h.trueHeading >= 0 ? h.trueHeading : h.magHeading;
            if (!(deg >= 0)) return;
            compass = blendAngle(compass, deg, 0.35); // light smoothing against needle jitter
            const accChanged = compassAccuracy !== h.accuracy;
            compassAccuracy = h.accuracy;
            const f = facing();
            if (calm && Date.now() - told < 1000) return;
            if (f.changed || accChanged) { told = Date.now(); setState((s) => ({ ...s, heading: f.heading, headingSource: f.headingSource, compassAccuracy })); }
          });
          if (cancelled) return head.remove();
          subs.push(head);
        } catch {
          /* no compass */
        }
      } catch (e) {
        console.warn('Mapmaker: location unavailable', e);
        if (!cancelled) setState((s) => ({ ...s, status: 'unavailable' }));
      }
    })();

    return () => {
      cancelled = true;
      subs.forEach((s) => s.remove());
    };
  }, [calm]);

  return state;
}
