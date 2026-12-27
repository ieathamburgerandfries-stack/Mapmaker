# Mapmaker: limitations and future work

One list, so nothing is forgotten. Update it whenever something is finished, found or deferred.
Last updated 27 Dec 2026.

## Where things stand

Working and unit-tested (49 tests), and driven end to end in a browser with simulated GPS:
picture import; corner and circle correction; lighting (to white paper) and colour restore;
guided capture (photos are processed in the background while the next is taken); removing
glare with a second photo; joining overlapping photos; walkway detection with gap
bridging and route colours; calibration (pins, north + scale + one pin, automatic alignment
against OpenStreetMap or NParks data); cross-check of detected paths against real ones;
smoothed position, snap to paths, facing direction;
routing and progress.

Not yet done at all: running on a physical phone; the live OpenStreetMap and data.gov.sg
servers (tests use stand-ins; the data.gov.sg download endpoint was checked by hand and
answers as the code expects).

## Materials needed (to collect)

How to take them is in [CAPTURE_GUIDE.md](CAPTURE_GUIDE.md). In rough order of usefulness:

1. **Two photos of the same sign from different angles**, both with visible reflections.
   Tests glare removal for real (so far only tested on an artificial pair).
2. **A set of 4-9 overlapping close-ups of one sign**, plus one whole-sign photo. Tests joining,
   and whether thin trails (MacRitchie) become detectable.
