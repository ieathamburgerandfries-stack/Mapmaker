import React, { useEffect, useState } from 'react';

import { keepQuiet, keepsPhotos } from '../keep';
import type { MapDoc } from '../lib/types';
import { pooled, uploadsOf } from '../lib/uploads';
import { FINISH, PATHS, PICTURE, PLACE, reached, StepBar, STRAIGHTEN } from '../steps';
import { current, fileAway, setPicture, updateMap, useMaps } from '../store';
import { draw, fresh, hold, jobOf } from '../work';
import { AddMapScreen } from './AddMapScreen';
import { DetailsScreen } from './DetailsScreen';
import { DoneScreen } from './DoneScreen';
import { MapScreen } from './MapScreen';
import { StraightenScreen } from './StraightenScreen';
import { WhitenScreen } from './WhitenScreen';

/**
 * Making a map, apart from using it: one step at a time, each leading to the next, ending in a screen that says it is
 * finished. Leaving halfway keeps the place. A finished map comes back here, at any step, to be changed.
 */
export function MakeScreen(props: { map: MapDoc; step?: number; onMap: (id: string, step?: number) => void; onOpen: (id: string) => void; onHome: () => void }) {
  const { map } = props;
  const { maps } = useMaps();
  const [step, setStep] = useState(Math.min(props.step ?? map.making ?? STRAIGHTEN, FINISH));
  /** Beside step 4: the colours and the legend of the final picture. */
  const [colours, setColours] = useState(false);
  const [done, setDone] = useState(false);
  const [along, setAlong] = useState<string[]>([]);

  useEffect(() => { keepQuiet(!done); return () => keepQuiet(false); }, [done]);
  // The picture stays as it is while the map is being placed; the final one waits.
  // (Let go of only on leaving, not between one step and the next: in that moment it would slip in.)
  useEffect(() => { hold(step === PLACE ? map.id : null); }, [step, map.id]);
  useEffect(() => () => hold(null), []);
  // The app was closed while the final picture was still being drawn: on with it.
  useEffect(() => { if (map.due && !jobOf(map.id)) draw(map.id); }, [map.due, map.id]);

  /** Pictures added together, in order. */
  const line = map.batch ? maps.filter((m) => m.batch === map.batch).sort((a, b) => b.createdAt - a.createdAt) : [];

  /** Moves on, and remembers how far this map has come. */
  function go(n: number) {
    const m = current().maps.find((x) => x.id === map.id);
    if (m?.making && n > m.making) updateMap(map.id, (d) => ({ ...d, making: n }));
    setDone(false);
    setColours(false);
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
    setDone(true);
  }

  if (step === PICTURE) {
    return (
      <AddMapScreen replace={map} reached={reached(map)} onStep={go} onAdded={() => {}} onCancel={() => setStep(Math.max(STRAIGHTEN, props.step ?? STRAIGHTEN))}
        onReplace={(shot, takenAt, kind) => {
          setPicture(map.id, { image: shot.image, width: shot.width, height: shot.height }, (m) => ({
            ...fresh(m), kind, takenAt: takenAt ?? m.takenAt, source: { image: shot.image, width: shot.width, height: shot.height, lens: shot.lens }, base: shot.base, shots: keepsPhotos() ? pooled([{ image: shot.image, width: shot.width, height: shot.height, lens: shot.lens, takenAt }], uploadsOf(m)) : undefined, making: STRAIGHTEN, corners: undefined, matte: undefined, whole: undefined, due: undefined,
          }));
          setStep(STRAIGHTEN);
        }} />
    );
  }
  if (step === STRAIGHTEN) return <StraightenScreen key={map.source?.image ?? 'c'} map={map} ahead={line.find((m) => m.making && m.id !== map.id && !m.plain && !jobOf(m.id))?.id} onStep={go} onNext={() => go(PLACE)} onExit={props.onHome} onReplaced={(id) => props.onMap(id, PLACE)} />;
  if (step === PATHS && colours) return <WhitenScreen map={map} onStep={go} onNext={() => setColours(false)} onExit={props.onHome} />;
  if (step === PLACE || step === PATHS) {
    return (
      <MapScreen key={step} map={map} job={step === PLACE ? 'place' : 'final'} onNext={() => go(step === PLACE ? PATHS : FINISH)} onColours={() => setColours(true)} onBack={props.onHome} onSwitch={() => {}} onKeepOld={props.onOpen}
        onStep={go} bar={<StepBar step={step} reached={reached(map)} onStep={go} onExit={props.onHome} title={map.name} />} />
    );
  }
  if (!done) return <DetailsScreen map={map} onStep={go} onNext={finish} onExit={props.onHome} />;
  const next = line.find((m) => m.making);
  return (
    <DoneScreen map={map} along={maps.filter((m) => along.includes(m.id))} next={next && { map: next, at: line.indexOf(next) + 1, of: line.length }}
      onOpen={() => props.onOpen(map.id)} onNext={() => next && props.onMap(next.id)} onHome={props.onHome}
      onPlace={() => go(PLACE)} />
  );
}
