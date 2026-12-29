import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Circle, G, Line } from 'react-native-svg';

import { addCheck, changeCheck, currentName, loadChecks, openChecks, phone, removeChecks, setMe, shareChecks, useChecks } from '../checks';
import type { LocationState } from '../hooks/useLocation';
import { against, bearing, Check, miss, reading, SECONDS, summary, turned } from '../lib/checks';
import type { Fix } from '../lib/filter';
import { compassPoint, haversine } from '../lib/geo';
import { GeoRef, geoToPx, pxToGeo } from '../lib/georef';
import type { MapDoc, Px } from '../lib/types';
import { newId } from '../store';
import { Button, colors, confirm, notify } from '../ui';

const m = (v: number) => `${v < 10 ? v.toFixed(1) : Math.round(v)} m`;
const fail = (e: unknown) => notify('That did not work', String((e as Error)?.message ?? e));
/** Checks of this map, also from a friend's copy of it, by where the map is placed now. */
const mine = (map: MapDoc, ref: GeoRef | null, all: Check[]) => all.filter((c) => c.map === map.id || c.mapName === map.name).map((c) => (c.map === map.id ? against(ref, c) : c));

type Step =
  | { at: 'spot'; px: Px | null }
  | { at: 'hold'; px: Px; left: number }
  | { at: 'result'; id: string; target?: Px | null };

/**
 * Checking a map on the ground: stand on a spot that can be pointed out on the map, tap it, hold still. The blue dot is
 * hidden meanwhile, so that nobody taps where it says they are.
 */
