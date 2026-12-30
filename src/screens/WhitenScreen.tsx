import React, { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { G, Line, Rect, Text as SvgText } from 'react-native-svg';

import { addPhotos } from '../addPhotos';
import { MapCanvas } from '../components/MapCanvas';
import { lastTimings } from '../engine';
import { breathe } from '../imageio';
import { applyH, invertH } from '../lib/homography';
import { markLegend, partAt, Role } from '../lib/plan';
import type { MapDoc, Px } from '../lib/types';
import { reached, StepBar, WHITEN } from '../steps';
import { imageUri, updateMap } from '../store';
import { Button, colors, confirm } from '../ui';
import { draw, look, measured, setParts, useJob } from '../work';

const NAMES: Partial<Record<string, string>> = { straighten: 'straightening', look: 'cleaning', preview: 'its finish', draw: 'final picture', sort: 'matching photos', join: 'combining' };
const NEXT: Record<Role, Role> = { map: 'legend', legend: 'out', out: 'map' };

/**
 * Step 4: the clean print. It was begun when the photo had been straightened, so it is often done by the time the map is
 * placed. The finished picture is shown at its full sharpness; what the app took for the legend can be put right here.
 */
export function WhitenScreen({ map, onStep, onNext, onExit }: { map: MapDoc; onStep: (n: number) => void; onNext: () => void; onExit: () => void }) {
  const insets = useSafeAreaInsets();
  const indoor = map.kind === 'floorplan', job = useJob(map.id), l = job?.look;
  const [busy, setBusy] = useState<string | null>(null);
  const [trouble, setTrouble] = useState<string | null>(null);
  /** Showing the whole board with its parts, to sort them. */
  const [sorting, setSorting] = useState(false);
  const [mark, setMark] = useState<{ corner?: Px } | null>(null); // boxing the legend by hand

  const due = !!map.due, failed = trouble ?? (job?.phase === 'failed' ? job.error ?? 'Something went wrong.' : null);
  /** Cleans the photo again with other settings. Its shape stays, so the placement does too. */
  const again = (change: Partial<MapDoc>) => { updateMap(map.id, (m) => ({ ...m, ...change, due: true })); setSorting(false); look(map.id, true, true); };
  async function more(from: 'camera' | 'library') {
    setTrouble(null); setBusy('Opening…');
    await breathe();
    try {
      const r = await addPhotos(map, from, setBusy);
      if (r) { updateMap(map.id, (m) => ({ ...m, ...r })); look(map.id); onStep(2); }
    } catch (e) { setTrouble(String((e as Error)?.message ?? e)); } finally { setBusy(null); }
  }
  const guard = (go: () => void) => () => (measured(map) ? confirm('Add photos now?', 'The board is straightened afresh with them, so pins, paths and placement will be cleared.', 'Add them', go) : go());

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

  const parts = l?.parts.parts ?? [], has = (r: Role) => parts.some((p) => p.role === r);
  const view = sorting && l && job?.straight ? { uri: job.clean ?? job.uri!, width: l.w, height: l.h2 } : !due ? { uri: imageUri(map), width: map.width, height: map.height } : job?.clean && l ? { uri: job.clean, width: l.w, height: l.h2 } : { uri: imageUri(map), width: map.width, height: map.height };
  const note = busy ?? (due && !failed && !sorting ? (job?.phase === 'drawing' ? `Drawing it at full sharpness… ${Math.round(job.share * 100)}%` : 'Whitening the paper…') : sorting && job?.painting ? 'Finishing the look…' : null);

  const hidden = !!l && !map.matte && l.shine > 0.06, box = l?.parts.parts[0]?.box, back = l && invertH(l.h);
  // How many of the photo's pixels the map is wide, or high.
  const px = box && back ? Math.max(...[[box.x0, box.y0, box.x1, box.y0], [box.x0, box.y0, box.x0, box.y1]].map(([a, b, c, d]) => { const p = applyH(back, { x: a, y: b }), q = applyH(back, { x: c, y: d }); return Math.hypot(p.x - q.x, p.y - q.y); })) : 0;
  const spent = lastTimings().filter((t) => NAMES[t.op]).slice(-4), n = (v: number) => Math.round(v).toLocaleString('en');
  const morePhotos = (
    <View style={s.row}>
      <Button label="Take another photo" style={s.half} disabled={!!busy} onPress={guard(() => void more('camera'))} />
      <Button label="Add photos" style={s.half} disabled={!!busy} onPress={guard(() => void more('library'))} />
    </View>
  );

  return (
    <View style={s.screen}>
      <StepBar step={WHITEN} reached={reached(map)} onStep={onStep} onExit={onExit} title={map.name} />
      <View style={{ flex: 1 }}>
        <MapCanvas key={`${view.width}x${view.height}`} {...view} onTap={sorting ? tap : undefined}>
          {(k) => l && sorting ? (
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
          ) : sorting ? (
            <>
              <Text style={s.title}>What belongs to the map?</Text>
              <Text style={s.hint}>Tap a part to change what it is. Green is the legend: it is shown under the map, not on it. Dashed parts are left out.</Text>
              <Button label="Draw it like this" kind="primary" disabled={!has('map')} onPress={() => { setSorting(false); draw(map.id); }} />
              <View style={s.row}>
                <Button label="Mark the legend myself" style={s.half} onPress={() => setMark({})} />
                <Button label="Cancel" style={s.half} onPress={() => setSorting(false)} />
              </View>
            </>
          ) : failed ? (
            <>
              <Text style={s.title}>That did not work</Text>
              <Text style={s.hint}>{failed}</Text>
              <Button label="Try again" kind="primary" onPress={() => { setTrouble(null); if (job?.phase === 'failed') draw(map.id); }} />
            </>
          ) : (
            <>
              <Text style={s.title}>{due ? 'Almost there' : 'Whitened'}</Text>
              <Text style={s.hint}>{due ? 'The paper turns white and the print is drawn at the photo’s full sharpness. This goes on by itself.' : `${n(map.width)} × ${n(map.height)} pixels${map.legend ? '. The legend is kept apart, and shown under the map' : ''}.`}</Text>
              {hidden && (
                <View style={s.tip}>
                  <Text style={s.tipText}>{`A reflection covers about ${Math.round(l!.shine * 100)}% of the board. If print is missing there, add a photo from one step to the side.`}</Text>
                  {morePhotos}
                </View>
              )}
              {!hidden && px > 0 && px < 1600 && <Text style={[s.hint, { color: colors.warn }]}>The map is small in this photo. If names are hard to read, add close-ups in step 2.</Text>}
              <Button label="Continue" kind="primary" disabled={due} onPress={onNext} />
              {l && <Button label="Legend and other parts" disabled={!!busy} onPress={() => setSorting(true)} />}
              {!!map.source && (
                <View style={s.switch}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.switchText}>Background is matte</Text>
                    <Text style={s.small}>Skips the search for reflections and glare.</Text>
                  </View>
                  <Switch accessibilityLabel="Background is matte" value={!!map.matte} disabled={!!busy} onValueChange={(v) => again({ matte: v || undefined })} />
                </View>
              )}
              {!indoor && (job?.printed || map.asPhoto) && (
                <View style={s.switch}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.switchText}>NParks’ printed colours</Text>
                    <Text style={s.small}>Recognised on this sign. Off keeps the photo’s colours.</Text>
                  </View>
                  <Switch accessibilityLabel="NParks’ printed colours" value={!map.asPhoto} disabled={!!busy} onValueChange={(v) => again({ asPhoto: v ? undefined : true })} />
                </View>
              )}
              {!due && spent.length > 0 && <Text style={s.small}>{`Work so far: ${spent.map((t) => `${NAMES[t.op]} ${(t.ms / 1000).toFixed(1)} s`).join(', ')}. ${spent.every((t) => t.fast) ? 'Done in the phone’s browser engine.' : 'Done in the app’s own, slower engine, on up to 12.5 million pixels.'}`}</Text>}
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
