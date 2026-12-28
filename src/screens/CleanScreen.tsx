import React, { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { G, Rect } from 'react-native-svg';

import { MapCanvas } from '../components/MapCanvas';
import { breathe, loadPixels, savePixels } from '../imageio';
import { cleanPrint, mergeAngles } from '../lib/clean';
import { crop } from '../lib/homography';
import { parseFloor } from '../lib/library';
import { fingerprint, register, stitch, trusted } from '../lib/match';
import { keepParts, keptBox, partAt, Parts, planParts } from '../lib/plan';
import type { Raster } from '../lib/raster';
import type { MapDoc } from '../lib/types';
import { getPictures } from '../pick';
import { CLEAN, DETAILS, reached, StepBar } from '../steps';
import { addMap, fileUri, imageUri, newId, removeMap, setPicture, updateMap } from '../store';
import { Button, colors, confirm, notify } from '../ui';
import { Floor, FloorsScreen } from './FloorsScreen';
import { PrepareScreen } from './PrepareScreen';

const EDGE = 2200;
/** Everything measured on the old picture means nothing on a new one. */
const fresh = (m: MapDoc): MapDoc => ({ ...m, controlPoints: [], roads: undefined, outline: undefined, nodes: [], edges: [], routes: undefined, north: undefined, metersPerPx: undefined, osm: undefined, sheet: undefined });
const measured = (m: MapDoc) => m.controlPoints.length + m.nodes.length > 0 || !!m.roads || !!m.outline;

type Work = { plain: Raster; clean: Raster; uri: string; parts: Parts };

/**
 * Step 2: from photo to clean print. Straighten it if it was taken at an angle, then reflections are taken out, the
 * paper is made white, and everything that is not the plan is left out. What is kept is shown, and a tap changes it.
 */
export function CleanScreen({ map, onStep, onNext, onExit, onReplaced }: { map: MapDoc; onStep: (n: number) => void; onNext: () => void; onExit: () => void; /** One picture became several maps, starting with this one. */ onReplaced: (firstId: string) => void }) {
  const insets = useSafeAreaInsets();
  const indoor = map.kind === 'floorplan', untouched = map.image === (map.source?.image ?? map.image) && !map.plain;
  const [job, setJob] = useState<'straighten' | 'crop' | 'floors' | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [work, setWork] = useState<Work | null>(null);
  const [trouble, setTrouble] = useState<{ why: string; again: () => void } | null>(null);
  const [more, setMore] = useState(false);

  async function attempt(what: string, job: () => Promise<void>) {
    setTrouble(null);
    setBusy(what);
    await new Promise((r) => setTimeout(r, 60)); // paint the message before the heavy work
    try {
      await job();
    } catch (e) {
      setTrouble({ why: String((e as Error)?.message ?? e), again: () => void attempt(what, job) });
    } finally {
      setBusy(null);
    }
  }
  const clean = (pic: { image: string; width: number; height: number }) => attempt('Taking out reflections and making the paper white…', async () => {
    const { raster } = await loadPixels(fileUri(pic.image), pic.width, pic.height, EDGE), c = cleanPrint(raster), parts = planParts(c, !indoor);
    if (!parts.parts.length) throw new Error('Nothing was left after cleaning. The picture may be too dark or blurred; you can also use it as it is.');
    setWork({ plain: raster, clean: c, uri: fileUri(await savePixels(c, newId(), 92)), parts });
  });
  /** Starts from a new version of the picture. */
  function take(pic: { image: string; width: number; height: number }, thenClean = true) {
    setWork(null);
    setPicture(map.id, pic, fresh);
    if (thenClean) void clean(pic);
  }
  /** The cleaned picture becomes the map's. The version before whitening is kept beside it: roads are easier to find on that. */
  const accept = () => attempt('Saving…', async () => {
    if (!work) return;
    const box = keptBox(work.parts, work.clean.w, work.clean.h);
    if (!box) throw new Error('Nothing is kept. Tap at least one part.');
    const out = keepParts(work.clean, work.parts, box), plain = crop(work.plain, box.x0, box.y0, box.x1, box.y1);
    setPicture(map.id, { image: await savePixels(out, newId(), 95), width: out.w, height: out.h, plain: await savePixels(plain, newId(), 90) }, fresh);
    onNext();
  });

  /** More photos of the same board: other angles against reflections, or close-ups to join on. As many as wanted at once. */
  async function addPhotos(mode: 'angles' | 'closeups') {
    const shots = await getPictures('library', true).catch((e) => (notify('Could not open that picture', String(e)), []));
    if (!shots.length) return;
    void attempt(`Combining ${shots.length + 1} photos…`, async () => {
      const { raster: base } = await loadPixels(imageUri(map), map.width, map.height, 1600);
      const print = mode === 'angles' ? fingerprint(base) : undefined; // the same for every angle, so taken once
      let out = base, used = 0;
      const angles = [];
      for (const [i, b] of shots.entries()) {
        setBusy(`Matching photo ${i + 1} of ${shots.length}…`);
        await breathe();
        const { raster } = await loadPixels(b.uri, b.width, b.height, 1600), reg = register(mode === 'angles' ? base : out, raster, print);
        if (!trusted(reg)) continue;
        used++;
        if (mode === 'angles') angles.push({ raster, reg }); else out = stitch(out, raster, reg);
      }
      if (!used) throw new Error(mode === 'angles' ? 'None of those photos could be matched to this one. They need to show the same map from a similar distance.' : 'None of those could be matched. Each needs to overlap the map by about a third.');
      if (angles.length) { setBusy(`Combining ${angles.length + 1} photos…`); await breathe(); out = mergeAngles(base, angles); }
      if (used < shots.length) notify('Some were left out', `${used} of ${shots.length} photos could be matched and were used.`);
      take({ image: await savePixels(out, newId(), 94), width: out.w, height: out.h });
    });
  }

  /** Cuts the sheet into one map per floor, tied together by the marks made on each. All keep the sheet's own scale. */
  const saveFloors = (floors: Floor[]) => {
    setJob(null);
    void attempt('Cutting the sheet into floors…', async () => {
      const cur = work ? { clean: work.clean, plain: work.plain as Raster | null } : { clean: (await loadPixels(imageUri(map), map.width, map.height, 2600)).raster, plain: null };
      const scale = (work ? work.clean.w : map.width) / cur.clean.w, sheet = newId();
      let first = '';
      for (const [order, f] of floors.entries()) {
        const cut = (r: Raster) => crop(r, f.a.x / scale, f.a.y / scale, f.b.x / scale, f.b.y / scale), id = newId(), part = cut(cur.clean);
        addMap({
          ...fresh(map), id, name: f.name, floor: parseFloor(f.name) ?? f.name, image: await savePixels(part, id, 95), width: part.w, height: part.h, source: undefined,
          plain: cur.plain ? await savePixels(cut(cur.plain), newId()) : undefined, making: DETAILS, batch: undefined, createdAt: Date.now() + floors.length - order,
          sheet: { id: sheet, order, spots: f.spots.map((p) => ({ x: (p.x - f.a.x) / scale, y: (p.y - f.a.y) / scale })) },
        });
        first ||= id;
      }
      onReplaced(first);
      removeMap(map.id);
    });
  };

  // Coming back to a cleaned map, its present state is shown; a photo of a plan that fills the frame can be cleaned straight away by a tap.
  useEffect(() => { if (map.making && map.making < CLEAN) updateMap(map.id, (m) => ({ ...m, making: CLEAN })); }, [map.id, map.making]);

  const guard = (go: () => void) => () => (measured(map) ? confirm('Do the clean-up again?', 'Pins, paths and placement belong to the picture as it is now, so they will be cleared. Name and folder stay.', 'Do it again', go) : go());
  const view = work ? { uri: work.uri, width: work.clean.w, height: work.clean.h } : { uri: imageUri(map), width: map.width, height: map.height };

  if (job === 'floors') return <FloorsScreen {...view} suggest={work?.parts.parts.map((p) => p.box)} onCancel={() => setJob(null)} onDone={saveFloors} />;
  if (job) {
    const src = untouched && map.source ? map.source : map;
    return (
      <PrepareScreen key={job} job={job} lens={untouched ? map.source?.lens : undefined} uri={fileUri(src.image)} width={src.width} height={src.height}
        onCancel={() => setJob(null)} onDone={(p) => { setJob(null); take(p); }} />
    );
  }

  const kept = work?.parts.parts.filter((p) => p.keep).length ?? 0, left = (work?.parts.parts.length ?? 0) - kept;
  return (
    <View style={s.screen}>
      <StepBar step={CLEAN} reached={reached(map)} onStep={onStep} onExit={onExit} title={map.name} />
      <View style={{ flex: 1 }}>
        <MapCanvas key={view.uri} {...view}
          onTap={(p) => { if (!work) return; const i = partAt(work.parts, p.x, p.y); if (i >= 0) setWork({ ...work, parts: { ...work.parts, parts: work.parts.parts.map((q, k) => (k === i ? { ...q, keep: !q.keep } : q)) } }); }}>
          {(k) => work ? (
            <G>
              {work.parts.parts.map((p, i) => (p.keep ? null : (
                <Rect key={i} x={p.box.x0} y={p.box.y0} width={p.box.x1 - p.box.x0} height={p.box.y1 - p.box.y0} fill="#fff" fillOpacity={0.78} stroke={colors.mute} strokeWidth={1.5 * k} strokeDasharray={`${6 * k} ${5 * k}`} />
              )))}
              {work.parts.parts.map((p, i) => (p.keep && indoor ? (
                <Rect key={i} x={p.box.x0} y={p.box.y0} width={p.box.x1 - p.box.x0} height={p.box.y1 - p.box.y0} fill="none" stroke={colors.accent} strokeWidth={2 * k} />
              ) : null))}
            </G>
          ) : null}
        </MapCanvas>
        {busy && <View style={s.busy}><ActivityIndicator color="#fff" /><Text style={s.busyText}>{busy}</Text></View>}
      </View>

      <View style={[s.panel, { paddingBottom: insets.bottom + 12 }]}>
        <ScrollView style={{ maxHeight: 330, flexGrow: 0 }} contentContainerStyle={{ gap: 8 }}>
          {trouble ? (
            <>
              <Text style={s.title}>That did not work</Text>
              <Text style={s.hint}>{trouble.why}</Text>
              <View style={s.row}>
                <Button label="Try again" kind="primary" style={s.half} onPress={trouble.again} />
                <Button label="Use it as it is" style={s.half} onPress={() => { setTrouble(null); onNext(); }} />
              </View>
            </>
          ) : work ? (
            <>
              <Text style={s.title}>{!left ? 'Clean, on white' : indoor ? `Kept: ${kept} part${kept === 1 ? '' : 's'}. Left out: ${left}` : `Clean, on white. Left out: ${left} part${left === 1 ? '' : 's'}`}</Text>
              <Text style={s.hint}>{work.parts.parts.length > 1 ? 'Dashed parts will be plain white. Tap any part to keep it or leave it out.' : 'Reflections taken out, paper made white.'}</Text>
              <Button label="Use this" kind="primary" disabled={!!busy || !kept} onPress={accept} />
              <View style={s.row}>
                <Button label="Discard" style={s.half} disabled={!!busy} onPress={() => setWork(null)} />
                {indoor
                  ? <Button label="Several floors here" style={s.half} disabled={!!busy} onPress={() => setJob('floors')} />
                  : <Button label="Crop by hand" style={s.half} disabled={!!busy} onPress={() => setJob('crop')} />}
              </View>
            </>
          ) : (
            <>
              <Text style={s.title}>{untouched ? 'Was it taken at an angle?' : 'This is the picture now'}</Text>
              <Text style={s.hint}>
                {untouched
                  ? 'Straighten it first if so. Either way, reflections are then taken out and everything around the plan turns white.'
                  : 'Go on, or do any part of the clean-up again.'}
              </Text>
              {!untouched && <Button label="Continue" kind="primary" disabled={!!busy} onPress={onNext} />}
              <Button label={untouched ? 'Straighten, then clean' : 'Straighten again'} kind={untouched ? 'primary' : 'plain'} disabled={!!busy} onPress={guard(() => setJob('straighten'))} />
              <Button label={untouched ? 'It is straight: clean it' : 'Clean it again'} disabled={!!busy} onPress={guard(() => void clean(map))} />
              {more ? (
                <>
                  <Button label="Add photos from other angles (removes glare)" disabled={!!busy} onPress={guard(() => void addPhotos('angles'))} />
                  <Button label="Add close-ups (more detail)" disabled={!!busy} onPress={guard(() => void addPhotos('closeups'))} />
                  <Button label="Crop by hand" disabled={!!busy} onPress={guard(() => setJob('crop'))} />
                  {indoor && <Button label="Several floors on this sheet" disabled={!!busy} onPress={guard(() => setJob('floors'))} />}
                  {!untouched && map.source && <Button label="Go back to the original photo" disabled={!!busy} onPress={guard(() => { const o = map.source!; take({ image: o.image, width: o.width, height: o.height }, false); })} />}
                  {untouched && <Button label="Use it exactly as it is" disabled={!!busy} onPress={onNext} />}
                  {untouched && !indoor && <Text style={s.hint}>With clearly drawn roads, step 4 can also straighten the sign by itself.</Text>}
                </>
              ) : <Button label="More ways to clean up" disabled={!!busy} onPress={() => setMore(true)} />}
            </>
          )}
        </ScrollView>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  panel: { backgroundColor: colors.card, paddingHorizontal: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.line },
  title: { fontSize: 17, fontWeight: '700', color: colors.ink },
  hint: { fontSize: 14, lineHeight: 19, color: colors.mute, marginTop: 3, marginBottom: 2 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  half: { flexGrow: 1 },
  busy: { position: 'absolute', left: 12, right: 12, top: 12, minHeight: 48, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: 'rgba(31,41,51,0.94)', flexDirection: 'row', gap: 10, alignItems: 'center' },
  busyText: { flex: 1, color: '#fff', fontSize: 14, fontWeight: '600' },
});
