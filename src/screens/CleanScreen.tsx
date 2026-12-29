import React, { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { G, Line, Rect, Text as SvgText } from 'react-native-svg';

import { MapCanvas } from '../components/MapCanvas';
import { breathe, photoReader, savePixels, savePng } from '../imageio';
import { mergeAngles } from '../lib/clean';
import { applyH, crop, invertH } from '../lib/homography';
import { parseFloor } from '../lib/library';
import { fingerprint, register, stitch, trusted } from '../lib/match';
import { legendPieces, markLegend, partAt, Role, stackLegend } from '../lib/plan';
import { encodePng } from '../lib/png';
import { drawSheet, inBlack } from '../lib/prepare';
import type { Raster } from '../lib/raster';
import type { MapDoc, Px } from '../lib/types';
import { getPictures } from '../pick';
import { CLEAN, DETAILS, reached, StepBar } from '../steps';
import { addMap, fileUri, imageUri, newId, removeMap, updateMap } from '../store';
import { Button, colors, confirm, notify } from '../ui';
import { draw, forget, fresh, look, photoOf, readerOf, setFull, setParts, useJob } from '../work';
import { CornersScreen } from './CornersScreen';
import { Floor, FloorsScreen } from './FloorsScreen';

const measured = (m: MapDoc) => m.controlPoints.length + m.nodes.length > 0 || !!m.roads || !!m.outline;
const NEXT: Record<Role, Role> = { map: 'legend', legend: 'out', out: 'map' };

/**
 * Step 2: from photo to clean print. It starts by itself, and everything that can be decided without asking is: the photo is
 * straightened, reflections and shade go, the paper turns white, the legend is set apart. What came of it is shown,
 * a tap puts a part right, and "Use this" goes on at once while the final picture is drawn behind.
 */
export function CleanScreen({ map, ahead, onStep, onNext, onExit, onReplaced }: {
  map: MapDoc;
  /** The next picture of the same batch, to be looked at in advance. */ ahead?: string;
  onStep: (n: number) => void; onNext: () => void; onExit: () => void;
  /** One picture became several maps, starting with this one. */ onReplaced: (firstId: string) => void;
}) {
  const insets = useSafeAreaInsets();
  const indoor = map.kind === 'floorplan', job = useJob(map.id), l = job?.look;
  const [open, setOpen] = useState<'corners' | 'floors' | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [mark, setMark] = useState<{ corner?: Px } | null>(null); // boxing the legend by hand
  const made = !!map.plain && !map.due; // cleaned before, in an earlier visit

  // Starts by itself on a photo nobody has looked at yet; the next one in line follows.
  useEffect(() => {
    if (map.making && map.making < CLEAN) updateMap(map.id, (m) => ({ ...m, making: CLEAN }));
    if (!job && !made) look(map.id);
    if (ahead) look(ahead, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on opening
  }, []);

  async function attempt(what: string, run: () => Promise<void>) {
    setTrouble(null); setBusy(what);
    await breathe();
    try { await run(); } catch (e) { setTrouble(String((e as Error)?.message ?? e)); } finally { setBusy(null); }
  }
  const again = (change: Partial<MapDoc>) => { updateMap(map.id, (m) => ({ ...m, ...change })); setMark(null); look(map.id); };

  /** More photos of the same board: other angles against reflections, or close-ups to join on. As many as wanted at once. */
  async function addPhotos(mode: 'angles' | 'closeups') {
    const shots = await getPictures('library', true).catch((e) => (notify('Could not open that picture', String(e)), []));
    if (!shots.length) return;
    void attempt(`Combining ${shots.length + 1} photos…`, async () => {
      const all = (w: number, h: number) => ({ x0: 0, y0: 0, x1: w, y1: h }), SIZE = 2.6e6, p = photoOf(map);
      // Close-ups are joined to the straightened board: joined to the slanted photo, the result could no longer be straightened.
      const base: Raster = mode === 'closeups' && l ? l.plain : (await readerOf(map)(all(p.width, p.height), SIZE)).raster, print = mode === 'angles' ? fingerprint(base) : undefined;
      let out = base, used = 0;
      const angles = [];
      for (const [i, b] of shots.entries()) {
        setBusy(`Matching photo ${i + 1} of ${shots.length}…`);
        await breathe();
        const { raster } = await photoReader(b.uri, b.width, b.height)(all(b.width, b.height), SIZE), reg = register(mode === 'angles' ? base : out, raster, print);
        if (!trusted(reg)) continue;
        used++;
        if (mode === 'angles') angles.push({ raster, reg }); else out = stitch(out, raster, reg, 3200);
      }
      if (!used) throw new Error(mode === 'angles' ? 'None of those photos could be matched to this one. They need to show the same map.' : 'None of those could be matched. Each needs to overlap the map by about a third.');
      if (angles.length) { setBusy(`Combining ${angles.length + 1} photos…`); await breathe(); out = mergeAngles(base, angles); }
      if (used < shots.length) notify('Some were left out', `${used} of ${shots.length} photos could be matched and were used.`);
      again({ base: { image: await savePixels(out, newId(), 95), width: out.w, height: out.h, ...(mode === 'closeups' ? { flat: true } : {}) }, ...(mode === 'closeups' ? { corners: undefined } : {}) });
    });
  }

  /** Cuts the sheet into one map per floor, tied together by the marks made on each. All keep the sheet's own scale. */
  const saveFloors = (floors: Floor[]) => {
    setOpen(null);
    if (!l) return;
    void attempt('Drawing the floors…', async () => {
      const { clean, g } = await drawSheet(readerOf(map), l, breathe), sheet = newId(), key = stackLegend(legendPieces(l.parts, g).map((p) => ({ r: crop(clean, p.x, p.y, p.x + p.w, p.y + p.h), rows: p.rows })));
      const legend = key ? { image: await savePng(encodePng(key), newId()), width: key.w, height: key.h } : undefined;
      let first = '';
      for (const [order, f] of floors.entries()) {
        const id = newId(), part = crop(clean, f.a.x * g, f.a.y * g, f.b.x * g, f.b.y * g), done = map.full ? { png: encodePng(part), w: part.w, h: part.h, s: 1 } : await inBlack(part, breathe), k = g * done.s;
        addMap({
          ...fresh(map), id, name: f.name, floor: parseFloor(f.name) ?? f.name, image: await savePng(done.png, id), width: done.w, height: done.h, source: undefined, base: undefined, corners: undefined, due: undefined, legend,
          plain: await savePixels(crop(l.plain, f.a.x, f.a.y, f.b.x, f.b.y), newId()), making: DETAILS, batch: undefined, createdAt: Date.now() + floors.length - order,
          sheet: { id: sheet, order, spots: f.spots.map((p) => ({ x: (p.x - f.a.x) * k, y: (p.y - f.a.y) * k })) },
        });
        first ||= id;
        await breathe();
      }
      forget(map.id);
      onReplaced(first);
      removeMap(map.id);
    });
  };

  const guard = (go: () => void) => () => (measured(map) ? confirm('Do the clean-up again?', 'Pins, paths and placement belong to the picture as it is now, so they will be cleared. Name and folder stay.', 'Do it again', go) : go());
  const photo = photoOf(map), view = l && job?.uri ? { uri: job.uri, width: l.clean.w, height: l.clean.h } : made ? { uri: imageUri(map), width: map.width, height: map.height } : { uri: fileUri(photo.image), width: photo.width, height: photo.height };

  if (open === 'floors' && l && job?.uri) return <FloorsScreen {...view} suggest={l.parts.parts.filter((p) => p.role !== 'legend').map((p) => p.box)} onCancel={() => setOpen(null)} onDone={saveFloors} />;
  if (open === 'corners') {
    // The handles start where the board was thought to be.
    const back = l && l.how !== 'unsure' && invertH(l.h), start = map.corners ?? (back && l ? { quad: [[0, 0], [l.clean.w, 0], [l.clean.w, l.clean.h], [0, l.clean.h]].map(([x, y]) => applyH(back, { x, y })) } : undefined);
    return (
      <CornersScreen lens={map.source?.lens} start={start} uri={fileUri(photo.image)} width={photo.width} height={photo.height} onCancel={() => setOpen(null)}
        onDone={(corners, lens) => { setOpen(null); again({ corners, ...(lens && map.source ? { source: { ...map.source, lens } } : {}) }); }} />
    );
  }

  function tap(p: Px) {
    if (!l) return;
    if (mark) {
      if (!mark.corner) return setMark({ corner: p });
      const c = mark.corner, b = { x0: Math.min(c.x, p.x), y0: Math.min(c.y, p.y), x1: Math.max(c.x, p.x), y1: Math.max(c.y, p.y) };
      setMark(null);
      if (b.x1 - b.x0 > 8 && b.y1 - b.y0 > 8) setParts(map.id, markLegend(l.parts, b));
      return;
    }
    const i = partAt(l.parts, p.x, p.y);
    if (i >= 0) setParts(map.id, { ...l.parts, parts: l.parts.parts.map((q, k) => (k === i ? { ...q, role: NEXT[q.role] } : q)) });
  }

  const parts = l?.parts.parts ?? [], has = (r: Role) => parts.some((p) => p.role === r), size = (b: { x0: number; y0: number; x1: number; y1: number }) => (b.x1 - b.x0) * (b.y1 - b.y0);
  const second = indoor && parts.length > 0 && parts.slice(1).some((p) => p.role === 'out' && size(p.box) > 0.15 * size(parts[0].box) && p.box.x1 - p.box.x0 > 0.5 * (parts[0].box.x1 - parts[0].box.x0) && p.box.y0 > 0.02 * l!.clean.h && p.box.y1 < 0.98 * l!.clean.h);
  const working = busy ?? (job?.phase === 'looking' ? 'Straightening and cleaning…' : null), note = working ?? (job?.painting && job.phase === 'ready' ? 'Drawing the walls…' : null), failed = trouble ?? (job?.phase === 'failed' ? job.error ?? 'Something went wrong.' : null);
  const how = !l ? '' : { hand: 'Straightened by your corners.', lines: `Straightened by itself (it was ${Math.max(1, Math.round(l.tilt))}° off).`, flat: 'It was straight already.', unsure: indoor ? 'Could not tell if it was taken at an angle. If it looks slanted, place the corners.' : 'Winding roads give nothing to straighten by, so show where the corners of the sign are. Taken square-on? Then just use it.' }[l.how];
  const byHand = !indoor && l?.how === 'unsure'; // most signs in a park

  const extras = (
    <>
      {indoor && (
        <View style={s.switch}>
          <View style={{ flex: 1 }}>
            <Text style={s.switchText}>Walls and lettering only</Text>
            <Text style={s.small}>In pure black on white. Stairs, symbols and routes go.</Text>
          </View>
          <Switch accessibilityLabel="Walls and lettering only" value={!map.full} disabled={!!busy || !l} onValueChange={(v) => setFull(map.id, !v)} />
        </View>
      )}
      <View style={s.switch}>
        <View style={{ flex: 1 }}>
          <Text style={s.switchText}>Background is matte</Text>
          <Text style={s.small}>Skips the search for reflections and glare.</Text>
        </View>
        <Switch accessibilityLabel="Background is matte" value={!!map.matte} disabled={!!busy} onValueChange={(v) => again({ matte: v || undefined })} />
      </View>
      {more ? (
        <>
          {l && <Button label="Mark the legend myself" disabled={!!working} onPress={() => setMark({})} />}
          <Button label="Add photos from other angles" disabled={!!working} onPress={guard(() => void addPhotos('angles'))} />
          <Button label="Add close-ups" disabled={!!working || !l} onPress={guard(() => void addPhotos('closeups'))} />
          {(map.corners || map.base) && <Button label="Start again from the original photo" disabled={!!working} onPress={guard(() => again({ corners: undefined, base: undefined, matte: undefined }))} />}
          <Button label="Use the photo exactly as it is" disabled={!!busy} onPress={guard(() => { const o = map.source; forget(map.id); if (o) updateMap(map.id, (m) => ({ ...fresh(m), image: o.image, width: o.width, height: o.height, plain: undefined, legend: undefined })); onNext(); })} />
        </>
      ) : <Button label="More" onPress={() => setMore(true)} />}
    </>
  );

  return (
    <View style={s.screen}>
      <StepBar step={CLEAN} reached={reached(map)} onStep={onStep} onExit={onExit} title={map.name} />
      <View style={{ flex: 1 }}>
        <MapCanvas key={l ? `${l.clean.w}x${l.clean.h}` : view.uri} {...view} onTap={tap}>
          {(k) => l ? (
            <G>
              {parts.map((p, i) => (p.role === 'map' ? null : (
                <G key={i}>
                  <Rect x={p.box.x0} y={p.box.y0} width={p.box.x1 - p.box.x0} height={p.box.y1 - p.box.y0} fill={p.role === 'out' ? '#fff' : colors.ok} fillOpacity={p.role === 'out' ? 0.82 : 0.08}
                    stroke={p.role === 'out' ? colors.mute : colors.ok} strokeWidth={(p.role === 'out' ? 1.2 : 2) * k} strokeDasharray={p.role === 'out' ? `${6 * k} ${5 * k}` : undefined} />
                  {p.role === 'legend' && <SvgText x={p.box.x0 + 5 * k} y={p.box.y0 - 5 * k > 12 * k ? p.box.y0 - 5 * k : p.box.y0 + 15 * k} fontSize={12 * k} fontWeight="700" fill={colors.ok} stroke="#fff" strokeWidth={0.3 * k}>Legend</SvgText>}
                </G>
              )))}
              {mark?.corner && [[1, 0], [0, 1]].map(([x, y]) => (
                <Line key={x} x1={mark.corner!.x - 14 * k * x} y1={mark.corner!.y - 14 * k * y} x2={mark.corner!.x + 14 * k * x} y2={mark.corner!.y + 14 * k * y} stroke={colors.danger} strokeWidth={2.5 * k} />
              ))}
            </G>
          ) : null}
        </MapCanvas>
        {note && <View style={s.busy}><ActivityIndicator color="#fff" /><Text style={s.busyText}>{note}</Text></View>}
      </View>

      <View style={[s.panel, { paddingBottom: insets.bottom + 12 }]}>
        <ScrollView style={{ maxHeight: 340, flexGrow: 0 }} contentContainerStyle={{ gap: 8 }}>
          {mark ? (
            <>
              <Text style={s.title}>Mark the legend</Text>
              <Text style={s.hint}>{mark.corner ? 'Now tap its opposite corner.' : 'Tap one corner of the legend.'}</Text>
              <Button label="Cancel" onPress={() => setMark(null)} />
            </>
          ) : failed ? (
            <>
              <Text style={s.title}>That did not work</Text>
              <Text style={s.hint}>{failed}</Text>
              <View style={s.row}>
                <Button label="Try again" kind="primary" style={s.half} onPress={() => { setTrouble(null); if (job?.phase === 'failed') { if (job.at === 'draw') draw(map.id); else look(map.id); } }} />
                <Button label="Place the corners" style={s.half} onPress={() => { setTrouble(null); setOpen('corners'); }} />
              </View>
              {extras}
            </>
          ) : l ? (
            <>
              <Text style={s.title}>Does this look right?</Text>
              <Text style={s.hint}>{`${how} ${has('legend') ? 'Green is the legend: it is shown under the map, not on it. ' : ''}${has('out') ? 'Dashed parts are left out. ' : ''}Tap a part to change what it is.`}</Text>
              {second && <Text style={[s.hint, { color: colors.warn }]}>There seems to be another floor on this sheet.</Text>}
              {byHand && <Button label="Place the corners" kind="primary" disabled={!!working} onPress={guard(() => setOpen('corners'))} />}
              <Button label={byHand ? 'Use this as it is' : 'Use this'} kind={byHand ? undefined : 'primary'} disabled={!!working || !has('map')} onPress={guard(() => { draw(map.id); onNext(); })} />
              <View style={s.row}>
                {!byHand && <Button label={l.how === 'hand' ? 'Move the corners' : 'Place the corners'} style={s.half} disabled={!!working} onPress={guard(() => setOpen('corners'))} />}
                {indoor && <Button label="Several floors here" style={s.half} disabled={!!working} onPress={guard(() => setOpen('floors'))} />}
              </View>
              {extras}
            </>
          ) : made ? (
            <>
              <Text style={s.title}>This is the picture now</Text>
              <Text style={s.hint}>Go on, or clean the photo again from the start.</Text>
              <Button label="Continue" kind="primary" disabled={!!busy} onPress={onNext} />
              {map.source && <Button label="Clean it again" disabled={!!busy} onPress={guard(() => look(map.id))} />}
            </>
          ) : (
            <>
              <Text style={s.title}>Working on it</Text>
              <Text style={s.hint}>This goes on by itself. You can fill in the name meanwhile, and come back to check.</Text>
              <Button label="Continue meanwhile" onPress={() => { draw(map.id); onNext(); }} />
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
  hint: { fontSize: 14, lineHeight: 19, color: colors.mute, marginTop: 1, marginBottom: 2 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  half: { flexGrow: 1 },
  switch: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingHorizontal: 4 },
  switchText: { fontSize: 15, fontWeight: '600', color: colors.ink },
  small: { fontSize: 13, color: colors.mute, marginTop: 1 },
  busy: { position: 'absolute', left: 12, right: 68, top: 12, minHeight: 48, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: 'rgba(31,41,51,0.94)', flexDirection: 'row', gap: 10, alignItems: 'center' },
  busyText: { flex: 1, color: '#fff', fontSize: 14, fontWeight: '600' },
});
