# Mapmaker: limitations and future work

One list, so nothing is forgotten. Update it whenever something is finished, found or deferred.
Last updated 31 Dec 2026.

## Where things stand

Working, unit-tested (193 tests), and driven end to end in Safari's engine (WebKit) at iPhone size
with simulated GPS:
- **Home page**: list of maps, search by name, folders inside folders, add button.
- **Making a map**: five numbered steps, any of which can be redone from a dropdown: Picture, Straighten, Place, Final map, Name and finish.
  The final picture is drawn while the map is being placed. Outdoor or Indoor is asked first. Outdoor uses the drawn roads or the park's outline; Indoor finds walls
  and fits the plan to its building. Many pictures can be added at once. Using a map is separate.
- **Pictures**: one photo, with a warning if a reflection hides part of it; published NParks maps recognised and straightened by themselves, floor plans too, other signs by the board's corners (placed under a magnifying glass,
  with slow movement geared down; the bottom may be cut off), reflections out and paper to pure white from one photo or several,
  everything around the plan to white, joining overlapping photos.
- **PDF** out and back in.
- **Placing**: "You are here" finder, pins, north + scale + one pin, automatic alignment
  (OpenStreetMap or NParks), building fit by location or name, cross-check against real paths.
- **Placing by the park's outline** when a sign shows few roads.
- **Placing by roads, with no pin**, and **stations with several floors**: see the two sections below.
- **Levels of detail**: maps of one place find each other. See "Maps inside maps" below.
- **Zooming**: two fingers (buttons only in a browser).
- **Checking the accuracy** on the spot, alone or with friends: see "One photo" below.
- **Using**: smoothed position, snap to paths, facing direction, routing and progress.

Stays an **Expo Go** build for now; function comes before publication. Expo Go on the App Store
(58.0.9) matches this project's SDK 58, so it can be opened on an iPhone today.

First used on an iPhone on 28 Dec 2026, in the version before the numbered steps. Not done yet: Apple's iOS Simulator (needs Xcode on the
Mac; it is not installed). The Overpass servers (roads, parks,
footpaths) answered hand-made queries on 30 Dec 2026, though often only at the second or third try, so placing may need *Try again*. Tried live: building search by name (Nominatim) and both NParks files.

## Materials needed (to collect)

How to take them is in [CAPTURE_GUIDE.md](CAPTURE_GUIDE.md). In rough order of usefulness:

