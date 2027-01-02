# Mapmaker

Turn a picture of any map into a live map. Photograph a theme-park map, a trail board or a
mall floor plan, tell Mapmaker where two spots on it are in the real world, and it shows
where you are, which way you are facing, and a route to wherever you tap.

![Choosing pictures, straightening, final map, naming, finished](docs/screens.png)

*Screens show a made-up sample map with simulated GPS, from the version before the numbered steps.*

Built with Expo (React Native + TypeScript), so one codebase runs on iOS and Android.

## What it does

| Need | How it works |
| --- | --- |
| Making a map | Five numbered steps: Picture, Straighten, Place it on the world, Final map, Name and finish. The step's name is a dropdown: go back and redo any earlier one. A step that fails says why and offers *Try again*. |
| Keeping maps | The home page lists them: search by name, folders inside folders. Floors of one building go into a folder with its name, as "Floor 1", "Floor 2"; park connector signs are named after the connector they stand on and go into *PCN*. *Choose myself* overrides both. |
| Many pictures at once | Choose any number together: one map each, or the floors of one building. |
| PDF | Any map or folder saves as a PDF on pure white, with its scale bar, north arrow and position. The same PDF opens in Mapmaker again with nothing lost. |
| Outdoor or indoor | Asked when adding. *Outdoor* slides the drawn roads over the real ones until they fit; *Indoor* finds the walls and fits the plan to its building. |
| Angled photos | Floor plans are straightened by themselves, from their own right angles. A sign with its map in a circle is straightened by that circle, others by their roads or their park while being placed. If it still looks slanted, drag four handles onto the corners of the whole board; a magnifying glass shows the spot under your finger. If the bottom is cut off, the top and two sides are enough. |
| Overview and detail | Maps of the same place find each other. The overview outlines the detailed one: tap inside the outline to route there or open that map. A button in the corner goes back out to the bigger map. Your position and destination come along. A second map of the same ground is noticed when it is placed. |
| One photo is enough | For the park maps NParks publishes, the sign itself is recognised on the photo: it is then straightened, cut out, coloured and named without a tap. |
| Glare and reflections | Cleaning goes on by itself while you place the map. It finds the walls and lines first and protects them, then takes reflections out of a single photo: they add light but leave the ink's colour, so the print can be told from them. If a reflection still covers part of the board, the app says so and takes another photo from one step to the side: reflections move and the print does not. |
| Everything around the plan | Turned to plain white. Tap a part to change what it is: map, legend or left out. |
| Legend | Found and set apart: shown under the map, where it can be hidden, and under the map in the PDF. |
| Sharp photos | The finished map is drawn from the original photo, up to 24 megapixels (6000 px on its long side), and goes into the PDF pixel for pixel. |
| Big maps from several photos | *More*, *Add photos*: from the side, close up or of a neighbouring part, in any order. The app tells which is which, matches and joins them, the sharpest one winning at each spot. A close-up may show as little as a tenth of the board's width. |
| Shade, dim light, metal, dark boards | The background becomes white and white-on-black boards become black on white. |
| Floor plans with true black and white | What is nearly white becomes exactly white, what is nearly black exactly black, and walls that are recognised are solid black. Everything else stays: coloured icons and routes, grey areas, and the close lines of stairs and escalators. |
| Park maps in their printed colours | An outdoor sign is compared with the colours of the 40 maps NParks publishes. If one fits, flat areas get exactly those colours and clean edges; routes, pins, icons and small lettering stay as photographed. Other maps are left alone, and a switch turns it off. |
| Standard symbols drawn sharp | Doors (a leaf and a quarter circle, single or double) and closely packed treads are measured on the photo and drawn anew in black. A door has to be about 6 pixels wide on the photo. |
| Park maps in colour | Only what is black or white already is made so. Greens, water, routes, grey roads and pale washes stay as printed. |
| Live position and facing direction | **Calibrate** ties the picture to the world: by pins, by the map's own north arrow + scale bar + one pin, or automatically against real path data. |
| Signs place themselves | From where the photo was taken, starting at the sign's own "You are here": the drawn roads, park connectors (dark green) and the edges of water are turned and sized over the real ones, then bent to fit. The score asks both ways: is what is drawn really there, and are the main roads, connectors and rivers that are there on the sign? An overview map of a whole region is placed the same way. A sign with too little of that is placed by its park connectors alone, or by the one long route it shows, such as the Coast-to-Coast Trail: their lines are in the app, so this works offline. |
| Several floors, stations | Box each floor on the sheet and tap a lift they share. Place one floor by two named exits and the others follow. |
| Signs without roads: by the park's outline | The green areas on the sign are laid on the outlines of the real parks around, and whatever roads it shows settle the rest. If two parks look alike it asks which one, instead of guessing. |
| Irregular boards | A board that is not a rectangle is cut out of the trees and buildings behind it. |
| "You are here" | The photo's location (from its EXIF tag, or the phone's position when taken in-app) can be dropped on the marker as a pin in one tap. *Find "You are here"* looks for the red label and its pointer. |
| Only the map | A map drawn in a circle, such as a park connector's, is cut to a rectangle round it, with the small names just outside; the title, web addresses and park rules go, the legend is kept apart. *Crop* cuts a smaller rectangle by hand, also on maps made earlier. What counts as "on this map" is what lies inside the border. |
| Signs that are stained, or draw their roads otherwise | Roads are looked for in the cleaned print, in the photo, and as pale roads on a darker ground. |
| Floor plans | Placed by themselves: the plan's shape is turned, sized and slid over every building around the phone until it fits, and the outer walls are laid on that building's outline: in Singapore the one on OneMap, elsewhere OpenStreetMap's. On the ground floor the walls can then be stretched to meet it. Both have only the outline at the ground, so other floors follow by a lift or stair they share. GPS that lands just outside the plan is pulled back inside it; *I'm here* places you by hand. |
| Zooming | Two fingers. Squeezing out past the whole map brings the whole map back. |
| Checking the accuracy | *Check accuracy* on a map: stand on a spot, tap it, wait ten seconds. It records how far off the GPS was, and the compass if wanted, with the time, name and phone. Results can be sent as a file and those of friends added; the summary tells the map's own error from that of GPS. |
| Routes and progress | Along the real roads and paths under the map (OpenStreetMap, park connectors), fetched once and kept; walked part grey, distance and time left, re-plans if you stray. Nothing is traced from the picture, so no road is made up. |

