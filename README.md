# Routemaker

Turn a picture of any map into a live map. Photograph a theme-park map, a trail board or a
mall floor plan, tell Routemaker where two spots on it are in the real world, and it shows
where you are, which way you are facing, and a route to wherever you tap.

![Navigate, Calibrate and Paths screens](docs/screens.png)

Built with Expo (React Native + TypeScript), so one codebase runs on iOS and Android.

## What it does

| Requirement | How it works |
| --- | --- |
| Take in pictures of maps and floor plans | Take a photo or choose one from the library. The image is copied into app storage; each map is tagged *Outdoor map* or *Floor plan*. |
| Take in the user's GPS position | `expo-location`, foreground only, highest accuracy. |
| Show live position and facing direction on the picture | **Calibrate**: pin 2 or more spots on the picture to real coordinates (stand there, or paste `lat, lng`). Routemaker fits the picture to the world and draws a blue dot, an accuracy halo and a compass cone. |
| Optimise a route to a chosen point | **Paths**: trace the walkways once. Routing is shortest-path (Dijkstra) over that network, joining it at the nearest point of the nearest path. Without paths, the route is a straight line. |
| Show the route and progress along it | The remaining route is blue and the walked part grey, with distance left, walking time and a progress bar. Stray off the route and it re-plans from where you are. |

## Run it

```bash
npm install
npx expo start        # then scan the QR code with Expo Go (Android) or the Camera app (iOS)
```

Every native module used is included in Expo Go, so no build is needed to try it on a phone.
`npm run web` opens it in a browser (no compass there, and pinch needs a touch screen; use the + and − buttons).

`docs/sample-map.png` is a made-up park map for trying the app at a desk: add it, then tap
anywhere and choose **I'm here** to place yourself by hand.

Checks: `npm run typecheck`, `npm run lint`, `npm test`.

## Using it

1. **Add a map.** *Take photo* or *Choose picture*. Shoot printed maps straight-on; a strongly
   angled photo cannot be fully corrected.
2. **Calibrate.** Tap a spot you can find in real life, then either stand there and press
   *I'm standing here*, or paste its coordinates (long-press the spot in Google or Apple Maps
   to copy them). Repeat for a second spot as far from the first as you can.
   - 2 or 3 pins: the picture is rotated, scaled and shifted to fit.
   - 4 or more, spread out: stretch and skew are corrected too, which helps with illustrated
     maps that are not drawn to scale.
   - The panel shows the scale and the pin error, so you can see whether the fit is good.
3. **Trace paths** (optional, needed for routes that follow walkways). Tap along a walkway;
   tap an existing point to continue from it or to close a loop; tap a line to add a junction.
4. **Navigate.** Tap a destination and press *Route here*.

## What to know before testing on phones

- **GPS is poor indoors.** For floor plans, expect the dot to drift or jump. *I'm here*
  (tap the map, choose it) places you by hand and routing works from there. Real indoor
  positioning needs Wi-Fi/BLE beacons or similar and is not in this version.
- **One picture is one level.** Multi-storey buildings are separate maps for now; there is
  no routing between floors.
- **Calibration quality is the accuracy ceiling.** GPS is good to about 5 m outdoors, so pins
  20 m apart give a shaky fit; pins 200 m apart give a steady one.
- **Paths are drawn by hand.** Routemaker does not yet detect walkways from the picture.
- **Foreground only.** Position updates stop when the app is in the background.
- **Not yet run on a physical device.** The logic is unit-tested and the whole flow has been
  driven in a browser with simulated GPS (routing, progress, re-routing, pan, pinch, taps).
  The camera, the photo picker, real GPS and the compass cone need a phone to verify.

## Code map

```
App.tsx                      two screens: map list, one map
src/lib/                     pure logic, no React (unit-tested)
  geo.ts                     distances, local metres <-> lat/lng, formatting
  georef.ts                  fit picture <-> world from control points (least squares)
  routing.ts                 snap to network + Dijkstra
  polyline.ts                progress along a route
src/components/MapCanvas.tsx pan / pinch / tap picture with an SVG overlay
src/screens/                 LibraryScreen (add, list), MapScreen (navigate, calibrate, paths)
src/hooks/useLocation.ts     GPS + compass
src/store.ts                 maps saved to AsyncStorage, images to the document directory
```

`AGENTS.md` is Expo's guidance file for AI coding tools; it came with the project template.

## Ideas for later

Walkway detection from the picture, perspective correction for angled photos, multi-floor
buildings with stairs and lifts, named places and search, turn-by-turn prompts, sharing a
calibrated map with other people.
