import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import React, { useRef, useState } from 'react';
import { FlatList, Image, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { loadPixels, savePixels } from '../imageio';
import { fitGeoRef } from '../lib/georef';
import { register, removeGlare, stitch } from '../lib/match';
import { evenLighting, Raster } from '../lib/raster';
import { exifLocation } from '../lib/osm';
import type { LatLng, MapDoc, MapKind } from '../lib/types';
import { addMap, imageUri, importImage, newId, removeMap, useMaps } from '../store';
import { Button, colors, confirm, notify } from '../ui';
import { Prepared, PrepareScreen } from './PrepareScreen';

type Draft = {
  uri: string;
  width: number;
  height: number;
  name: string;
  kind: MapKind;
  /** Where the photo was taken (a sign's "You are here" spot), if known. */
  takenAt?: LatLng;
  /** Set once the picture has been straightened or restored: it is already in app storage. */
  prepared?: Prepared;
};

const imageSize = (uri: string) =>
  new Promise<{ width: number; height: number }>((resolve, reject) =>
    Image.getSize(uri, (width, height) => resolve({ width, height }), reject),
  );

export function LibraryScreen({ onOpen }: { onOpen: (id: string) => void }) {
  const insets = useSafeAreaInsets();
  const { maps, loaded } = useMaps();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [preparing, setPreparing] = useState(false);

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
    return { uri: a.uri, ...size, takenAt };
  }

  async function pick(from: 'camera' | 'library') {
    try {
      const got = await acquire(from);
      if (got) setDraft({ ...got, name: `Map ${maps.length + 1}`, kind: 'outdoor' });
    } catch (e) {
      notify('Could not open that picture', String((e as Error)?.message ?? e));
    }
  }

  // ---- Guided capture ------------------------------------------------------
  // A fixed sequence of photos, each feeding one kind of correction. Every photo is worked on
  // as soon as it arrives, in the background, while the next one is being taken.
  const STEPS = [
    { title: 'The whole map, square-on', why: 'The base picture. Stand straight in front, fill the frame, keep the whole map in shot.' },
    { title: 'The whole map again, one step to the side', why: 'Reflections move, the print does not: the two are compared to remove glare. Optional.' },
    { title: 'Close-ups, each overlapping the last by a third', why: 'Joined on for fine detail and thin trails. Add as many as you like, then Finish.' },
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
          if (!reg || reg.inliers < 15) return say(step === 1 ? 'Second angle could not be matched: skipped.' : 'A close-up could not be matched: skipped. Overlap it more with what is already covered.');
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
      const out = evenLighting(w.base); // shade and tint are always worth removing
      const prepared = { image: await savePixels(out, newId()), width: out.w, height: out.h };
      setDraft({ uri: w.first.uri, width: w.first.width, height: w.first.height, takenAt: w.first.takenAt, name: `Map ${maps.length + 1}`, kind: 'outdoor', prepared });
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
      if (!reg || reg.inliers < 15) {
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
    if (!draft) return;
    setBusy(true);
    try {
      const id = newId();
      const doc: MapDoc = {
        id,
        name: draft.name.trim() || 'Untitled map',
        kind: draft.kind,
        image: draft.prepared?.image ?? (await importImage(draft.uri, id)),
        width: draft.prepared?.width ?? draft.width,
        height: draft.prepared?.height ?? draft.height,
        takenAt: draft.takenAt,
        controlPoints: [],
        nodes: [],
        edges: [],
        createdAt: Date.now(),
      };
      addMap(doc);
      setDraft(null);
      onOpen(id);
    } catch (e) {
      notify('Could not save the map', String((e as Error)?.message ?? e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={[s.screen, { paddingTop: insets.top }]}>
      <View style={s.header}>
        <Text style={s.title}>Mapmaker</Text>
        <Text style={s.sub}>Turn any map picture into a live map.</Text>
      </View>

      <FlatList
        data={maps}
        keyExtractor={(m) => m.id}
        contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 24 }}
        ListEmptyComponent={
          loaded ? (
            <View style={s.empty}>
              <Text style={s.emptyTitle}>No maps yet</Text>
              <Text style={s.emptyText}>
                Photograph a park map or a floor plan, or pick a picture you already have. Then pin two
                places on it and Mapmaker will show where you are.
              </Text>
            </View>
          ) : undefined
        }
        renderItem={({ item }) => {
          const calibrated = !!fitGeoRef(item.controlPoints, item);
          return (
            <Pressable style={s.card} onPress={() => onOpen(item.id)}>
              <Image source={{ uri: imageUri(item) }} style={s.thumb} resizeMode="cover" />
              <View style={{ flex: 1 }}>
                <Text style={s.cardTitle} numberOfLines={1}>{item.name}</Text>
                <Text style={s.cardMeta}>
                  {item.kind === 'floorplan' ? 'Floor plan' : 'Outdoor map'} ·{' '}
                  {calibrated ? 'Calibrated' : 'Not calibrated'} ·{' '}
                  {item.edges.length ? `${item.edges.length} path segments` : 'No paths'}
                </Text>
              </View>
              <Pressable
                accessibilityLabel={`Delete ${item.name}`}
                hitSlop={10}
                onPress={() =>
                  confirm('Delete this map?', `"${item.name}" and its pins and paths will be removed.`, 'Delete', () =>
                    removeMap(item.id),
                  )
                }>
                <Text style={s.del}>Delete</Text>
              </Pressable>
            </Pressable>
          );
        }}
      />

      <View style={[s.footer, { paddingBottom: insets.bottom + 12 }]}>
        <Button label="Guided capture" onPress={() => { work.current = { base: null, first: null, queue: Promise.resolve() }; setGuide({ step: 0, log: [] }); }} style={{ flex: 1 }} />
        <Button label="Take photo" onPress={() => pick('camera')} style={{ flex: 1 }} />
        <Button label="Choose picture" kind="primary" onPress={() => pick('library')} style={{ flex: 1 }} />
      </View>

      <Modal visible={!!guide && !draft} transparent animationType="fade" onRequestClose={() => setGuide(null)}>
        <View style={s.scrim}>
          {guide && (
            <View style={s.sheet}>
              <Text style={s.sheetTitle}>Guided capture · step {guide.step + 1} of 3</Text>
              {STEPS.map((st, i) => (
                <View key={i} style={{ opacity: i === guide.step ? 1 : 0.45, marginBottom: 8 }}>
                  <Text style={s.cardTitle}>{i < guide.step ? '✓ ' : ''}{st.title}</Text>
                  {i === guide.step && <Text style={s.cardMeta}>{st.why}</Text>}
                </View>
              ))}
              {guide.log.slice(-3).map((l, i) => (
                <Text key={i} style={s.cardMeta}>• {l}</Text>
              ))}
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
                <Button label="Take photo" kind="primary" disabled={busy} onPress={() => guidedPhoto('camera')} style={{ flex: 1 }} />
                <Button label="Choose picture" disabled={busy} onPress={() => guidedPhoto('library')} style={{ flex: 1 }} />
              </View>
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                <Button label="Cancel" disabled={busy} onPress={() => setGuide(null)} style={{ flex: 1 }} />
                {guide.step === 1 && <Button label="Skip" disabled={busy} onPress={() => setGuide({ ...guide, step: 2 })} style={{ flex: 1 }} />}
                <Button label={busy ? 'Finishing…' : 'Finish'} disabled={busy || guide.step === 0} onPress={finishGuide} style={{ flex: 1 }} />
              </View>
            </View>
          )}
        </View>
      </Modal>

      <Modal visible={!!draft && preparing} animationType="slide" onRequestClose={() => setPreparing(false)}>
        {draft && (
          <PrepareScreen
            {...current(draft)}
            onCancel={() => setPreparing(false)}
            onDone={(prepared) => { setDraft({ ...draft, prepared }); setPreparing(false); }}
          />
        )}
      </Modal>

      <Modal visible={!!draft && !preparing} transparent animationType="fade" onRequestClose={() => setDraft(null)}>
        <View style={s.scrim}>
          {draft && (
            <View style={s.sheet}>
              <Text style={s.sheetTitle}>New map</Text>
              <Image
                source={{ uri: draft.prepared ? imageUri({ image: draft.prepared.image } as MapDoc) : draft.uri }}
                style={s.preview} resizeMode="contain" />
              <Button
                label={draft.prepared ? 'Straighten or restore again…' : 'Straighten or restore colours…'}
                onPress={() => setPreparing(true)} style={{ marginTop: 8 }} />
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                <Button label="2nd photo: remove glare" disabled={busy} onPress={() => addPhoto('glare')} style={{ flex: 1 }} />
                <Button label="Next photo: extend map" disabled={busy} onPress={() => addPhoto('extend')} style={{ flex: 1 }} />
              </View>
              <Text style={s.cardMeta}>
                {busy
                  ? 'Working on the pictures…'
                  : 'Glare: add the same map shot from another angle. Extend: add an overlapping close-up; repeat for more.'}
              </Text>
              <Text style={s.label}>Name</Text>
              <TextInput
                style={s.input}
                value={draft.name}
                onChangeText={(name) => setDraft({ ...draft, name })}
                selectTextOnFocus
              />
              <Text style={s.label}>What is it?</Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {(['outdoor', 'floorplan'] as const).map((k) => (
                  <Button
                    key={k}
                    label={k === 'outdoor' ? 'Outdoor map' : 'Floor plan'}
                    kind={draft.kind === k ? 'primary' : 'plain'}
                    onPress={() => setDraft({ ...draft, kind: k })}
                    style={{ flex: 1 }}
                  />
                ))}
              </View>
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 16 }}>
                <Button label="Cancel" onPress={() => setDraft(null)} style={{ flex: 1 }} />
                <Button label={busy ? 'Saving…' : 'Add map'} kind="primary" disabled={busy} onPress={save} style={{ flex: 1 }} />
              </View>
            </View>
          )}
        </View>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  header: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4 },
  title: { fontSize: 28, fontWeight: '700', color: colors.ink },
  sub: { fontSize: 15, color: colors.mute, marginTop: 2 },
  empty: { padding: 24, alignItems: 'center' },
  emptyTitle: { fontSize: 17, fontWeight: '600', color: colors.ink },
  emptyText: { fontSize: 15, lineHeight: 21, color: colors.mute, textAlign: 'center', marginTop: 6 },
  card: {
    flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: 12,
    backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line,
  },
  thumb: { width: 64, height: 64, borderRadius: 8, backgroundColor: colors.line },
  cardTitle: { fontSize: 16, fontWeight: '600', color: colors.ink },
  cardMeta: { fontSize: 13, color: colors.mute, marginTop: 3 },
  del: { fontSize: 14, color: colors.danger, padding: 6 },
  footer: {
    flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingTop: 12,
    borderTopWidth: 1, borderTopColor: colors.line, backgroundColor: colors.card,
  },
  scrim: { flex: 1, backgroundColor: 'rgba(16,24,40,0.5)', justifyContent: 'center', padding: 20 },
  sheet: { backgroundColor: colors.card, borderRadius: 14, padding: 16 },
  sheetTitle: { fontSize: 18, fontWeight: '700', color: colors.ink, marginBottom: 10 },
  preview: { width: '100%', height: 160, borderRadius: 8, backgroundColor: colors.bg },
  label: { fontSize: 13, fontWeight: '600', color: colors.mute, marginTop: 12, marginBottom: 6 },
  input: {
    minHeight: 44, borderWidth: 1, borderColor: colors.line, borderRadius: 10, paddingHorizontal: 12,
    fontSize: 16, color: colors.ink,
  },
});
