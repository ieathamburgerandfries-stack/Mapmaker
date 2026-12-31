import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  Image,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Circle, G, Path, Polygon, Polyline, Text as SvgText } from 'react-native-svg';

import { BorrowPin } from '../components/BorrowPin';
import { Legend } from '../components/Legend';
import { useAccuracy } from '../components/Accuracy';
import { MapCanvas, MapCanvasHandle } from '../components/MapCanvas';
import { run } from '../engine';
import { savePicture } from '../imageio';
import { Alignment, crossCheck, enoughToAlign } from '../lib/align';
import { averageFixes, Fix } from '../lib/filter';
import { Building, Exit, fetchBuilding, findExits, findBuildings, fitOutline, NamedBuilding, OutlineFit, Stretch, stretchToOutline } from '../lib/footprint';
import { officialOutline, ONEMAP_CREDIT } from '../lib/onemap';
import { certain, Placement } from '../lib/slide';
import { applyH } from '../lib/homography';
import { floorTitle, isGround } from '../lib/library';
import { STRAIGHTEN } from '../steps';
import { fetchFootpaths, fetchNParks, fetchRoads, inSingapore, OSM_CREDIT, SG_CREDIT } from '../lib/osm';
import type { ParkFit } from '../lib/parks';
import { keepInside, RGB } from '../lib/raster';
import { useLocation } from '../hooks/useLocation';
import { compassPoint, formatDistance, formatWalkTime, haversine, parseLatLng } from '../lib/geo';
import { bearingOnPicture, controlSpread, fitGeoRef, GeoRef, withTies, geoToPx, pxToGeo } from '../lib/georef';
import type { RoadFit } from '../lib/junctions';
import { covers, floorsOf, levels, Neighbour, placed, refOf, sameHouse, shareOn, toOtherFloor, twinsOf } from '../lib/levels';
import { dist, progressAlong } from '../lib/polyline';
import { findRoute, Route, snapToNetwork } from '../lib/routing';
import type { ControlPoint, LatLng, MapDoc, Px } from '../lib/types';
import { fileUri, imageUri, newId, removeMap, setPicture, updateMap, useMaps } from '../store';
import { Button, colors, confirm, notify, Sheet } from '../ui';
import { replaceRoute } from '../lib/tracks';
import { cornersFor, draw, foundOn, look, PHOTO_REACH, pictureOf, seek, seekParks, seekRoads, tracksAhead, tracksOn, useJob } from '../work';

type Mode = 'navigate' | 'calibrate' | 'paths';

/** Finger-sized hit radius, in screen pixels. */
const HIT = 22;
const rgb = (c: RGB) => `rgb(${c.map(Math.round).join(',')})`;
const pts = (a: Px[]) => a.map((p) => `${p.x},${p.y}`).join(' ');

/** On the floor buttons: the building's name is on screen already. */
const floorName = (f: MapDoc) => (f.floor ? floorTitle(f.floor) : f.name.split(': ').pop() ?? f.name);

/** What carries over when stepping between maps of the same place: where to look, where to go, where the user said they are. */
export type Arrival = {
  look?: LatLng; closer: boolean; dest?: LatLng; hand?: LatLng;
  /** Coming from another floor of the same sheet: the same spots on this floor's picture. Works even when neither is placed. */
  floor?: { look: Px; hand?: Px };
};

/**
 * One map. `use` shows it: where the user is, and routes. The other two are steps in making it, under the step bar:
 * `place` puts it on the world (starting by itself on a map that is not placed yet) and `paths` traces the walkways.
 */
