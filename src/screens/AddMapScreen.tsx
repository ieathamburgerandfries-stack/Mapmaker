import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { run } from '../engine';
import type { Work } from '../engine/core';
import { breathe, savePicture } from '../imageio';
import { restoreFromFile } from '../keep';
import { nextName, parseFloor } from '../lib/library';
import type { MapDoc, MapKind } from '../lib/types';
import { getPictures, Shot } from '../pick';
import { CLEAN, PICTURE, StepBar } from '../steps';
import { addMap, current, importImage, newId, fileUri } from '../store';
import { Button, colors, notify } from '../ui';

/** What each kind of place means for the rest of the process. Shown when choosing, so it is clear why it is asked. */
const KINDS: { id: MapKind; title: string; what: string; scan: string }[] = [
  { id: 'outdoor', title: 'Outdoor', what: 'Park, trail, campus or theme park sign', scan: 'Finds the roads and lines them up with real ones.' },
  { id: 'floorplan', title: 'Indoor', what: 'Mall, hotel, station or office floor plan', scan: 'Finds the walls and fits the plan to its building.' },
];

/**
 * Step 1, for a new map: indoor or outdoor, and the picture. Several pictures chosen together become several maps, made
 * one after the other. With `replace`, the same screen gets a new picture for a map already being made.
 *
 * One screen rather than a stack of pop-ups, because iOS will not open one pop-up while another is still closing, nor
 * the camera on top of a closing one.
 */
