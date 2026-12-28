import React, { useState } from 'react';

import type { MapDoc } from '../lib/types';
import { CLEAN, DETAILS, FINISH, PATHS, PICTURE, PLACE, reached, StepBar } from '../steps';
import { current, fileAway, setPicture, updateMap, useMaps } from '../store';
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
  const [step, setStep] = useState(props.step ?? map.making ?? CLEAN);
  const [along, setAlong] = useState<string[]>([]);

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
            ...m, kind, takenAt: takenAt ?? m.takenAt, source: shot, making: CLEAN,
            controlPoints: [], roads: undefined, outline: undefined, nodes: [], edges: [], north: undefined, metersPerPx: undefined, osm: undefined, sheet: undefined,
          }));
          setStep(CLEAN);
        }} />
    );
  }
  if (step === CLEAN) return <CleanScreen key={map.source?.image ?? 'c'} map={map} onStep={go} onNext={() => go(map.making ? DETAILS : PLACE)} onExit={props.onHome} onReplaced={(id) => props.onMap(id, DETAILS)} />;
  if (step === DETAILS) return <DetailsScreen map={map} onStep={go} onNext={() => go(map.making ? PLACE : FINISH)} onExit={props.onHome} />;
  if (step === PLACE || step === PATHS) {
    return (
      <MapScreen key={step} map={map} job={step === PLACE ? 'place' : 'paths'} onNext={() => go(step === PLACE && map.making ? PATHS : FINISH)} onBack={props.onHome} onSwitch={() => {}}
        onStep={go} bar={<StepBar step={step} reached={reached(map)} onStep={go} onExit={props.onHome} title={map.name} />} />
    );
  }
  const batch = map.batch ? maps.filter((m) => m.batch === map.batch).sort((a, b) => b.createdAt - a.createdAt) : [];
  const next = batch.find((m) => m.making);
  return (
    <DoneScreen map={map} along={maps.filter((m) => along.includes(m.id))} next={next && { map: next, at: batch.indexOf(next) + 1, of: batch.length }}
      onOpen={() => props.onOpen(map.id)} onNext={() => next && props.onMap(next.id)} onAdd={props.onAdd} onHome={props.onHome}
      onChange={() => setStep(DETAILS)} onPlace={() => setStep(PLACE)} />
  );
}
