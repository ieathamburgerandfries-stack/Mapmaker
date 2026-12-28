# Mapmaker: limitations and future work

One list, so nothing is forgotten. Update it whenever something is finished, found or deferred.
Last updated 28 Dec 2026.

## Where things stand

Working, unit-tested (71 tests), and driven end to end in Safari's engine (WebKit) at iPhone size
with simulated GPS:
- **Home page**: list of maps, search by name, custom folders, add button.
- **Adding a map**: Outdoor or Indoor is asked first and decides the scan. Outdoor finds walkways
  and lines them up with real paths; Indoor finds walls and fits the plan to its building.
- **Pictures**: guided capture, straightening by the board's corners (placed under a magnifying glass,
  with slow movement geared down; the bottom may be cut off), cropping, lighting, colour restore, glare
  removal with a second photo, joining overlapping photos.
- **Placing**: "You are here" finder, pins, north + scale + one pin, automatic alignment
  (OpenStreetMap or NParks), building fit by location or name, cross-check against real paths.
- **Levels of detail**: maps of one place find each other. See "Maps inside maps" below.
- **Zooming**: double tap, pinch, +/-, and Fit; saved pictures now keep up to 2000 px.
- **Using**: smoothed position, snap to paths, facing direction, routing and progress.

Stays an **Expo Go** build for now; function comes before publication. Expo Go on the App Store
(58.0.9) matches this project's SDK 58, so it can be opened on an iPhone today.

Not done yet: running on a physical phone or in Apple's iOS Simulator (which needs Xcode on the
Mac; it is not installed). The Overpass server (footpaths, building near me) has not been seen to work:
a hand-made query from a browser was refused (406). The app now names itself in its requests, which that
service asks for; check *Align: footpaths* early on the phone. Tried live: building search by name (Nominatim) and both NParks files.

## Materials needed (to collect)

How to take them is in [CAPTURE_GUIDE.md](CAPTURE_GUIDE.md). In rough order of usefulness:

1. **Two photos of the same sign from different angles**, both with visible reflections.
   Tests glare removal for real (so far only tested on an artificial pair).
