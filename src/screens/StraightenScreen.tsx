import React, { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { addPhotos } from '../addPhotos';
import { MapCanvas } from '../components/MapCanvas';
import { run } from '../engine';
import { breathe, savePicture } from '../imageio';
import { applyH, invertH } from '../lib/homography';
import { parseFloor } from '../lib/library';
import type { MapDoc } from '../lib/types';
import { PLACE, reached, StepBar, STRAIGHTEN } from '../steps';
import { addMap, fileUri, imageUri, newId, removeMap, updateMap } from '../store';
import { Button, colors, confirm } from '../ui';
import { agree, forget, fresh, look, measured, photoOf, useJob, workOf } from '../work';
import { CornersScreen } from './CornersScreen';
import { Floor, FloorsScreen } from './FloorsScreen';

/**
 * Step 2: the photo made straight, as if taken square-on. It starts by itself and takes a few seconds. Once that is agreed,
 * the map can be placed, while its paper is whitened and the final picture drawn behind.
 */
export function StraightenScreen({ map, ahead, onStep, onNext, onExit, onReplaced }: {
  map: MapDoc;
  /** The next picture of the same batch, to be looked at in advance. */ ahead?: string;
  onStep: (n: number) => void; onNext: () => void; onExit: () => void;
  /** One picture became several maps, starting with this one. */ onReplaced: (firstId: string) => void;
}) {
  const insets = useSafeAreaInsets();
  const indoor = map.kind === 'floorplan', job = useJob(map.id), l = job?.straight;
  const [open, setOpen] = useState<'corners' | 'floors' | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const agreed = !!map.from || (!!map.plain && !map.due); // in an earlier visit

  // Starts by itself on a photo nobody has looked at yet; the next one in line follows.
  useEffect(() => {
    if (!job && !agreed) look(map.id);
    if (ahead) look(ahead, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on opening
  }, []);

  async function attempt(what: string, go: () => Promise<void>) {
    setTrouble(null); setBusy(what);
    await breathe();
    try { await go(); } catch (e) { setTrouble(String((e as Error)?.message ?? e)); } finally { setBusy(null); }
  }
  const again = (change: Partial<MapDoc>) => { updateMap(map.id, (m) => ({ ...m, ...change })); look(map.id); };
  const more_ = (from: 'camera' | 'library') => attempt('Opening…', async () => { const r = await addPhotos(map, from, setBusy); if (r) again(r); });

  /** Cuts the sheet into one map per floor, tied together by the marks made on each. All keep the sheet's own scale. */
  const saveFloors = (floors: Floor[]) => {
    setOpen(null);
    const l = job?.look;
    if (!l) return;
    void attempt('Drawing the floors…', async () => {
      const r = await run('floors', { ...workOf(map), parts: l.parts, boxes: floors.map(({ a, b }) => ({ a, b })) }), sheet = newId();
      const legend = r.legend ? { image: await savePicture(r.legend.bytes, newId(), 'png'), width: r.legend.w, height: r.legend.h } : undefined;
      let first = '';
      for (const [order, f] of floors.entries()) {
        const id = newId(), { map: made, plain, walls, k } = r.floors[order];
        addMap({
          ...fresh(map), id, name: f.name, floor: parseFloor(f.name) ?? f.name, image: await savePicture(made.bytes, id, 'png'), width: made.w, height: made.h, walls, source: undefined, base: undefined, corners: undefined, due: undefined, legend,
          plain: await savePicture(plain.bytes, newId(), 'jpg'), making: PLACE, batch: undefined, createdAt: Date.now() + floors.length - order,
          sheet: { id: sheet, order, spots: f.spots.map((p) => ({ x: (p.x - f.a.x) * k, y: (p.y - f.a.y) * k })) },
        });
        first ||= id;
      }
      forget(map.id);
      onReplaced(first);
      removeMap(map.id);
    });
  };

  const guard = (go: () => void) => () => (measured(map) ? confirm('Straighten it again?', 'Pins, paths and placement belong to the picture as it is now, so they will be cleared. Name and folder stay.', 'Do it again', go) : go());
  const photo = photoOf(map), old = agreed && !job, view = l && job?.uri ? { uri: job.uri, width: l.w, height: l.h2 } : old ? { uri: imageUri(map), width: map.width, height: map.height } : { uri: fileUri(photo.image), width: photo.width, height: photo.height };

  if (open === 'floors' && job?.look && l) return <FloorsScreen {...view} uri={job.clean ?? view.uri} suggest={job.look.parts.parts.filter((p) => p.role !== 'legend').map((p) => p.box)} onCancel={() => setOpen(null)} onDone={saveFloors} />;
  if (open === 'corners') {
    // The handles start where the board was thought to be.
    const back = l && l.how !== 'unsure' && invertH(l.h), start = map.corners ?? (back && l ? { quad: [[0, 0], [l.w, 0], [l.w, l.h2], [0, l.h2]].map(([x, y]) => applyH(back, { x, y })) } : undefined);
    return (
      <CornersScreen lens={map.source?.lens} start={start} uri={fileUri(photo.image)} width={photo.width} height={photo.height} onCancel={() => setOpen(null)}
        onDone={(corners, lens) => { setOpen(null); again({ corners, ...(lens && map.source ? { source: { ...map.source, lens } } : {}) }); }} />
    );
  }

  // Several drawings of about the same size, one above the other: floors.
  const parts = job?.look?.parts.parts ?? [], size = (b: { x0: number; y0: number; x1: number; y1: number }) => (b.x1 - b.x0) * (b.y1 - b.y0);
  const second = indoor && !!l && parts.slice(1).some((p) => p.role === 'out' && size(p.box) > 0.15 * size(parts[0].box) && p.box.x1 - p.box.x0 > 0.5 * (parts[0].box.x1 - parts[0].box.x0) && p.box.y0 > 0.02 * l.h2 && p.box.y1 < 0.98 * l.h2);
  const working = busy ?? (job?.phase === 'straightening' ? 'Straightening…' : null), failed = trouble ?? (job?.phase === 'failed' ? job.error ?? 'Something went wrong.' : null);
  const how = !l ? '' : l.how === 'known' ? `Recognised as NParks’ map of ${l.known?.name}, and straightened to match it.` : l.how === 'hand' ? 'Straightened by your corners.' : l.how === 'lines' ? `Straightened by itself (it was ${Math.max(1, Math.round(l.tilt))}° off).`
    : l.how === 'flat' ? 'Already straight.' : indoor ? 'It could not tell how the board was held. If it looks slanted, place its corners.'
    : l.cut ? 'The board was cut out of its surroundings. If the photo was taken from well to one side, place its corners.' : 'Not straightened: the app could not tell where the board ends. Placing its corners makes your position more accurate.';
  const unsure = !!l && l.how === 'unsure' && !l.cut && !indoor;
  const next = () => { void attempt('One moment…', async () => { await agree(map.id); onNext(); }); };

  return (
    <View style={s.screen}>
      <StepBar step={STRAIGHTEN} reached={reached(map)} onStep={onStep} onExit={onExit} title={map.name} />
      <View style={{ flex: 1 }}>
        <MapCanvas key={`${view.width}x${view.height}`} {...view} />
        {working && <View style={s.busy}><ActivityIndicator color="#fff" /><Text style={s.busyText}>{working}</Text></View>}
      </View>
      <View style={[s.panel, { paddingBottom: insets.bottom + 12 }]}>
        <ScrollView style={{ maxHeight: 330, flexGrow: 0 }} contentContainerStyle={{ gap: 8 }}>
          {failed ? (
            <>
              <Text style={s.title}>That did not work</Text>
              <Text style={s.hint}>{failed}</Text>
              <View style={s.row}>
                <Button label="Try again" kind="primary" style={s.half} onPress={() => { setTrouble(null); if (job?.phase === 'failed') look(map.id); }} />
                <Button label="Place the corners" style={s.half} onPress={() => { setTrouble(null); setOpen('corners'); }} />
              </View>
            </>
          ) : old ? (
            <>
              <Text style={s.title}>This is the picture now</Text>
              <Text style={s.hint}>Go on, or start again from the photo.</Text>
              <Button label="Continue" kind="primary" onPress={onNext} />
              {map.source && <Button label="Straighten it again" onPress={guard(() => look(map.id))} />}
            </>
          ) : l ? (
            <>
              <Text style={s.title}>Is it straight?</Text>
              <Text style={s.hint}>{`${how} The paper is whitened by itself, while you go on.`}</Text>
              {!map.matte && (job?.look?.shine ?? 0) > 0.06 && (
                <Text style={[s.hint, { color: colors.warn }]}>{`A reflection covers about ${Math.round(job!.look!.shine * 100)}% of the board. If print is missing there, take another photo from a step to the side: under More.`}</Text>
              )}
              {second && <Text style={[s.hint, { color: colors.warn }]}>There seems to be another floor on this sheet.</Text>}
              {unsure && <Button label="Place the corners" kind="primary" disabled={!!busy} onPress={guard(() => setOpen('corners'))} />}
              <Button label={unsure ? 'Use it as it is' : 'Continue'} kind={unsure ? undefined : 'primary'} disabled={!!busy} onPress={guard(next)} />
              {(!unsure || indoor) && (
                <View style={s.row}>
                  {!unsure && <Button label={l.how === 'hand' ? 'Move the corners' : 'Place the corners'} style={s.half} disabled={!!busy} onPress={guard(() => setOpen('corners'))} />}
                  {indoor && <Button label="Several floors here" style={s.half} disabled={!!busy || !job?.look} onPress={guard(() => setOpen('floors'))} />}
                </View>
              )}
              {more ? (
                <>
                  <View style={s.row}>
                    <Button label="Take another photo" style={s.half} disabled={!!busy} onPress={guard(() => void more_('camera'))} />
                    <Button label="Add photos" style={s.half} disabled={!!busy} onPress={guard(() => void more_('library'))} />
                  </View>
                  <Text style={s.small}>From the side against reflections, close up for detail, or of a part that did not fit. The app tells which is which.</Text>
                  {(l.cut || map.whole) && <Button label={map.whole ? 'Cut the board out' : 'Keep what is around the board'} disabled={!!busy} onPress={guard(() => again({ whole: map.whole ? undefined : true }))} />}
                  {(map.corners || map.base) && <Button label="Start again from the original photo" disabled={!!busy} onPress={guard(() => again({ corners: undefined, base: undefined, matte: undefined, whole: undefined }))} />}
                  <Button label="Use the photo exactly as it is" disabled={!!busy} onPress={guard(() => { const o = map.source; forget(map.id); if (o) updateMap(map.id, (m) => ({ ...fresh(m), image: o.image, width: o.width, height: o.height, plain: undefined, legend: undefined })); onNext(); })} />
                </>
              ) : <Button label="More" onPress={() => setMore(true)} />}
            </>
          ) : (
            <>
              <Text style={s.title}>Straightening</Text>
              <Text style={s.hint}>A few seconds. Nothing to do yet.</Text>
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
  tip: { gap: 8, padding: 10, borderRadius: 10, borderWidth: 1, borderColor: colors.warn },
  tipText: { fontSize: 14, lineHeight: 19, color: colors.ink },
  small: { fontSize: 13, color: colors.mute, marginTop: 1 },
  busy: { position: 'absolute', left: 12, right: 68, top: 12, minHeight: 48, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: 'rgba(31,41,51,0.94)', flexDirection: 'row', gap: 10, alignItems: 'center' },
  busyText: { flex: 1, color: '#fff', fontSize: 14, fontWeight: '600' },
});
