import * as Location from 'expo-location';
import { useEffect, useRef, useState } from 'react';

import type { LatLng } from '../lib/types';

export type LocationState = {
  status: 'starting' | 'ok' | 'denied' | 'unavailable';
  coords: (LatLng & { accuracy: number | null }) | null;
  /** Compass bearing the phone is pointing, degrees clockwise from true north. */
  heading: number | null;
};

/** Live GPS position and compass heading while the screen is open (foreground only). */
export function useLocation(): LocationState {
  const [state, setState] = useState<LocationState>({ status: 'starting', coords: null, heading: null });
  const lastHeading = useRef<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    const subs: { remove(): void }[] = [];

    const setHeading = (h: number) => {
      // The compass fires many times a second; only re-render on a visible change.
      const prev = lastHeading.current;
      if (prev !== null && Math.abs(((h - prev + 540) % 360) - 180) < 3) return;
      lastHeading.current = h;
      setState((s) => ({ ...s, heading: h }));
    };

    (async () => {
      try {
        const perm = await Location.requestForegroundPermissionsAsync();
        if (cancelled) return;
        if (!perm.granted) return setState((s) => ({ ...s, status: 'denied' }));

        const pos = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.BestForNavigation, timeInterval: 1000, distanceInterval: 1 },
          (l) => {
            setState((s) => ({
              ...s,
              status: 'ok',
              coords: { lat: l.coords.latitude, lng: l.coords.longitude, accuracy: l.coords.accuracy },
            }));
          },
        );
        if (cancelled) return pos.remove();
        subs.push(pos);

        // Not every platform has a compass (web browsers, some tablets). The app works without it.
        try {
          const head = await Location.watchHeadingAsync((h) => {
            const deg = h.trueHeading >= 0 ? h.trueHeading : h.magHeading;
            if (deg >= 0) setHeading(deg);
          });
          if (cancelled) return head.remove();
          subs.push(head);
        } catch {
          /* no compass */
        }
      } catch (e) {
        console.warn('Routemaker: location unavailable', e);
        if (!cancelled) setState((s) => ({ ...s, status: 'unavailable' }));
      }
    })();

    return () => {
      cancelled = true;
      subs.forEach((s) => s.remove());
    };
  }, []);

  return state;
}