2. **A set of 4-9 overlapping close-ups of one sign**, plus one whole-sign photo. Tests joining,
   and how much finer detail it gives (MacRitchie's thin trails are now followed without it).
3. **A walk with the phone**: stand at 3-4 identifiable spots shown on one map and note where
   you were (a screenshot of the phone's own map app at each is enough). This is the only way
   to measure how accurately the app places you.
4. **One square-on, glare-free photo of each sign already sent** (Ang Mo Kio Ave 5 PC, Lower
   Seletar, MacRitchie), for comparison with the difficult versions.
5. **A sign with a bold circular border photographed at a steep angle**, with the frame's four
   corners also in shot. Tests circle correction against corner correction.
6. **A floor plan photographed where it hangs, with location on, and the building's name.**
   The name matters most. Funan (the mall plan already sent) is done; the hotel's name would help.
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

## Test case: NParks signs from the web against the official maps

Run 28 Dec 2026. NParks lists 57 parks, of which 38 publish a map as PDF. All 38 were compared with
627 pictures found by web image search. None of these are in the repository. 41 pictures of park
signs were then looked at closely (a mix of real sign photos and copies of the artwork).

| Question | Result |
| --- | --- |
| Is the right park recognised? | Yes for 36 of the 38 whose park has a published PDF: the right map had the most agreeing points. Missed: Admiralty and Upper Seletar. |
| Are wrong parks rejected? | Mostly. NParks signs share legend, icons and logo, so wrong maps reached 46 agreeing points, but bunched together. Points are now weighted by how widely they are spread. With that rule one wrong map in the set would still pass (Kent Ridge for a Mount Faber sign, though Mount Faber scored far higher), and four right ones are turned down for weak evidence. |
| How well does the photo sit on the official map? | Typically within about 2 px on a 1400 px map (middle value over 36), and within 4 px for 30 of them. Two were 11 px out. Offsets above about 14 px cannot be seen by this check. |
| Is "You are here" found? | The label was found on 25 of 41; most tips are within a few pixels. Two false finds (a legend icon, the NParks logo), so the app shows the spot and asks. Small or dark labels are missed. |

What it led to:
- **Trails are now found by contrast in hue, not exact colour.** On a photo a 3 px trail drifts
  from orange to brown to pink. Matching one colour picked up the forest instead. Looking for "redder
  than both sides" follows the MacRitchie trail nearly end to end from one tap, and the tap may
  miss by a finger's width. Colours tapped later are traced separately and added.
- **Alignment on real data.** With north, the scale bar and one rough pin, the user's own MacRitchie
  photo was lined up with the real NParks tracks, and TreeTop Walk, Golf Link, Lornie Trail and the
  Petai loop all fall into place. The pin position was estimated, not measured on site, so this
  shows the shapes agree, not how accurate the dot would be there.
- Earlier the search could shrink the map onto one path and report a high match. Distances are now
  measured relative to the picture, the match is corrected for chance, and it refuses to
  start when too little path has been found (a short stretch gave a confident answer 12 degrees out).
- The NParks Tracks file had moved to a new ID, so "Align: NParks" could not have worked. Fixed, and
  one missing file no longer stops the other. The Tracks file is 25 MB: slow on mobile data.

## Maps inside maps

Built 28 Dec 2026. Once two maps are placed on the world, the app knows which lies inside which. The
overview shows the detailed map's area as a dashed outline; *Closer* and *Wider* buttons switch, and
light up when you walk into the detailed area or off its edge. Position and destination carry over.
A new map can also be placed by pointing at the same spot on one that is placed already.

Checked on the Central Urban Loop and Ang Mo Kio Ave 5 signs, placed by the real positions of parks
printed on them (6 pins, typical error 109 m; 4 pins, 17 m). The overview has a red circle
marking what the Ave 5 sign shows. The app's own answer for that circle was about 6 px (117 m) off
centre, radius 52 px against 48 printed.

Not done:
- **One route across both maps.** Each map plans on its own paths, so distances differ (an overview is
  drawn roughly), and a route on the detailed map cannot use paths that are only on the overview.
- Switching by itself while walking. It waits for a tap, so the map never changes under a finger.
- Finding the detailed map's place from the overview's printed circle or outline.
- The outline is the whole picture, title and legend included. Crop to the map for a tighter one.

## How many pins, how far apart

Measured 28 Dec 2026 on the Ang Mo Kio Ave 5 sign: 39 named road junctions were read off the straightened
photo by eye and compared with OpenStreetMap. Some junctions were used as pins (with 4 m of GPS noise on each
axis), the error was measured at the rest.

| Pins | Typical error | 90% within |
| --- | --- | --- |
| 2, at least 1.2 km apart | 34 m | 73 m |
| 2, under 200 m apart | 76 m | 269 m |
| 4, spread out | 25 m | 65 m |
| 8, spread out | 20 m | 54 m |
| 20 | 17 m | 49 m |
| All 38 others, plus local correction | 13 m | 36 m |

So on this sign (about 2 km across) the drawing, not GPS, sets the limit: roughly 15 m however many pins are
used with one stretch-and-turn for the whole picture. Part of this is misreading and the photo.

Simulated for other sizes, assuming the drawing is off by 1.2% (small park), 0.4% (CCNR) and 0.65% (mall) of its width, all
from the signs measured so far, and pin errors per axis of 3.3 m (open sky), 7 m (under trees), 10 m (GPS indoors), 1 m (building corners):

| Area | Pins | Typical / 90% |
| --- | --- | --- |
| Small park, 400 x 300 m | 2 at 350 m / 3 at 220 m | 5 / 10 m, 5 / 9 m |
| CCNR, 5 x 4 km | 3 at 2.9 km / 6 at 1.2 km | 15 / 30 m, 13 / 27 m |
| CCNR | 30 junctions + local correction | 5 / 11 m |
| Mall, 140 x 110 m | 4 GPS pins at 55 m | 10 / 22 m |
| Mall | 4 building corners | 1 / 2 m |

These are errors in placing the map. The phone's own position error comes on top.

**Next, and the most worthwhile step for accuracy: junctions as free pins.** Alignment already uses whole
path lines, but only to find one stretch-and-turn for the picture. Matching junctions one by one and correcting
locally is what gets below the drawing's own error. Needs: junctions of detected paths matched to real ones
after alignment (a wrong match must be thrown out), a smooth local correction in `georef.ts`, and grey roads
detected well enough on photos to have junctions.

## Boards with a cut-off edge

Built 28 Dec 2026. A sign's top is level and its sides upright, so three visible edges and the
camera's lens angle fix its shape. The lens is read from the photo; if missing, the app assumes a phone's
main camera and offers the 0.5x one. On the Ang Mo Kio photo (no lens data) the sign's circle, which
is not used, came out 9% off round for a main camera and 2% off for 0.5x. A short visible stretch of
one side is the weak point: place that handle with care.

Circle correction is **set aside**: the lettering outside the circle is worth keeping, and corners do more. Its
code and tests remain in `homography.ts` (`fitRim`, `unsquash`).

## Test case: floor plans (fire-escape plans, white lines on black)

Two photos, run 27 Dec 2026 (not in the repository).

| Photo | Result |
| --- | --- |
| Hotel floor (matt board, taken at an angle) | With dash joining on, both the blue accessible route and the red escape route are traced nearly completely, with one or two false bridges. Without it only the blue one is found. |
| Mall floor (glossy board, glare patches) | The orange "You are here" dot is found by colour. The blue dashed route is traced for roughly 40% of its length with dash joining: straight horizontal and vertical runs are found, sloping runs and the parts under glare are not, and there is one false bridge. |

Wall lines (27 Dec 2026): a detector for thin light lines on a dark board (brighter than their
own surroundings, so glare does not matter) extracts the walls cleanly on both plans,
including under the mall board's glare patches. The outline follows the building's true shape
(28 Dec), wings and notches included, on both plans. It is used to keep the position dot inside the building.

Fitting the plan to the building (27 Dec 2026): built. The building is looked up on
OpenStreetMap from where the photo was taken (or the first pin, or live GPS), and the plan's
outline is laid on its footprint by trying every rotation; near-symmetrical buildings give
several candidates to step through. The building can also be found by name (28 Dec; ION Orchard,
Northpoint City and VivoCity return outlines, Marina Bay Sands does not).

First real building (28 Dec 2026): the mall plan is **Funan**. Fitted to its OpenStreetMap outline, the
right way round scores 91% and the next best 70%, with the plan's south wing on the real one. Half
of the plan's outer wall is within 0.9 m of the outline and 90% within 4.9 m; the rest is where
this floor really differs from the outline (a recess on the west side, a longer south wing). A slight
stretch and skew is now allowed, since plans are rarely photographed dead square. Whether the dot is
right inside the building still needs someone standing there. "Funan Mall" finds nothing on
OpenStreetMap, so a search that fails is retried without "mall", "centre" and the like.

Lighting on dark boards (27 Dec 2026): correcting the negative and turning it back works in
principle and is built, with a prompt. On the mall photo it darkens the board overall (block
brightness 34-171 before, 11-126 after) but the glare patches are still clearly visible. A
second photo from another angle remains the real fix for glare.

Next for floor plans, in order of value:
1. **Check the dot inside Funan**: stand at two or three spots and note where the dot is.
2. **Upper floors from the ground floor.** The ground floor matches the footprint best. Other
   floors can be tied to it by features that sit in the same place on every floor: lift
   shafts and stair cores. Needs: a way to mark or detect lifts on each plan (the crossed-box
   symbol is a good target), then a fit between the two sets of marks; and a floor picker.
3. Corridors: the free space between walls, thinned to centre lines, as the walkable network.
   Rooms are free space too, so this needs door gaps and room size to tell them apart.
4. Stop the dot crossing walls: a position step that passes through a wall line is unlikely.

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

1. **Perspective from real roads.** (Less pressing now that boards with a cut-off edge can be
   straightened.) A circle seen at an angle is exactly an
   ellipse, and the ellipse fixes the tilt but leaves one unknown (how strongly the far side
   shrinks). Real road geometry can settle it: let the automatic alignment fit a full
   projective transform (8 numbers) instead of an affine one (6). Needs: a projective model in
   `georef.ts`, and a projective refinement step in `align.ts` (`homographyLsq` already exists).
2. **Import official map files (PDF).** The app only takes pictures today. Rendering a PDF
   page to an image on the phone needs a native module. Then: match the user's sign photo to
   it to carry over the "You are here" spot (matching shown to work on 36 signs, see above). A
   home-screen search of the 38 official NParks maps would follow naturally, subject to their
   reuse terms.
   Also: **video capture** (pull frames from a short sweep, pick sharp ones, feed them to the
   same joining code).
3. **Close-ups of the north arrow and scale bar.** ("You are here" is found by itself.) The matching code can
   now locate a close-up inside the main picture, which is the hard half. Still to do: read the
   arrow's direction (dark-pixel principal axis plus which end is heavier), find the bar's ends
   and read its number (needs text recognition), and have the app ask for each in turn. Today these are read by tapping on the main picture.
4. **Reading the legend automatically.** Needs text recognition (ML Kit / Apple Vision, which
   need the app's own build rather than Expo Go). With OCR, street and place names could also
   be matched against OpenStreetMap names for calibration with no pin at all.
5. **Recognising that a new photo is a map already in the library**, and merging into it.
   The matching code can do the comparison (see the web photo test); the library flow is not built. Combining is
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
  nparks.gov.sg (38 of the 57 parks listed; their reuse terms have not been checked).
- United States: the National Park Service publishes over 1,000 park maps as free,
  public-domain JPEG and PDF files (nps.gov/carto), and separate GIS data. Good candidates for
  bundled, ready-made maps.
- Worldwide: OpenStreetMap for paths and building outlines. No worldwide collection of park
  sign artwork is known.
- Not yet investigated: other national park agencies, national mapping agencies, and stores of
  georeferenced PDF maps.

## Known limitations

Detection
- Needs lines drawn in a colour distinct from their surroundings. Grey and black lines are still
  matched by exact colour, the weaker method.
- A tap that lands on a symbol or a water's edge picks that up too. *Undo* takes it back.
- Lines 1-2 px wide at the 1000 px working size are often missed.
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
- Circle correction (set aside, not in the app) removes the squash from tilt, not the "far side looks smaller" effect.
  Corners correct both but need the sign's frame in shot.
- Even lighting handles shade and dimness, not mirror-like reflections.
- Speed. Measured on a desktop for a 1300 x 1400 picture: reading the JPEG 0.19 s, straightening
  0.07 s, even lighting 0.09 s, writing the JPEG 0.26 s. So the corrections themselves are
  cheap; reading and writing JPEG in JavaScript is about three-quarters of the time. A phone's JavaScript
  engine is several times slower (unmeasured). Done so far: guided capture keeps pictures in
  memory and writes once at the end. Next: move pixel work to the GPU (a Skia or OpenGL
  pipeline can decode, warp and encode natively), which removes the JPEG cost entirely.
- Pictures are reduced to 2000 px when corrected; guided capture works at 1400 px.
- Even lighting can leave large coloured areas patchy (the green on MacRitchie), taking them for shade.
- Cropping cannot be undone or redone after the map is saved.

Calibration and position
- One transform for the whole picture (rotation, scale, stretch, skew). Illustrated maps that
  enlarge some areas will be off there; needs local (piecewise or thin-plate) warping.
- Automatic alignment needs the reference data to contain the lines that were detected, and
  searches at most 6 km around the pins.
- It does not notice a map whose paths have since been rebuilt.
- Photo location from the library depends on the phone passing EXIF location through.
- Position is foreground-only. No indoor positioning. One picture is one floor.

App
- Not run on a device. Camera, picker, GPS, compass, and speed are unverified.
- A map is in one folder at a time; folders cannot be nested or reordered.
- No way to rename or label route colours, export or share a calibrated map.

## Ideas

- Presets for known sign families (PCN: tap "PCN sign" and the standard colours are used).
- Let the user drag along a walkway to mark it, not only tap.
- Learn from walking: compare the GPS track with the detected paths and refine calibration.
- Named places, search, and turn-by-turn prompts.
- Repainting hidden areas of the picture with an image model.
