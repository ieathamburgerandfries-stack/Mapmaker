# Mapmaker: limitations and future work

One list, so nothing is forgotten. Update it whenever something is finished, found or deferred.
Last updated 27 Dec 2026.

## Where things stand

Working and unit-tested (41 tests), and driven end to end in a browser with simulated GPS:
picture import, corner and circle correction, lighting and colour restore, walkway detection
with gap bridging and route colours, calibration (pins, north + scale + one pin, automatic
alignment against OpenStreetMap or NParks data), smoothed position, snap to paths, facing
direction, routing and progress.

Not yet done at all: running on a physical phone; the live OpenStreetMap and data.gov.sg
servers (tests use stand-ins; the data.gov.sg download endpoint was checked by hand and
answers as the code expects).

## Test case: Singapore Park Connector Network signs

Five real sign photos were run through detection at about 900 px (27 Dec 2026). They are not
in the repository.

| Photo | Result |
| --- | --- |
| Ang Mo Kio Ave 5 PC (dim, tilted, tree reflections) | After Even lighting + Restore colours the map is clearly readable. The dark green park connector is traced cleanly along its whole length. Grey roads are only partly found: reflections of leaves break them up. |
| Lower Seletar Reservoir Park (moss, glare) | Springleaf PC and Mandai PC traced; Khatib Bongsu PC partly. |
| MacRitchie (clean, square-on) | The thin red trail is 1-2 px wide at this size and blends with the green behind it; only fragments are found. Needs more pixels (see stitching). |
| Central Urban Loop, Punggol overview | Not run yet. |

What the standard PCN sign design offers that is not exploited yet: fixed colours (dark green
connector, grey roads, orange cycling path, blue water), a circle border, a red "You are here"
box, a north roundel, and on some signs a scale bar.

Better source pictures help more than any algorithm: square-on, filling the frame, no
reflections (shoot from slightly to one side, or shade the glass), and one close-up per
quarter of the sign if the trails are thin.

## Requested, not built yet

1. **Stitching several high-resolution pictures into one map.** Needs automatic matching of
   the overlap between pictures: corner features (FAST/ORB), descriptor matching, RANSAC for
   the homography (the four-point solver in `homography.ts` is the core of it), then warping
   and blending onto a growing canvas, and shifting existing pins and paths with it. A manual
   fallback (tap four matching points in each picture) is the cheap first version.
2. **One map from two photos of the same sign.** Same matching machinery as stitching. Once two
   photos are registered, taking the per-pixel median or minimum removes reflections, because
   reflections move with the camera and print does not. This is also the proper answer to glare.
   Recognising that an uploaded photo is a map already in the library is the same match, run
   against stored maps.
3. **Reading the legend, north arrow and scale bar automatically.** Today the user taps the
   arrow's tail and tip, and the two ends of the scale bar, and types its length. Automatic
   reading needs text recognition (ML Kit / Apple Vision, both need the app's own build rather
   than Expo Go) plus symbol detection. With OCR, street and place names could also be matched
   against OpenStreetMap names for calibration with no pin at all.
4. **Floor plans: using the building outline.** The building footprint is in OpenStreetMap;
   fitting the plan's outer wall to it would calibrate a floor plan from one photo. Today:
   "You are here" pin from the photo's location, north + scale, and the dot is kept inside
   the plan. GPS indoors stays poor; real indoor positioning needs Wi-Fi/BLE or step counting.
5. **Finding the circle and the corners automatically.** Today the five rim handles and four
   corner handles are placed by hand. An ellipse fit to the border colour (RANSAC) would do the
   circle; the native document scanners would do the corners.
6. **A database of park maps.** No public collection of the sign artwork was found. NParks
   publishes the lines themselves (Park Connector Loop, NParks Tracks) on data.gov.sg, which
   Mapmaker uses for alignment. Asking NParks for the sign artwork, or for permission to host
   photos of signs, is still worth an email.

## Known limitations

Detection
- Works by colour, so it needs lines drawn in a colour distinct from their surroundings.
- Lines 1-2 px wide at the 1000 px working size are mostly missed.
- Low-contrast lines (grey roads on white) are broken up by reflections.
- Gap bridging is a guess. On the clean sample map it currently adds a few short bridges at
  place markers near the picture edge; they are harmless but wrong.
- Each stretch is tagged with one route colour; overlapping routes on one path are not handled.
- Legend meaning (which colour is which route) is not stored, only the colours.

Picture correction
- Circle correction removes the squash from tilt, not the "far side looks smaller" effect.
  Corners correct both but need the sign's frame in shot.
- Even lighting handles shade and dimness, not mirror-like reflections.
- Pictures are reduced to 1400 px when corrected; processing runs in JavaScript and its speed
  on a phone is unmeasured.

Calibration and position
- One transform for the whole picture (rotation, scale, stretch, skew). Illustrated maps that
  enlarge some areas will be off there; needs local (piecewise or thin-plate) warping.
- Automatic alignment needs the reference data to contain the lines that were detected, and
  searches at most 4 km around the pins.
- Photo location from the library depends on the phone passing EXIF location through.
- Position is foreground-only. No indoor positioning. One picture is one floor.

App
- Not run on a device. Camera, picker, GPS, compass, and speed are unverified.
- The GitHub repository is still named Routemaker; only the app was renamed.
- No way to rename or label route colours, export or share a calibrated map.

## Ideas

- Presets for known sign families (PCN: tap "PCN sign" and the standard colours are used).
- Let the user drag along a walkway to mark it, not only tap.
- Learn from walking: compare the GPS track with the detected paths and refine calibration.
- Named places, search, and turn-by-turn prompts.
- Repainting hidden areas of the picture with an image model.