1. **Two to four photos of the same sign from different angles**, all with visible reflections.
   Tests combining them where the glare is strong. (Junction 8's three photos had none that hid the print.)
2. **A set of 4-9 overlapping close-ups of one sign**, plus one whole-sign photo. Tests joining,
   and how much finer detail it gives (MacRitchie's thin trails are now followed without it).
3. **A walk with the phone**: stand at 3-4 identifiable spots shown on one map and note where
   you were: *Check accuracy* on the map does the noting. Five spots or more, best with two phones. This is the only way
   to measure how accurately the app places you.
4. **One square-on, glare-free photo of each sign already sent** (Ang Mo Kio Ave 5 PC, Lower
   Seletar, MacRitchie), for comparison with the difficult versions.
5. **A sign with a bold circular border photographed at a steep angle**, with the frame's four
   corners also in shot. Tests circle correction against corner correction.
6. **A floor plan photographed where it hangs, with location on, and the building's name.**
   The name matters most. Funan (the mall plan already sent) is done. The hotel is
   Sofitel, Tanjong Pagar: two named spots on it are still needed (see the floor-plan test case).
7. **A short video sweep across a sign** (5-10 s), for when video capture is built.
8. **Station plans: where the exits are.** For Bishan and Marina Bay, note which mark on the plan is which exit, and stand at
   two of them with the app. For Marina Bay this is the only way to place it.
9. **Running the app on a phone**: any crash, anything slow (note roughly how many seconds),
   and whether the compass cone points the right way.
10. **Reply from NParks**, if asked, on whether sign artwork can be reused and whether a full
   set of park map files exists beyond those on their website.

## One photo

Measured 29-30 Dec 2026. **All on simulated photos**: three official NParks files (MacRitchie, Sengkang Riverside, Kent Ridge), redrawn as photographed at an
angle in uneven light with blur, noise and JPEG, and compared with the file afterwards. Real 24-megapixel photos of whole signs are still to come.

**Size.** The files are drawn at print size, 1 x 1 m or 1 x 1.2 m. At 24 MP that is about 4 pixels per millimetre, for lettering of 5 to 11 mm.

| One 24 MP photo, nothing done by hand | Areas in the right colour | Lines and lettering right | Out of place, per metre of board (typical, worst 5%) |
| --- | --- | --- | --- |
| MacRitchie | 99.8% | 94.6% | 0.1, 0.4 mm |
| Sengkang Riverside | 96.6% | 98.4% | 0.1, 0.4 mm |
| Kent Ridge | 92.9% | 92.5% | 0.1, 0.3 mm |

- **12, 24 or 4 x 24 MP**: on a 1 m board the difference can hardly be seen. MacRitchie's lines, with exact corners: 89.5, 93.9 and 95.5% right.
- **Recognising the sign** (`known.ts`, made by `tools/known.ts`). Fingerprints of 41 published maps are kept, 1.6 MB, not the maps. All 33 simulated photos of whole signs were recognised, with
  blinding reflections too, and 10 of 12 that showed a quarter. The sheet's corners came out within 2.5 mm per metre, typically 1 (one blinding case: 7). **Real photos:** all four pictures of the MacRitchie
  sign were recognised, two of them without title and legend; none of the 19 pictures of other signs and plans was taken for a published map. A sign older or newer than its file is straightened to the file's
  layout. If the phone's browser engine is not available, corners are placed by hand.
- **Grey roads and shade.** Where grey roads and buildings fill a corner of the sign, they used to pass for shaded paper: roads vanished and greens came out pale (Sengkang: 57% of the colours
  right). Now light is taken to fall evenly, and a grey patch is shade only if the colours there are darker too.
- **Reflections**, share of colours right with one, two, three photos (before that change): mild 72-99, 88-99, 91-99%; clear 63-83, 82-99, 84-99%; blinding 41-45, 78-87%, 98% (one sign). So a second photo matters
  only with a reflection in sight. The app warns when over 6% of the board is a fifth brighter than the rest; photos without any reach 1%. Evening shade on a real board may set it off for nothing.
- **Photos of a small part**: 36 simulated close-ups, 4 to 11 times closer. 31 land on their print (typically 1 px), where 10 did before; the other 5 show a single road edge or next to nothing and are
  turned down. 0 of 48 close-ups of other signs and 0 of 38 pairs of real photos were matched wrongly. A photo that does not belong takes up to 20 s to be turned down.

**Is it exact?** In shape, nearly. Not in everything: lettering is as sharp as the photo, icons and routes keep the photo's colours, and dirt, scratches and strong reflections are lost print.
Truly exact would be to use the published file itself once the sign is recognised. That needs NParks' permission.

*Check accuracy* (`checks.ts`): the miss is measured against where the map says the spot is, so it holds the error of the map and of the GPS together. If five checks or more are off the same way,
it is the map; if they scatter, the GPS. Not used on site yet. The compass part cannot be tried in a browser.

Next:
- Place a recognised map on the world at once: its position could be kept with its fingerprint, after placing each map once.
- Shift a map by what the checks have in common, on a tap.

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
overview shows the detailed map's area as a dashed outline. Tapping inside it, or on its name, offers *Open this map*
beside *Route here*; a map that shows more of the surroundings, or lies over nearly all of this one, is a button in the corner
instead of an outline. Position and destination carry over.
A new map can also be placed by pointing at the same spot on one that is placed already.

Checked on the Central Urban Loop and Ang Mo Kio Ave 5 signs, placed by the real positions of parks
printed on them (6 pins and 4 pins). The overview has a red circle
marking what the Ave 5 sign shows. The app's own answer for that circle was about 6 px (117 m) off
centre, radius 52 px against 48 printed.

**Correction:** the 4-pin placement of Ave 5 was first noted here as good to 17 m. That was only how well the pins agreed
with each other. Against 39 separate junctions it was about 107 m off: one pin was misread by some 27 px and the fit
skewed the whole map to suit it. Pins may now skew a map only when they prove the drawing is skewed (an F-test at 1%).
The same four pins then give 21 m. The circle check above used the old placement.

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

**The same ground twice.** When a new map has been placed, and one of about the same size covers most of the same ground, the
app asks: keep both, replace the old one, or drop this one. Checked only once a map is placed: before that the app knows where
the photo was taken, not what it shows. Two different signs of one spot are asked about too, and can both be kept.

## Full sharpness on the screen

Built 31 Dec 2026. The files were always full size; the display was not. An iPhone shows a large picture that is scaled down
from a shrunken copy, so a 24-megapixel map looked like one of about half a megapixel. The map is now cut into squares of 1024 pixels at full and
half size (`tiling.ts`, `tiles.ts`), and those in view are laid out at exactly the size they have on the screen. Each size on the screen
gets pictures of its own: React Native reads a picture on an iPhone for the size it is first shown at and never again when it is shown
larger (`ImageSource` compares only the address), so that zooming in used to make a sharp map less sharp. Until the squares are there,
the whole picture is read once more for that size, up to 12 megapixels. Cutting happens
once for each map, when it is first opened, and takes some seconds; until then the plain picture shows. Seen in Safari's
engine, not yet on a phone.

If it still looks blurred when zoomed in, the map now says so: *Sharpening…* while squares are being cut, or why they cannot be.
An iPhone opened the whole picture again for every square, which could take minutes; it is now opened once, and what is being looked at is cut first.

## Trying a change on every map

Built 31 Dec 2026. `npm run check` makes every map in `saved-maps/` anew from its photos with the code as it is, the way the app does (joining,
straightening, cleaning, circle, legend, colours, placing), and compares with the last run that was kept: placed or not, share of
drawn roads on real ones and how far off they typically are, circle, legend, size, and how much of the picture looks different. It
writes `saved-maps/.check/report.html`, before and after side by side. `npm run check -- kallang` does only some; `npm run check -- --keep` makes the
present state the one to compare with. Where one place has several maps, it is also made from all their photos at once. Real roads are
fetched once and kept in `.check/web`. Placed by hand, and what was cropped by hand, are not part of it.

Photos are kept from this version on (`shots` in `types.ts`, `uploads.ts`); older maps have their first photo, and what others were joined to.

## Placing by roads, connectors and water

Built 2 Jan 2027, after the Lorong Halus sign was put on the wrong roads with a score of 97%, and the Punggol Waterway sign nowhere. Three changes:

- **More to go by.** Dark green lines may lie on NParks' own connector lines (they come with the app) or on roads; the edges of blue areas lie on the coast, rivers and lakes from OpenStreetMap; orange cycling paths count as roads.
- **An honest score.** It asks both ways. Of what is drawn, how much has its real line within about 1.4% of the sign's width? And of the main roads, connectors and large waters that are really there, how much is drawn? The score is the root of the two multiplied. On the signs at hand the right places came to 0.56 to 0.92. Wrong ones stayed at 0.54 and below, and a place in between is taken only if nothing else comes near it.
- **Starting from "You are here".** If the photo says where it was taken, that spot is tried first. At the end each part of the sign is moved onto the nearest real lines.

| Sign | Score | Drawn roads typically off by |
|---|---|---|
| Lorong Halus PC | 76% | 4.0 m |
| Punggol Waterway Park | 73% | 1.8 m |
| Lower Seletar Reservoir Park | 85% | 5.2 m |
| Kallang PC | 85% | 4.2 m |
| Hyde Park, an estate map | 76% | 0.8 m |
| Coney Island, Bishan | by the park's outline: 88%, 95% | few roads |

"Off by" counts only roads with a real one within 25 m. Farm roads at Lorong Halus are drawn but are not streets on OpenStreetMap: about half of its roads have a real one.

**The overview of the Park Connector Network** on the signs is drawn to scale. Placed whole, over 30 km, its connectors lie typically 62 m from NParks' surveyed lines, three quarters within 111 m, one in ten more than 190 m off. So it is right for finding one's way between signs and too coarse to walk by; the signs are placed on the surveyed lines themselves instead.

## Placing by the park connectors alone

Built 2 Jan 2027 (`pathplace.ts`, `pathmatch.ts`). Roads, water and parks may be missing from a sign; the park connector it is about never is. So can every sign be given its piece of the network by the path drawn on it?

**What the app knows.** 124 stretches from NParks (336 km, each with its loop), 45 more that only OpenStreetMap has (76 km), and the Round Island Route, Coast-to-Coast Trail, Rail Corridor and Eastern Corridor (162 km). They come with the app, so this needs no connection. `tools/pcn.ts` makes the file anew. pcn.nparks.gov.sg has a page for each connector and pictures of the long routes, but no lines to download.

**Which stretch.** By where the photo was taken: always, and the sign is named after it. Without that, by the shape of what is drawn:

| Drawn as a sign, slightly wrong as by hand | From "You are here" | From the position only | No position at all |
|---|---|---|---|
| The connectors around, a quarter of them missing (42 places) | 42 right | 39 | 37 |
| The one central path and nothing else (33 places) | 10 right | 9 | 4 |

"Right" is within 5% of the sign's width. In the first row nothing wrong was called certain; in the second, one in each of the last two columns was. A straight stretch has no size of its own and fits anywhere along itself. **So one path by itself is enough to say which connector it is if the position is known, but mostly not to place the map; the connectors that join it are.** The scale bar and north arrow would settle the rest: not tried.

**On real signs**, with roads, water and parks left out: Lorong Halus and the Wetland sign are placed even with no position, typically 20 to 30 m off; Punggol, Ang Mo Kio Ave 5 and the whole-island overview from the position; Kallang and Coney Island come out right but are not called certain; Lower Seletar is right but coarse (124 m). The Coast-to-Coast Trail sign, a white line on brown with no roads at all, is found by that line alone.

**When it is used.** Roads and water are finer, so they go first, then the park's outline. If neither is certain, the connectors are tried before anything uncertain is believed.

**By the circle** (`round.ts`): a circle at a slant is an ellipse. With the lens known only two ways of holding the camera give it, and the straight things round the circle tell which. Six real photos, up to 16 degrees off, came out round and level. Nearer to square-on than about 14 degrees the slant cannot be told from the ellipse, and it is only made round.
**By the ground** (`level.ts`): a board that could not be told is straightened by its placement, if that is beyond doubt.

Limits: no photo was taken at more than about 16 degrees; a sign whose drawing is itself out of scale is bent to fit, in parts of about an eighth of its width.

## Only the map: circles and cropping

*Since 2 Jan 2027 the cut is a rectangle round the circle, with the small names just outside it, and* Crop *is a rectangle too.*

Built 31 Dec 2026. A park connector's map is a circle on a rectangular board. `ring.ts` finds it from its thin outline: the square
lines of its bits meet in the middle. On the ten signs at hand it found all five kinds of circle map and nothing on the others;
a red "you are here" circle on a larger map is told apart because the print goes on across it. The map is then what is inside:
title, web addresses and rules go, a list under the circle becomes the legend, and "which map am I on?" asks about the circle, not the
board. That is why Junction 8 no longer counts as being on the Kallang sign. *Crop* does the same by hand.

## Routes without tracing

31 Dec 2026: tracing paths off the picture was taken out. Buildings' edges, lettering and stains kept being taken for roads, and
checking against real ones removed only some. Routes now follow the real roads and paths under the map (`net.ts`). Not drawn unless
a route is planned. Needs a connection once for each map. `tracks.ts` is in the history before this date.

## Three ways of reading roads

A sign's roads are looked for (1) in the grey of the cleaned, recoloured print, (2) as lines darker than the photo's paper, (3) as pale
streets on a darker ground, following their middle lines. Lower Seletar failed by (2), whose lines were mostly reflections and
stains, and is placed by (1), Hyde Park (Seletar), whose roads are white, by (3): 78% on real roads. All were refused at seven wrong places. When stains lower the score
everywhere, a placement is taken if it stands out from every rival instead (best at least 50%, the next no more than 0.62 of it).

## How exact a placement is

31 Dec 2026, today's maps placed anew after being cut to their border, and every bit of drawn road measured against the nearest real one that is within
25 m (median, and what 80% are within): Hyde Park 1.5 and 3.5 m, Kallang 1.6 and 3.4 m, its older photo 2.8 and 5.9 m, Ang Mo Kio Ave 5
4.0 and 9.1 m, Lower Seletar 4.8 and 9.1 m. This does not depend on GPS, which only says where to look. The rest is how the
sign was drawn, and a double road being drawn as one line.

**Tried and left out.** (1) A last fine adjustment, each part of the sign moved by its own roads: judged on roads it had not been
shown, medians changed by 0 to 0.8 m, and Lower Seletar and Hyde Park kept fewer roads within 25 m. (2) Learning GPS's error from the paths walked on: on simulated walks with a slow
4 m drift the median error of the dot fell from 4.7 to 3.4 m where the path walked is known, but rose to 7.3 m on a path 8 m
beside a known one. Park paths and pavements are missing too often for that. (3) Apple's positioning by camera needs street imagery, which does not
cover places closed to cars, so not parks.

## One known spot and a compass

"I am at this junction" fixes one point. It does not give the scale, or how the drawing is bent, and GPS still wanders by 3 to 10 m
as one walks on. A phone's compass is commonly 5 to 10 degrees off, more near steel: 5 degrees is 9 m after walking 100 m. Lining
up dozens of road junctions gives turn, scale and bends at once, and far better. So the compass is used for facing only.

## Placing a sign by its roads alone

Built 29 Dec 2026 (`roadslide.ts`), the outdoor twin of the shape search for buildings. A sign leaves many streets out, so what is *drawn* is the kernel: at 30 sizes
and 108 turns it is slid over the real streets round the phone, and scored by how many drawn roads have a real one under them running the same way. The
best five are then let tilt, as a photo at an angle does, and each part of the sign may shift a little by itself.

| Test (every OpenStreetMap street within 4.5 km) | Result |
| --- | --- |
| Three photos of the Ang Mo Kio Ave 5 sign: straightened, cropped at a slant, and as taken with trees above it. Position right or 100-200 m off | All 15 runs placed |
| Against 39 junctions read off the straightened one | typically 15-17 m off, about 65 m at worst (south-east corner) |
| Six pictures of five signs at 87 random places 3.5 km or more away | none placed |
| Lower Seletar (weathered), MacRitchie (trails, few roads), Central Urban Loop (parks and a few expressways) | turned down: a pin is still needed |

Accepted when 72% of the drawn roads lie on real ones and no other place comes close. Right placings reached 75-87%, wrong ones 67% at most. **All right
ones are of one sign**, so the limit needs more signs to be trusted. One wrong place did pass at first, by squeezing the whole sign onto a single road; that is now ruled out.

**Correction.** The results in the next two sections were measured against about 40 streets picked by hand, not every street. With all streets the
junction matching from one pin found nothing on this same sign. It is kept as a second try, after the sliding, and for two pins or more. *Straighten by the
roads* rests on it and has not been tested again with all streets: expect less of it than the table says.

If the main OpenStreetMap server does not answer, a second public one is asked. Time in the phone's JavaScript engine on a computer: about 50 s, in the background.

Next:
- More signs with streets on them, to test the limit.
- Trails, park connectors and water as well as roads, for signs like MacRitchie.
- The last 65 m in the corner of a hand-drawn sign.

## Placing a park sign by its outline

Built 30 Dec 2026 (`src/lib/parks.ts`), for signs that show hardly any roads. Flat printed green areas are outlined (leaves and grass are never flat) and laid on the
real parks within 2.5 km: every turn is tried, then size and slant are fitted. Whatever roads the sign has then settle the placement, while the park's edge keeps its say.

| Sign | Roads alone | Outline, with roads |
| --- | --- | --- |
| Bishan-Ang Mo Kio Park, irregular board, no roads | nothing | both halves of the park, 95% overlap, by itself |
| Kallang Park Connector, badly faded | nothing | two parks and the roads by them, by itself |
| Ang Mo Kio Avenue 5 (four photos) | found | found |

Each of 14 pictures was also tried at five places, four of them wrong: no wrong place was ever called certain. On the Bishan board the outline fits to about 6 m. The real
footpaths, which were not used, lie on the drawn ones in River Plains and drift by 10 to 20 pixels towards the far end of Pond Gardens, where OpenStreetMap's park stops short of the drawn one.

Limits:
- A single small or oval park proves nothing: the app then asks "Is it ...?".
- Green that is not a park on OpenStreetMap (school fields, verges) does not count.
- Outline data (c) OpenStreetMap contributors.
- On signs of more than 4.5 km across, roads have no say: streets lie so close together that anything fits.

## One colour for each printed area

Built 31 Dec 2026 (`src/lib/fill.ts`), after the faded Kallang sign came out blotchy. Colours used to be decided pixel by pixel, so stains and shade tipped parts of a building into another
colour. Now the areas are told apart by the edges in the photo (print has edges, stains have none), each decides by majority which printed ink it is, and is filled with it; lettering goes on top.
Only on signs whose NParks colours are recognised. Where a stain has a sharp edge, or an area is very small, some flecks remain. Grey smudges beside roads are kept on purpose: a faded road looks the same.

## Whitening beside placing, and paths by themselves

Built 30 Dec 2026. The final picture is begun as soon as the photo is straight, and matching the map to the world runs in a second thread of the hidden page (`page.ts`), so the two do not wait
for each other. In a stand-in for the phone's web view, colours and paths came back in 1 and 2.5 s while the picture was still being drawn. If the thread cannot start, the page does both.

Once a map is placed, real roads, park connectors and footpaths are laid over it (`tracks.ts`). A colour found as a band along those far more often than beside them is what paths are drawn in; what is
drawn in it but lies on no real one (titles, buildings, insets) is dropped. Thin pale paths on green are followed by contrast. Right on the main roads and connectors of the two park connector signs; on the
Bishan board most main paths, not all. It needs a connection.

**How many photos?** Simulated 24-megapixel photos of one official map (MacRitchie, as a 1.6 m board), with reflections that move with the camera:

| Photos | Lines and lettering right | Out of place, typical, per metre |
| --- | --- | --- |
| One, no reflection | 92.4% | 0.10 mm |
| One, clear / blinding reflections | 91.9 / 89.7% | 0.13 / 0.14 mm |
| Two, second one step aside, phone parallel | 90.5% | 0.15 mm |
| Two, second turned 15, 30 or 45 degrees | 91.6, 91.3, 91.5% | 0.10 mm |
| Two, blinding, second from 30 degrees | 91.2% | 0.12 mm |
| The whole board and its four corners, no reflection | 93.9% | 0.14 mm |
| Four corners, no whole view: no / clear reflections | 87.3 / 66.1% | 0.25 / 0.43 mm |

So the second photo may be taken from an angle, and four corners alone are worse than one photo: small errors add up at the seams, and a corner's reflection is covered by no other photo.

## The eyedropper, and why finding paths froze the app

Finding paths ran on the screen's own thread, in the engine that may not turn JavaScript into machine code: 5 to 66 s without an answer, simulated on a computer. It now runs in the
browser engine with a quicker thinning step: 0.4 to 0.6 s, with the screen free. A tap takes what runs on beyond the finger as a band, so not the letters printed on a path.
Known: a colour that a title or a building shares with a path is traced there too; *Edit by hand* removes it.

**Sharpness.** The step where a map was checked, and placing it, showed a small preview of about 1500 pixels, and the lines on top were drawn small and enlarged. *Colours and legend* in step 4 shows
the final picture and says how many pixels it has and which engine made it; lines are redrawn at every zoom. If it says "slower engine", the picture was limited to 12.5 megapixels.

Still weak on the new photos: a strong band of reflection on the Ang Mo Kio Avenue 5 sign hides part of a road without a warning, and small buildings on the faded sign keep some flecks.

## Roads from a pin

Built 28 Dec 2026 (`junctions.ts`). From one rough pin, usually "You are here", the app fetches the real roads, tries every
direction and scale, matches road junctions one by one, throws out those that disagree, and corrects the
drawing locally. No north arrow, scale bar or walk is needed.

| Sign | Test | Result |
| --- | --- | --- |
| Ang Mo Kio Ave 5 | 16 tries, pin up to 35 m off, direction and scale unknown | All placed, 12-14 m typical error, 23-33 junctions |
| Same, worst part | Where trees reflect in the board | About 48 m (90% figure) |
| MacRitchie | 8 tries, few roads on the sign | All placed, 22-32 m from the trail-based placement (not from known positions) |
| Both | 120 tries with the pin in a wrong place or on the wrong town | No wrong placement passes the final rule |

A placement is accepted when 10 junctions agree. With fewer, the fit must be good, clearly better than any other answer, and
explain the roads that are drawn. That last rule was added after wrong placements passed: they explained at most 11%
of the drawn roads, right ones 38%, and the limit is 22%. The limit was chosen on these same tries, from two signs, so
more signs are needed to trust it. If nothing passes, the app says so and asks for another pin.

Next:
- Try it on more signs, above all ones with few or curved roads.
- Speed: about 2 s on a desktop for the search, plus 2.5 s to find roads. A phone may take several times longer.
- Use park connectors, water and railway lines where there are few roads.

## Stations and buildings with several floors

Built 28 Dec 2026, tried on plans of Bishan and Marina Bay (not in the repository: they show staff and plant rooms).

- **The outline is the wrong thing to match.** The footprint on a map is the whole site with its exits; the platform is a plain
  rectangle underneath. On Marina Bay the best outline fit was 58% for the concourse and 52% for the platform, too weak to use.
- **Exits place the concourse.** Tap an exit on the plan and choose its letter; two exits far apart are enough. OpenStreetMap
  has Bishan's exits A to E. Marina Bay's were not found by name, so its pins must be made standing at the exits.
- **A lift ties the floors.** One sheet is cut into floors by boxing each; tapping the same lift on every floor lets the platform
  follow the concourse. A second shared spot handles floors drawn at different scales.
- Accuracy is not known: the exits in the Bishan test were tapped by guess, to test the steps only.

Next:
- Take the platform's direction from the railway tracks on OpenStreetMap, which run along it.
- Check Bishan by standing at two exits. Underground, GPS is close to useless, so *I'm here* at a lift or exit is the way to
  restart the dot; walking on from there needs step counting (motion sensors).
- Which floor you are on is chosen by hand. The phone's air-pressure sensor could suggest it.

## Making a map in steps

Built 28 Dec 2026 after the first use on a phone. Checked in Safari's engine at iPhone size with simulated GPS and saved OpenStreetMap data:
one sign from photo to Finish, two floors chosen together, a sheet with three floors, a failed step tried again, and a PDF saved and read back.

**Reflections.** They add light but do not change which colours the ink takes away, so ink and reflection can be told apart in one photo.

| Test | Colour error before | After |
| --- | --- | --- |
| Real photo of the MacRitchie sign, against the official print | 49.5 as taken, 25.5 with the old lighting | 13.4 |
| Official print with artificial reflections, 1 photo | | 6.5 |
| Same, 2 / 3 / 4 photos | 27.6 (old way, 2 photos) | 5.1 / 4.7 / 4.2 |

(Average difference per colour channel, 0 to 255.) 99% of the paper comes out exactly white.

**Everything around the plan to white.** Right on the mall and hotel plans and one station sheet. A sheet with a printed border that touches the drawings is
taken as one piece and needs its floors boxed or a crop.

**Ground floor stretched to the outline.** OpenStreetMap has only a building's outline on the ground, so this is offered for floor 1 alone. On Funan the
typical gap from wall to outline went from 1.5 m to 0.6 m; the widest tenth stayed near 8 m, where the outline has a recess the plan does not draw.
Agreeing with the outline is not proof that the inside is right.

**Filing.** Floor numbers are read from file names or typed. A sign goes into *PCN* when its name says park connector or it lies within 200 m of one (NParks
and OpenStreetMap data, 35 KB, in the app), and a sign nobody has named is called after the connector it stands on. By that rule Ang Mo Kio, Bishan-Ang Mo Kio Park, Punggol and East Coast are in; Botanic Gardens, Fort Canning, MacRitchie and Sentosa are not.

**PDF.** The picture is stored without loss, with the map's data inside, so it comes back exactly. Two floors came to about 1 MB.

Next:
- Read the building and floor off the picture (needs text recognition, so the app's own build).
- Import PDFs made by others (needs a native module).

## Lines first, and less to decide

Built 28 Dec 2026, after the cleaning turned out too strong in use: thin walls and pale legend symbols went white with the paper.

**Order.** Walls and lines are found first, on the photo as it is, and are kept and darkened. Only then does the paper go white. What lies outside the
plan is whitened by where it is, not by how pale it is. On park signs, lines are kept but not darkened, since roads there are pale on purpose.
The error against the official MacRitchie print is unchanged (13.4), and a residential plan whose walls had vanished has them all back.

**One switch.** Shade, colour and straightening always run. *Background is matte* skips the search for reflections.

**Legend.** Recognised by its rows of letters, set apart, shown under the map and in the PDF. Right on every floor plan tried that has one, but on a photo of Junction 8 from
further away the list stays on the map and has to be marked by hand. Screws beside a legend can come along with it.

**Straightening by itself.** The camera's angle is found from the plan's own right angles.

| Test | Result |
| --- | --- |
| Flat scan tilted by known amounts, 16 tries | 15 solved, corner error typically 0.07% of the plan's size, 0.11% at most |
| Junction 8 against the real outline | by hand 91.2%, by itself 91.8% |
| Residential plan against the real outline | by hand 92.0%, by itself 93.2% |
| Funan, from a more tightly cropped copy | worse (86% against 93%): the lens centre is lost |
| Park signs | turned down, as it should: winding roads have no right angles. Corners by hand |

**Resolution.** The finished map is drawn from the original photo in strips, up to 4096 px or 12.5 megapixels, and its PNG goes into the PDF unopened. Before, everything
was cut to 2000 px and saved as JPEG on the way. A 12-megapixel photo of Junction 8 gives a plan of 2167 x 1500 px, the same in the PDF.
Since 29 Dec 2026: 24 megapixels, joined and combined photos too. See "Heavy work in the browser engine".

**In the background.** One picture at a time; the next in a batch is looked at in advance.

Next:
- Try the timings on a phone (*Clean up*, *More* shows them).

## Heavy work in the browser engine

Built 29 Dec 2026 (`src/engine`), after feedback that placing lagged and maps came out coarser than their photos. Expo Go may not turn JavaScript into machine code; the browser
engine in every phone may. So the same code runs in a hidden web page, in a process of its own. The app is free meanwhile, and there is time and memory for full resolution.

Seconds on this computer. A phone may be faster or slower, by up to a factor of two or so. Energy: assuming 3 W for one core at full speed, and a battery of about 50 kJ.

| Step | App's own engine, 12 MP | Browser engine, 48 MP photo to 24 MP map |
| --- | --- | --- |
| Reading the photo | 11 | in the rest |
| First look: straighten, clean, sort | 8 | 2.5 |
| Its colours or doors | 5-12 | 0.5-1.5 |
| Final picture: straighten, clean, draw | 33-51 | 5-8 |
| Saving | 4 | in the rest |
| **Sum** | **60-85 s, 0.4-0.5% of the battery** | **8-12 s, under 0.1%** |
| Joining nine close-ups | not possible at this size | 24-34 s, about 0.2% |

So it does not need a computer. A server would add an upload of 10-25 MB per photo, a connection (poor in malls and forests), and someone to run it.

If the page does not start within 8 s, or dies, the app's own engine takes over, at up to 12.5 megapixels. Tested with a stand-in for the web view: working, killed halfway, and never starting.
Not tested in a real one on a phone.

**Moving the map** now follows the fingers on the phone's drawing thread (Reanimated and Gesture Handler, both in Expo Go). When placing, a tap counts at once, since it no longer waits for a
second one, and the compass redraws the screen at most once a second.

### Joining photos

A photo used to be compared at one size only, so a close-up, in which everything is larger, found nothing to agree with. Now both are compared at three sizes, and a photo may find its place through another one.
Where photos overlap the finest wins, the light is evened out, and what no photo shows counts as empty, whatever its outline.

| Check | Before | Now |
| --- | --- | --- |
| Real photos of one sign from different distances (11 pairs) | 7 matched | 11 matched |
| Two half photos of a sign sharing 7% (5 signs) | 0 matched | 5 matched, 0-2 px out at the seam, up to 7 px in 3000 at the far edge |
| The same sharing 12% | 3 | 5 |
| Made-up close-ups, 2 and 3 times nearer (24) | not counted | 24 matched |
| 4.5 times nearer (12) | not counted | 8 matched for certain; the rest had little on them, or only through a neighbour |
| Photos of different signs (152 pairs) | not counted | none matched |

Reflections cannot help to join photos: they move with the camera. Nor were borders needed.

**Doubled titles (31 Dec 2026).** The two photos were lined up on the map itself, and the title above it was carried along by
extrapolation; photos from the side made that miss by more than the fine adjustment could reach. The whole board is now lined up
once more before mixing, and where the two still do not agree only the first photo is used. Two signs of one area drawn
different ways up are no longer mistaken for one sign. Stretches that need no mixing are copied straight across, and
24-megapixel photos are no longer resized for want of half a megapixel.

## Floor plans: true black, true white, the rest untouched

Built 29 Dec 2026 (`tones.ts`). A first version that morning redrew the plan as walls and lettering only. In use it lost too much: coloured icons, some lettering, and
stairs and escalators, whose close lines look like shade. Now only what is white or black already, give or take a little, is forced:

- **White and black.** Uncoloured and nearly white becomes 255, uncoloured and nearly black becomes 0. Greys in between stay.
- **Walls** that are recognised are made solid black, but only where the photo has a line. Nothing is added.
- **Colour** is judged over a few pixels, since a photo scatters false colour round black print. Icons, routes and red lettering keep theirs. On black boards small coloured letters
  no longer get grey fringes, and white figures on coloured signs are lighter than the sign again.
- **Close lines** (over half of a small area is ink) are never whitened. Where a soft photo runs them into one grey or one black, the difference that is left is brought out.

The walls-only drawing is still made, unseen, to find the building by its shape. Placing is as good as before:

| Plan | Agreement by shape | 12 varied runs |
| --- | --- | --- |
| Junction 8 | 98% | 12 right |
| Residential plan | 97% | 12 right |
| Funan | 96% | 12 right |
| Sofitel | 91% | 10 right, never said to be sure |

Known limits:
- What the photo does not resolve cannot be brought back: on low-resolution copies tiny print stays blurred, stairs may show fewer lines than are printed, and a hair-thin red line can come out grey.
- On brushed metal some faint bluish flecks stay between close lines.

### Standard symbols

Built 29 Dec 2026 (`symbols.ts`). Floor plans share a few symbols, so these are looked for by shape, measured to a fraction of a pixel, and drawn anew as sharp black lines. Nothing is made
up: width, side and swing of a door, and the number of steps, are read off the photo. What cannot be measured is left as photographed.

- **Doors.** A leaf at a right angle to its wall with a quarter circle. It has to be round rather than cornered (or it is a pillar), or mirror another leaf (a double door).
- **Packed treads.** Lines up to 4.6 photo pixels apart, on white floors. Too close to place one by one, they are fitted as one even beat. Wider ones are clear already.
- **Crossed boxes** (lifts, shafts). Found now and then; the others stay as they are.

| Plan (all low-resolution copies) | Doors drawn, counting leaves | Wrong, judged by eye |
| --- | --- | --- |
| Residential plan | 10 of its 10 | 0 |
| Junction 8 | 61 | 2 or 3 |
| Funan | 23 | 3 (wall corners) |
| Sofitel | 64 | about 7 (wall corners, door-like fittings) |

How small can it be? On the residential plan shrunk step by step, all 10 doors survive at 7 pixels wide, 9 at 5 pixels, 2 below that, with at most one false one added. So a door should be 6 pixels wide or
more; a phone's full-size photo that is filled by the plan gives several times that.

Known limits:
- Doors drawn at another opening angle, sliding and revolving doors are left as photographed, and so are symbols on coloured floors, except that a door's lines are drawn over them.
- A flight can be sharp in one part and as photographed in the next, where the photo runs out.
- Takes 7-9 s more in the phone's JavaScript engine on a computer, twice (first look and final picture), while the screen stays usable.

Next: lifts and toilets, doors at other angles, and a tap to correct a symbol.

## Park maps in NParks' printed colours

Built 29 Dec 2026 (`parkColours.ts`), after collecting the PDFs on nparks.gov.sg and pcn.nparks.gov.sg.

**Is there one standard? No.** The roles are standard, the colours are not. Dark green is a park connector, one or two greens are parks and reserves, blue is water, greys are roads and buildings.
But 40 published maps have 37 different sets between them. The park connector loop brochures agree almost exactly; the parks do not: water runs from `#c5ecf6` to `#4dabd7`.
So the app holds all 40 maps' colours (not their artwork), picks the set that explains a sign best, greens and water first, and replaces only what has a close match.
A grey is never taken for a colour or the other way round, so that a road cannot become a river.

**Edges.** Not found by edge detection. Every pixel between two known flat colours goes to one of them. Thin lines and lettering have no flat middle, so they stay as photographed.

| Check | Result |
| --- | --- |
| 17 official maps, made to look like photos (blur, shade, cast, grain, JPEG) and cleaned | Typical colour difference (CIE76) in the coloured parts under 3 on 10 of 17; before, on none. Two got worse (Chestnut, Springleaf: a neighbouring set was picked). All 17 are in the table, so this shows it works for them, not for unknown signs |
| Real photos: MacRitchie, Ang Mo Kio Ave 5, Central Urban Loop, Lower Seletar, Punggol | All recognised. MacRitchie was given the set of its own PDF, twice |
| Maps in other styles (Fort Canning, one-north, Sungei Buloh, Eastern Corridor) | Three left alone; Eastern Corridor was changed slightly, wrongly |
| Time | About 5 s for 8 megapixels in the phone's JavaScript engine on a computer |

Known limits:
- A sign without a published PDF gets the nearest published set, which may not be its own. The round maps on park connector signs are such a case.
- Two very similar sets can be mistaken for each other (Sengkang for Pasir Ris).
- Cleaning can take a large mid-grey area for paper (Duxton Plain, Woodlands Healing Garden). It is lost before the colours are looked at.
- Dirt on the board stays, and so does the sign's frame if the corners are not placed.

Next: for a sign with a published PDF, recognise it and offer the PDF itself, the only truly exact copy (recognition was right for 36 of 38, see above). Needs NParks' terms of reuse checked first.

**Park maps** follow the same rule, more carefully still: only what is uncoloured and nearly white becomes white, and only what is uncoloured and nearly black becomes black. Pale washes, which used to be
whitened, now stay. The error against the official MacRitchie print is unchanged (13.5).

## OneMap for Singapore

Tried 28 Dec 2026. OneMap (Singapore Land Authority) offers no building outlines or road lines as data, and its search now needs an account. Its map
tiles are open, so outlines are traced from those, at about 30 cm a pixel.

| Question | Result |
| --- | --- |
| How true is a traced outline? | 39 of 40 HDB blocks traced, typically 0.11-0.14 m from the URA's official outline |
| Do walls sit closer than on OpenStreetMap? | Junction 8: typical gap 0.95 to 0.39 m. Funan: 1.02 to 0.53 m. Sofitel: OpenStreetMap was slightly better |
| Roads? | No. The open road layer (National Map Line) has only major roads, about 8 m to the side of the centre line. OpenStreetMap stays |

So OneMap is tried first in Singapore, and OpenStreetMap's outline is used when it fits clearly better. The building is still *found* on OpenStreetMap.

**Terms.** The Singapore Open Data Licence allows adapting with credit, which is shown. OneMap's general terms are stricter about its maps. Ask the
Singapore Land Authority before the app is published. An outline needs a connection the first time.

## Placing itself from the GPS position

Built 28 Dec 2026 (`slide.ts`). The plan's shape is the kernel: at 21 sizes and 40 turns it is slid over everything built around the phone, scored by building
inside its edge and open ground outside, and the best places are settled on the surveyed outline. No name, no pins. It starts as soon as the picture is finished.

**Why not satellite pictures.** Roofs lean away from where the walls stand, OneMap's satellite layer is closed to other apps (403), and Google's terms
do not allow it. The official map has the same buildings without either problem.

| Test | Result |
| --- | --- |
| Four real plans, no name given | All placed. Two from the real position stored in the photo, two from the middle of the building |
| Same four, position and outline varied, 100 runs | 96 right. The three wrong ones on the Sofitel said they were not sure |
| 160 tries with buildings from the URA's data (80 HDB blocks, 80 landmarks), turned, stretched and roughened like a photo, GPS wrong by about 20 m or 40 m | 141 right, typically within 0.5 m. Said to be sure in 96: 94 right, 2 about 11 m out, where the two official maps differ |
| The same plans with the phone somewhere else | Nothing certain in 152 of 160. So a photo without a location is never called certain |

The 160 are buildings both official maps draw alike; 20 others were left out.

Junction 8 improved by it: under its name OpenStreetMap has an outline that leaves out a strip of the building. Found by shape, the outlines agree 97%, before 91%.

What still needs a person:
- **Twins.** Blocks of flats of one design stand side by side. If GPS is nearer the wrong one it can be offered first. The app looks for copies nearby and then says it is not sure.
- **Near-rectangles** (Sofitel) fit almost as well turned round. "You are here" decides, if it is found on the plan.
- **A photo with no location, made into a map elsewhere.** The phone's present position is used, and refused unless the match is beyond doubt; then it asks for the name.
- **Underground stations** are not placed by outline.
- Other floors are laid on the walls of the floor that is placed. Tried only with two photos of the same plan.

Outdoors, signs are placed by their roads (see "Placing a sign by its roads alone"). Where that finds nothing, "You are here" on the sign and the phone's position make the first
pin; the label is found on 25 of 41 signs.

Time in the phone's JavaScript engine on a computer: about 14 s, in the background. Not tried on a phone.

## Test case: brushed metal (Junction 8)

Three photos of one fire-escape plan printed on a lift's metal panel, 28 Dec 2026 (not in the repository). Neither white paper nor a black board, and
the first real set of several photos of one board. The panel's corners were marked by hand at first; all three are now straightened by themselves.

| Question | Result |
| --- | --- |
| Does the metal turn white? | Yes, from one photo: grain and sheen go, walls stay. The smallest lettering was blurred in the photo already. |
| Placing it by the building's outline | 94% agreement the right way round, 73% for the next best. Typical gap from wall to outline 0.6 m, 0.3 m after stretching. |

What it led to:
- Black boards are recognised by lines lighter than their surroundings, not by darkness alone. The combined photo was a shade darker and came out as a negative.
- Red no longer turns pink where the background is darker than the ink.
- A board photographed from further away can now be matched to a closer photo (it was refused).
- Combined photos are nudged into place piece by piece, and another photo is used only where the first is clearly worse. Before, walls came out double.
  On this plate the extra photos add little: the single photo was good enough.

Still open: which floor the plan shows was taken to be 1 (it has exits, a car park ramp and a fire command centre). To be confirmed on site.

## Can OpenStreetMap alone straighten a map?

Outdoors, yes, when the sign has many clear roads. Tested 28 Dec 2026 by trying camera angles until the junctions agree (`square.ts`).

| Picture | Result (typical error) |
| --- | --- |
| Ang Mo Kio Ave 5, straightened by hand | 13 m |
| Same photo as taken, not straightened | 15 m |
| Same, roughly cropped first | 37 m: cropping loses where the lens pointed |
| 10 artificial tilts, up to 40 degrees sideways, or 30 with 20 from below | 12-15 m, one at 29 m |
| 14 tries with the pin in a wrong place | none accepted |
| MacRitchie as photographed | turned down: too few roads |

It needs at least 22 agreeing junctions, so it stays a button (*Straighten by the roads*) and not the rule. A full search took 105 s in the phone's JavaScript engine
on a computer. With few roads, or indoors, corners are still needed: a building's outline is one shape, often nearly symmetrical, and only right for the ground floor.

## Boards with a cut-off edge

Built 28 Dec 2026. A sign's top is level and its sides upright, so three visible edges and the
camera's lens angle fix its shape. The lens is read from the photo; if missing, the app assumes a phone's
main camera and offers the 0.5x one. On the Ang Mo Kio photo (no lens data) the sign's circle, which
is not used, came out 9% off round for a main camera and 2% off for 0.5x. A short visible stretch of
one side is the weak point: place that handle with care.

Circle correction was set aside here, and came back on 2 Jan 2027 with the lens taken into account (see *By the circle* above). Its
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

Second building (28 Dec 2026): the hotel plan is **Sofitel Singapore City Centre**, inside Guoco Tower. OpenStreetMap has the hotel
only as a point, so searching its name gives no outline; "Guoco Tower" gives two. The plan fits the long shopping podium
(91%), not the office tower (57%). But the podium is nearly a plain rectangle, so the plan fits almost equally well turned end for end
(90%), and the slanted end of the plan is not in the outline. Two spots marked on site would settle it.

Lighting on dark boards (27 Dec 2026; since replaced, see "Making a map in steps"): correcting the negative and turning it back works in
principle and is built, with a prompt. On the mall photo it darkens the board overall (block
brightness 34-171 before, 11-126 after) but the glare patches are still clearly visible. A
second photo from another angle remains the real fix for glare.

Next for floor plans, in order of value:
1. **Check the dot inside Funan**: stand at two or three spots and note where the dot is.
2. **Upper floors from the ground floor**: built, for floors on one sheet and as separate pictures, by tapping lifts or stairs they share. Not built:
   finding the lift symbol automatically.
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

1. **Perspective from real roads.** Built 28 Dec 2026, see "Can OpenStreetMap alone straighten a map?" above. Next: make it quicker, and use the
   building's outline the same way for a ground floor.
2. **Import official map files (PDF).** The app opens only the PDFs it made itself. For others, take a screenshot of the page. Rendering a PDF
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
4. **Text recognition.** Tried 29 Dec 2026 with Tesseract, which can run in the engine's page, so also in Expo Go (about 7 MB to fetch once). With only the
   lettering kept and the map turned seven ways: MacRitchie at the size of a full-resolution photo, 74 words, nearly all right; the web-size copies, only 6 to 8. So it is worth
   building once there are full-size photos to test on. Apple's and Google's own readers are better but need the app's own build. With it, street and place names could also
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
- Close-ups work up to about 4.5 times nearer than the whole picture. Nearer still, take one in between.
- Nothing recovers detail beyond what each photo holds.
- Combining must be done before pins and paths are added; they are not moved afterwards.

Picture correction
- Circle correction takes out the "far side looks smaller" effect only from about 14 degrees of slant on. Corners do at any angle, but need the board's frame in shot.
- Under the strongest reflections pale lines can fade away with them. The untouched picture is kept beside the clean one and used first for
  matching roads. A second photo from another angle fills such places in.
- Whitening takes a very pale tint for paper.
- Speed: see "Heavy work in the browser engine". Not timed on a phone.
- Finished maps stop at 24 megapixels (6000 px), at 12.5 where the browser engine is not to be had. More would not fit in many phones' memory.

Calibration and position
- Local correction needs matched road junctions. Pins alone give one turn and scale for the whole picture, so illustrated
  maps that enlarge some areas will be off there.
- Automatic alignment needs the reference data to contain the lines that were detected, and
  searches at most 6 km around the pins.
- It does not notice a map whose paths have since been rebuilt.
- Photo location from the library depends on the phone passing EXIF location through.
- Position is foreground-only. No indoor positioning.

App
- The numbered steps are in use on a phone since 28 Dec 2026; GPS, compass and speed there are unmeasured.
- **Photo picker that would not close** (reported and fixed 28 Dec 2026). Taps made while the app was busy opened the picker twice, and Expo's picker
  answers only to the last opening. `once.ts` allows one system screen at a time. Replayed in a browser, not yet confirmed on the phone.
- Published to Expo and opens in Expo Go (28 Dec 2026).
- **Backups** (28 Dec 2026): automatic copy to the computer, backup file, restore. Tried in a browser against the real development server;
  the share sheet, file picker and phone-to-computer copy still need a try on the phone. The published copy cannot reach the computer by
  itself; syncing to a cloud folder would need an account of some kind.
- The list of maps is one entry in the phone's storage. Android limits an entry to about 2 MB, so many large maps would need one entry each.
- **Update the packages later** (looked at 28 Dec 2026). `npm install` warns of 24 vulnerabilities (22 moderate, 2 high). 17 are only in the
  test tools. The other 7 come through `expo` (a build tool) and `react-native-svg` (a CSS reader this app does not use). Everything matches what
  Expo SDK 58 asks for. Do it as one step with the next Expo SDK: update Expo, `npx expo install --fix`, ESLint 10 once Expo's lint rules
  allow it, then all checks and a run on the phone. Expo Go must support that SDK. **Never `npm audit fix --force`:** it would replace Expo 58
  with 52 and react-native-svg 15 with 10.
- A map is in one folder at a time; folders are listed by name and cannot be reordered.
- No way to rename or label route colours.

## Ideas

- Presets for known sign families (PCN: tap "PCN sign" and the standard colours are used).
- Let the user drag along a walkway to mark it, not only tap.
- Learn from walking: compare the GPS track with the detected paths and refine calibration.
- Named places, search, and turn-by-turn prompts.
- Repainting hidden areas of the picture with an image model.