export function useAccuracy(map: MapDoc, georef: GeoRef | null, loc: LocationState) {
  const { all, me } = useChecks();
  const [step, setStep] = useState<Step | null>(null), [list, setList] = useState(false), [nameless, setNameless] = useState(false);
  const fixes = useRef<Fix[]>([]), now = useRef(loc);
  useEffect(() => { now.current = loc; });
  const holding = step?.at === 'hold';
  useEffect(() => { if (holding && loc.raw && fixes.current[fixes.current.length - 1] !== loc.raw) fixes.current.push(loc.raw); }, [loc.raw, holding]);
  useEffect(() => {
    if (step?.at !== 'hold') return;
    const t = setTimeout(() => {
      if (step.left > 1) return setStep({ ...step, left: step.left - 1 });
      const r = georef && reading(fixes.current);
      if (!r) { notify('No GPS came in', 'Wait until the line below shows a GPS accuracy, then measure again.'); return setStep({ at: 'spot', px: step.px }); }
      const c: Check = { id: newId(), at: Date.now(), map: map.id, mapName: map.name, who: me.trim(), phone: phone(), px: step.px, spot: pxToGeo(georef!, step.px), ...r };
      addCheck(c).then(() => setStep({ at: 'result', id: c.id }), (e) => { fail(e); setStep({ at: 'spot', px: step.px }); });
    }, 1000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one tick at a time
  }, [step]);

  const here = mine(map, georef, all), done = step?.at === 'result' ? here.find((c) => c.id === step.id) : undefined;
  const tap = (p: Px) => {
    if (step?.at === 'spot') setStep({ at: 'spot', px: p });
    else if (step?.at === 'result' && step.target !== undefined) setStep({ ...step, target: p });
  };
  function pointing(target: Px) {
    if (!done || !georef) return;
    const to = pxToGeo(georef, target), { heading, headingSource } = now.current;
    if (heading === null || headingSource !== 'compass') return notify('No compass reading', 'Stand still and hold the phone flat, then press it again.');
    if (haversine(done.spot, to) < 15) return notify('Too close', 'Choose something at least 15 m away: close by, a step to the side already turns the direction.');
    changeCheck(done.id, { turn: turned(bearing(done.spot, to), heading) }).then(() => setStep({ at: 'result', id: done.id }), fail);
  }

  const panel = !step ? null : step.at === 'spot' ? (
    <>
      <Text style={s.title}>Check accuracy</Text>
      <Text style={s.hint}>Stand somewhere you can point out exactly, such as a path junction or the corner of a building. Then tap that spot on the map. The blue dot is hidden so that it does not sway you.</Text>
      {nameless && <TextInput style={[s.input, { marginTop: 8 }]} placeholder="Your name, for the results" placeholderTextColor={colors.mute} defaultValue={me} onChangeText={setMe} />}
      <View style={s.row}>
        <Button label={step.px ? `I'm standing there: measure (${SECONDS} s)` : 'Tap your spot on the map'} kind="primary" style={{ flex: 1 }} disabled={!step.px || !loc.coords}
          onPress={() => { fixes.current = []; setStep({ at: 'hold', px: step.px!, left: SECONDS }); }} />
      </View>
      <View style={s.row}>
        <Button label={`Results (${here.length})`} style={{ flex: 1 }} onPress={() => setList(true)} />
        <Button label="Stop checking" style={{ flex: 1 }} onPress={() => setStep(null)} />
      </View>
    </>
  ) : step.at === 'hold' ? (
    <>
      <Text style={s.title}>{`Stand still… ${step.left}`}</Text>
      <Text style={s.hint}>Averaging the GPS on this spot.</Text>
      <View style={s.row}><Button label="Cancel" style={{ flex: 1 }} onPress={() => setStep({ at: 'spot', px: step.px })} /></View>
    </>
  ) : done ? (
    <>
      <Text style={s.title}>{`GPS was ${m(miss(done).off)} off${miss(done).off > 1 ? `, to the ${compassPoint(done.spot, done.gps)}` : ''}`}</Text>
      <Text style={s.hint}>{`${done.said == null ? '' : `The phone itself said ±${m(done.said)}. `}${done.turn == null ? '' : `The compass was ${Math.abs(Math.round(done.turn))}° off${Math.abs(done.turn) < 1 ? '' : done.turn > 0 ? ', clockwise' : ', anticlockwise'}. `}Saved.`}</Text>
      {step.target !== undefined ? (
        <>
          <Text style={s.hint}>Tap something on the map that you can see from here, at least 15 m away. Then point the top of the phone straight at it.</Text>
          <View style={s.row}>
            <Button label="Pointing at it now" kind="primary" style={{ flex: 1 }} disabled={!step.target} onPress={() => pointing(step.target!)} />
            <Button label="Cancel" onPress={() => setStep({ at: 'result', id: done.id })} />
          </View>
        </>
      ) : (
        <>
          <View style={s.row}>
            <Button label="Next spot" kind="primary" style={{ flex: 1 }} onPress={() => setStep({ at: 'spot', px: null })} />
            <Button label="Check the direction" style={{ flex: 1 }} onPress={() => setStep({ at: 'result', id: done.id, target: null })} />
          </View>
          <View style={s.row}>
            <Button label={`Results (${here.length})`} style={{ flex: 1 }} onPress={() => setList(true)} />
            <Button label="Remove"  onPress={() => { removeChecks([done.id]).catch(fail); setStep({ at: 'spot', px: null }); }} />
            <Button label="Done" onPress={() => setStep(null)} />
          </View>
        </>
      )}
    </>
  ) : null;

  const target = step?.at === 'result' ? step.target : null, spot = step && step.at !== 'result' ? step.px : null;
  const overlay = (k: number) => step && georef && (
    <G>
      {here.map((c) => { const a = geoToPx(georef, c.spot), b = geoToPx(georef, c.gps), last = c.id === done?.id; return (
        <G key={c.id} opacity={!done || last ? 1 : 0.45}>
          <Line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={colors.danger} strokeWidth={2.5 * k} />
          <Circle cx={a.x} cy={a.y} r={5.5 * k} fill={colors.ok} stroke="#fff" strokeWidth={2 * k} />
          <Circle cx={b.x} cy={b.y} r={4.5 * k} fill={colors.danger} stroke="#fff" strokeWidth={1.5 * k} />
        </G>
      ); })}
      {done && target && <Line x1={done.px.x} y1={done.px.y} x2={target.x} y2={target.y} stroke={colors.accent} strokeWidth={2 * k} strokeDasharray={`${6 * k} ${5 * k}`} />}
      {(spot || target) && <Circle cx={(spot ?? target)!.x} cy={(spot ?? target)!.y} r={9 * k} fill={colors.ok} fillOpacity={0.3} stroke={colors.ok} strokeWidth={3 * k} />}
    </G>
  );
  return {
    /** Going on: taps belong to it, and the blue dot is hidden. */ on: !!step, tap, panel, overlay,
    start: () => { loadChecks().then(() => setNameless(!currentName().trim()), fail); setStep({ at: 'spot', px: null }); },
    /** Back out one level. False: there was nothing to back out of. */ back: () => { if (list) { setList(false); return true; } if (step) { setStep(null); return true; } return false; },
    results: list ? <Results map={map} checks={here} onClose={() => setList(false)} /> : null,
  };
}

function Results({ map, checks, onClose }: { map: MapDoc; checks: Check[]; onClose: () => void }) {
  const insets = useSafeAreaInsets(), { me } = useChecks(), all = summary(checks);
  const by = new Map<string, Check[]>();
  for (const c of checks) { const k = [c.who || 'No name', c.phone].filter(Boolean).join(' · '); by.set(k, [...(by.get(k) ?? []), c]); }
  const add = () => openChecks().then((n) => { if (n !== null) notify('Done', n ? `${n} check${n === 1 ? '' : 's'} added. Those of this map are shown here.` : 'Those checks are already here.'); }, fail);
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.bg, paddingTop: insets.top + 8 }]}>
      <Text style={s.head}>{`Accuracy: ${map.name}`}</Text>
      <ScrollView contentContainerStyle={{ padding: 14, gap: 12 }} keyboardShouldPersistTaps="handled">
        {all ? (
          <View style={s.card}>
            <Text style={s.big}>{`Usually ${m(all.usual)} off`}</Text>
            <Text style={s.line}>{`${all.n} check${all.n === 1 ? '' : 's'}. Nine in ten were within ${m(all.most)}.`}</Text>
            {all.shift && <Text style={s.line}>{`Nearly all are off the same way, about ${m(all.shift.m)} to the ${compassPoint(all.shift.from, all.shift.to)}. That points to the map's placement rather than to GPS; without it, ${m(all.scatter)} would be left.`}</Text>}
            {!all.shift && all.n >= 5 && <Text style={s.line}>They are off in different directions, which points to GPS rather than to where the map is placed.</Text>}
            {all.n < 5 && <Text style={s.line}>With five or more spots, this also tells the map&apos;s own error from that of GPS.</Text>}
            {all.honest !== null && <Text style={s.line}>{`${Math.round(all.honest * 100)}% lay within what the phone itself claimed (about 68% would be normal).`}</Text>}
            {all.turn !== null && <Text style={s.line}>{`Direction: usually ${Math.round(all.turn)}° off, from ${all.turns} check${all.turns === 1 ? '' : 's'}.`}</Text>}
          </View>
        ) : <Text style={s.line}>No checks of this map yet.</Text>}
        {by.size > 1 && [...by].map(([k, v]) => { const q = summary(v)!; return <Text key={k} style={s.line}>{`${k}: usually ${m(q.usual)} off, ${q.n} check${q.n === 1 ? '' : 's'}`}</Text>; })}
        <TextInput style={s.input} placeholder="Your name, for the results" placeholderTextColor={colors.mute} defaultValue={me} onChangeText={setMe} />
        <Button label="Send these results" kind="primary" disabled={!checks.length} onPress={() => { shareChecks(checks, map.name).catch(fail); }} />
        <Button label="Add results from someone else" onPress={add} />
        <Text style={s.hint}>The file opens in any spreadsheet. It holds each spot, the time, the name and the kind of phone.</Text>
        {[...checks].reverse().map((c) => (
          <View key={c.id} style={s.item}>
            <Text style={[s.line, { flex: 1 }]}>{`${m(miss(c).off)} ${miss(c).off > 1 ? compassPoint(c.spot, c.gps) : ''}${c.said == null ? '' : `, said ±${m(c.said)}`}${c.turn == null ? '' : `, compass ${Math.round(c.turn)}°`}\n${[c.who, c.phone, new Date(c.at).toLocaleString()].filter(Boolean).join(' · ')}`}</Text>
            <Button label="Remove" onPress={() => confirm('Remove this check?', 'It cannot be brought back.', 'Remove', () => { removeChecks([c.id]).catch(fail); })} />
          </View>
        ))}
      </ScrollView>
      <View style={{ paddingHorizontal: 14, paddingTop: 10, paddingBottom: insets.bottom + 12 }}><Button label="Back to the map" onPress={onClose} /></View>
    </View>
  );
}

const s = StyleSheet.create({
  head: { fontSize: 18, fontWeight: '700', color: colors.ink, paddingHorizontal: 14, paddingBottom: 4 },
  title: { fontSize: 16, fontWeight: '700', color: colors.ink, marginBottom: 4 },
  hint: { fontSize: 13, lineHeight: 18, color: colors.mute },
  row: { flexDirection: 'row', gap: 8, marginTop: 8 },
  card: { backgroundColor: colors.card, borderRadius: 12, borderWidth: 1, borderColor: colors.line, padding: 14, gap: 6 },
  big: { fontSize: 22, fontWeight: '700', color: colors.ink },
  line: { fontSize: 14, lineHeight: 20, color: colors.ink },
  item: { flexDirection: 'row', gap: 8, alignItems: 'center', borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 8 },
  input: { minHeight: 44, borderWidth: 1, borderColor: colors.line, borderRadius: 10, paddingHorizontal: 12, fontSize: 15, color: colors.ink, backgroundColor: colors.card },
});