3. **A walk with the phone**: stand at 3-4 identifiable spots shown on one map and note where
   you were (a screenshot of the phone's own map app at each is enough). This is the only way
   to measure how accurately the app places you.
4. **One square-on, glare-free photo of each sign already sent** (Ang Mo Kio Ave 5 PC, Lower
   Seletar, MacRitchie), for comparison with the difficult versions.
5. **A sign with a bold circular border photographed at a steep angle**, with the frame's four
   corners also in shot. Tests circle correction against corner correction.
6. **A floor plan with a "You are here" marker** (mall or hotel), photographed where it hangs,
   with location on. Ideally also the building's name, to find its outline.
7. **A short video sweep across a sign** (5-10 s), for when video capture is built.
8. **Running the app on a phone**: any crash, anything slow (note roughly how many seconds),
   and whether the compass cone points the right way.
9. **Reply from NParks**, if asked, on whether sign artwork can be reused and whether a full
   set of park map files exists beyond those on their website.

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

Official map found (27 Dec 2026): NParks publishes the Central Catchment Nature Reserve
(MacRitchie) map as a PDF on its website. The photo of the sign was matched onto the rendered
PDF automatically (69 agreeing features); the map area lines up well, the legend at the bottom
is slightly doubled. So an official file can serve as the clean base, with the photo
contributing only the "You are here" spot. Other pictures of this sign from the web were not
tried.

Automatic circle finding was tried and dropped: the circle on these signs is a faint line
about 1 px wide, which neither its colour nor its edge separates from the print.

What the standard PCN sign design offers that is not exploited yet: fixed colours (dark green
connector, grey roads, orange cycling path, blue water), a circle border, a red "You are here"
box, a north roundel, and on some signs a scale bar.

Better source pictures help more than any algorithm: square-on, filling the frame, no
reflections (shoot from slightly to one side, or shade the glass), and one close-up per
quarter of the sign if the trails are thin.

## Test case: floor plans (fire-escape plans, white lines on black)

Two photos, run 27 Dec 2026 (not in the repository).

| Photo | Result |
| --- | --- |
| Hotel floor (matt board, taken at an angle) | With dash joining on, both the blue accessible route and the red escape route are traced nearly completely, with one or two false bridges. Without it only the blue one is found. |
| Mall floor (glossy board, glare patches) | The orange "You are here" dot is found by colour. The blue dashed route is traced for roughly 40% of its length with dash joining: straight horizontal and vertical runs are found, sloping runs and the parts under glare are not, and there is one false bridge. |

Wall lines (27 Dec 2026): a detector for thin light lines on a dark board (brighter than their
own surroundings, so glare does not matter) extracts the walls cleanly on both plans,
including under the mall board's glare patches. The convex outline wrapped round them fits
the hotel plan exactly; on the mall plan the first version missed the separate south wing
(fixed by also taking in sizeable groups of lines right beside the main one; re-run, it now includes the wing and leaves out the edge of the board). The outline is
used to keep the position dot inside the building.

Fitting the plan to the building (27 Dec 2026): built. The building is looked up on
OpenStreetMap from where the photo was taken (or the first pin, or live GPS), and the plan's
outline is laid on its footprint by trying every rotation; near-symmetrical buildings give
several candidates to step through. Unit-tested on a made-up building. Not yet tried on a
real building or against the live server: the two test photos carry no location.

Lighting on dark boards (27 Dec 2026): correcting the negative and turning it back works in
principle and is built, with a prompt. On the mall photo it darkens the board overall (block
brightness 34-171 before, 11-126 after) but the glare patches are still clearly visible. A
second photo from another angle remains the real fix for glare.

Next for floor plans, in order of value:
1. **Try the building fit for real**: needs a floor-plan photo taken with location on, in a
   building whose outline is on OpenStreetMap.
2. **Find the building by name** as well as by location (a search box; OpenStreetMap's
   name search).
3. **Upper floors from the ground floor.** The ground floor matches the footprint best. Other
   floors can be tied to it by features that sit in the same place on every floor: lift
   shafts and stair cores. Needs: a way to mark or detect lifts on each plan (the crossed-box
   symbol is a good target), then a fit between the two sets of marks; and a floor picker.
4. **True outline instead of a convex one**, for L-shaped buildings and courtyards.
5. Corridors: the free space between walls, thinned to centre lines, as the walkable network.
   Rooms are free space too, so this needs door gaps and room size to tell them apart.
6. Stop the dot crossing walls: a position step that passes through a wall line is unlikely.

What these showed:
- The marked routes are dashed or dotted, which the detector dropped as specks. Added a
  "Dashed" switch that closes the gaps before tracing.
- The routes shown are escape routes, not all the corridors. The corridors themselves are the
  empty space between wall lines, which nothing in the app extracts yet (it would need the
  walls traced and the free space between them thinned to centre lines).
- Even lighting assumed white paper. It now detects a dark board, asks, and corrects it as a
  negative (see above for how well).
- No north arrow or scale bar on either plan, so calibration has to come from pins or from
  fitting the plan's outline to the building's footprint.
- Finding a solid coloured "You are here" dot by colour works when its colour is unique on the
  plan (the orange dot); the hotel's red dot shares its colour with the fire symbols.

## Requested, not built yet

1. **Perspective from the circle plus real roads.** A circle seen at an angle is exactly an
   ellipse, and the ellipse fixes the tilt but leaves one unknown (how strongly the far side
   shrinks). Real road geometry can settle it: let the automatic alignment fit a full
   projective transform (8 numbers) instead of an affine one (6). Needs: a projective model in
   `georef.ts`, and a projective refinement step in `align.ts` (`homographyLsq` already exists).
2. **Import official map files (PDF).** The app only takes pictures today. Rendering a PDF
   page to an image on the phone needs a native module. Then: match the user's sign photo to
   it to carry over the "You are here" spot (shown to work, see the test case above).
   Also: **video capture** (pull frames from a short sweep, pick sharp ones, feed them to the
   same joining code).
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
6. **Floor plans**: see the floor-plan test case above for what is built and what is next.
7. **A machine-learning model for matching or reading.** Not needed so far for matching.
   It would help most with text (legend, scale, names) and with reflections in a single photo.

## Later: sharing maps between people

Not for now (no users yet), but the shape of it: one person "mapifies" a floor plan or sign
(picture, corrections, paths, calibration) and uploads the result; everyone else nearby gets
it ready-made. That suggests two halves: a map-making side (everything in this app today)
and a much simpler map-viewing side (find maps near me, show my dot). It needs a server with
storage and accounts, a way to find maps by location, moderation and versioning (two people
upload the same sign), and a decision on rights: photos of signs and published map artwork
belong to someone else, and location-tagged floor plans of private buildings are sensitive.

## Sources of maps and path data

- Singapore: NParks Park Connector Loop and NParks Tracks on data.gov.sg (lines, open
  licence; used for alignment). NParks also publishes individual park maps as PDF files on
  nparks.gov.sg (found for Central Catchment / MacRitchie; not checked park by park, and their
  reuse terms have not been checked).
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
- Dashed lines need the Dashed switch; sloping dashes and widely spaced dots are still missed.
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
- Outside guided capture, second photos come from the photo library only.
- Combining must be done before pins and paths are added; they are not moved afterwards.

Picture correction
- Circle correction removes the squash from tilt, not the "far side looks smaller" effect.
  Corners correct both but need the sign's frame in shot.
- Even lighting handles shade and dimness, not mirror-like reflections.
- Speed. Measured on a desktop for a 1300 x 1400 picture: reading the JPEG 0.19 s, straightening
  0.07 s, even lighting 0.09 s, writing the JPEG 0.26 s. So the corrections themselves are
  cheap; reading and writing JPEG in JavaScript is two-thirds of the time. A phone's JavaScript
  engine is several times slower (unmeasured). Done so far: guided capture keeps pictures in
  memory and writes once at the end. Next: move pixel work to the GPU (a Skia or OpenGL
  pipeline can decode, warp and encode natively), which removes the JPEG cost entirely.
- Pictures are reduced to 1400 px when corrected.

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
