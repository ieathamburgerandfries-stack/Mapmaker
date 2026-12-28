import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import React, { useEffect, useRef, useState } from 'react';
import { BackHandler, Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { loadPixels, savePixels } from '../imageio';
import { crop } from '../lib/homography';
import { nextName } from '../lib/library';
import { register, removeGlare, stitch, trusted } from '../lib/match';
import { exifLens, exifLocation } from '../lib/osm';
import { evenLightingAuto, isDark, Raster } from '../lib/raster';
import type { LatLng, MapDoc, MapKind } from '../lib/types';
import { addMap, imageUri, importImage, newId, useMaps } from '../store';
import { Button, colors, FolderChips, notify } from '../ui';
import { Floor, FloorsScreen } from './FloorsScreen';
import { Prepared, PrepareScreen } from './PrepareScreen';

/** What each kind of place means for the rest of the process. Shown when choosing, so it is clear why it is asked. */
const KINDS: { id: MapKind; title: string; what: string; scan: string }[] = [
  { id: 'outdoor', title: 'Outdoor', what: 'Park, trail, campus or theme park sign', scan: 'Finds the roads and lines them up with real ones.' },
  { id: 'floorplan', title: 'Indoor', what: 'Mall, hotel or office floor plan', scan: 'Finds the walls and fits the plan to its building.' },
];

type Draft = {
  uri: string;
  width: number;
  height: number;
  name: string;
  /** Where the photo was taken (a sign's "You are here" spot), if known. */
  takenAt?: LatLng;
  /** The photo's lens (35 mm equivalent), if it says. */
  lens?: number;
  /** Set once the picture has been straightened or restored: it is already in app storage. */
  prepared?: Prepared;
};

const imageSize = (uri: string) =>
  new Promise<{ width: number; height: number }>((resolve, reject) =>
    Image.getSize(uri, (width, height) => resolve({ width, height }), reject),
  );

/**
 * Adding a map, one full screen from start to finish:
 *   1. indoor or outdoor, and how to get the picture;
 *   2. (guided capture only) the sequence of photos;
 *   3. clean-up, name and folder.
 * It is one screen rather than a stack of pop-ups because iOS will not open one pop-up while
 * another is still closing, nor the camera on top of a closing one.
 */
export function AddMapScreen({ folder, onDone, onCancel }: { folder?: string; onDone: (id: string) => void; onCancel: () => void }) {
  const insets = useSafeAreaInsets();
  const { maps, folders } = useMaps();
  const [kind, setKind] = useState<MapKind | null>(null);
  const [into, setInto] = useState<string | undefined>(folder);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [preparing, setPreparing] = useState<'straighten' | 'crop' | 'floors' | null>(null);

  /** Gets one picture from the camera or the library, with its true size and where it was taken. */
  async function acquire(from: 'camera' | 'library') {
    if (from === 'camera') {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        notify('Camera access needed', 'Allow camera access in Settings to photograph a map.');
        return null;
      }
    }
    const res =
      from === 'camera'
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.9, exif: true })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9, exif: true });
    if (res.canceled || !res.assets?.[0]) return null;
    const a = res.assets[0];
    // Ask the image itself for its size: the picker's numbers ignore EXIF rotation on some phones.
    const size = await imageSize(a.uri).catch(() => ({ width: a.width, height: a.height }));
    // Where was this taken? The photo's own location tag, or for a fresh photo, where the phone is now.
    let takenAt = exifLocation(a.exif) ?? undefined;
    if (!takenAt && from === 'camera') {
      const last = await Location.getLastKnownPositionAsync({ maxAge: 60000 }).catch(() => null);
      if (last) takenAt = { lat: last.coords.latitude, lng: last.coords.longitude };
    }
    return { uri: a.uri, ...size, takenAt, lens: exifLens(a.exif) };
  }

  const newDraftName = () => nextName(maps, kind === 'floorplan' ? 'Floor plan' : 'Park map');

  async function pick(from: 'camera' | 'library') {
    try {
      const got = await acquire(from);
      if (got) setDraft({ ...got, name: newDraftName() });
    } catch (e) {
      notify('Could not open that picture', String((e as Error)?.message ?? e));
    }
  }

  // ---- Guided capture ------------------------------------------------------
  // A fixed sequence of photos, each feeding one kind of correction. Every photo is worked on
  // as soon as it arrives, in the background, while the next one is being taken.
  const whole = kind === 'floorplan' ? 'The whole floor plan' : 'The whole map';
  const STEPS = [
    { title: `${whole}, square-on`, why: 'The base picture. Stand straight in front, fill the frame, keep all of it in shot.' },
    { title: `${whole} again, one step to the side`, why: 'Reflections move, the print does not: the two are compared to remove glare. Optional.' },
    { title: 'Close-ups, each overlapping the last by a third', why: 'Joined on for fine detail and thin lines. Add as many as you like, then Finish.' },
  ];
  const [guide, setGuide] = useState<{ step: number; log: string[] } | null>(null);
  const work = useRef<{ base: Raster | null; first: Awaited<ReturnType<typeof acquire>>; queue: Promise<void> }>({ base: null, first: null, queue: Promise.resolve() });
  const say = (line: string) => setGuide((g) => (g ? { ...g, log: [...g.log, line] } : g));

  async function guidedPhoto(from: 'camera' | 'library') {
    if (!guide) return;
    const step = guide.step;
    try {
      const got = await acquire(from);
      if (!got) return;
      setGuide((g) => (g ? { ...g, step: Math.min(2, step + 1) } : g)); // move on at once; the work follows behind
      const w = work.current;
      w.queue = w.queue.then(async () => {
        try {
          const { raster } = await loadPixels(got.uri, got.width, got.height, 1400);
          if (step === 0 || !w.base) { w.base = raster; w.first = got; return say('Base picture ready.'); }
          const reg = register(w.base, raster);
          if (!trusted(reg)) return say(step === 1 ? 'Second angle could not be matched: skipped.' : 'A close-up could not be matched: skipped. Overlap it more with what is already covered.');
          w.base = step === 1 ? removeGlare(w.base, raster, reg) : stitch(w.base, raster, reg);
          say(step === 1 ? 'Glare removed using the second angle.' : `Close-up joined on (map is now ${w.base.w} x ${w.base.h}).`);
        } catch (e) {
          say('A picture could not be read: skipped. ' + String((e as Error)?.message ?? e));
        }
      });
    } catch (e) {
      notify('Could not open that picture', String((e as Error)?.message ?? e));
    }
  }

  async function finishGuide() {
    setBusy(true);
    try {
      const w = work.current;
      await w.queue;
      if (!w.base || !w.first) return setGuide(null);
      // Shade and tint are always worth removing; a white-on-black board is corrected as its negative.
      const out = evenLightingAuto(w.base, isDark(w.base));
      const prepared = { image: await savePixels(out, newId()), width: out.w, height: out.h };
      setDraft({ uri: w.first.uri, width: w.first.width, height: w.first.height, takenAt: w.first.takenAt, name: newDraftName(), prepared });
      setGuide(null);
    } catch (e) {
      notify('Could not finish', String((e as Error)?.message ?? e));
    } finally {
      setBusy(false);
    }
  }

  /** The picture as it currently stands for the map being added: the prepared version if there is one. */
  const current = (d: Draft) =>
    d.prepared
      ? { uri: imageUri({ image: d.prepared.image } as MapDoc), width: d.prepared.width, height: d.prepared.height }
      : { uri: d.uri, width: d.width, height: d.height };

  /**
   * Brings in a second photo of the same map. 'glare': same view from another angle, used to
   * cancel reflections. 'extend': an overlapping neighbour, joined on to make a bigger map.
   */
  async function addPhoto(mode: 'glare' | 'extend') {
    if (!draft) return;
    try {
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9 });
      if (res.canceled || !res.assets?.[0]) return;
      setBusy(true);
      const b = res.assets[0];
      const bs = await imageSize(b.uri).catch(() => ({ width: b.width, height: b.height }));
      const cur = current(draft);
      const A = (await loadPixels(cur.uri, cur.width, cur.height, 1400)).raster;
      const B = (await loadPixels(b.uri, bs.width, bs.height, 1400)).raster;
      const reg = register(A, B);
      if (!trusted(reg)) {
        return notify(
          'Could not match the two photos',
          mode === 'glare'
            ? 'They need to show the same map. Take the second from a different angle but a similar distance.'
            : 'They need to overlap by about a third, at a similar distance from the map.',
        );
      }
      const out = mode === 'glare' ? removeGlare(A, B, reg) : stitch(A, B, reg);
      setDraft({ ...draft, prepared: { image: await savePixels(out, newId()), width: out.w, height: out.h } });
    } catch (e) {
      notify('Could not combine the photos', String((e as Error)?.message ?? e));
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!draft || !kind) return;
    setBusy(true);
    try {
      const id = newId();
      addMap({
        id,
        name: draft.name.trim() || newDraftName(),
        kind,
        folder: into,
        image: draft.prepared?.image ?? (await importImage(draft.uri, id)),
        width: draft.prepared?.width ?? draft.width,
        height: draft.prepared?.height ?? draft.height,
        takenAt: draft.takenAt,
        controlPoints: [],
        nodes: [],
        edges: [],
        createdAt: Date.now(),
      });
      onDone(id);
    } catch (e) {
      notify('Could not save the map', String((e as Error)?.message ?? e));
      setBusy(false);
    }
  }

  /** Cuts the sheet into one map per floor, tied together by the marks made on each. All keep the sheet's own scale. */
  async function saveFloors(floors: Floor[]) {
    if (!draft || !kind) return;
    setPreparing(null);
    setBusy(true);
    try {
      const cur = current(draft), sheet = newId(), title = draft.name.trim() || newDraftName();
      const { raster, scale } = await loadPixels(cur.uri, cur.width, cur.height, 2600);
      let first = '';
      for (const [order, f] of floors.entries()) {
        const part = crop(raster, f.a.x / scale, f.a.y / scale, f.b.x / scale, f.b.y / scale), id = newId();
        addMap({
          id, name: `${title}: ${f.name}`, kind, folder: into, image: await savePixels(part, id), width: part.w, height: part.h, takenAt: draft.takenAt,
          controlPoints: [], nodes: [], edges: [], createdAt: Date.now() + floors.length - order,
          sheet: { id: sheet, order, spots: f.spots.map((p) => ({ x: (p.x - f.a.x) / scale, y: (p.y - f.a.y) / scale })) },
        });
        first ||= id;
      }
      onDone(first);
    } catch (e) {
      notify('Could not cut the sheet up', String((e as Error)?.message ?? e));
      setBusy(false);
    }
  }

  /** One step back: from the details to the choice of picture, from there out to the library. */
  function back() {
    if (busy) return;
    if (preparing) setPreparing(null);
    else if (draft) setDraft(null);
    else if (guide) setGuide(null);
    else onCancel();
  }
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => (back(), true));
    return () => sub.remove();
  });

  if (draft && preparing === 'floors') return <FloorsScreen {...current(draft)} onCancel={() => setPreparing(null)} onDone={saveFloors} />;
  if (draft && preparing && preparing !== 'floors') {
    return (
      <PrepareScreen
        key={preparing}
        job={preparing}
        lens={draft.prepared ? undefined : draft.lens}
        {...current(draft)}
        onCancel={() => setPreparing(null)}
        onDone={(prepared) => { setDraft({ ...draft, prepared }); setPreparing(null); }}
      />
    );
  }

  const step = draft ? 3 : guide ? 2 : 1;
  return (
    <KeyboardAvoidingView style={[s.screen, { paddingTop: insets.top + 6 }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={s.header}>
        <Pressable accessibilityLabel="Back" hitSlop={10} onPress={back}>
          <Text style={s.back}>‹ {step === 1 ? 'Maps' : 'Back'}</Text>
        </Pressable>
        <Text style={s.title}>{step === 1 ? 'Add a map' : step === 2 ? 'Guided capture' : 'Finish the picture'}</Text>
      </View>

      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 24 }} keyboardShouldPersistTaps="handled">
        {step === 1 && (
          <>
            <Text style={s.label}>Where is it?</Text>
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
            <Text style={[s.label, { marginTop: 22 }]}>Get the picture</Text>
            <View style={{ gap: 8 }}>
              <Button label="Guided capture" kind="primary" disabled={!kind}
                onPress={() => { work.current = { base: null, first: null, queue: Promise.resolve() }; setGuide({ step: 0, log: [] }); }} />
              <Button label="Take one photo" disabled={!kind} onPress={() => pick('camera')} />
              <Button label="Choose a picture" disabled={!kind} onPress={() => pick('library')} />
            </View>
            <Text style={s.meta}>
              {kind
                ? 'Guided capture asks for a few photos and combines them to remove glare and add detail.'
                : 'Choose Outdoor or Indoor first.'}
            </Text>
          </>
        )}

        {step === 2 && guide && (
          <>
            {STEPS.map((st, i) => (
              <View key={i} style={[s.step, i === guide.step && s.choiceOn, i !== guide.step && { opacity: 0.55 }]}>
                <Text style={s.choiceTitle}>{i < guide.step ? '✓' : i + 1}  {st.title}</Text>
                {i === guide.step && <Text style={s.choiceText}>{st.why}</Text>}
              </View>
            ))}
            {guide.log.slice(-4).map((l, i) => (
              <Text key={i} style={s.meta}>• {l}</Text>
            ))}
            <View style={[s.row, { marginTop: 16 }]}>
              <Button label="Take photo" kind="primary" disabled={busy} onPress={() => guidedPhoto('camera')} style={{ flex: 1 }} />
              <Button label="Choose picture" disabled={busy} onPress={() => guidedPhoto('library')} style={{ flex: 1 }} />
            </View>
            <View style={[s.row, { marginTop: 8 }]}>
              {guide.step === 1 && <Button label="Skip" disabled={busy} onPress={() => setGuide({ ...guide, step: 2 })} style={{ flex: 1 }} />}
              <Button label={busy ? 'Finishing…' : 'Finish'} disabled={busy || guide.step === 0} onPress={finishGuide} style={{ flex: 1 }} />
            </View>
          </>
        )}

        {step === 3 && draft && (
          <>
            <Image source={{ uri: current(draft).uri }} style={s.preview} resizeMode="contain" />
            <Text style={s.label}>Clean up (optional)</Text>
            <View style={{ gap: 8 }}>
              <Button label={draft.prepared ? 'Straighten or restore again' : 'Straighten or restore colours'} disabled={busy} onPress={() => setPreparing('straighten')} />
              <View style={s.row}>
                <Button label="Crop" disabled={busy} style={{ flex: 1 }} onPress={() => setPreparing('crop')} />
                {kind === 'floorplan' && <Button label="Several floors" disabled={busy} style={{ flex: 1 }} onPress={() => setPreparing('floors')} />}
              </View>
              <View style={s.row}>
                <Button label="Remove glare" disabled={busy} onPress={() => addPhoto('glare')} style={{ flex: 1 }} />
                <Button label="Extend map" disabled={busy} onPress={() => addPhoto('extend')} style={{ flex: 1 }} />
              </View>
            </View>
            <Text style={s.meta}>
              {busy
                ? 'Working on the pictures…'
                : 'Remove glare: add the same map shot from another angle. Extend map: add an overlapping close-up.'}
            </Text>
            <Text style={s.label}>Name</Text>
            <TextInput style={s.input} value={draft.name} onChangeText={(name) => setDraft({ ...draft, name })} selectTextOnFocus accessibilityLabel="Name" />
            <Text style={s.label}>Folder</Text>
            <FolderChips folders={folders} value={into ?? null} noneLabel="No folder" onChange={(f) => setInto(f ?? undefined)} />
            <Button label={busy ? 'Please wait…' : kind === 'floorplan' ? 'Add and find the walls' : 'Add and place it'}
              kind="primary" disabled={busy} onPress={save} style={{ marginTop: 22 }} />
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  header: { paddingHorizontal: 16, paddingBottom: 6 },
  back: { fontSize: 16, color: colors.accent, fontWeight: '600', paddingVertical: 8 },
  title: { fontSize: 26, fontWeight: '700', color: colors.ink },
  row: { flexDirection: 'row', gap: 8 },
  label: { fontSize: 14, fontWeight: '600', color: colors.ink, marginTop: 16, marginBottom: 8 },
  meta: { fontSize: 13, lineHeight: 18, color: colors.mute, marginTop: 6 },
  choice: { backgroundColor: colors.card, borderRadius: 12, borderWidth: 2, borderColor: colors.line, padding: 14 },
  choiceOn: { borderColor: colors.accent },
  choiceTitle: { fontSize: 17, fontWeight: '600', color: colors.ink },
  choiceText: { fontSize: 15, lineHeight: 20, color: colors.ink, marginTop: 3 },
  step: { backgroundColor: colors.card, borderRadius: 12, borderWidth: 2, borderColor: colors.line, padding: 14, marginBottom: 10 },
  preview: { width: '100%', height: 230, borderRadius: 10, backgroundColor: colors.line },
  input: {
    minHeight: 48, borderWidth: 1, borderColor: colors.line, borderRadius: 10, paddingHorizontal: 12,
    fontSize: 16, color: colors.ink, backgroundColor: colors.card,
  },
});
