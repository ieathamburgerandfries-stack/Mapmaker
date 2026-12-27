# Routemaker

Turn a picture of any map into a live map. Photograph a theme-park map, a trail board or a
mall floor plan, tell Routemaker where two spots on it are in the real world, and it shows
where you are, which way you are facing, and a route to wherever you tap.

![Navigate, Calibrate and Paths screens](docs/screens.png)

Built with Expo (React Native + TypeScript), so one codebase runs on iOS and Android.

## What it does

| Requirement | How it works |
| --- | --- |
| Take in pictures of maps and floor plans | Take a photo or choose one from the library. Each map is tagged *Outdoor map* or *Floor plan*. |
| Angled photos | **Straighten**: drag four handles onto the map's corners and the picture is re-projected as if photographed square-on. |
| Faded or yellowed maps | **Restore colours**: stretches each colour channel back to full range and lifts saturation. |
| Take in the user's GPS position | `expo-location`, foreground only, highest accuracy, then smoothed (see below). |
| Show live position and facing direction | **Calibrate** ties the picture to the world, by pins or automatically against OpenStreetMap. A blue dot, accuracy halo and facing cone are drawn on the picture. |
| Walkway detection | **Paths → Detect from picture**: tap a walkway; everything in that colour is followed and turned into an editable path network. |
| Maps partly covered (moss, stickers, wear) | Detected paths that stop dead are joined to the path they most plausibly continued into (dashed lines). |
| Optimise a route and show progress | Shortest path over the network; walked part grey, distance and time left, re-plans if you stray. |

![Detect walkways, align with OpenStreetMap, straighten, result](docs/screens-2.png)

## How the position is made accurate

Position and facing accuracy is the priority of this version. Five things contribute:

1. **GPS smoothing.** Fixes are blended by how much each can be trusted (a Kalman filter on
   position), so one wild fix with a 100 m radius barely moves the dot.
2. **Snap to paths.** People walk on walkways. When GPS puts you within its own error radius of
   one, the dot is shown on it, which removes most sideways wobble. Toggle it in the status bar.
3. **Averaged pins.** *I'm standing here* collects five seconds of GPS and takes the
   accuracy-weighted average instead of a single reading.
4. **Alignment with OpenStreetMap.** With one rough pin and the detected walkways, Routemaker
   fetches the real footpaths nearby and slides, turns and scales the picture until its walkways
   sit on them, then allows a little stretch. The proposal is drawn over the picture (purple) with
   a match score for you to accept or discard.
5. **Facing direction.** The compass is smoothed; when it reports low confidence and you are
   walking, the direction of travel from GPS is used instead, and the status bar says which.

### Why OpenStreetMap and not Google Maps

Google's Maps Platform terms do not allow this use: content may not be extracted for use outside
Google's services, new content may not be derived from it (tracing roads is the example Google
gives), and it may not be used alongside a non-Google map, which a park's own map is.
OpenStreetMap publishes footpaths as open data, free to query, with credit
("© OpenStreetMap contributors", shown wherever the paths are drawn). Coverage of footpaths
inside parks is often good; inside buildings it is thin, so this helps outdoor maps most.

### About document scanners

The scan feature in Google Drive (ML Kit's document scanner on Android; VisionKit on iOS) does the
same two things as *Straighten* and *Restore colours*, with automatic edge detection. Both are
native components that Expo Go does not include, so this version does the work in-app with manual
corners. Swapping in the native scanners is a sensible step once the app moves to its own build.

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

1. **Add a map.** *Take photo* or *Choose picture*. If the photo is at an angle or the map is
   faded, press *Straighten or restore colours* before adding it.
2. **Find the walkways.** *Paths → Detect from picture*, tap a walkway. Tap another if some were
   missed (a second colour), or use *Wider* / *Narrower*. Tidy by hand if needed: tap to add
   points, tap a point to continue from it, tap a line to add a junction.
3. **Calibrate.**
   - Quickest outdoors: place one pin (tap where you are standing, *I'm standing here*), then
     *Align with OpenStreetMap footpaths*, check the purple lines, *Use this*.
   - By hand: two or more pins, far apart. Stand on each spot or paste its coordinates
     (long-press the spot in a maps app to copy them). 2 or 3 pins rotate, scale and shift the
     picture; 4 or more also correct stretch and skew.
   - The panel shows the scale and the pin error, so you can see whether the fit is good.
4. **Navigate.** Your dot and facing cone appear on the picture. Tap a destination and press
   *Route here* for a route.

## What to know before testing on phones

- **GPS is poor indoors.** For floor plans, expect the dot to drift or jump. *I'm here*
  (tap the map, choose it) places you by hand and routing works from there. Real indoor
  positioning needs Wi-Fi/BLE beacons or similar and is not in this version.
- **One picture is one level.** Multi-storey buildings are separate maps for now; there is
  no routing between floors.
- **Calibration quality is the accuracy ceiling.** GPS is good to about 5 m outdoors, so pins
  20 m apart give a shaky fit; pins 200 m apart, or an OpenStreetMap alignment, give a steady one.
- **Illustrated maps are not to scale.** Calibration corrects rotation, scale, stretch and skew
  for the whole picture. A map drawn with some areas enlarged will be off in those areas.
- **Walkway detection works by colour.** It needs walkways drawn in a colour distinct from their
  surroundings. Photos with strong shadows or glare, or maps where paths and buildings share a
  colour, will need *Narrower*, a second colour, or hand tidying.
- **Covered areas are bridged, not redrawn.** Where something hides the map, Routemaker joins the
  walkways across the gap. It does not repaint the hidden picture; that needs a generative image
  model, which this version does not use.
- **Alignment needs OpenStreetMap coverage** and an internet connection, and looks 900 m around
  your pins.
- **Picture processing runs in JavaScript.** Straightening a large photo can take several seconds on a
  phone; pictures are reduced to 1400 px on the long side when straightened or restored.
- **Foreground only.** Position updates stop when the app is in the background.
- **Not yet run on a physical device.** The logic is unit-tested (30 tests, including detection on
  a mossy, faded test map and alignment from one rough pin) and every flow has been driven in a
  browser with simulated GPS and a stand-in for the OpenStreetMap server. The camera, real GPS,
  the compass, and speed of the picture processing on a phone still need a device.

## Code map

```
App.tsx                      two screens: map list, one map
src/lib/                     pure logic, no React (unit-tested)
  geo.ts                     distances, local metres <-> lat/lng, formatting
  georef.ts                  fit picture <-> world from control points (least squares)
  raster.ts                  restore colours, walkway detection, gap bridging
  homography.ts              perspective correction
  align.ts                   automatic alignment against OpenStreetMap footpaths
  osm.ts                     Overpass query for footpaths
  filter.ts                  GPS smoothing, facing direction, pin averaging
  routing.ts                 snap to network + Dijkstra
  polyline.ts                progress along a route
src/imageio.ts               picture pixels in and out (expo-image-manipulator + jpeg-js)
src/components/MapCanvas.tsx pan / pinch / tap picture with an SVG overlay
src/screens/                 LibraryScreen, PrepareScreen (straighten, restore), MapScreen
src/hooks/useLocation.ts     smoothed GPS + facing direction
src/store.ts                 maps saved to AsyncStorage, images to the document directory
```

`AGENTS.md` is Expo's guidance file for AI coding tools; it came with the project template.

## Ideas for later

Native document scanner for automatic corners, local warping for maps that are not to scale,
indoor positioning, multi-floor buildings, named places and search, repainting hidden areas with
an image model, sharing a calibrated map with other people.