export function AddMapScreen(props: {
  folder?: string;
  /** Redoing step 1 of this map. */
  replace?: MapDoc;
  onReplace?: (shot: { image: string; width: number; height: number; lens?: number; base?: MapDoc['base'] }, takenAt: Shot['takenAt'], kind: MapKind) => void;
  onAdded: (firstId: string) => void;
  onCancel: () => void;
  onStep?: (n: number) => void;
  reached?: number;
}) {
  const insets = useSafeAreaInsets();
  const [kind, setKind] = useState<MapKind | null>(props.replace?.kind ?? null);
  const [busy, setBusy] = useState<string | null>(null);

  /** Stores each picture and starts a map for it. */
  async function begin(shots: Shot[], ready?: NonNullable<MapDoc['base']>) {
    if (!shots.length || !kind) return;
    setBusy(shots.length > 1 ? `Adding ${shots.length} pictures…` : 'Adding the picture…');
    try {
      if (props.replace) {
        const a = shots[0], image = await importImage(a.uri, newId());
        return props.onReplace?.({ image, width: a.width, height: a.height, lens: a.lens, base: ready }, a.takenAt, kind);
      }
      const batch = shots.length > 1 ? newId() : undefined, now = Date.now();
      let first = '';
      for (const [i, a] of shots.entries()) {
        const id = newId(), image = await importImage(a.uri, id), { width, height } = a;
        addMap({
          id, name: nextName(current().maps, kind === 'floorplan' ? 'Floor plan' : 'Park map'), kind, folder: props.folder, image, width, height, takenAt: a.takenAt,
          floor: kind === 'floorplan' && a.fileName ? parseFloor(a.fileName.replace(/\.\w+$/, '')) ?? undefined : undefined,
          source: { image, width, height, lens: a.lens }, base: ready,
          controlPoints: [], nodes: [], edges: [], making: CLEAN, batch, createdAt: now - i,
        });
        first ||= id;
      }
      props.onAdded(first);
    } catch (e) {
      notify('Could not add that picture', String((e as Error)?.message ?? e));
    } finally {
      setBusy(null);
    }
  }
  async function pick(from: 'camera' | 'library') {
    try {
      await begin(await getPictures(from, !props.replace));
    } catch (e) {
      notify('Could not open that picture', String((e as Error)?.message ?? e));
    }
  }
  async function openPdf() {
    setBusy('Opening…');
    try {
      const r = await restoreFromFile();
      if (!r) return;
      notify('Done', r.added || r.updated ? `${r.added} map${r.added === 1 ? '' : 's'} added, ${r.updated} updated.` : 'Those maps are already here.');
      props.onCancel();
    } catch (e) {
      notify('Could not open that file', String((e as Error)?.message ?? e));
    } finally {
      setBusy(null);
    }
  }

  // ---- Guided capture ------------------------------------------------------
  // A fixed sequence of photos, each feeding one kind of correction. Every photo is worked on
  // as soon as it arrives, in the background, while the next one is being taken.
  const whole = kind === 'floorplan' ? 'The whole floor plan' : 'The whole map';
  const STEPS = [
    { title: `${whole}, square-on`, why: 'The base picture. Stand straight in front, fill the frame, keep all of it in shot.' },
    { title: `${whole} again, from other angles`, why: 'Step to the left, to the right, crouch. Reflections move and the print does not, so each angle clears away more of them. One helps, three is better. Skip if there is no glare.' },
    { title: 'Close-ups, or the parts that did not fit', why: 'For fine detail, or for a board too wide for one photo. In any order and of any shape: each only needs a few lines or names that another photo shows too. Plain white corners can be left out.' },
  ];
  const [guide, setGuide] = useState<{ step: number; log: string[]; left: number } | null>(null);
  type Guided = { first: Shot | null; angles: Shot[]; closeups: Shot[]; queue: Promise<void> };
  const blank = (): Guided => ({ first: null, angles: [], closeups: [], queue: Promise.resolve() });
  const work = useRef<Guided>(blank());
  const say = (line: string) => setGuide((g) => (g ? { ...g, log: [...g.log, line], left: g.left - 1 } : g));
  const ref = (p: { uri: string; width: number; height: number }) => ({ uri: p.uri, width: p.width, height: p.height });

  /** Each photo is checked against those before it as soon as it is there, so that one that will not do can be taken again. The combining comes at the end, from the originals. */
  async function guidedPhotos(from: 'camera' | 'library') {
    if (!guide) return;
    const step = guide.step;
    try {
      const got = await getPictures(from, step > 0);
      if (!got.length) return;
      const w = work.current;
      if (step === 0) { w.first = got[0]; w.angles = []; w.closeups = []; setGuide((g) => (g ? { ...g, step: 1, log: ['Base picture ready.'] } : g)); return; }
      setGuide((g) => (g ? { ...g, left: g.left + got.length } : g)); // go on at once; the work follows behind
      for (const [i, shot] of got.entries()) w.queue = w.queue.then(async () => {
        const which = got.length > 1 ? ` ${i + 1} of ${got.length}` : '', what = step === 1 ? 'Angle' : 'Close-up';
        try {
          await breathe();
          const mine = step === 1 ? w.angles : w.closeups;
          if (!(await run('matches', { base: ref(w.first!), placed: mine.map(ref), shot: ref(shot) }))) return say(`${what}${which} could not be matched: left out. ${step === 1 ? 'It has to show the same board.' : 'It needs a few lines or names that another photo shows too.'}`);
          mine.push(shot);
          say(`${what}${which} matched.`);
        } catch (e) {
          say('A picture could not be read: left out. ' + String((e as Error)?.message ?? e));
        }
      });
    } catch (e) {
      notify('Could not open that picture', String((e as Error)?.message ?? e));
    }
  }
  async function finishGuide() {
    setBusy('Finishing…');
    try {
      const w = work.current;
      await w.queue;
      if (!w.first) return setGuide(null);
      const first = w.first, share = (what: string) => (v: number) => setBusy(`${what}… ${Math.round(v * 100)}%`);
      let base = ref(first), ready: MapDoc['base'];
      const keep = async (mode: 'angles' | 'closeups', others: Shot[], look?: Work) => {
        const r = others.length ? await run('join', { mode, base, others: others.map(ref), look }, share(mode === 'angles' ? 'Taking out reflections' : 'Joining the close-ups')) : null;
        if (!r) return;
        ready = { image: await savePicture(r.image.bytes, newId(), 'jpg'), width: r.image.w, height: r.image.h, cover: r.cover, ...(r.flat ? { flat: true } : {}) };
        base = { uri: fileUri(ready.image), width: ready.width, height: ready.height };
      };
      await keep('angles', w.angles);
      // Joined to a slanted photo, the whole could no longer be straightened: so that comes first, where the photo says how.
      await keep('closeups', w.closeups, { photo: base, settings: { width: base.width, height: base.height, lens: first.lens, indoor: kind === 'floorplan' } });
      await begin([first], ready);
    } catch (e) {
      notify('Could not finish', String((e as Error)?.message ?? e));
    } finally {
      setBusy(null);
    }
  }

  function back() {
    if (busy) return;
    if (guide) setGuide(null);
    else props.onCancel();
  }
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => (back(), true));
    return () => sub.remove();
  });

  return (
    <View style={s.screen}>
      <StepBar step={PICTURE} reached={props.reached ?? PICTURE} onStep={(n) => props.onStep?.(n)} onExit={back} title={props.replace?.name ?? 'New map'} />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 24 }}>
        {!guide ? (
          <>
            <Text style={[s.label, { marginTop: 0 }]}>Where is it?</Text>
            <View style={{ gap: 10 }}>
              {KINDS.map((k) => (
                <Pressable key={k.id} accessibilityRole="radio" accessibilityState={{ checked: kind === k.id }} accessibilityLabel={k.title}
                  onPress={() => setKind(k.id)} style={[s.choice, kind === k.id && s.choiceOn]}>
                  <Text style={s.choiceTitle}>{k.title}</Text>
                  <Text style={s.choiceText}>{k.what}</Text>
                  <Text style={s.meta}>{k.scan}</Text>
                </Pressable>
              ))}
            </View>
            <Text style={s.label}>{props.replace ? 'Get a new picture' : 'Get the picture'}</Text>
            <View style={{ gap: 8 }}>
              <Button label="Guided capture (best with glare)" kind="primary" disabled={!kind || !!busy}
                onPress={() => { work.current = blank(); setGuide({ step: 0, log: [], left: 0 }); }} />
              <Button label="Take one photo" disabled={!kind || !!busy} onPress={() => pick('camera')} />
              <Button label={props.replace ? 'Choose a picture' : 'Choose pictures (one or many)'} disabled={!kind || !!busy} onPress={() => pick('library')} />
            </View>
            <Text style={s.meta}>
              {!kind ? 'Choose Outdoor or Indoor first.'
                : props.replace ? 'A new picture starts this map again from step 2. Its name and folder stay.'
                  : 'Choosing several makes one map from each, one after the other: every floor of a mall, for example.'}
            </Text>
            {!props.replace && (
              <>
                <Text style={s.label}>Already have it?</Text>
                <Button label="Open a Mapmaker PDF or backup" disabled={!!busy} onPress={openPdf} />
              </>
            )}
          </>
        ) : (
          <>
            {STEPS.map((st, i) => (
              <View key={i} style={[s.step, i === guide.step && s.choiceOn, i !== guide.step && { opacity: 0.55 }]}>
                <Text style={s.choiceTitle}>{i < guide.step ? '✓' : 'abc'[i]}  {st.title}</Text>
                {i === guide.step && <Text style={s.choiceText}>{st.why}</Text>}
              </View>
            ))}
            {guide.left > 0 && <Text style={s.meta}>{`Working on ${guide.left} photo${guide.left === 1 ? '' : 's'}…`}</Text>}
            {guide.log.slice(-5).map((l, i) => <Text key={i} style={s.meta}>• {l}</Text>)}
            <View style={[s.row, { marginTop: 14 }]}>
              <Button label="Take photo" kind="primary" disabled={!!busy} onPress={() => guidedPhotos('camera')} style={{ flex: 1 }} />
              <Button label={guide.step ? 'Choose several' : 'Choose picture'} disabled={!!busy} onPress={() => guidedPhotos('library')} style={{ flex: 1 }} />
            </View>
            <View style={[s.row, { marginTop: 8 }]}>
              {guide.step === 1 && <Button label="Next: close-ups" disabled={!!busy} onPress={() => setGuide({ ...guide, step: 2 })} style={{ flex: 1 }} />}
              <Button label={busy ?? 'Finish'} disabled={!!busy || guide.step === 0} onPress={finishGuide} style={{ flex: 1 }} />
            </View>
          </>
        )}
      </ScrollView>
      {busy && !guide && (
        <View style={s.busy}><ActivityIndicator color="#fff" /><Text style={s.busyText}>{busy}</Text></View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  row: { flexDirection: 'row', gap: 8 },
  label: { fontSize: 14, fontWeight: '600', color: colors.ink, marginTop: 22, marginBottom: 8 },
  meta: { fontSize: 13, lineHeight: 18, color: colors.mute, marginTop: 6 },
  choice: { backgroundColor: colors.card, borderRadius: 12, borderWidth: 2, borderColor: colors.line, padding: 14 },
  choiceOn: { borderColor: colors.accent },
  choiceTitle: { fontSize: 17, fontWeight: '600', color: colors.ink },
  choiceText: { fontSize: 15, lineHeight: 20, color: colors.ink, marginTop: 3 },
  step: { backgroundColor: colors.card, borderRadius: 12, borderWidth: 2, borderColor: colors.line, padding: 14, marginBottom: 10 },
  busy: { position: 'absolute', left: 16, right: 16, bottom: 40, minHeight: 48, borderRadius: 12, backgroundColor: 'rgba(31,41,51,0.94)', flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'center' },
  busyText: { color: '#fff', fontSize: 15, fontWeight: '600' },
});