## How the position is made accurate

Position and facing accuracy is the priority of this version. Five things contribute:

1. **GPS smoothing.** Fixes are blended by how much each can be trusted (a Kalman filter on
   position), so one wild fix with a 100 m radius barely moves the dot.
2. **"I'm here".** Tap where you are, and the dot is moved there and goes on from there with the GPS, which for some minutes
   tends to be off by much the same amount. *Use GPS* undoes it.
3. **Averaged pins.** *I'm standing here* collects five seconds of GPS and takes the
   accuracy-weighted average instead of a single reading.
4. **Automatic placing.** The sign's roads are slid, turned and sized over the real ones around the photo's position until they lie on
   each other, and then bent to them junction by junction. A park with few roads is placed by its outline. The proposal is drawn over
   the picture (purple) with a score, to accept or discard.
5. **Facing direction.** The compass is smoothed; when it reports low confidence and you are
   walking, the direction of travel from GPS is used instead, and the status bar says which.

### Why OpenStreetMap and not Google Maps

Google's Maps Platform terms do not allow this use: content may not be extracted for use outside
Google's services, new content may not be derived from it (tracing roads is the example Google
gives), and it may not be used alongside a non-Google map, which a park's own map is.
OpenStreetMap publishes footpaths as open data, free to query, with credit
("© OpenStreetMap contributors", shown wherever the paths are drawn). Coverage of footpaths
inside parks is often good; inside buildings it is thin, so this helps outdoor maps most.

In Singapore, building outlines are traced from OneMap's own map (Singapore Land Authority), which is closer to the surveyed outline.
Roads stay with OpenStreetMap: OneMap does not offer road centre lines as data. See docs/ROADMAP.md for the figures and the terms.

### About document scanners

