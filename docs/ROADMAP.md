# Mapmaker: limitations and future work

One list, so nothing is forgotten. Update it whenever something is finished, found or deferred.
Last updated 27 Dec 2026.

## Where things stand

Working and unit-tested (45 tests), and driven end to end in a browser with simulated GPS:
picture import; corner and circle correction; lighting (to white paper) and colour restore;
removing glare with a second photo; joining overlapping photos; walkway detection with gap
bridging and route colours; calibration (pins, north + scale + one pin, automatic alignment
against OpenStreetMap or NParks data); smoothed position, snap to paths, facing direction;
routing and progress.

Not yet done at all: running on a physical phone; the live OpenStreetMap and data.gov.sg
servers (tests use stand-ins; the data.gov.sg download endpoint was checked by hand and
answers as the code expects).

## Test case: Singapore Park Connector Network signs

Five real sign photos were run through detection at about 900 px (27 Dec 2026). They are not
in the repository.

| Photo | Result |
| --- | --- |
| Ang Mo Kio Ave 5 PC (dim, tilted, tree reflections) | After Even lighting + Restore colours the map is clearly readable. The dark green park connector is traced cleanly along its whole length. Grey roads: at 900 px only fragments; at full resolution (about 1300 px for the map) most of the street grid is traced, but with a lot of clutter from leaf reflections and lettering, and false bridges. Not usable without tidying. |
| Lower Seletar Reservoir Park (moss, glare) | Springleaf PC and Mandai PC traced; Khatib Bongsu PC partly. |
| MacRitchie (clean, square-on) | The thin red trail: fragments at 900 px; at full resolution (1700 px) one continuous stretch is found, the rest still breaks where the line thins or changes shade. Needs close-ups. |
| Central Urban Loop, Punggol overview | Not run yet. |

Photo matching (27 Dec 2026): the Ang Mo Kio photo was matched against a re-angled, darkened
copy of itself with artificial glare in different places. Alignment was within about 1 px,
and the glare was removed. Two halves of it were joined correctly. This has not been tried on
two genuinely separate photos of one sign: none were available.

Automatic circle finding (27 Dec 2026): failed on both signs. Their circle is a faint line
about 1 px wide at 900 px, so neither its colour nor its edge stands out from the print.

What the standard PCN sign design offers that is not exploited yet: fixed colours (dark green
connector, grey roads, orange cycling path, blue water), a circle border, a red "You are here"
box, a north roundel, and on some signs a scale bar.

Better source pictures help more than any algorithm: square-on, filling the frame, no
reflections (shoot from slightly to one side, or shade the glass), and one close-up per
quarter of the sign if the trails are thin.

## Requested, not built yet

1. **Perspective from the circle plus real roads.** A circle seen at an angle is exactly an
   ellipse, and the ellipse fixes the tilt but leaves one unknown (how strongly the far side
   shrinks). Real road geometry can settle it: let the automatic alignment fit a full
   projective transform (8 numbers) instead of an affine one (6). Needs: a projective model in
   `georef.ts`, and a projective refinement step in `align.ts` (`homographyLsq` already exists).
2. **Finding the circle automatically.** `findEllipse` (RANSAC) works on a bold border and is
   unit-tested, but failed on the real signs (see above), so it is not wired into the app.
   Try: run it on a close-up, or on an edge map at full resolution, or use the white-paper
   boundary rather than the printed line.
3. **Close-ups of the north arrow, scale bar and "You are here" marker.** The matching code can
   now locate a close-up inside the main picture, which is the hard half. Still to do: read the
   arrow's direction (dark-pixel principal axis plus which end is heavier), find the bar's ends
   and read its number (needs text recognition), find the red "You are here" box by colour, and
   have the app ask for each in turn. Today these are read by tapping on the main picture.
4. **Reading the legend automatically.** Needs text recognition (ML Kit / Apple Vision, which
   need the app's own build rather than Expo Go). With OCR, street and place names could also
   be matched against OpenStreetMap names for calibration with no pin at all.
5. **Recognising that a new photo is a map already in the library**, and merging into it.
   The matching code can do the comparison; the library flow is not built. Combining is
   currently only offered while a map is being added.
6. **Floor plans: using the building outline.** The building footprint is in OpenStreetMap;
   fitting the plan's outer wall to it would calibrate a floor plan from one photo. Today:
   "You are here" pin from the photo's location, north + scale, and the dot is kept inside
   the plan. GPS indoors stays poor; real indoor positioning needs Wi-Fi/BLE or step counting.
7. **A machine-learning model for matching or reading.** Not needed so far for matching.
   It would help most with text (legend, scale, names) and with reflections in a single photo.

## Sources of maps and path data

- Singapore: NParks Park Connector Loop and NParks Tracks on data.gov.sg (lines, open
  licence; used for alignment). No public collection of the sign artwork was found; worth an
  email to NParks.
- United States: the National Park Service publishes over 1,000 park maps as free,
  public-domain JPEG and PDF files (nps.gov/carto), and separate GIS data. Good candidates for
  bundled, ready-made maps.
- Worldwide: OpenStreetMap for paths and building outlines. No worldwide collection of park
  sign artwork is known.
- Not yet investigated: other national park agencies, national mapping agencies, and stores of
  georeferenced PDF maps.

## Known limitations

Detection
- Works by colour, so it needs lines drawn in a colour distinct from their surroundings.
- Lines 1-2 px wide at the 1000 px working size are mostly missed.
- Low-contrast lines (grey roads on white) are broken up by reflections.
- Gap bridging is a guess. On the clean sample map it currently adds a few short bridges at
  place markers near the picture edge; they are harmless but wrong.
- Each stretch is tagged with one route colour; overlapping routes on one path are not handled.
- Legend meaning (which colour is which route) is not stored, only the colours.

Combining photos
- Matching needs enough distinctive detail in the overlap (lettering, junctions). Plain areas
  fail, and the app says so rather than guessing.
- The two photos should be taken from a similar distance (within about 2x) and overlap by
  about a third when extending.
- Glare removal keeps the darker of the two photos where they disagree. That is right for
  reflections on white paper; a dark reflection over a pale area would be kept instead.
- Joining keeps the first photo where they overlap and does not blend the seam. The result is
  capped at 2400 px, and nothing recovers detail beyond what each photo holds.
- Second photos come from the photo library only, not straight from the camera.
- Combining must be done before pins and paths are added; they are not moved afterwards.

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
