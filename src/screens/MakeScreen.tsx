import React, { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import type { MapDoc } from '../lib/types';
import { CLEAN, DETAILS, FINISH, PATHS, PICTURE, PLACE, reached, StepBar } from '../steps';
import { current, fileAway, setPicture, updateMap, useMaps } from '../store';
import { Button, colors } from '../ui';
import { draw, jobOf, useJob } from '../work';
import { AddMapScreen } from './AddMapScreen';
import { CleanScreen } from './CleanScreen';
import { DetailsScreen } from './DetailsScreen';
import { DoneScreen } from './DoneScreen';
import { MapScreen } from './MapScreen';

/**
 * Making a map, apart from using it: one step at a time, each leading to the next, ending in a screen that says it is
 * finished. Leaving halfway keeps the place. A finished map comes back here, at any step, to be changed.
 */
export function MakeScreen(props: { map: MapDoc; step?: number; onMap: (id: string, step?: number) => void; onOpen: (id: string) => void; onAdd: () => void; onHome: () => void }) {
  const { map } = props;
  const { maps } = useMaps();
  const job = useJob(map.id);
  // The app was closed while the final picture was still being drawn: back to where that is done.
  const [step, setStep] = useState(map.due && !jobOf(map.id) ? CLEAN : props.step ?? map.making ?? CLEAN);
  const [along, setAlong] = useState<string[]>([]);

  /** Pictures added together, in order. */
  const line = map.batch ? maps.filter((m) => m.batch === map.batch).sort((a, b) => b.createdAt - a.createdAt) : [];

  /** Moves on, and remembers how far this map has come. */
  function go(n: number) {
    const m = current().maps.find((x) => x.id === map.id);
    if (m?.making && n > m.making) updateMap(map.id, (d) => ({ ...d, making: n }));
    if (n === FINISH) finish();
    setStep(n);
  }
  /** Names and files it, and marks it finished. Floors cut from the same sheet were made along with it. */
  function finish() {
    const all = current().maps, me = all.find((m) => m.id === map.id);
    if (!me) return;
    const sheet = me.sheet ? all.filter((m) => m.sheet?.id === me.sheet!.id && m.id !== me.id) : [];
    const together = me.making ? sheet.filter((m) => m.making) : [];
    for (const m of [me, ...together]) updateMap(m.id, (d) => { const { making: _making, ...rest } = d; return rest; });
    for (const m of [me, ...together]) fileAway(m.id);
    setAlong(together.map((m) => m.id));
  }

  if (step === PICTURE) {
    return (
      <AddMapScreen replace={map} reached={reached(map)} onStep={go} onAdded={() => {}} onCancel={() => setStep(Math.max(CLEAN, props.step ?? CLEAN))}
        onReplace={(shot, takenAt, kind) => {
          setPicture(map.id, { image: shot.image, width: shot.width, height: shot.height }, (m) => ({
            ...m, kind, takenAt: takenAt ?? m.takenAt, source: { image: shot.image, width: shot.width, height: shot.height, lens: shot.lens }, base: shot.base, making: CLEAN, corners: undefined, matte: undefined, due: undefined,
            controlPoints: [], roads: undefined, outline: undefined, nodes: [], edges: [], north: undefined, metersPerPx: undefined, osm: undefined, sheet: undefined,
          }));
          setStep(CLEAN);
        }} />
    );
  }
  if (step === CLEAN) return <CleanScreen key={map.source?.image ?? 'c'} map={map} ahead={line.find((m) => m.making && m.id !== map.id && !m.plain && !jobOf(m.id))?.id} onStep={go} onNext={() => go(map.making ? DETAILS : PLACE)} onExit={props.onHome} onReplaced={(id) => props.onMap(id, DETAILS)} />;
  if (step === DETAILS) return <DetailsScreen map={map} onStep={go} onNext={() => go(map.making ? PLACE : FINISH)} onExit={props.onHome} />;
  if ((step === PLACE || step === PATHS) && map.due) {
    const failed = job?.phase === 'failed';
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <StepBar step={step} reached={reached(map)} onStep={go} onExit={props.onHome} title={map.name} />
        <View style={s.wait}>
          {!failed && <ActivityIndicator size="large" color={colors.accent} />}
          <Text style={s.waitTitle}>{failed ? 'The picture could not be finished' : 'Finishing the picture…'}</Text>
          <Text style={s.waitText}>{failed ? job?.error : `At its full sharpness${job?.phase === 'drawing' ? ` · ${Math.round(job.share * 100)}%` : ''}. This step opens by itself when it is ready.`}</Text>
          {failed && <Button label="Try again" kind="primary" onPress={() => draw(map.id)} />}
          {failed && <Button label="Back to clean-up" onPress={() => setStep(CLEAN)} />}
        </View>
      </View>
    );
  }
  if (step === PLACE || step === PATHS) {
    return (
      <MapScreen key={step} map={map} job={step === PLACE ? 'place' : 'paths'} onNext={() => go(step === PLACE && map.making ? PATHS : FINISH)} onBack={props.onHome} onSwitch={() => {}}
        onStep={go} bar={<StepBar step={step} reached={reached(map)} onStep={go} onExit={props.onHome} title={map.name} />} />
    );
  }
  const next = line.find((m) => m.making);
  return (
    <DoneScreen map={map} along={maps.filter((m) => along.includes(m.id))} next={next && { map: next, at: line.indexOf(next) + 1, of: line.length }}
      onOpen={() => props.onOpen(map.id)} onNext={() => next && props.onMap(next.id)} onAdd={props.onAdd} onHome={props.onHome}
      onChange={() => setStep(DETAILS)} onPlace={() => setStep(PLACE)} />
  );
}

const s = StyleSheet.create({
  wait: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 28 },
  waitTitle: { fontSize: 19, fontWeight: '700', color: colors.ink, textAlign: 'center' },
  waitText: { fontSize: 15, lineHeight: 21, color: colors.mute, textAlign: 'center' },
});
