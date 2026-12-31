import React, { useEffect, useState } from 'react';
import { ActivityIndicator, BackHandler, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { oneSign } from '../addPhotos';
import { InfoButton, useGuide } from '../components/Guide';
import { keepsPhotos, restoreFromFile } from '../keep';
import { nextName, parseFloor } from '../lib/library';
import type { MapDoc, MapKind } from '../lib/types';
import { getPictures, Shot } from '../pick';
import { STRAIGHTEN, PICTURE, StepBar } from '../steps';
import { addMap, current, importImage, newId } from '../store';
import { Button, colors, notify } from '../ui';

/** What each kind of place means for the rest of the process. Shown when choosing, so it is clear why it is asked. */
const KINDS: { id: MapKind; title: string; what: string }[] = [
  { id: 'outdoor', title: 'Outdoor', what: 'Park, trail, campus or theme park sign' },
  { id: 'floorplan', title: 'Indoor', what: 'Mall, hotel, station or office floor plan' },
];

/**
 * Step 1, for a new map: indoor or outdoor, and the picture. Several pictures chosen together become several maps, made
 * one after the other. With `replace`, the same screen gets a new picture for a map already being made.
 *
 * One screen rather than a stack of pop-ups, because iOS will not open one pop-up while another is still closing.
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
  const insets = useSafeAreaInsets(), guide = useGuide();
  const [kind, setKind] = useState<MapKind | null>(props.replace?.kind ?? null);
  const [busy, setBusy] = useState<string | null>(null);
  /** Several pictures were chosen: are they one sign, or a map each? */
  const [several, setSeveral] = useState<Shot[] | null>(null);

  /** Stores each picture and starts a map for it. */
  async function begin(shots: Shot[]) {
    if (!shots.length || !kind) return;
    setBusy(shots.length > 1 ? `Adding ${shots.length} pictures…` : 'Adding the picture…');
    try {
      if (props.replace) {
        const a = shots[0], image = await importImage(a.uri, newId());
        return props.onReplace?.({ image, width: a.width, height: a.height, lens: a.lens }, a.takenAt, kind);
      }
      const batch = shots.length > 1 ? newId() : undefined, now = Date.now();
      let first = '';
      for (const [i, a] of shots.entries()) {
        const id = newId(), image = await importImage(a.uri, id), { width, height } = a;
        addMap({
          id, name: nextName(current().maps, kind === 'floorplan' ? 'Floor plan' : 'Park map'), kind, folder: props.folder, image, width, height, takenAt: a.takenAt,
          floor: kind === 'floorplan' && a.fileName ? parseFloor(a.fileName.replace(/\.\w+$/, '')) ?? undefined : undefined,
          source: { image, width, height, lens: a.lens }, shots: keepsPhotos() ? [{ image, width, height, lens: a.lens, takenAt: a.takenAt }] : undefined,
          controlPoints: [], nodes: [], edges: [], making: STRAIGHTEN, batch, createdAt: now - i,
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
  /** All of them show the same sign: joined into one picture, and one map. */
  async function join(shots: Shot[]) {
    if (!kind) return;
    setBusy('Opening…');
    try {
      const map = await oneSign(shots, (a, image) => ({
        id: newId(), name: nextName(current().maps, kind === 'floorplan' ? 'Floor plan' : 'Park map'), kind, folder: props.folder, image, width: a.width, height: a.height, takenAt: a.takenAt ?? shots.find((s) => s.takenAt)?.takenAt,
        source: { image, width: a.width, height: a.height, lens: a.lens }, controlPoints: [], nodes: [], edges: [], making: STRAIGHTEN, createdAt: Date.now(),
      }), setBusy);
      addMap(map);
      props.onAdded(map.id);
    } catch (e) {
      notify('Could not combine them', String((e as Error)?.message ?? e));
    } finally {
      setBusy(null);
    }
  }
  async function pick() {
    try {
      const shots = await getPictures(!props.replace);
      if (shots.length > 1 && !props.replace) return setSeveral(shots);
      setSeveral(null);
      await begin(shots);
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

  function back() {
    if (busy) return;
    props.onCancel();
  }
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => (back(), true));
    return () => sub.remove();
  });

  return (
    <View style={s.screen}>
      <StepBar step={PICTURE} reached={props.reached ?? PICTURE} onStep={(n) => props.onStep?.(n)} onExit={back} title={props.replace?.name ?? 'New map'} />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 24 }}>
        <Text style={[s.label, { marginTop: 0 }]}>Where is it?</Text>
        <View style={{ gap: 10 }}>
          {KINDS.map((k) => (
            <Pressable key={k.id} accessibilityRole="radio" accessibilityState={{ checked: kind === k.id }} accessibilityLabel={k.title}
              onPress={() => setKind(k.id)} style={[s.choice, kind === k.id && s.choiceOn]}>
              <Text style={s.choiceTitle}>{k.title}</Text>
              <Text style={s.choiceText}>{k.what}</Text>
            </Pressable>
          ))}
        </View>
        {busy ? (
          <View style={s.busy}><ActivityIndicator color="#fff" /><Text style={s.busyText}>{busy}</Text></View>
        ) : several ? (
          <>
            <Text style={s.label}>{`${several.length} pictures chosen. What do they show?`}</Text>
            <View style={{ gap: 8 }}>
              <Button label="All the same sign: combine them" kind="primary" onPress={() => void join(several)} />
              <Button label="A different map each" onPress={() => void begin(several)} />
              <Button label="Choose again" onPress={() => void pick()} />
            </View>
          </>
        ) : (
          <>
            <View style={s.get}>
              <Button label={props.replace ? 'Choose a picture' : 'Choose picture(s)'} kind="primary" disabled={!kind} style={{ flex: 1 }} onPress={() => void pick()} />
              <InfoButton onOpen={guide.open} />
            </View>
            {!props.replace && <Button label="Open a Mapmaker PDF or backup" style={{ marginTop: 8 }} onPress={openPdf} />}
          </>
        )}
      </ScrollView>
      {guide.view}
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  label: { fontSize: 14, fontWeight: '600', color: colors.ink, marginTop: 22, marginBottom: 8 },
  get: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 22 },
  choice: { backgroundColor: colors.card, borderRadius: 12, borderWidth: 2, borderColor: colors.line, padding: 14 },
  choiceOn: { borderColor: colors.accent },
  choiceTitle: { fontSize: 17, fontWeight: '600', color: colors.ink },
  choiceText: { fontSize: 15, lineHeight: 20, color: colors.ink, marginTop: 3 },
  busy: { marginTop: 22, minHeight: 48, paddingHorizontal: 14, borderRadius: 12, backgroundColor: 'rgba(31,41,51,0.94)', flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'center' },
  busyText: { color: '#fff', fontSize: 15, fontWeight: '600' },
});