export function MapScreen({ map, job, bar, arrive, onBack, onSwitch, onNext, onEdit, onStep, onColours, onKeepOld }: {
  map: MapDoc; job: 'use' | 'place' | 'paths'; bar?: React.ReactNode; arrive?: Arrival; onBack: () => void; onSwitch: (id: string, arrive: Arrival) => void;
  /** Making: this turned out to be a map the user has already; on to that one. */ onKeepOld?: (id: string) => void;
  /** Making: on to the next step. */ onNext?: () => void; onStep?: (n: number) => void; /** Making: the colours and legend of the final picture. */ onColours?: () => void;
  /** Using: change something about this map. */ onEdit?: () => void;
}) {
  const indoor = map.kind === 'floorplan';
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const { maps } = useMaps();
  const canvas = useRef<MapCanvasHandle>(null);
  const loc = useLocation(job !== 'use');
  const mode: Mode = job === 'place' ? 'calibrate' : job === 'paths' ? 'paths' : 'navigate';
  /** What went wrong, and how to do it again. */
  const [trouble, setTrouble] = useState<{ title: string; why: string; again?: () => void; harder?: boolean } | null>(null);
  const [byHand, setByHand] = useState(false); // showing every tool for placing by hand

  // Navigate
  const [tapped, setTapped] = useState<Px | null>(null);
  const landing = useMemo(() => {
    if (arrive?.floor) return { look: arrive.floor.look, dest: null, hand: arrive.floor.hand ?? null, zoom: 2 };
    const ref = arrive && refOf(map, maps);
    if (!ref || !arrive?.look) return null;
    const px = (g?: LatLng) => (g ? geoToPx(ref, g) : null);
    return { look: px(arrive.look)!, dest: px(arrive.dest), hand: px(arrive.hand), zoom: arrive.closer ? 1.6 : 3 };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, []);
  const [manualPx, setManualPx] = useState<Px | null>(landing?.hand ?? null);
  // A route is planned from `from` (where the user was when it was requested or last re-planned) to `dest`.
  const [nav, setNav] = useState<{ from: Px; dest: Px } | null>(landing?.dest ? { from: landing.hand ?? landing.look, dest: landing.dest } : null);
  const hint = useRef<{ route: Route; along: number } | null>(null);
  // Calibrate
  const [pending, setPending] = useState<Px | null>(null);
  const [coordText, setCoordText] = useState('');
  const [exits, setExits] = useState<{ station: string; list?: Exit[]; open: boolean }>(() => ({ station: map.building ?? map.name.split(': ')[0], open: false })); // a station's exits, as pins
  const [borrowing, setBorrowing] = useState(false); // taking a pin's position from another map
  const [averaging, setAveraging] = useState(0); // seconds left while averaging GPS for a pin
  const fixes = useRef<Fix[]>([]);
  const [candidate, setCandidate] = useState<{ alignment: Alignment; osm: LatLng[][]; credit: string; roads?: RoadFit; park?: ParkFit } | null>(null);
  /** Parks whose outline fits, when a sign has too few roads: the best first. */
  const [green, setGreen] = useState<{ fits: ParkFit[]; at: number; sure: boolean } | null>(null);
  // Reading the map's own north arrow or scale bar: two taps each.
  const [tool, setTool] = useState<{ kind: 'north' | 'scale'; pts: Px[] } | null>(null);
  const [lengthText, setLengthText] = useState('');
  const [swatches, setSwatches] = useState<RGB[]>([]);
  const [naming, setNaming] = useState<{ text: string; found?: NamedBuilding[]; why?: string } | null>(null); // searching for a building by name
  const [bfit, setBfit] = useState<{ fits: (OutlineFit & { ring?: LatLng[]; official?: boolean })[]; at: number; ring: LatLng[]; name?: string; official?: boolean; credit?: string; stretch?: Stretch | null; /** Found by its shape around the phone; `sure`: nothing else comes close. */ found?: 'sure' | 'unsure' | /** By where the phone is now, which may not be where the photo is from. */ 'here' }>({ fits: [], at: 0, ring: [] });
  // Detected stretches with no real path under them (indices into map.edges), after a cross-check.
  const [doubt, setDoubt] = useState<number[] | null>(null);
  // Paths
  const [selected, setSelected] = useState<string | null>(null);
  const [detect, setDetect] = useState<{ colours: RGB[]; seeds: (Px | null)[]; dashed: boolean; tolerance?: number; found?: number; inferred?: number; /** Found without being shown a colour. */ auto?: boolean } | null>(null);
  /** Looking for paths, in the background: the screen stays usable. Only the latest search counts. */
  const [seeking, setSeeking] = useState(false);
  const search = useRef(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [snap, setSnap] = useState(true);

  const edit = (change: (m: MapDoc) => MapDoc) => updateMap(map.id, change);
  const diag = Math.hypot(map.width, map.height);

  // ---- Where is the user on the picture? ---------------------------------
  const hints = useMemo(() => ({ north: map.north, metersPerPx: map.metersPerPx }), [map.north, map.metersPerPx]);
  const savedRef = useMemo(() => refOf(map, maps), [map, maps]);
  const georef = candidate?.alignment.ref ?? savedRef; // preview a proposed alignment before it is accepted
  const mPerPx = georef?.metersPerPx ?? null;
  const check = useAccuracy(map, georef, loc), accuracy = useRef(check);
  useEffect(() => { accuracy.current = check; });
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => (accuracy.current?.back() || onBack(), true));
    return () => sub.remove();
  }, [onBack]);
  const gpsPx = useMemo(() => {
    if (!georef || !loc.coords) return null;
    const p = geoToPx(georef, loc.coords);
    // Inside a building you cannot be outside its floor plan: if GPS says just outside
    // (within its own error radius), pull the dot back to the nearest point of the plan.
    if (map.kind !== 'floorplan') return p;
    const slack = (loc.coords.accuracy ?? 15) / georef.metersPerPx;
    const q = map.outline
      ? keepInside(map.outline, p) // the building's own outline, if it has been found
      : { x: Math.max(0, Math.min(map.width, p.x)), y: Math.max(0, Math.min(map.height, p.y)) };
    return Math.hypot(q.x - p.x, q.y - p.y) <= slack ? q : p;
  }, [georef, loc.coords, map.kind, map.width, map.height, map.outline]);
  // People walk on walkways. When GPS puts the user near one (within its own error radius),
  // show them on it: this removes most of the sideways GPS wobble.
  const snapped = useMemo(() => {
    if (!snap || manualPx || !gpsPx || !mPerPx || !map.edges.length) return null;
    const hit = snapToNetwork(map.nodes, map.edges, gpsPx);
    const reach = Math.max(8, Math.min(loc.coords?.accuracy ?? 15, 25)) / mPerPx;
    return hit && hit.d <= reach ? hit.point : null;
  }, [snap, manualPx, gpsPx, mPerPx, map.nodes, map.edges, loc.coords?.accuracy]);
  const userPx = manualPx ?? snapped ?? gpsPx;
  const margin = 0.1 * Math.max(map.width, map.height);
  const offMap =
    !manualPx && !!gpsPx &&
    (gpsPx.x < -margin || gpsPx.y < -margin || gpsPx.x > map.width + margin || gpsPx.y > map.height + margin);

  /** "2.3 km south-west of": how to describe being off this map. */
  const away = useMemo(() => {
    if (!offMap || !georef || !gpsPx || !loc.coords) return '';
    const edge = pxToGeo(georef, { x: Math.max(0, Math.min(map.width, gpsPx.x)), y: Math.max(0, Math.min(map.height, gpsPx.y)) });
    return `${formatDistance(haversine(edge, loc.coords))} ${compassPoint(edge, loc.coords)} of`;
  }, [offMap, georef, gpsPx, loc.coords, map.width, map.height]);

  // ---- Other maps of the same place, closer up or further out ------------
  const { closer, wider, beside } = useMemo(() => levels(map, maps), [map, maps]);
  // Other floors of this building first: their lifts stand on the very same spots.
  const lenders = useMemo(() => maps.filter((m) => m.id !== map.id).map((m) => placed(m, maps)).filter((n) => !!n).sort((a, b) => Number(sameHouse(map, b.map)) - Number(sameHouse(map, a.map))), [maps, map]);
  const twin = lenders[0] && sameHouse(map, lenders[0].map) ? lenders[0].map : undefined;
  const hereGeo: LatLng | null = manualPx && georef ? pxToGeo(georef, manualPx) : loc.coords;
  // Outlined on this map, to be tapped. One that would lie over nearly all of it goes with the buttons instead.
  const me = useMemo(() => placed(map, maps), [map, maps]);
  const { outlined, over } = useMemo(() => ({ outlined: [...closer, ...beside.filter((n) => me && shareOn(me, n) < 0.6)], over: beside.filter((n) => me && shareOn(me, n) >= 0.6) }), [closer, beside, me]);
  const [named, setNamed] = useState<string | null>(null); // the one whose name was tapped, which stands above its outline
  const nameAt = (n: Neighbour, k: number) => { const ring = n.ring.map((g) => geoToPx(savedRef!, g)); return { ring, x: ring.reduce((t, p) => t + p.x, 0) / 4, y: Math.max(Math.min(...ring.map((p) => p.y)) - 6 * k, 14 * k) }; };
  const under = tapped && savedRef ? outlined.filter((n) => n.map.id === named || covers(n, pxToGeo(savedRef, tapped))).sort((a, b) => Number(b.map.id === named) - Number(a.map.id === named)).slice(0, 3) : [];
  const [twins, setTwins] = useState<Neighbour[] | null>(null);
  const placedNow = useRef(() => {});
  useEffect(() => { placedNow.current = placedNext; });
  /** On from placing it, unless there is a map of the very same ground already. */
  function placedNext() {
    const same = job === 'place' && !map.apart ? twinsOf(map, maps) : [];
    if (same.length) setTwins(same); else onNext?.();
  }
  function step(n: Neighbour, isCloser: boolean) {
    if (!savedRef) return;
    const seen = pxToGeo(savedRef, canvas.current?.center() ?? { x: map.width / 2, y: map.height / 2 });
    const mid = pxToGeo(n.ref, { x: n.map.width / 2, y: n.map.height / 2 });
    onSwitch(n.map.id, {
      closer: isCloser,
      look: hereGeo && covers(n, hereGeo) ? hereGeo : covers(n, seen) ? seen : mid,
      dest: nav ? pxToGeo(savedRef, nav.dest) : undefined,
      hand: manualPx ? pxToGeo(savedRef, manualPx) : undefined,
    });
  }

  const floors = useMemo(() => floorsOf(map, maps), [map, maps]);
  function toFloor(f: MapDoc) {
    const to = toOtherFloor(map, f, maps);
    if (f.id === map.id || !to) return;
    const seen = canvas.current?.center() ?? { x: map.width / 2, y: map.height / 2 };
    onSwitch(f.id, { closer: false, floor: { look: to(userPx && !offMap ? userPx : seen), hand: manualPx ? to(manualPx) : undefined } });
  }

  // Compass bearing -> direction on the picture: see where a point 10 m ahead lands.
  const facing = useMemo(() => {
    if (!georef || !userPx || loc.heading === null) return null;
    const here: LatLng = manualPx ? pxToGeo(georef, manualPx) : loc.coords!;
    return bearingOnPicture(georef, here, loc.heading);
  }, [georef, userPx, manualPx, loc.heading, loc.coords]);

  // ---- Route and progress ------------------------------------------------
  // Derived, so editing the paths while navigating re-plans on the new network automatically.
  const route = useMemo(
    () => (nav ? findRoute(map.nodes, map.edges, nav.from, nav.dest) : null),
    [nav, map.nodes, map.edges],
  );
  const progress = useMemo(() => {
    if (!route || !userPx) return null;
    // The previous position along the route only helps if it was measured on this same route.
    // Reading the ref here is deliberate: it is a "last result" cache that only steadies the
    // marker where the route doubles back, and never needs to trigger a render by itself.
     
    const prev = hint.current?.route === route ? hint.current.along : undefined;
    return progressAlong(route.points, userPx, prev);
     
  }, [route, userPx]);
  useEffect(() => {
    hint.current = route && progress ? { route, along: progress.along } : null;
  }, [route, progress]);

  const offLimit = mPerPx ? (15 + (manualPx ? 0 : loc.coords?.accuracy ?? 0)) / mPerPx : 0.04 * diag;
  const arriveLimit = mPerPx ? 8 / mPerPx : 0.015 * diag;
  const remainingPx = progress ? progress.total - progress.along : 0;
  const arrived = !!progress && remainingPx < arriveLimit && progress.off < offLimit;

  // Wandered off the route: plan again from where the user actually is. The new route
  // starts at the user, so it is never off-route itself and this cannot loop.
  const strayed = !!nav && !!progress && !!userPx && progress.off > offLimit;
  if (strayed && nav && userPx) setNav({ from: userPx, dest: nav.dest });

  function startRoute(dest: Px) {
    if (!userPx) {
      return notify(
        'Where are you?',
        'Mapmaker does not know your position on this map yet. Place the map (Edit), or tap where you are and choose "I\'m here".',
      );
    }
    setNav({ from: userPx, dest });
    setTapped(null);
  }

  // ---- Taps --------------------------------------------------------------
  function onTap(p: Px, k: number) {
    if (busy) return;
    if (check.on) return check.tap(p);
    if (mode === 'navigate') {
      setNamed((savedRef && outlined.find((n) => { const a = nameAt(n, k); return Math.abs(p.x - a.x) < 4 * k * n.map.name.length && Math.abs(p.y - a.y + 4 * k) < 16 * k; })?.map.id) ?? null);
      return setTapped(p);
    }
    if (mode === 'calibrate') {
      if (candidate || averaging) return;
      setTrouble(null);
      if (tool) {
        const ptsNow = [...tool.pts, p].slice(-2);
        if (tool.kind === 'north' && ptsNow.length === 2) {
          edit((m) => ({ ...m, north: Math.atan2(ptsNow[1].y - ptsNow[0].y, ptsNow[1].x - ptsNow[0].x) }));
          return setTool(null);
        }
        return setTool({ ...tool, pts: ptsNow });
      }
      setCoordText('');
      return setPending(p);
    }
    if (detect) return void pickColour(p, k);
    // Paths: tap a point to select it, tap a line to add a junction on it, tap empty map to extend.
    const r = HIT * k;
    const near = map.nodes
      .map((n) => ({ n, d: dist(n, p) }))
      .filter((x) => x.d <= r)
      .sort((a, b) => a.d - b.d)[0]?.n;
    const linked = (a: string, b: string) =>
      map.edges.some((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a));

    if (near) {
      if (near.id === selected) return setSelected(null);
      if (selected && !linked(selected, near.id)) {
        edit((m) => ({ ...m, edges: [...m.edges, { a: selected, b: near.id }] }));
      }
      return setSelected(near.id);
    }
    const id = newId();
    const snap = snapToNetwork(map.nodes, map.edges, p);
    if (snap && snap.d <= r) {
      const cut = map.edges[snap.edge];
      edit((m) => ({
        ...m,
        nodes: [...m.nodes, { id, ...snap.point }],
        edges: [
          ...m.edges.filter((e) => e !== cut),
          { a: cut.a, b: id },
          { a: id, b: cut.b },
          ...(selected && selected !== cut.a && selected !== cut.b ? [{ a: selected, b: id }] : []),
        ],
      }));
    } else {
      edit((m) => ({
        ...m,
        nodes: [...m.nodes, { id, x: p.x, y: p.y }],
        edges: selected ? [...m.edges, { a: selected, b: id }] : m.edges,
      }));
    }
    setSelected(id);
  }

  function addPin(geo: LatLng) {
    if (!pending) return;
    const pin = { id: newId(), px: pending, geo };
    edit((m) => ({ ...m, controlPoints: [...m.controlPoints, pin], roads: undefined }));
    setPending(null);
    setCoordText('');
    // The first pin on a sign is usually all that the roads need.
    if (!indoor && !map.controlPoints.length) void alignRoads([pin]);
  }

  // Standing on the spot: average several seconds of GPS, weighted by accuracy, for a better pin.
  useEffect(() => {
    if (averaging > 0 && loc.raw && fixes.current[fixes.current.length - 1] !== loc.raw) fixes.current.push(loc.raw);
  }, [loc.raw, averaging]);
  useEffect(() => {
    if (!averaging) return;
    const t = setTimeout(() => {
      if (averaging === 1) {
        const avg = averageFixes(fixes.current) ?? loc.coords;
        if (avg) addPin({ lat: avg.lat, lng: avg.lng });
      }
      setAveraging(averaging - 1);
    }, 1000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [averaging]);

  // ---- Paths by colour -----------------------------------------------------
  type Picked = { colours: RGB[]; seeds: (Px | null)[]; tolerance?: number; dashed?: boolean };
  /** Looks for every line in the chosen colours. Goes on beside the app, so that more colours can be picked meanwhile. */
  async function findPaths(pick: Picked) {
    const me = ++search.current;
    setSelected(null);
    setDetect({ ...pick, dashed: !!pick.dashed });
    if (!pick.colours.length) { setSeeking(false); return edit((m) => ({ ...m, nodes: [], edges: [], routes: [] })); }
    setSeeking(true);
    try {
      const found = await run('paths', { image: pictureOf(map), ...pick });
      if (search.current !== me) return;
      edit((m) => ({ ...m, nodes: found.nodes, edges: found.edges, routes: pick.colours }));
      setDetect({ ...pick, dashed: !!pick.dashed, tolerance: found.tolerance, found: found.edges.length, inferred: found.edges.filter((e) => e.inferred).length });
    } catch (e) {
      if (search.current === me) notify('Could not read the picture', String((e as Error)?.message ?? e));
    } finally {
      if (search.current === me) setSeeking(false);
    }
  }
  /** Traces the colour in place `i` alone, beside the others that are there. */
  async function traceOne(pick: Picked, i: number) {
    const me = ++search.current, now = { ...pick, dashed: !!pick.dashed };
    setSelected(null);
    setDetect({ ...now, tolerance: undefined, found: undefined });
    setSeeking(true);
    try {
      const got = await run('paths', { image: pictureOf(map), colours: [pick.colours[i]], seeds: [pick.seeds[i]], dashed: pick.dashed, tolerance: pick.tolerance });
      if (search.current !== me) return;
      let all = 0;
      edit((m) => { const n = replaceRoute(m, i, got, 0.02 * Math.max(m.width, m.height)); all = n.edges.length; return { ...m, ...n, routes: pick.colours }; });
      setDetect({ ...now, tolerance: got.tolerance, found: got.edges.length ? all : 0, inferred: got.edges.filter((e) => e.inferred).length });
    } catch (e) {
      if (search.current === me) notify('Could not read the picture', String((e as Error)?.message ?? e));
    } finally {
      if (search.current === me) setSeeking(false);
    }
  }
  function dropColour(i: number) {
    if (!detect) return;
    search.current++; setSeeking(false);
    const colours = detect.colours.filter((_, j) => j !== i);
    edit((m) => ({ ...m, ...replaceRoute(m, i, null, 1), routes: colours }));
    if (!colours.length) return startPicking();
    setDetect({ ...detect, colours, seeds: detect.seeds.filter((_, j) => j !== i), tolerance: undefined, found: map.edges.filter((e) => (e.route ?? 0) !== i).length, inferred: 0 });
  }
  /** The eyedropper: the colour under the finger, then all that is drawn in it. */
  async function pickColour(p: Px, k: number) {
    const now: Picked = detect ?? { colours: [], seeds: [] };
    setSeeking(true);
    try {
      const [c] = await run('colours', { image: pictureOf(map), at: p, reach: 8 * k }); // a fingertip's reach: about 8 points on screen, whatever the zoom
      if (now.colours.length) await traceOne({ colours: [...now.colours, c], seeds: [...now.seeds, p], dashed: now.dashed }, now.colours.length);
      else await findPaths({ colours: [c], seeds: [p], dashed: now.dashed });
    } catch (e) {
      setSeeking(false);
      notify('Could not read the picture', String((e as Error)?.message ?? e));
    }
  }
  /** Takes up the eyedropper, and offers the picture's main colours. */
  function startPicking() {
    setSelected(null);
    setDetect({ colours: [], seeds: [], dashed: false });
    run('colours', { image: pictureOf(map) }).then(setSwatches, () => { /* only a convenience: tapping the picture still works */ });
  }
  /** Making the final picture goes on behind; this step shows it as soon as it is there. */
  const making = useJob(map.id), drawn = !map.due && !map.next;
  const [finding, setFinding] = useState(false);
  // Then its paths are found, by themselves where it is known which real ones run there. Otherwise the eyedropper is in hand.
  useEffect(() => {
    if (job !== 'paths' || !drawn || indoor || map.edges.length) return;
    let gone = false;
    const t = setTimeout(async () => {
      const me = ++search.current, own = () => !gone && search.current === me;
      setFinding(true);
      const found = await tracksOn(map).catch(() => null);
      if (gone) return;
      setFinding(false);
      if (!own()) return;
      if (!found) return startPicking();
      edit((m) => ({ ...m, nodes: found.nodes, edges: found.edges, routes: found.colours }));
      setDetect({ colours: found.colours, seeds: found.colours.map(() => null), dashed: false, found: found.edges.length, inferred: 0, auto: true });
    }, 0);
    return () => { gone = true; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the picture is there
  }, [drawn]);
  // While a placement is being looked at, its paths are looked for already.
  useEffect(() => {
    if (job !== 'place' || indoor || !candidate || map.edges.length) return;
    return tracksAhead(accepted(map));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- for each placement shown
  }, [candidate]);

  /** Floor plans: trace the wall lines and wrap the building's outline round them. */
  async function findOutline() {
    setBusy('Finding the walls…');
    try {
      const found = map.walls ?? (await run('walls', { image: pictureOf(map) }));
      if (!found) return void setTrouble({ title: 'No walls found', why: 'No connected wall lines stood out on this picture. Straightening it again (step 2) or a sharper photo may help. You can also place it by hand.', again: () => void placeIndoor() });
      edit((m) => ({ ...m, outline: found }));
      return found;
    } catch (e) {
      notify('Could not read the picture', String((e as Error)?.message ?? e));
    } finally {
      setBusy(null);
    }
  }

  /**
   * Floor plans: find the building the photo was taken in (or the user is standing in) and lay
   * the plan's outline on its real footprint. Symmetrical buildings fit more than one way round,
   * so repeated presses step through the candidates.
   */
  async function fitToBuilding(chosen?: Building, outline = map.outline) {
    if (!outline) return;
    let b: Building | null | undefined = chosen;
    if (!b) {
      const at = map.takenAt ?? map.controlPoints[0]?.geo ?? (loc.coords ? { lat: loc.coords.lat, lng: loc.coords.lng } : null);
      if (!at) return setNaming({ text: map.building ?? '' }); // no location to go by: ask for the name instead
      setBusy('Looking up the building…');
      try {
        b = await fetchBuilding(at).catch(async (e) => { const ring = await officialOutline([at]).catch(() => null); if (ring) return { ring }; throw e; });
        if (!b) { const ring = await officialOutline([at]).catch(() => null); if (ring) b = { ring }; }
      } catch (e) {
        return setTrouble({ title: 'Could not look up the building', why: String((e as Error)?.message ?? e), again: () => void fitToBuilding(undefined, outline) });
      } finally {
        setBusy(null);
      }
      if (!b) { setTrouble({ title: 'No building found', why: 'There is no building outline on the map within 150 m of that spot. Try searching by name.' }); return setNaming({ text: map.building ?? '' }); }
    }
    setNaming(null);
    if (b.name && !map.building) edit((m) => ({ ...m, building: b.name }));
    // In Singapore the official map says where the walls stand. The other one still counts if the plan fits it much better.
    if (await fromNearby(outline, b)) return;
    setBusy('Fetching the official outline…');
    const ring = await officialOutline(b.ring).catch(() => null);
    setBusy(null);
    const mine = fitOutline(outline, b.ring, map.width, map.height), theirs = ring ? fitOutline(outline, ring, map.width, map.height) : [], official = !!theirs[0] && theirs[0].match > (mine[0]?.match ?? 0) - 0.06;
    showFit({ fits: official ? theirs : mine, at: 0, ring: official ? ring! : b.ring, name: b.name, official }, outline);
  }

  /**
   * A named building is a place to look, not yet a shape: the two maps do not always draw the same thing under one name.
   * So the plan is slid over what stands there, and that is used if it fits well.
   */
  async function fromNearby(outline: Px[], b: Building): Promise<boolean> {
    const at = { lat: b.ring.reduce((t, p) => t + p.lat, 0) / b.ring.length, lng: b.ring.reduce((t, p) => t + p.lng, 0) / b.ring.length };
    setBusy('Matching the shape of the building…');
    const { places } = await seek({ ...map, takenAt: undefined }, at, 25).catch(() => ({ places: [] as Placement[] }));
    setBusy(null);
    if (!places[0] || places[0].match < 0.85) return false;
    offer(places, outline, b.name);
    return true;
  }
  const offer = (places: Placement[], outline: Px[], name?: string) => showFit({ fits: places.filter((p) => p.match > 0.7).slice(0, 6), at: 0, ring: places[0].ring, name, found: !map.takenAt ? 'here' : certain(places) ? 'sure' : 'unsure' }, outline);

  /** Where the photo was taken, or else where the phone is now. Waits a little for the first fix. */
  const live = useRef(loc.coords);
  useEffect(() => { live.current = loc.coords; }, [loc.coords]);
  async function position(): Promise<{ at: LatLng; reach: number } | null> {
    if (map.takenAt) return { at: map.takenAt, reach: PHOTO_REACH };
    for (let i = 0; i < 16 && !live.current; i++) await new Promise((r) => setTimeout(r, 500));
    const c = live.current;
    return c ? { at: { lat: c.lat, lng: c.lng }, reach: Math.max(50, Math.min(120, 2 * (c.accuracy ?? 40))) } : null;
  }

  /** Previews one way of laying the plan on its building. */
  function showFit(cur: typeof bfit, outline = map.outline, ground = isGround(map.floor)) {
    const f = cur.fits[cur.at];
    if (f?.ring) cur = { ...cur, ring: f.ring, official: f.official }; // found by shape: each has its own building
    // Only the ground floor meets the outline on the map, so only its walls are pulled onto it.
    const stretch = f && outline && ground ? stretchToOutline(outline, cur.ring, f.ref, map.width, map.height) : null;
    const bent = stretch && withTies(stretch.pins, stretch.reach, stretch.noise);
    setBfit({ ...cur, stretch: bent ? stretch : null });
    if (!f) return setTrouble({ title: 'Could not fit', why: 'The plan’s outline and the building’s outline could not be laid on each other. The plan may show only part of the building.' });
    setTrouble(null);
    setPending(null);
    setCandidate({
      alignment: { controlPoints: f.controlPoints, ref: bent || f.ref, match: f.match, meanError: 0 },
      osm: [cur.ring],
      credit: cur.credit ?? (cur.official ? ONEMAP_CREDIT : OSM_CREDIT),
    });
  }

  async function searchBuilding() {
    if (!naming?.text.trim()) return;
    setBusy('Searching OpenStreetMap…');
    try {
      const near = map.takenAt ?? (loc.coords ? { lat: loc.coords.lat, lng: loc.coords.lng } : null);
      setNaming({ text: naming.text, found: await findBuildings(naming.text.trim(), near) });
      setTrouble(null);
    } catch (e) {
      setTrouble({ title: 'Could not search', why: String((e as Error)?.message ?? e), again: () => void searchBuilding() });
    } finally {
      setBusy(null);
    }
  }

  /**
   * The sign's own "You are here" is a pin for free: the spot on the picture is found by its red
   * label, and where that is in the world is where the photo was taken. If the photo did not record
   * a place, the spot is shown and the user confirms it on site. `quiet`: run by itself on a new map.
   */
  async function findMarker(quiet = false): Promise<ControlPoint | undefined> {
    setBusy('Looking for "You are here"…');
    try {
      const at = await run('marker', { image: pictureOf(map) });
      if (!at) return void setTrouble({ title: 'No “You are here” found', why: 'No red “You are here” label stood out. Zoom in and tap that spot yourself, or any spot you can point to in real life.', again: () => void placeNew() });
      canvas.current?.centerOn(at, 3);
      // Standing at the sign, the phone knows as much as the photo would have. If the roads then do not agree, the pin goes again.
      const now = map.takenAt ?? (quiet && live.current && (live.current.accuracy ?? 99) <= 30 ? { lat: live.current.lat, lng: live.current.lng } : null);
      if (now) {
        const pin = { id: `here-${newId()}`, px: at, geo: now };
        edit((m) => ({ ...m, controlPoints: [...m.controlPoints.filter((c) => !c.id.startsWith('here')), pin], roads: undefined }));
        return pin;
      }
      setCoordText('');
      setPending(at);
    } catch (e) {
      setTrouble({ title: 'Could not read the picture', why: String((e as Error)?.message ?? e), again: () => void findMarker(quiet) });
    } finally {
      setBusy(null);
    }
  }

  /** Lays the sign's green areas on the parks around. `only`: just a match beyond doubt will do. */
  async function onParks(at: LatLng, only: boolean): Promise<boolean> {
    if (!only) setBusy('Matching the park’s outline…');
    try {
      const got = await seekParks(map, at);
      if (only ? !got.sure : !got.fits[0] || got.fits[0].match < 0.72) return false;
      showPark({ ...got, at: 0 });
      return true;
    } catch { return false; /* no connection */ } finally { if (!only) setBusy(null); }
  }
  /** The map with the placement on show taken. */
  function accepted(m: MapDoc): MapDoc {
    if (!candidate) return m;
    // Roads leave the pins alone: they are what found the roads, and can do so again.
    const by = candidate.roads ?? candidate.park?.roads ?? candidate.park, roads = by && { pins: by.pins, reach: by.reach, noise: by.noise };
    const walls = candidate.osm[0] === bfit.ring && bfit.stretch ? { pins: bfit.stretch.pins, reach: bfit.stretch.reach, noise: bfit.stretch.noise } : undefined;
    const outlineBy = candidate.osm[0] === bfit.ring && bfit.official ? 'onemap' as const : undefined;
    return { ...(walls ? { ...m, controlPoints: candidate.alignment.controlPoints, roads: walls, osm: candidate.osm } : roads ? { ...m, roads, osm: candidate.osm } : { ...m, controlPoints: candidate.alignment.controlPoints, roads: undefined, osm: candidate.osm }), outlineBy };
  }
  function showPark(g: NonNullable<typeof green>) {
    const f = g.fits[g.at];
    setGreen(g); setPending(null); setTrouble(null);
    setCandidate({ alignment: { controlPoints: map.controlPoints, ref: (f.roads ?? f).ref, match: f.match, meanError: 0 }, osm: f.rings, credit: OSM_CREDIT, park: f });
  }

  /** Where the sign's own roads put it, going only by roughly where it stands. Shows the placement, if one is beyond doubt. */
  async function onStreets(at: LatLng, pins: ControlPoint[]): Promise<boolean> {
    const say = (v: number) => setBusy(`Sliding its roads over the real ones… ${Math.round(v * 100)}%`);
    setBusy('Fetching roads from OpenStreetMap…');
    try {
      const { fit, lines } = await seekRoads(map, at, say);
      // Pins put down by hand know better.
      if (!fit || pins.some((p) => { const q = geoToPx(fit.ref, p.geo); return Math.hypot(q.x - p.px.x, q.y - p.px.y) > 0.12 * diag; })) return false;
      setPending(null);
      setCandidate({ alignment: { controlPoints: pins, ref: fit.ref, match: fit.match, meanError: 0 }, osm: lines, credit: OSM_CREDIT, roads: { ...fit, ties: [] } });
      return true;
    } catch { return false; /* no connection: said by whatever is tried next */ } finally { setBusy(null); }
  }

  /** A new sign: its roads are slid over the real ones round the phone. Failing that, its "You are here" gives a pin to go by. */
  async function placeNew() {
    setTrouble(null);
    if (!map.takenAt) setBusy('Waiting for GPS…');
    const here = await position();
    if (here) {
      setBusy('Looking for the park’s outline and the roads around…');
      // Green areas that both find their park settle it at once: many park signs show hardly any roads.
      if (await onParks(here.at, true)) return setBusy(null);
      if (await onStreets(here.at, map.controlPoints)) return;
      if (await onParks(here.at, false)) return;
    }
    const pin = await findMarker(true);
    if (!pin || (await alignRoads([pin])) || map.takenAt) return;
    // Only a guess that the photo was taken here just now, and the roads say otherwise: ask.
    edit((m) => ({ ...m, controlPoints: m.controlPoints.filter((c) => c.id !== pin.id) }));
    setTrouble(null);
    setPending(pin.px);
  }

  /** A new floor plan: its walls give an outline, and its building, by name or by where the photo was taken, the real one. */
  async function placeIndoor() {
    setTrouble(null);
    let doc = map;
    if (map.due && !map.walls) {
      // Its walls are being found on the clean print just now.
      setBusy('Finding the walls…');
      const f = await foundOn(map.id);
      doc = { ...map, walls: f.walls, here: f.here };
      if (f.walls) edit((m) => ({ ...m, walls: f.walls, here: f.here, outline: f.walls }));
      setBusy(null);
    }
    // Its shape, slid over what is built around the phone. No name or pin needed.
    const underground = /\b(mrt|lrt|station|interchange)\b/i.test(map.building ?? '');
    if (!underground && !(twin && !isGround(map.floor))) {
      setBusy(map.takenAt ? 'Matching its shape to the buildings where the photo was taken…' : 'Matching its shape to the buildings around you…');
      try {
        const here = await position(), got = here && (await seek(doc, here.at, here.reach));
        if (got?.outline) edit((m) => ({ ...m, outline: got.outline! }));
        // From where the phone is now, only a match beyond doubt counts: the photo may be from somewhere else.
        if (got?.outline && got.places[0]?.match >= (map.takenAt ? 0.8 : 0.89) && (map.takenAt || certain(got.places) || !map.building)) return offer(got.places, got.outline, map.building);
        // Nothing there has this shape, and there is no name to go by: ask for it, instead of trying the nearest building.
        if (got?.outline && !map.building) return setNaming({ text: '', why: `No building ${map.takenAt ? 'where the photo was taken' : 'around you'} clearly has this shape. ${map.takenAt ? '' : 'If the photo is from somewhere else, that is why. '}Its name will find it.` });
      } catch { /* no connection to that map: by name, below */ } finally { setBusy(null); }
    }
    const outline = doc.walls ?? (await findOutline());
    if (!outline) return;
    // On another floor's lifts it can be placed better than on an outline that is not this floor's.
    if (twin && !isGround(map.floor)) return void likeFloorBelow(outline);
    // A station's outline on the map is not the shape of its platforms or concourse. Its exits are what the two share.
    if (underground) return;
    if (!map.building) return void fitToBuilding(undefined, outline);
    setBusy('Looking up the building…');
    try {
      const near = map.takenAt ?? (loc.coords ? { lat: loc.coords.lat, lng: loc.coords.lng } : null), found = await findBuildings(map.building, near);
      if (found.length === 1) await fitToBuilding(found[0], outline);
      else setNaming({ text: map.building, found });
    } catch (e) {
      setTrouble({ title: 'Could not search', why: String((e as Error)?.message ?? e), again: () => void placeIndoor() });
    } finally {
      setBusy(null);
    }
  }

  /** Floors of one building mostly share their outer walls: laid on those of a floor that is placed already. Floors are drawn the same way up. */
  function likeFloorBelow(outline: Px[]) {
    const ref = twin && refOf(twin, maps);
    if (!twin?.outline || !ref) return;
    const turn = (r: GeoRef) => { const a = pxToGeo(r, { x: 0, y: 0 }), b = pxToGeo(r, { x: 100, y: 0 }); return Math.atan2(b.lat - a.lat, (b.lng - a.lng) * Math.cos((a.lat * Math.PI) / 180)); };
    const same = (r: GeoRef) => Math.cos(turn(r) - turn(ref)) > 0.9, w = twin.outline.map((p) => pxToGeo(ref, p)), ring = [...w, w[0]];
    const fits = fitOutline(outline, ring, map.width, map.height).sort((a, b) => b.match + (same(b.ref) ? 0.06 : 0) - a.match - (same(a.ref) ? 0.06 : 0));
    if (fits[0]?.match >= 0.85) showFit({ fits, at: 0, ring, name: `Like ${twin.floor ? floorTitle(twin.floor) : twin.name}`, credit: `Purple: the walls of ${twin.name}.` }, outline);
  }

  async function searchExits() {
    setBusy('Looking up the exits…');
    try {
      const near = map.takenAt ?? (loc.coords ? { lat: loc.coords.lat, lng: loc.coords.lng } : null);
      const list = await findExits(exits.station, near);
      setExits((e) => ({ ...e, list }));
    } catch (e) {
      notify('Could not search', String((e as Error)?.message ?? e));
    } finally {
      setBusy(null);
    }
  }

  // ---- Alignment with real roads -------------------------------------------
  /**
   * Lays the real streets over the drawn ones and keeps every junction that settles as a pin. One rough pin is
   * enough to start from. `harder`: the photo may be tilted, so the ways it may have been held are tried as well, and
   * the picture is straightened to match. That takes a while.
   */
  async function alignRoads(pins = map.controlPoints, harder = false) {
    if (!pins.length) return;
    setTrouble(null);
    if (!harder && (await onStreets(pins[0].geo, pins))) return true;
    setBusy('Fetching roads from OpenStreetMap…');
    try {
      const known = savedRef ?? fitGeoRef(pins, hints);
      const centre = known ? pxToGeo(known, { x: map.width / 2, y: map.height / 2 }) : pins[0].geo;
      const radius = known ? Math.min(9000, Math.max(500, 0.62 * diag * known.metersPerPx)) : 3500;
      const lines = await fetchRoads(centre, radius);
      if (!lines.length) return setTrouble({ title: 'No roads here', why: 'OpenStreetMap has no streets around your pins. Is the pin in the right place?', again: () => void alignRoads(pins) });
      setBusy(harder ? 'Straightening by the roads. This can take several minutes; keep the app open…' : 'Matching the roads and their junctions…');
      await new Promise((r) => setTimeout(r, 50)); // let the message paint before the heavy search
      // Roads show best before the paper was made white.
      const views = [...new Set([map.plain, map.image].filter((v) => !!v))] as string[];
      let fit: RoadFit | null = null;
      for (const v of views) {
        const r = await run('junctions', { image: { uri: fileUri(v), width: map.width, height: map.height }, lines, known, pin: pins[0], north: map.north, lens: map.source?.lens, harder });
        if (r.square?.h) return await straightenTo(r.square.h, r.square.w, r.square.h2, pins, r.square.fit, lines);
        fit = r.fit;
        if (fit) break;
      }
      if (!fit) {
        return setTrouble({
          title: 'No convincing match', harder: !harder, again: () => void alignRoads(pins),
          why: `The roads on this picture could not be matched to real ones with confidence, so nothing was changed. It takes a few clearly drawn grey roads${harder ? '. Straighten it by hand in step 2, or add a second pin' : ' and a picture seen fairly straight on. If it was taken at an angle, let the roads straighten it: that takes a few minutes'}.`,
        });
      }
      setPending(null);
      setCandidate({ alignment: { controlPoints: pins, ref: fit.ref, match: fit.match, meanError: 0 }, osm: lines, credit: OSM_CREDIT, roads: fit });
      return true;
    } catch (e) {
      setTrouble({ title: 'Could not match the roads', why: String((e as Error)?.message ?? e), again: () => void alignRoads(pins, harder) });
    } finally {
      setBusy(null);
    }
  }

  /** Redraws the picture as if photographed square-on, with everything measured on it, and shows the placement that goes with it. */
  async function straightenTo(h: number[], w: number, hh: number, pins: ControlPoint[], fit: RoadFit, lines: LatLng[][]) {
    setBusy('Straightening the picture…');
    const of = (image: string) => ({ uri: fileUri(image), width: map.width, height: map.height });
    // Never cleaned yet: now that the board is square, it can be.
    const r = await run('redraw', { image: of(map.image), plain: map.plain ? of(map.plain) : undefined, h, w, h2: hh, clean: map.plain ? undefined : { indoor, matte: map.matte } });
    const main = { image: await savePicture(r.image.bytes, newId(), 'png'), width: r.image.w, height: r.image.h }, plain = await savePicture(r.plain.bytes, newId(), 'jpg'), k = r.image.w / w;
    const move = (p: Px) => { const q = applyH(h, p); return { x: q.x * k, y: q.y * k }; };
    const moved = pins.map((c) => ({ ...c, px: move(c.px) })), roads = fit.pins.map((c) => ({ ...c, px: { x: c.px.x * k, y: c.px.y * k } }));
    // The final picture is made anew the same way, from the photo.
    const corners = await cornersFor(map.id, h, w, hh).catch(() => null);
    setPicture(map.id, { ...main, plain, legend: map.legend }, (m) => ({ ...m, ...(corners ? { corners, due: true, next: undefined, from: undefined } : {}), controlPoints: moved, roads: undefined, north: undefined, metersPerPx: undefined, nodes: m.nodes.map((n) => ({ ...n, ...move(n) })), outline: m.outline?.map(move) }));
    if (corners) look(map.id, true, true);
    const ref = roads.length >= 6 ? withTies(roads, fit.reach * k, fit.noise * k) : fitGeoRef(roads);
    if (!ref) throw new Error('The straightened picture could not be placed.');
    setPending(null);
    setCandidate({ alignment: { controlPoints: moved, ref, match: fit.match, meanError: 0 }, osm: lines, credit: OSM_CREDIT, roads: { ...fit, ref, pins: roads, reach: fit.reach * k, noise: fit.noise * k } });
  }

  // A map that is not placed yet is scanned straight away (after its first frame is on screen).
  useEffect(() => {
    if (job !== 'place' || savedRef || map.controlPoints.length) return;
    const t = setTimeout(() => void (indoor ? placeIndoor() : placeNew()), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- Alignment with reference paths --------------------------------------
  async function alignWith(source: 'osm' | 'osm-roads' | 'nparks') {
    const pins = map.controlPoints;
    if (!enoughToAlign(map, map.width, map.height)) {
      return notify('Find more walkways first', 'Too little of the path network has been found to line this map up reliably. In step 4, pick more colours or add another colour (roads count too).');
    }
    setBusy(source === 'nparks' ? 'Fetching paths from NParks (27 MB)…' : 'Fetching paths from OpenStreetMap…');
    try {
      const centre = {
        lat: pins.reduce((t, c) => t + c.geo.lat, 0) / pins.length,
        lng: pins.reduce((t, c) => t + c.geo.lng, 0) / pins.length,
      };
      // How far to look: the picture's own size if its scale is known, otherwise a generous default.
      // NParks data comes islandwide anyway, so looking wide costs nothing there.
      const radius = map.metersPerPx ? Math.min(6000, Math.max(600, map.metersPerPx * diag)) : source === 'nparks' ? 5000 : 1500;
      const osm = (
        source === 'nparks'
          ? await fetchNParks(centre, radius)
          : await fetchFootpaths(centre, radius, source === 'osm-roads')
      );
      const away = (l: LatLng[]) => Math.min(...l.map((g) => (g.lat - centre.lat) ** 2 + (g.lng - centre.lng) ** 2));
      const kept = [...osm].sort((a, b) => away(a) - away(b)).slice(0, 2500); // nearest first, if there are very many
      if (!osm.length) return notify('Nothing found', 'No reference paths are mapped around your pins.');
      setBusy('Lining the map up with the real paths…');
      const alignment = await run('align', { network: { nodes: map.nodes, edges: map.edges }, width: map.width, height: map.height, osm: kept, pins, hints });
      if (!alignment || alignment.match < 0.5) {
        return notify(
          'No convincing match',
          'The lines found on this picture do not line up with the reference paths here. Try the other source, set the north arrow and scale first, or detect a different colour (roads often match best). Your pins are unchanged.',
        );
      }
      setPending(null);
      setCandidate({ alignment, osm: kept, credit: source === 'nparks' ? SG_CREDIT : OSM_CREDIT });
    } catch (e) {
      notify('Could not align', String((e as Error)?.message ?? e));
    } finally {
      setBusy(null);
    }
  }

  // ---- Drawing -----------------------------------------------------------
  // Each route type gets its own overlay colour, chosen to stand out from the map rather than to match it.
  const routeColours = useMemo(
    () => (map.routes && map.routes.length > 1 ? map.routes.map((_c, i) => ['#f97316', '#1a73e8', '#d92d20', '#12805c', '#7a2e8e', '#b54708'][i % 6]) : []),
    [map.routes],
  );
  const osmLines = candidate?.osm ?? map.osm;
  const osmPx = useMemo(
    () => (mode === 'calibrate' && georef && osmLines ? osmLines.map((l) => pts(l.map((g) => geoToPx(georef, g)))) : null),
    [mode, georef, osmLines],
  );
  // The whole network as a few shapes, one per colour: hundreds of separate lines make the phone stutter.
  const lines = useMemo(() => {
    const at = new Map(map.nodes.map((n) => [n.id, n])), out = new Map<string, { d: string; colour: string; dashed: boolean }>(), odd = new Set(doubt), r = (v: number) => v.toFixed(1);
    map.edges.forEach((e, i) => {
      const a = at.get(e.a), b = at.get(e.b);
      if (!a || !b) return;
      const colour = odd.has(i) ? colors.danger : routeColours[e.route ?? -1] ?? colors.path, key = colour + (e.inferred ? '-' : ''), l = out.get(key) ?? { d: '', colour, dashed: !!e.inferred };
      l.d += `M${r(a.x)} ${r(a.y)}L${r(b.x)} ${r(b.y)}`;
      out.set(key, l);
    });
    return [...out.values()];
  }, [map.nodes, map.edges, routeColours, doubt]);
  const dots = useMemo(() => (mode === 'paths' && !detect ? map.nodes.map((n) => `M${n.x.toFixed(1)} ${n.y.toFixed(1)}h0.01`).join('') : ''), [mode, detect, map.nodes]);
  const chosen = selected && map.nodes.find((n) => n.id === selected);
  const overlay = (k: number) => (
    <>
      {/* Path network: bold while editing, a faint hint otherwise */}
      <G opacity={mode === 'paths' ? 1 : 0.35}>
        {lines.map((l) => (
          <Path key={l.colour + l.dashed} d={l.d} stroke={l.colour} fill="none" strokeWidth={(mode === 'paths' ? 4 : 2.5) * k} strokeLinecap="round" strokeDasharray={l.dashed ? `${6 * k} ${7 * k}` : undefined} />
        ))}
      </G>
      {map.outline && (
        <Polyline points={pts([...map.outline, map.outline[0]])} fill="none" stroke="#7a2e8e" strokeWidth={2.5 * k}
          strokeDasharray={`${8 * k} ${5 * k}`} />
      )}
      {/* Real footpaths from OpenStreetMap, to judge the calibration by eye */}
      {osmPx?.map((p, i) => (
        <Polyline key={`o${i}`} points={p} fill="none" stroke="#7a2e8e" strokeWidth={2 * k} opacity={0.85} />
      ))}
      {!!dots && <Path d={dots} stroke={colors.path} strokeWidth={14.5 * k} strokeLinecap="round" fill="none" />}
      {!!dots && <Path d={dots} stroke="#fff" strokeWidth={9.5 * k} strokeLinecap="round" fill="none" />}
      {!!dots && chosen && <Circle cx={chosen.x} cy={chosen.y} r={9 * k} fill={colors.path} stroke="#fff" strokeWidth={2.5 * k} />}

      {/* Where a more detailed map takes over */}
      {mode !== 'paths' && !candidate && savedRef && outlined.map((n) => {
        const { ring, x, y } = nameAt(n, k);
        return (
          <G key={n.map.id}>
            <Polygon points={pts(ring)} fill={tapped && under.includes(n) ? colors.accent : 'none'} fillOpacity={0.12} stroke={colors.accent} strokeWidth={2 * k} strokeDasharray={`${7 * k} ${5 * k}`} />
            <SvgText x={x} y={y} fontSize={13 * k} fontWeight="700" textAnchor="middle" fill={colors.accent} stroke="#fff" strokeWidth={4 * k} strokeLinejoin="round">{n.map.name}</SvgText>
            {/* Once more without its outline: a stroke is drawn over the letters, half of it inside them. */}
            <SvgText x={x} y={y} fontSize={13 * k} fontWeight="700" textAnchor="middle" fill={colors.accent}>{n.map.name}</SvgText>
          </G>
        );
      })}

      {/* Route: walked part grey, the rest blue */}
      {nav && route && (
        <>
          <Polyline points={pts(route.points)} fill="none" stroke="#fff" strokeWidth={9 * k}
            strokeLinejoin="round" strokeLinecap="round" />
          <Polyline points={pts(progress?.remaining ?? route.points)} fill="none" stroke={colors.accent}
            strokeWidth={5.5 * k} strokeLinejoin="round" strokeLinecap="round"
            strokeDasharray={route.viaNetwork ? undefined : `${1 * k} ${10 * k}`} />
          {progress && (
            <Polyline points={pts(progress.done)} fill="none" stroke="#98a2b3" strokeWidth={5.5 * k}
              strokeLinejoin="round" strokeLinecap="round" />
          )}
          <Circle cx={nav.dest.x} cy={nav.dest.y} r={9 * k} fill={colors.danger} stroke="#fff" strokeWidth={3 * k} />
        </>
      )}

      {/* Calibration pins */}
      {mode === 'calibrate' &&
        map.controlPoints.map((c, i) => (
          <G key={c.id}>
            <Circle cx={c.px.x} cy={c.px.y} r={11 * k} fill={colors.ok} stroke="#fff" strokeWidth={2.5 * k} />
            <SvgText x={c.px.x} y={c.px.y + 4.5 * k} fontSize={13 * k} fontWeight="700" fill="#fff" textAnchor="middle">
              {i + 1}
            </SvgText>
          </G>
        ))}
      {mode === 'calibrate' && pending && (
        <Circle cx={pending.x} cy={pending.y} r={11 * k} fill="none" stroke={colors.ok} strokeWidth={3 * k}
          strokeDasharray={`${4 * k} ${3 * k}`} />
      )}
      {tool?.pts.map((q, i) => (
        <Circle key={`t${i}`} cx={q.x} cy={q.y} r={7 * k} fill="#fff" stroke={colors.danger} strokeWidth={3 * k} />
      ))}
      {mode === 'navigate' && tapped && (
        <Circle cx={tapped.x} cy={tapped.y} r={8 * k} fill="#fff" stroke={colors.ink} strokeWidth={3 * k} />
      )}

      {check.overlay(k)}
      {/* The user: accuracy halo, facing cone, dot */}
      {userPx && !offMap && !check.on && (
        <G>
          {!manualPx && mPerPx && loc.coords?.accuracy ? (
            <Circle cx={userPx.x} cy={userPx.y} r={Math.max(loc.coords.accuracy / mPerPx, 10 * k)}
              fill={colors.accent} opacity={0.14} />
          ) : null}
          {facing !== null && (
            <Path
              d={`M ${userPx.x} ${userPx.y} L ${userPx.x + 38 * k * Math.cos(facing - 0.42)} ${userPx.y + 38 * k * Math.sin(facing - 0.42)} A ${38 * k} ${38 * k} 0 0 1 ${userPx.x + 38 * k * Math.cos(facing + 0.42)} ${userPx.y + 38 * k * Math.sin(facing + 0.42)} Z`}
              fill={colors.accent} fillOpacity={0.6} stroke="#fff" strokeWidth={1.5 * k} />
          )}
          <Circle cx={userPx.x} cy={userPx.y} r={8.5 * k} fill={colors.accent} stroke="#fff" strokeWidth={3 * k} />
        </G>
      )}
    </>
  );

  // ---- Panels ------------------------------------------------------------
  const acc = loc.coords?.accuracy != null ? `±${Math.round(loc.coords.accuracy)} m` : '';
  const positionLine = manualPx
    ? 'Position set by hand.'
    : loc.status === 'denied'
      ? 'Location permission is off. Turn it on in Settings, or tap where you are and choose "I\'m here".'
      : loc.status === 'unavailable'
        ? 'Location is not available on this device. Tap where you are and choose "I\'m here".'
        : !georef
          ? job === 'use' ? 'Not placed on the world yet. Edit does that.' : 'Not placed on the world yet.'
          : !loc.coords
            ? 'Waiting for GPS…'
            : offMap
              ? `GPS ${acc} · you are ${away} this map. You can still look round it.`
              : `GPS ${acc}${snapped ? ' · on path' : ''}${
                  loc.headingSource === 'course'
                    ? ' · facing from direction of travel'
                    : loc.compassAccuracy !== null && loc.compassAccuracy < 2
                      ? ' · compass unsure: wave the phone in a figure of eight'
                      : ''
                }`;

  const navigatePanel = check.on ? check.panel : tapped ? (
    <>
      <Text style={s.panelTitle} numberOfLines={1}>{under.length ? under[0].map.name : 'Selected point'}</Text>
      {under.map((n) => <Button key={n.map.id} label={under.length > 1 ? `Open ${n.map.name}` : 'Open this map'} style={{ marginBottom: 8 }} onPress={() => step(n, closer.includes(n))} />)}
      <View style={s.row}>
        <Button label="Route here" kind="primary" style={{ flex: 1 }} onPress={() => startRoute(tapped)} />
        <Button label="I'm here" style={{ flex: 1 }}
          onPress={() => { setManualPx(tapped); setTapped(null); }} />
        <Button label="Cancel" onPress={() => setTapped(null)} />
      </View>
    </>
  ) : nav && route && progress ? (
    <>
      <View style={s.row}>
        <View style={{ flex: 1 }}>
          <Text style={s.big}>
            {arrived
              ? 'You have arrived'
              : mPerPx
                ? `${formatDistance(remainingPx * mPerPx)} · ${formatWalkTime(remainingPx * mPerPx)}`
                : `${Math.round((1 - progress.along / progress.total) * 100)}% to go`}
          </Text>
          <Text style={s.hint}>
            {mPerPx
              ? `${formatDistance(progress.along * mPerPx)} of ${formatDistance(progress.total * mPerPx)} walked`
              : 'Place the map to see distances'}
            {route.viaNetwork ? '' : ' · straight line, no drawn path connects these points'}
          </Text>
        </View>
        <Button label="End" kind="danger" onPress={() => setNav(null)} />
      </View>
      <View style={s.bar}>
        <View style={[s.barFill, { width: `${Math.min(100, (progress.along / progress.total) * 100)}%` }]} />
      </View>
    </>
  ) : (
    <>
      <Text style={s.panelTitle}>Tap the map to choose a destination</Text>
      {map.kind === 'floorplan' && !manualPx && (
        <Text style={s.hint}>GPS is usually weak indoors. If the dot drifts, tap where you are and choose &quot;I&apos;m here&quot;.</Text>
      )}
      {!map.edges.length && (
        <Text style={s.hint}>No paths drawn, so no routes: Edit, step 4.</Text>
      )}
      {!!georef && job === 'use' && !manualPx && <View style={[s.row, { marginTop: 8 }]}><Button label="Check accuracy" onPress={check.start} /></View>}
    </>
  );

  const spread = controlSpread(map.controlPoints);
  const troubleCard = trouble && !busy && (
    <>
      <Text style={s.panelTitle}>{trouble.title}</Text>
      <Text style={[s.hint, { marginBottom: 8 }]}>{trouble.why}</Text>
      <View style={s.grow}>
        {trouble.harder && <Button label="Straighten by the roads" kind="primary" style={s.wide} onPress={() => void alignRoads(map.controlPoints, true)} />}
        {trouble.again && <Button label="Try again" kind={trouble.harder ? 'plain' : 'primary'} style={s.wide} onPress={trouble.again} />}
        {onStep && <Button label="Straighten it again" style={s.wide} onPress={() => onStep(STRAIGHTEN)} />}
        <Button label="Do it by hand" style={s.wide} onPress={() => { setTrouble(null); setByHand(true); }} />
      </View>
    </>
  );
  const calibratePanel = candidate ? (
    <>
      <Text style={s.panelTitle}>
        {candidate.osm[0] === bfit.ring
          ? `${bfit.found === 'sure' && !bfit.at ? 'Placed by itself' : bfit.name ?? (bfit.found ? 'Is it this one?' : 'This building')} · outlines agree ${Math.round(candidate.alignment.match * 100)}%`
          : candidate.park
            ? green?.sure && !green.at ? (candidate.park.roads ? 'Placed by the park’s outline and the roads by it' : `Placed by the park’s outline · ${Math.round(candidate.park.match * 100)}% overlap`) : `Is it ${candidate.park.name ?? 'this park'}?`
          : candidate.roads
            ? candidate.roads.ties.length ? `Placed by ${candidate.roads.ties.length} road junctions` : `Placed by its roads · ${Math.round(candidate.roads.match * 100)}% lie on real ones`
            : `Proposed alignment · ${Math.round(candidate.alignment.match * 100)}% of walkways match`}
      </Text>
      <Text style={s.hint}>
        {candidate.osm[0] === bfit.ring
          ? `The purple line is the ${bfit.credit ? 'floor that is placed already' : 'real building'}${bfit.stretch ? `, and the walls have been stretched onto it (by ${bfit.stretch.meters.toFixed(1)} m typically)` : ''}. ${bfit.found === 'here' && !bfit.name ? 'The photo does not say where it was taken, so this was looked for around you. ' : ''}${bfit.found === 'unsure' ? 'Another place or way round fits nearly as well, so check that the blue dot and the entrances are where they should be. ' : 'If the entrances are on the right sides, use it. '}${
              isGround(map.floor) || bfit.credit ? '' : `The map only has the outline at ground level, so ${map.floor ? floorTitle(map.floor) : 'this floor'} may not match it exactly and is not stretched. `}${
              bfit.fits.length > 1 ? `Showing ${bfit.at + 1} of ${bfit.fits.length}${bfit.found ? '' : ' ways to turn it'}. ` : ''}`
          : candidate.park
            ? `The purple line is the real outline of ${candidate.park.name ?? 'the park'}. If it lies round the green on the sign, use it. `
          : candidate.roads
            ? 'The purple lines are real roads. If they lie on the drawn ones, use it. '
            : `The purple lines are real footpaths. If they sit on the picture's walkways, use it. Typical offset ${candidate.alignment.meanError.toFixed(1)} m. `}
        {candidate.credit}
      </Text>
      {indoor && candidate.osm[0] === bfit.ring && !bfit.credit && (
        <View style={[s.row, { marginTop: 8 }]}>
          <Text style={[s.chipText, { flex: 1 }]}>This is the ground floor</Text>
          <Switch accessibilityLabel="This is the ground floor" value={isGround(map.floor)} onValueChange={(v) => { edit((m) => ({ ...m, floor: v ? '1' : undefined })); showFit(bfit, map.outline, v); }} />
        </View>
      )}
      <View style={[s.row, { marginTop: 8 }]}>
        <Button label="Use this" kind="primary" style={{ flex: 1 }}
          onPress={() => {
            edit(accepted);
            setTool(null);
            setCandidate(null);
            setTimeout(() => placedNow.current(), 0); // placed: on to the paths, not back to the start of this step
          }} />
        {bfit.fits.length > 1 && candidate.osm[0] === bfit.ring && (
          <Button label={bfit.found ? 'Another' : 'Turn it'} style={{ flex: 1 }} onPress={() => showFit({ ...bfit, at: (bfit.at + 1) % bfit.fits.length })} />
        )}
        {candidate.park && green && green.fits.length > 1 && <Button label="Another" style={{ flex: 1 }} onPress={() => showPark({ ...green, at: (green.at + 1) % green.fits.length })} />}
        <Button label="Discard" style={{ flex: 1 }} onPress={() => setCandidate(null)} />
      </View>
    </>
  ) : doubt ? (
    <>
      <Text style={s.panelTitle}>
        {doubt.length ? `${doubt.length} of ${map.edges.length} detected segments have no real path nearby` : 'Every detected segment has a real path under it'}
      </Text>
      <Text style={s.hint}>
        Shown in red: usually lettering or borders. Look before removing.
      </Text>
      <View style={[s.row, { marginTop: 8 }]}>
        {doubt.length > 0 && (
          <Button label="Remove them" kind="danger" style={{ flex: 1 }}
            onPress={() => {
              edit((m) => {
                const edges = m.edges.filter((_e, i) => !doubt.includes(i));
                const used = new Set(edges.flatMap((e) => [e.a, e.b]));
                return { ...m, edges, nodes: m.nodes.filter((n) => used.has(n.id)) };
              });
              setDoubt(null);
            }} />
        )}
        <Button label={doubt.length ? 'Keep all' : 'OK'} style={{ flex: 1 }} onPress={() => setDoubt(null)} />
      </View>
    </>
  ) : tool ? (
    <>
      <Text style={s.panelTitle}>{tool.kind === 'north' ? 'Read the north arrow' : 'Read the scale bar'}</Text>
      <Text style={s.hint}>
        {tool.kind === 'north'
          ? tool.pts.length === 0 ? 'Tap the tail of the map\'s north arrow…' : '…now tap its tip.'
          : tool.pts.length < 2 ? `Tap the two ends of the scale bar (${tool.pts.length} of 2).` : 'Type the distance the bar stands for, in metres.'}
      </Text>
      <View style={[s.row, { marginTop: 8 }]}>
        {tool.kind === 'scale' && tool.pts.length === 2 && (
          <>
            <TextInput style={s.input} placeholder="e.g. 500" placeholderTextColor={colors.mute} keyboardType="numeric"
              value={lengthText} onChangeText={setLengthText} />
            <Button label="Save" kind="primary" disabled={!(Number(lengthText) > 0)}
              onPress={() => {
                edit((m) => ({ ...m, metersPerPx: Number(lengthText) / dist(tool.pts[0], tool.pts[1]) }));
                setTool(null); setLengthText('');
              }} />
          </>
        )}
        {tool.kind === 'north' && (
          <Button label="North is straight up" style={{ flex: 1 }}
            onPress={() => { edit((m) => ({ ...m, north: -Math.PI / 2 })); setTool(null); }} />
        )}
        <Button label="Cancel" onPress={() => setTool(null)} />
      </View>
    </>
  ) : trouble && !naming && !pending ? troubleCard : naming ? (
    <>
      <Text style={s.panelTitle}>Which building is this?</Text>
      {naming.why && <Text style={[s.hint, { marginTop: 0, marginBottom: 8 }]}>{naming.why}</Text>}
      <View style={s.row}>
        <TextInput style={s.input} placeholder="Building name" placeholderTextColor={colors.mute} value={naming.text} autoFocus
          onChangeText={(text) => setNaming({ text })} onSubmitEditing={searchBuilding} returnKeyType="search" />
        <Button label="Search" kind="primary" disabled={!naming.text.trim() || !!busy} onPress={searchBuilding} />
      </View>
      {naming.found?.map((b, i) => (
        <Pressable key={i} style={s.result} onPress={() => fitToBuilding(b)}>
          <Text style={s.chipText}>{b.name}</Text>
          <Text style={[s.hint, { marginTop: 0 }]}>{b.where}</Text>
        </Pressable>
      ))}
      {naming.found?.length === 0 && <Text style={s.hint}>No building with that name has an outline on OpenStreetMap.</Text>}
      <View style={[s.row, { marginTop: 8 }]}>
        <Text style={[s.hint, { flex: 1, marginTop: 0 }]}>{OSM_CREDIT}</Text>
        <Button label="Cancel" onPress={() => setNaming(null)} />
      </View>
    </>
  ) : pending ? (
    <>
      <Text style={s.panelTitle}>Where is this spot in the real world?</Text>
      <Text style={[s.hint, { marginTop: 0, marginBottom: 8 }]}>Not quite the right spot? Tap the picture again to move it.</Text>
      <View style={s.row}>
        <Button
          kind="primary"
          style={{ flex: 1 }}
          disabled={!loc.coords || averaging > 0}
          label={averaging ? `Hold still… ${averaging}` : loc.coords ? `I'm standing here (GPS ${acc})` : 'Waiting for GPS…'}
          onPress={() => { fixes.current = loc.raw ? [loc.raw] : []; setAveraging(5); }}
        />
        <Button label="Cancel" onPress={() => { setAveraging(0); setPending(null); }} />
      </View>
      {map.takenAt && !map.controlPoints.some((c) => c.id.startsWith('here')) && (
        <Button label="This is where the photo was taken (You are here)" style={{ marginTop: 8 }}
          onPress={() => addPin(map.takenAt!)} />
      )}
      <View style={[s.row, { marginTop: 8 }]}>
        <TextInput
          style={s.input}
          placeholder="or paste: 1.2540, 103.8238"
          placeholderTextColor={colors.mute}
          value={coordText}
          onChangeText={setCoordText}
          autoCapitalize="none"
          autoCorrect={false}
        />
        <Button label="Save" disabled={!parseLatLng(coordText)} onPress={() => addPin(parseLatLng(coordText)!)} />
      </View>
      {indoor && (exits.open ? (
        <>
          <View style={[s.row, { marginTop: 8 }]}>
            <TextInput style={s.input} placeholder="Station name" placeholderTextColor={colors.mute} value={exits.station} accessibilityLabel="Station name"
              onChangeText={(station) => setExits({ station, open: true })} />
            <Button label="Find exits" disabled={!exits.station.trim() || !!busy} onPress={searchExits} />
          </View>
          {exits.list && (
            <View style={[s.row, { flexWrap: 'wrap', marginTop: 8 }]}>
              {exits.list.map((e) => <Button key={e.name} label={e.name} onPress={() => addPin(e.at)} />)}
              {!exits.list.length && <Text style={s.hint}>No exits found under that name. Paste the exit&apos;s coordinates instead.</Text>}
            </View>
          )}
        </>
      ) : (
        <Button label="This is a station exit" style={{ marginTop: 8 }} onPress={() => setExits((e) => ({ ...e, open: true }))} />
      ))}
      {lenders.length > 0 && (
        <Button label="Point at it on another map" style={{ marginTop: 8 }} onPress={() => setBorrowing(true)} />
      )}
    </>
  ) : (
    <>
      <Text style={s.panelTitle}>
        {georef
          ? 'Placed on the world'
          : map.outline && !map.controlPoints.length
            ? 'Walls found. Now place the plan'
          : map.controlPoints.length < 2
            ? `${map.controlPoints.length} of 2 pins placed${map.north !== undefined && map.metersPerPx ? ' (1 is enough: north and scale are set)' : ''}`
            : 'Pins are too close together'}
      </Text>
      <Text style={s.hint}>
        {georef
          ? `One pixel is about ${georef.metersPerPx.toFixed(2)} m.`
          : indoor
          ? twin
            ? `${twin.name} is already placed. Tap a lift or stair here, then “Point at it on another map” and tap the same one there. Two of them, far apart, place this floor.`
            : floors.length > 1
            ? 'For a station, tap two exits on this plan and pick them by name: far apart is best. The other floors follow. For an ordinary building, fit the plan to its outline instead.'
            : 'Placed by its shape. If that finds nothing, search for the building by name, or stand on two spots and tap each.'
          : 'A sign is placed by its roads, or by the outline of its park, from where the photo was taken or where you are now. If that finds nothing, start with the "You are here" marker, or tap a spot you can find in real life. Two pins far apart are enough; four or more, spread out, correct a distorted drawing.'}
        {georef && map.controlPoints.length > 1 && spread < 50 ? ` Your pins are only ${Math.round(spread)} m apart: spread them out for a steadier fit.` : ''}
      </Text>
      {!byHand && !!georef && !busy && <Button label="Improve it, or place it again" style={{ marginTop: 8 }} onPress={() => setByHand(true)} />}
      {(byHand || !georef) && <>
      {indoor ? (
        <>
          <Button label={map.outline ? 'Find the walls again' : 'Find the walls'} kind={map.outline ? 'plain' : 'primary'}
            style={{ marginTop: 8 }} disabled={!!busy} onPress={findOutline} />
          {map.outline && (
            <View style={[s.grow, { marginTop: 8 }]}>
              <Button label="Match its shape here" kind={twin && !isGround(map.floor) ? "plain" : "primary"} style={s.wide} disabled={!!busy} onPress={() => void placeIndoor()} />
              <Button label="Find by name" style={s.wide} disabled={!!busy} onPress={() => { setPending(null); setNaming({ text: map.building ?? '' }); }} />
            </View>
          )}
        </>
      ) : (
        <View style={[s.grow, { marginTop: 8 }]}>
          {!map.controlPoints.length && <Button label="Match it to the real map" kind={georef ? 'plain' : 'primary'} style={s.wide} disabled={!!busy} onPress={() => void placeNew()} />}
          <Button label="By the park’s outline" style={s.wide} disabled={!!busy} onPress={async () => { const at = map.controlPoints[0] ? { at: map.controlPoints[0].geo } : await position(); if (!at) return notify('Where is it?', 'Add a pin first, or wait for GPS.'); if (!(await onParks(at.at, false))) setTrouble({ title: 'No park fits', why: 'None of the parks around has the shape of the green on this sign.' }); }} />
          <Button label={'Find "You are here"'} style={s.wide} disabled={!!busy} onPress={() => findMarker()} />
        </View>
      )}
      {map.controlPoints.length > 0 && (
        <View style={[s.row, { flexWrap: 'wrap', marginTop: 8 }]}>
          {map.controlPoints.map((c, i) => (
            <Pressable key={c.id} style={s.chip}
              onPress={() => edit((m) => ({ ...m, controlPoints: m.controlPoints.filter((x) => x.id !== c.id), roads: undefined }))}>
              <Text style={s.chipText}>{c.id.startsWith('here') ? 'You are here' : `${c.id.startsWith('auto') ? 'Auto' : 'Pin'} ${i + 1}`}  ✕</Text>
            </Pressable>
          ))}
        </View>
      )}
      <View style={[s.row, { marginTop: 8 }]}>
        <Button label={map.north === undefined ? 'North arrow' : 'North ✓'} style={{ flex: 1 }}
          onPress={() => { setPending(null); setTool({ kind: 'north', pts: [] }); }} />
        <Button label={map.metersPerPx ? 'Scale ✓' : 'Scale bar'} style={{ flex: 1 }}
          onPress={() => { setPending(null); setLengthText(''); setTool({ kind: 'scale', pts: [] }); }} />
      </View>
      {!indoor && map.controlPoints.length > 0 && (
        <Button label={map.roads ? 'Line up with real roads again' : 'Line up with real roads'} kind={map.roads ? 'plain' : 'primary'} style={{ marginTop: 8 }} disabled={!!busy} onPress={() => alignRoads()} />
      )}
      {!indoor && map.roads && (
        <View style={[s.row, { marginTop: 8 }]}>
          <Pressable style={s.chip} onPress={() => edit((m) => ({ ...m, roads: undefined }))}>
            <Text style={s.chipText}>{map.osm && map.osm.length < 7 && map.roads.pins[0]?.id.startsWith('auto-park') ? 'Placed by the park’s outline' : 'Placed by its roads'}  ✕</Text>
          </Pressable>
        </View>
      )}
      {!indoor && map.controlPoints.length > 0 && map.edges.length > 0 && (
        <>
          <View style={[s.grow, { marginTop: 10 }]}>
            <Button label="Align: footpaths" style={s.wide} disabled={!map.edges.length || !!busy} onPress={() => alignWith('osm')} />
            {inSingapore(map.controlPoints[0].geo) && (
              <Button label="Align: NParks" style={s.wide} disabled={!map.edges.length || !!busy} onPress={() => alignWith('nparks')} />
            )}
          </View>
          <Text style={s.hint}>
            {osmPx ? `Purple lines: ${OSM_CREDIT}; ${SG_CREDIT}.` : ''}
          </Text>
          {savedRef && map.osm && map.edges.length > 0 && (
            <Button label="Check detected paths against the real ones" style={{ marginTop: 8 }}
              onPress={() => setDoubt(crossCheck({ nodes: map.nodes, edges: map.edges }, savedRef, map.osm!, Math.max(12, 0.012 * diag * savedRef.metersPerPx)))} />
          )}
        </>
      )}
      {!indoor && map.controlPoints.length > 0 && (
        <Button label="Straighten by the roads (slow)" style={{ marginTop: 8 }} disabled={!!busy} onPress={() => alignRoads(map.controlPoints, true)} />
      )}
      </>}
    </>
  );

  const failedDraw = making?.phase === 'failed' && map.due, covered = !map.matte && (making?.look?.shine ?? 0) > 0.06;
  const pathsPanel = failedDraw ? (
    <>
      <Text style={s.panelTitle}>The final picture did not work</Text>
      <Text style={s.hint}>{making.error}</Text>
      <Button label="Try again" kind="primary" style={{ marginTop: 8 }} onPress={() => draw(map.id)} />
    </>
  ) : !drawn || finding ? (
    <>
      <Text style={s.panelTitle}>{drawn ? 'Finding the paths' : 'Turning to its final colours'}</Text>
      <Text style={s.hint}>{drawn ? 'Go on if you do not need planned routes.' : 'This goes on by itself. You need not wait for it.'}</Text>
    </>
  ) : indoor && !byHand ? (
    <>
      <Text style={s.panelTitle}>This is your map</Text>
      <Text style={s.hint}>A floor plan shows your position without paths.</Text>
      <Button label="Draw paths by hand" style={{ marginTop: 8 }} onPress={() => setByHand(true)} />
    </>
  ) : detect ? (
    <>
      <Text style={s.panelTitle}>
        {detect.found === undefined || !detect.colours.length
          ? 'Tap a path to pick its colour'
          : !detect.found ? 'No path in that colour'
          : `Found ${detect.found} segment${detect.found === 1 ? '' : 's'}${detect.inferred ? ` · ${detect.inferred} gap${detect.inferred === 1 ? '' : 's'} bridged (dashed)` : ''}`}
      </Text>
      <Text style={s.hint}>
        {!detect.colours.length
          ? 'Everything drawn in that colour is traced.'
          : detect.auto ? 'Tap a missing path to add its colour, or a colour below to take it out.'
          : 'Tap another path to add its colour. Tap a colour below to take it out again.'}
      </Text>
      {detect.colours.length > 0 && (
        <View style={[s.row, { marginTop: 8, flexWrap: 'wrap' }]}>
          {detect.colours.map((c, i) => (
            <Pressable key={i} accessibilityLabel={`Take out colour ${i + 1}`} onPress={() => dropColour(i)}
              style={[s.picked, { backgroundColor: rgb(c), borderColor: routeColours[i] ?? colors.path }]}>
              <Text style={[s.pickedText, { color: c[0] + 2 * c[1] + c[2] > 520 ? colors.ink : '#fff' }]}>✕</Text>
            </Pressable>
          ))}
          {seeking && <ActivityIndicator color={colors.accent} />}
        </View>
      )}
      {!detect.colours.length && swatches.length > 0 && (
        <View style={[s.row, { marginTop: 8, flexWrap: 'wrap' }]}>
          {swatches.map((c, i) => (
            <Pressable key={i} accessibilityLabel={`Use colour ${i + 1}`} onPress={() => void findPaths({ colours: [c], seeds: [null], dashed: detect.dashed })} style={[s.swatch, { backgroundColor: rgb(c) }]} />
          ))}
        </View>
      )}
      <View style={[s.grow, { marginTop: 8 }]}>
        {detect.colours.length > 0 && !detect.auto && <Button label="Less" style={s.wide} disabled={!detect.tolerance} onPress={() => void traceOne({ ...detect, tolerance: detect.tolerance! * 0.8 }, detect.colours.length - 1)} />}
        {detect.colours.length > 0 && !detect.auto && <Button label="More" style={s.wide} disabled={!detect.tolerance} onPress={() => void traceOne({ ...detect, tolerance: detect.tolerance! * 1.25 }, detect.colours.length - 1)} />}
        <Button label={detect.dashed ? 'Dashed line ✓' : 'Dashed line'} style={s.wide} onPress={() => { if (detect.colours.length) void traceOne({ ...detect, tolerance: undefined, dashed: !detect.dashed }, detect.colours.length - 1); else setDetect({ ...detect, dashed: !detect.dashed }); }} />
        <Button label={detect.colours.length ? 'Edit by hand' : 'Draw by hand'} style={s.wide} onPress={() => { search.current++; setSeeking(false); setDetect(null); }} />
      </View>
    </>
  ) : (
    <>
      <Text style={s.panelTitle}>
        {map.edges.length ? `${map.edges.length} path segments` : 'Trace the walkways, or skip this'}
      </Text>
      <Text style={s.hint}>
        Only for planned routes. To draw, tap along a walkway; tap a point to carry on from it.
      </Text>
      <Button label="Pick path colours" kind="primary" style={{ marginTop: 8 }}
        onPress={() => {
          if (map.edges.length) confirm('Replace the current paths?', 'Picking a colour draws the whole path network anew from the picture.', 'Replace', startPicking);
          else startPicking();
        }} />
      <View style={[s.grow, { marginTop: 8 }]}>
        <Button label="Finish line" disabled={!selected} style={s.wide} onPress={() => setSelected(null)} />
        <Button label="Delete point" kind="danger" disabled={!selected} style={s.wide}
          onPress={() => {
            edit((m) => ({
              ...m,
              nodes: m.nodes.filter((n) => n.id !== selected),
              edges: m.edges.filter((e) => e.a !== selected && e.b !== selected),
            }));
            setSelected(null);
          }} />
        <Button label="Clear all" disabled={!map.nodes.length} style={s.wide}
          onPress={() =>
            confirm('Clear all paths?', 'Every path drawn on this map will be removed.', 'Clear', () => {
              edit((m) => ({ ...m, nodes: [], edges: [] }));
              setSelected(null);
            })
          } />
      </View>
    </>
  );

  return (
    <KeyboardAvoidingView style={s.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {bar ?? (
        <View style={[s.header, { paddingTop: insets.top + 6 }]}>
          <View style={s.row}>
            <Pressable accessibilityLabel="Back to maps" hitSlop={10} onPress={onBack}>
              <Text style={s.back}>‹ Maps</Text>
            </Pressable>
            <Text style={s.name} numberOfLines={1}>{map.name}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Edit this map" hitSlop={10} onPress={onEdit}>
              <Text style={s.back}>Edit</Text>
            </Pressable>
          </View>
        </View>
      )}

      <View style={{ flex: 1 }}>
        <MapCanvas key={`${map.width}x${map.height}`} ref={canvas} uri={imageUri(map)} width={map.width} height={map.height} onTap={onTap} start={landing && { p: landing.look, zoom: landing.zoom }}>
          {overlay}
        </MapCanvas>
        {(busy || (job === 'paths' && !failedDraw && (!drawn || finding))) && (
          <View style={s.busy}>
            <Text style={s.busyText}>{busy ?? (drawn ? 'Finding the paths…' : making?.phase === 'drawing' ? `Turning to its final colours… ${Math.round(making.share * 100)}%` : 'Whitening the paper…')}</Text>
          </View>
        )}
        {job === 'use' && !check.on && wider.length + over.length > 0 && (
          <View style={s.out} pointerEvents="box-none">
            {[...wider.slice(0, 2), ...over.slice(0, 1)].map((n) => (
              <Pressable key={n.map.id} accessibilityRole="button" accessibilityLabel={`Open ${n.map.name}`} style={s.outBtn} onPress={() => step(n, false)}>
                <Text style={s.outText} numberOfLines={1}>{`⤢ ${n.map.name}`}</Text>
              </Pressable>
            ))}
          </View>
        )}
        {userPx && !offMap && !check.on && (
          <Pressable accessibilityLabel="Centre on my position" style={s.locate}
            onPress={() => canvas.current?.centerOn(userPx, 2)}>
            <Text style={s.locateText}>◎</Text>
          </Pressable>
        )}
      </View>

      <View style={[s.panel, { paddingBottom: insets.bottom + 12 }]}>
        {map.legend && job === 'use' && <Legend legend={map.legend} most={height * 0.2} />}
        {floors.length > 1 && !candidate && !pending && !tool && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, marginBottom: 10 }} contentContainerStyle={s.row}>
            {floors.map((f) => <Button key={f.id} label={floorName(f)} kind={f.id === map.id ? 'primary' : 'plain'} onPress={() => toFloor(f)} />)}
          </ScrollView>
        )}
        {/* Scrolls when long, so the map above always keeps at least half the screen. */}
        <ScrollView style={{ maxHeight: height * 0.36, flexGrow: 0 }} keyboardShouldPersistTaps="handled">
          {mode === 'navigate' ? navigatePanel : mode === 'calibrate' ? calibratePanel : pathsPanel}
          {job === 'paths' && covered && drawn && <Text style={[s.hint, { color: colors.warn }]}>{`A reflection covers about ${Math.round(making!.look!.shine * 100)}% of the board. If print is missing there, add a photo under Colours and legend.`}</Text>}
          {job === 'paths' && drawn && !!map.source && onColours && <Button label="Colours and legend" style={{ marginTop: 8 }} onPress={onColours} />}
        </ScrollView>
        {job !== 'paths' && (
        <View style={[s.row, s.status]}>
          <Text style={[s.hint, { flex: 1, marginTop: 0 }]}>{positionLine}</Text>
          {manualPx && <Button label="Use GPS" onPress={() => setManualPx(null)} />}
          {!manualPx && !!georef && map.edges.length > 0 && (
            <Button label={`Snap to paths: ${snap ? 'on' : 'off'}`} onPress={() => setSnap(!snap)} />
          )}
        </View>
        )}
        {onNext && !candidate && !tool && !averaging && (
          <View style={s.foot}>
            {job === 'place'
              ? <Button label={savedRef ? 'Continue' : 'Skip: leave it unplaced'} kind={savedRef ? 'primary' : 'plain'} disabled={!!busy} style={{ flex: 1 }} onPress={placedNext} />
              : <Button label={map.edges.length || indoor || !drawn || finding ? 'Continue' : 'Skip: no paths needed'} kind="primary" disabled={!!busy || seeking} style={{ flex: 1 }} onPress={onNext} />}
          </View>
        )}
      </View>
      {check.results}
      {twins && (
        <View style={StyleSheet.absoluteFill}>
          <Sheet title="You already have a map of this place" onClose={() => setTwins(null)}>
            <View style={[s.row, { marginBottom: 6 }]}>
              <Image source={{ uri: imageUri(twins[0].map) }} style={s.twin} resizeMode="contain" />
              <Text style={[s.name, { textAlign: 'left' }]}>{twins[0].map.name}</Text>
            </View>
            <Button label="Keep both" kind="primary" onPress={() => { setTwins(null); updateMap(map.id, (m) => ({ ...m, apart: true })); onNext?.(); }} />
            <Button label="Replace the old one with this" onPress={() => { const old = twins[0].map;
              confirm(`Replace ${old.name}?`, 'The old map and its paths are deleted. This one takes its name and folder.', 'Replace', () => {
                setTwins(null); removeMap(old.id); updateMap(map.id, (m) => ({ ...m, name: old.name, folder: old.folder, filed: 'user' })); onNext?.();
              }); }} />
            {onKeepOld && <Button label="Drop this one, open the old one" onPress={() => { const old = twins[0].map;
              confirm('Drop this new map?', `It is deleted, and ${old.name} opens.`, 'Drop it', () => { onKeepOld(old.id); removeMap(map.id); }); }} />}
          </Sheet>
        </View>
      )}
      {borrowing && lenders.length > 0 && (
        <BorrowPin from={lenders} onCancel={() => setBorrowing(false)} onPick={(g) => { setBorrowing(false); addPin(g); }} />
      )}
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  header: { backgroundColor: colors.card, paddingHorizontal: 12, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: colors.line },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  /** Buttons side by side that move to the next line when they do not fit, instead of squeezing their words. */
  grow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  wide: { flexGrow: 1 },
  foot: { flexDirection: 'row', gap: 8, marginTop: 10 },
  back: { fontSize: 16, color: colors.accent, fontWeight: '600', paddingVertical: 8, paddingRight: 4 },
  name: { flex: 1, fontSize: 17, fontWeight: '700', color: colors.ink, textAlign: 'center' },
  twin: { width: 84, height: 84, borderRadius: 8, borderWidth: 1, borderColor: colors.line, backgroundColor: '#fff' },
  out: { position: 'absolute', left: 12, top: 12, maxWidth: '75%', gap: 8, alignItems: 'flex-start' },
  outBtn: { minHeight: 40, paddingHorizontal: 14, borderRadius: 20, justifyContent: 'center', backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line },
  outText: { fontSize: 15, fontWeight: '600', color: colors.accent },
  locate: {
    position: 'absolute', right: 12, bottom: 12, width: 48, height: 48, borderRadius: 24,
    backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center',
  },
  busy: {
    position: 'absolute', left: 12, right: 68, top: 12, minHeight: 44, borderRadius: 10, paddingHorizontal: 14,
    backgroundColor: 'rgba(31,41,51,0.92)', justifyContent: 'center',
  },
  busyText: { color: '#fff', fontSize: 14, fontWeight: '600' },
  locateText: { fontSize: 24, color: colors.accent, lineHeight: 28 },
  panel: { backgroundColor: colors.card, paddingHorizontal: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.line },
  panelTitle: { fontSize: 16, fontWeight: '700', color: colors.ink, marginBottom: 6 },
  big: { fontSize: 22, fontWeight: '700', color: colors.ink },
  hint: { fontSize: 13, lineHeight: 18, color: colors.mute, marginTop: 4 },
  bar: { height: 6, borderRadius: 3, backgroundColor: colors.line, marginTop: 10, overflow: 'hidden' },
  barFill: { height: 6, backgroundColor: colors.accent },
  status: { marginTop: 10, paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.line },
  input: {
    flex: 1, minWidth: 0, minHeight: 44, borderWidth: 1, borderColor: colors.line, borderRadius: 10, paddingHorizontal: 12,
    fontSize: 15, color: colors.ink,
  },
  picked: { width: 44, height: 40, borderRadius: 8, borderWidth: 3, alignItems: 'center', justifyContent: 'center' },
  pickedText: { fontSize: 15, fontWeight: '700' },
  swatch: { width: 40, height: 40, borderRadius: 8, borderWidth: 2, borderColor: colors.line },
  result: { paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.line },
  chip: { paddingHorizontal: 12, minHeight: 36, justifyContent: 'center', borderRadius: 18, backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.line },
  chipText: { fontSize: 13, fontWeight: '600', color: colors.ink },
});
