# From sign to map: how to capture one

**In short:** photograph the whole map straight on with the Camera app, choose it in Mapmaker, check that it is straight, check that it lies in the
right place, and name it. The app does the rest while you do that. One sharp photo is usually enough.

1. [At the sign](#1-at-the-sign): which photos to take
2. [In the app](#2-in-the-app): the five steps
3. [Where the finished map is](#3-where-the-finished-map-is)

## 1. At the sign

### Which photos

| The sign | Take |
| --- | --- |
| **Nothing special** | **One**: the whole map, straight on |
| **A reflection hides print** | **Two**: the whole map straight on, and the whole map again from a step to the side |
| **Very small print, or a board of 2 m and more** | **The whole map, and close-ups** of the parts with small print; four, one for each quarter, are plenty |
| **Both** | The whole map, one from the side, then close-ups only where the print is tiny |
| **Too large for one photo** | Neighbouring parts that overlap by about a fifth, and still one of the whole from further back if there is any way to |

**Always include one of the whole map.** Close-ups alone come out less exact than a single photo, because small errors add up where they meet.

- **Straight on:** lens level with the middle of the map, phone parallel to it. Fill the frame, but keep the whole board and its border in the picture.
- **From the side:** about half a metre left or right, turned to face the map. Any angle from 15 to 45 degrees is fine. Reflections move, the print does not.
- **For joining, straight on is best.** Photos from the side are bent to fit the first one. Where one does not fit exactly, the first photo's print is kept.
- **Close-ups:** any order and distance. Each needs some lines or names in it, since bare paper cannot be matched. Tilt or shift until that spot has no
  reflection on your screen: every close-up brings reflections of its own. They repair glare too, but one photo from the side does it better.

### Settings

- Use the phone's own **Camera app**, then choose the photo in Mapmaker: that gives all 24 megapixels.
- No flash, no zoom: step closer or further instead.
- Keep location switched on. The photo then records where the sign stands, which is how the app finds the map's place in the world.
- Do not crop: straightening needs to know where the middle of the lens was.
- Wipe the board if it is dirty or wet.

### Make sure these are sharp

- the **north arrow**;
- the **scale bar**, with its numbers readable;
- the **"You are here"** marker;
- the **legend**. Stand close enough for its small print; the app shows it under the map.

Rivers, the coast and park connectors help to place a sign as much as roads do, so keep all of the map in the picture. A sign with hardly any of them is placed by the outline of its parks.

### What makes a picture hard to use

| Problem | Fix |
| --- | --- |
| Faded or stained board | Usually fine: pale print is brought back. Avoid direct sun on it, which washes out what is left. |
| Reflections of trees, sky or buildings in the glass | Stand so that something dark and plain (your own shadow, a wall) is reflected instead. Or take one more of the whole map from the side. |
| Sun directly on the map | Shade it with your body or wait for cloud. |
| Photo taken from below or from the side | Fine for floor plans, which are straightened by themselves. Fine for park signs whose map is in a circle, if the whole circle is in the picture. For others, include all four corners of the board if you can. |
| Map cut off at the edges | Step back. Cropped maps cannot be calibrated near the cut. |
| Blur | Hold still for a second after pressing the shutter; brace against a post in low light. |
| Dirt, moss, stickers | Photograph anyway. A map is placed by the roads that can still be seen; print under dirt is lost. |

## 2. In the app

![Choosing pictures, straightening, final map, naming, finished](screens.png)

The picture shows the invented sample map; step 3, placing, is not in it.

| Step | What you do | What the app does meanwhile |
| --- | --- | --- |
| **1. Picture** | *+ Add a map*, *Outdoor* or *Indoor*, then *Choose picture(s)*. The **i** beside it opens this guide. If there are several: *All the same sign: combine them*, or *A different map each* | Tells by itself which photo is the whole map, which is from the side and which is a close-up |
| **2. Straighten** | Look whether it is straight, then *Continue*. If not, *Place the corners*: those of the whole board, not of the map on it. *More* adds photos you forgot | Straightens, cuts the board out, and starts on the final picture |
| **3. Place it on the world** | Check that the purple lines lie on the printed roads, or round the printed park, then *Use this*. *Another* shows the next best. If you already have a map of the same ground, the app says so: keep both, replace the old one, or drop this one | Lays the roads and parks of the sign on the real ones nearby, or a floor plan on its building. Whitens the paper and restores the colours in the background |
| **4. Final map** | Usually just *Continue*. *Crop* cuts off what is not map. *Colours and legend* is for corrections | Shows the final picture. A map in a circle is cut to a rectangle round it, and its legend kept apart |
| **5. Name and finish** | Check the name and folder, *Finish* | Files it with others of the same building or network |

Steps 3 and 4 need a connection outdoors. You can leave at any time: an unfinished map stays on the home page and says at which step it is. The step's name at the top
is a menu for going back.

### Floor plans

The same pictures. Note the building's name and the floor: the app finds the building by its name and files the floors together. Include the ground
floor if you can, since it is the one that can be laid on the building's outline, and a lift or stair that every floor shows. GPS is weak indoors, so the "You are here" marker matters more than outdoors.

## 3. Where the finished map is

**On the phone, inside Mapmaker.** That is the only place a map goes by itself, unless you pair the phone with your own computer (below). Updating the app leaves it alone; deleting Expo Go deletes it.

To have it elsewhere:

| What | How | What you get |
| --- | --- | --- |
| **One map as a PDF** | *Save as PDF* when it is finished, or later under **...** beside it on the home page | The final map at full size, with its legend, scale and north. Its position and paths are inside, though not drawn on the page: *Open a Mapmaker PDF or backup* brings everything back |
| **All maps** | *Backup* on the home page | One `.json` file with everything, pictures included, for Mapmaker only. It cannot be looked at |
| **Copies on your own computer, by themselves** | Once: run `npm run sync` in this folder on the computer, then on the phone *Backup*, *Sync with my computer*, and type the address and code it shows | A folder for each map in `saved-maps/`, kept up to date whenever both are on the same Wi-Fi with Mapmaker open. Only for the phone you pair; nobody else's maps go there |
| **The same, while developing** | Run `npx expo start` in this folder and open the app from its QR code, on the same Wi-Fi | A folder for each map in `saved-maps/`, kept up to date. Maps that are already in that copy of the app are included |

In `saved-maps/<name> [<id>]/`:

- `picture.jpg` or `picture.png` **is the map**: straightened, whitened, in its final colours. For a map that is not finished it is still the photo.
- `map.json` is its position, paths, name and folder. Not a picture.
- `legend.png`, if the legend was cut off the map; `map.previous.json`, the version before.

The photos themselves are beside those folders, in `saved-maps/photos/`.

Git ignores that folder, so your maps are never uploaded with the code.

## If an official version exists

Many park authorities publish their maps as PDF or image files (NParks does for Singapore's
parks; the US National Park Service does for its parks). An official file has no glare, no
tilt and full detail. Use it as the map, and photograph the sign only for its "You are here"
marker.

## Not supported yet

A short video sweep across the map, in place of several photos. See the roadmap.