The scan feature in Google Drive (ML Kit's document scanner on Android; VisionKit on iOS) does the
same two things as step 2. Both are native components that Expo Go does not include, so this version does the work in-app. Swapping in the native scanners is a sensible step once the app moves to its own build.

## Run it

```bash
npm install
npm run check         # every saved map made anew from its photos, before and after side by side, and laid on the real map
npx expo start        # then scan the QR code with Expo Go (Android) or the Camera app (iOS)
```

Every native module used is included in Expo Go, so no build is needed to try it on a phone.
`npm run web` opens it in a browser (no compass there, and pinch needs a touch screen; use the + and − buttons).

`docs/sample-map.png` is a made-up park map for trying the app at a desk: add it, then tap
anywhere and choose **I'm here** to place yourself by hand.

### Without the computer

Expo can host the app, so it opens in Expo Go anywhere. `npm run share` publishes the current code (signed in with
`npx expo login`). In Expo Go, signed in as a member of the Expo organisation that owns the project (`owner` in `app.json`), open
`exp://u.expo.dev/c30c4905-a6f0-452e-b419-b69a198c6a96?runtime-version=1.0.0&channel-name=main`. The entry left behind by
`npx expo start` still needs the computer; it is not the published copy. The home page says so when that is the one running, with a button to the other.
For an icon on an iPhone's home screen: Shortcuts app, new shortcut, *Open URLs* with that address, then *Add to Home Screen*. Publish again after each update. Maps made before the project was linked to an Expo
account are kept apart by Expo Go and may not appear in the published copy.

### Keeping your maps

Updating the app does not touch the maps on the phone: they are stored apart from its code. On top of that:

- **From the computer** (`npx expo start`, phone on the same Wi-Fi), every map is copied to `saved-maps/` in this folder within
  seconds of being made or changed: the finished map as `picture.jpg` or `.png` (the photo, while it is unfinished) and a `map.json` with its position and paths, with the version before as `map.previous.json`. Git ignores the
  folder. Deleting a map on the phone leaves its copy. Not over `--tunnel`, which is public, and not from the published link: for that, see the next point.
- **From the published app, to your own computer**: run `npm run sync` here, then *Backup*, *Sync with my computer* on the phone, once. From then on maps are
  copied to `saved-maps/` whenever both are awake on the same Wi-Fi and Mapmaker is open. On a Mac it starts at every login; elsewhere, while its window is open.
  Only phones paired with a code from this computer can send, and a phone sends only to the computer it was paired with. Not encrypted: use a Wi-Fi you trust.
  `npm run sync -- --off` stops it.
- **The photos too.** Either way the photos the maps were made from follow, to `saved-maps/photos/`, each kept once. The phone lets go of extra
  photos once they are there. When a second map of a place replaces the first, or is dropped for it, the photos of both stay together.
- **Anywhere**, *Backup* on the home page writes all maps into one file for Files, iCloud Drive or AirDrop, and reads it back, as it does any
  PDF saved by Mapmaker. Restoring adds missing maps and updates older ones; it never removes any.

Deleting Expo Go deletes the maps on the phone.

Checks: `npm run typecheck`, `npm run lint`, `npm test`.

## Using it

1. **Picture.** *+ Add a map*, then *Outdoor* or *Indoor*, then one or many pictures. Several can be one sign, combined, or a map each.
2. **Straighten.** Starts by itself; a few seconds. If it is not straight, *Place the corners*. *More* adds photos from the side or close up.
   *Several floors here* splits an indoor sheet.
3. **Place it on the world.** The final picture is drawn meanwhile.
   - Outdoors: it places itself by its roads or its park's outline, from where the photo was taken or where you are now. Check that the purple lines lie
     on the drawn roads or round the printed park, then *Use this*. *Another* shows the next best. If nothing fits, "You are here" or a spot you tap makes the first pin.
     If the photo was at an angle and no match is found, *Straighten by the roads*.
   - By hand: two or more pins, far apart. Stand on each spot or paste its coordinates
     (long-press the spot in a maps app to copy them).
   - Indoors: it places itself by its shape, from where the photo was taken or where you are now. Check that the purple line and the
     blue dot are right, then *Use this*; *Another* shows the next best. If nothing nearby fits, it asks for the building's name.
     Other floors follow the one that is placed.
4. **Final map.** The picture turns to its final colours by itself, usually at once. *Crop* cuts it down further. *Colours and legend* holds the rest: legend, matte background, printed colours, size in pixels.
5. **Name and finish.** Name and folder are filled in where they can be; *Choose myself* to override. Then it says what the map can do, and what is still missing.

Then **open the map.** Your dot and facing cone appear on the picture. Tap a destination and press
   *Route here* for a route.

## What to know before testing on phones

- **GPS is poor indoors.** For floor plans, expect the dot to drift or jump. *I'm here*
  (tap the map, choose it) places you by hand and routing works from there. Real indoor
  positioning needs Wi-Fi/BLE beacons or similar and is not in this version.
- **One map is one level.** Floors are separate maps in one folder with a switch between them; there is
  no routing between floors.
- **Calibration quality is the accuracy ceiling.** GPS is good to about 5 m outdoors, so pins
  20 m apart give a shaky fit; pins 200 m apart, or an OpenStreetMap alignment, give a steady one.
- **Illustrated maps are not to scale.** Calibration corrects rotation, scale, stretch and skew
  for the whole picture. A map drawn with some areas enlarged will be off in those areas.
- **What is covered stays missing.** Print under stains or a strong reflection is not redrawn. A second photo from the side brings back what a reflection hid.
- **Alignment needs OpenStreetMap coverage** and an internet connection, and looks up to 6 km around
  your pins.
- **Picture processing runs in JavaScript**, in a hidden page in the phone's browser engine, which is 5-10 times as fast as Expo Go's own. A 48-megapixel photo took 8 s there on a
  computer, from photo to finished 24-megapixel map. If that page does not start, the app's own engine does it, slower and up to 12.5 megapixels. *Clean up*, *More* says how long each step took and where.
  After changing anything under `src/lib` or `src/engine`, `npm run engine` remakes the page (`npm start` and `npm run share` do so themselves, and a test checks it).
- **Foreground only.** Position updates stop when the app is in the background.
- **Little tested on phones.** The logic is unit-tested (193 tests, including detection on
  a mossy, faded test map and alignment from one rough pin) and the main flows have been driven in
  Safari's engine at iPhone size, with simulated GPS and a stand-in for the OpenStreetMap server. The camera, real GPS,
  the compass, and speed of the picture processing still need checking on a phone.

## Code map

```
App.tsx                      home page, adding a map, one map
src/lib/                     pure logic, no React (unit-tested)
                             see docs/ROADMAP.md for limitations and future work
  geo.ts                     distances, local metres <-> lat/lng, formatting
  georef.ts                  fit picture <-> world from control points (least squares)
  raster.ts                  lighting, colours, palette, walkway detection, gap bridging
  homography.ts              perspective correction, cut-off boards, cropping
  match.ts                   lining up two photos taken from any distance (ORB-style features + RANSAC)
  join.ts                    several photos made into one, at full sharpness
  junctions.ts               placing a map by its road junctions, from a pin
  roadslide.ts               placing a sign by its roads, connectors and water, from the GPS position alone
  fill.ts                    one solid colour for each printed area
  ring.ts                    the circle a map is drawn in
  round.ts                   straightening by that circle
  level.ts                   straightening by where the roads or the park lie
  net.ts                     the real roads and paths under a map, as a network for routes
  parks.ts                   placing a sign by the outline of its green areas, with its roads if it has any
  cutout.ts                  cutting an irregular board out of what is behind it
  carry.ts                   moving pins and paths onto a map's new picture
  align.ts                   automatic alignment against OpenStreetMap footpaths
  osm.ts                     reference paths: OpenStreetMap (Overpass), NParks (data.gov.sg); photo location
  filter.ts                  GPS smoothing, facing direction, pin averaging
  routing.ts                 snap to network + Dijkstra
  polyline.ts                progress along a route
  footprint.ts               floor plan <-> building outline, building search by name
  levels.ts                  which maps lie inside which
  library.ts                 search, nested folders, floor names, automatic filing
  prepare.ts                 photo to finished map: a small look first, then the full picture in strips
  upright.ts                 straightening by the plan's own right angles
  clean.ts, plan.ts          lines first, then reflections out and paper to white; plan, legend and the rest
  tones.ts                   a floor plan's last touch: only near-white and near-black are forced
  parkColours.ts             NParks' printed colours: which map's they are, and a park map drawn in them
  symbols.ts                 doors, packed treads and crossed boxes: measured, then drawn anew
  walls.ts                   a floor plan's walls alone, for finding its building by shape
  onemap.ts                  building outlines traced from OneMap (Singapore)
  slide.ts                   placing a floor plan by its shape, from the GPS position alone
  png.ts                     PNG files, written strip by strip
  square.ts                  straightening by real roads
  pdf.ts                     maps to PDF and back
  pcn.ts, pcnData.ts         where the park connectors and long routes run, by name and loop (NParks, Singapore Open Data Licence; © OpenStreetMap contributors); made by tools/pcn.ts
  pathplace.ts, pathmatch.ts  placing a sign by its park connectors alone
src/imageio.ts               picture pixels in and out (expo-image-manipulator + jpeg-js)
src/components/MapCanvas.tsx pan / pinch / tap picture with an SVG overlay
src/engine/                  heavy work in the phone's browser engine: the operations (core.ts), the page (page.ts), the app's side (index.tsx)
src/work.ts                  looking at and drawing pictures in the background, one at a time
src/once.ts                  one system screen (picker, file chooser, share sheet) at a time
src/steps.tsx                the numbered steps and their dropdown
src/screens/                 LibraryScreen (home), MakeScreen (the steps: AddMap, Straighten, Floors, Map, Whiten, Details, Done), CornersScreen (straighten by hand), MapScreen (place, paths, use)
src/components/Accuracy.tsx  checking how far off a map is, on the spot (sums in src/lib/checks.ts, kept by src/checks.ts)
src/hooks/useLocation.ts     smoothed GPS + facing direction
src/store.ts                 maps saved to AsyncStorage, images to the document directory
```

`AGENTS.md` is Expo's guidance file for AI coding tools; it came with the project template.

## Taking good pictures

[docs/CAPTURE_GUIDE.md](docs/CAPTURE_GUIDE.md) says what to photograph and why. One sharp, square-on photo is usually all.

## Limitations and future work

Kept in one place: [docs/ROADMAP.md](docs/ROADMAP.md).
