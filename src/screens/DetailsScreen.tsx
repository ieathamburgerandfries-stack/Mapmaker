import React, { useEffect, useRef, useState } from 'react';
import { AppState, Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { autoFile, floorTitle, nextFloor, outline, parseFloor, pathTo, sameBuilding, UNNAMED } from '../lib/library';
import { onParkConnector, stretchAt } from '../lib/pcn';
import type { MapDoc } from '../lib/types';
import { FINISH, reached, StepBar } from '../steps';
import { addFolder, imageUri, updateMap, useMaps } from '../store';
import { Button, colors } from '../ui';

const FLOORS = ['B3', 'B2', 'B1', '1', '2', '3', '4', '5', '6'];

/**
 * Step 6, first half: what it is called and where it is kept. A floor plan needs only its building and floor: the name and folder
 * follow from those. A sign on the Park Connector Network goes into the PCN folder. Either can be set by hand instead.
 */
export function DetailsScreen({ map, onStep, onNext, onExit }: { map: MapDoc; onStep: (n: number) => void; onNext: () => void; onExit: () => void }) {
  const insets = useSafeAreaInsets();
  const { maps, folders } = useMaps();
  const indoor = map.kind === 'floorplan', byHand = map.filed === 'user';
  const edit = (change: (m: MapDoc) => MapDoc) => updateMap(map.id, change);
  // Floors cut from one sheet share their building, and are named here together.
  const family = map.sheet ? maps.filter((m) => m.sheet?.id === map.sheet!.id).sort((a, b) => a.sheet!.order - b.sheet!.order) : [map];
  const before = maps.find((m) => m.id !== map.id && m.batch && m.batch === map.batch && m.building);
  const [building, setBuilding] = useState(map.building ?? before?.building ?? '');
  const [newFolder, setNewFolder] = useState<string | null>(null);
  /** What is being typed. It goes to the map when typing ends: to save everything at each letter would hold the keyboard up. */
  const [typed, setTyped] = useState<string | null>(null), latest = useRef<string | null>(null);
  const keepName = () => { const t = latest.current?.trim(); latest.current = null; setTyped(null); if (t) updateMap(map.id, (m) => ({ ...m, name: t })); };
  const save = useRef(keepName); useEffect(() => { save.current = keepName; });
  useEffect(() => { const sub = AppState.addEventListener('change', (to) => { if (to !== 'active') save.current(); }); return () => { sub.remove(); save.current(); }; }, []);
  const known = [...new Set(maps.filter((m) => m.id !== map.id && m.building && !family.includes(m)).map((m) => m.building!))].slice(0, 6);
  const name = building.trim();

  function commit() {
    keepName();
    if (!indoor) return;
    for (const m of family) updateMap(m.id, (d) => ({ ...d, building: name || undefined, floor: d.floor ?? (family.length === 1 && name ? nextFloor(maps.filter((x) => x.id !== d.id), name) : undefined) }));
  }
  const floor = map.floor ?? (name ? nextFloor(maps.filter((m) => m.id !== map.id), name) : undefined);

  const stands = map.takenAt ?? map.controlPoints[0]?.geo, stretch = !indoor && stands ? stretchAt(stands) : null;
  // A sign nobody has named yet is called after the connector it stands on.
  const unnamed = !!map.making && !!stretch && UNNAMED.test(map.name);
  useEffect(() => { if (unnamed) updateMap(map.id, (m) => ({ ...m, name: stretch!.name })); }, [unnamed]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Where it will go, said before it happens. */
  const planned = () => {
    if (byHand) return null;
    if (indoor && !name) return 'Type the building’s name and the rest fills itself in.';
    const trial = maps.map((m) => (family.some((f) => f.id === m.id) ? { ...m, building: name || undefined, floor: m.id === map.id ? floor : m.floor } : m));
    const at = stands;
    const r = autoFile(map.id, trial, folders, !indoor && onParkConnector(map.name, at), () => 'new'), me = r.maps.find((m) => m.id === map.id)!;
    const where = pathTo(r.folders, me.folder).map((f) => f.name).join(' › ');
    if (indoor) return r.into ? `Will be called “${me.name}” in the folder ${where}${r.folders.length > folders.length ? ' (new)' : ''}, with the building’s other floors.` : `Will be called “${me.name}”. When you add another floor of ${name}, both go into a folder named ${name}.`;
    return r.into ? `Stands on ${stretch ? `${stretch.name}${stretch.loop ? `, part of the ${stretch.loop}` : ''}` : 'the Park Connector Network'}, so it goes into the folder ${where}.` : at ? null : 'If the sign turns out to stand on the Park Connector Network, it goes into the PCN folder.';
  };
  const plan = planned();

  const folderChips = (
    <View style={s.wrap}>
      <Chip label="No folder" on={!map.folder} onPress={() => edit((m) => ({ ...m, folder: undefined, filed: 'user' }))} />
      {outline(folders).map(({ folder: f }) => (
        <Chip key={f.id} label={pathTo(folders, f.id).map((p) => p.name).join(' › ')} on={map.folder === f.id} onPress={() => edit((m) => ({ ...m, folder: f.id, filed: 'user' }))} />
      ))}
      <Chip label="+ New folder" on={false} onPress={() => setNewFolder('')} />
    </View>
  );

  return (
    <KeyboardAvoidingView style={s.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <StepBar step={FINISH} reached={reached(map)} onStep={(n) => { commit(); onStep(n); }} onExit={() => { commit(); onExit(); }} title={map.name} />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
        <Image source={{ uri: imageUri(map) }} style={s.preview} resizeMode="contain" />
        {indoor && (
          <>
            <Text style={s.label}>Building</Text>
            <TextInput style={s.input} value={building} onChangeText={setBuilding} onEndEditing={commit} placeholder="e.g. Funan" placeholderTextColor={colors.mute} accessibilityLabel="Building" autoCorrect={false} />
            {known.length > 0 && !known.some((k) => sameBuilding(k, name)) && (
              <View style={[s.wrap, { marginTop: 8 }]}>{known.map((k) => <Chip key={k} label={k} on={false} onPress={() => setBuilding(k)} />)}</View>
            )}
            {family.length > 1 ? family.map((f, i) => (
              <View key={f.id}>
                <Text style={s.label}>{`Drawing ${i + 1} on the sheet`}</Text>
                <TextInput style={s.input} defaultValue={f.floor ?? ''} placeholder="Floor: 1, B1, Concourse…" placeholderTextColor={colors.mute} accessibilityLabel={`Floor of drawing ${i + 1}`}
                  onChangeText={(t) => updateMap(f.id, (m) => ({ ...m, floor: t.trim() ? parseFloor(t) ?? t.trim() : undefined }))} />
              </View>
            )) : (
              <>
                <Text style={s.label}>Which floor is this?</Text>
                <View style={s.wrap}>
                  {FLOORS.map((f) => <Chip key={f} label={f} on={floor === f} onPress={() => edit((m) => ({ ...m, floor: f }))} />)}
                </View>
                <TextInput style={[s.input, { marginTop: 8 }]} key={FLOORS.includes(floor ?? '') ? 'chip' : 'own'} defaultValue={floor && !FLOORS.includes(floor) ? floor : ''} placeholder="Another: 12, Concourse, Roof…" placeholderTextColor={colors.mute} accessibilityLabel="Another floor"
                  onEndEditing={(e) => { const t = e.nativeEvent.text.trim(); if (t) edit((m) => ({ ...m, floor: parseFloor(t) ?? t })); }} />
              </>
            )}
          </>
        )}

        <Text style={s.label}>Name and folder</Text>
        <View style={s.wrap}>
          <Chip label="Automatic" on={!byHand} onPress={() => edit((m) => ({ ...m, filed: undefined }))} />
          <Chip label="Choose myself" on={byHand} onPress={() => { commit(); edit((m) => ({ ...m, filed: 'user', name: indoor && name ? `${name}${floor ? `: ${floorTitle(floor)}` : ''}` : m.name })); }} />
        </View>
        {(byHand || !indoor) && (
          <TextInput style={[s.input, { marginTop: 10 }]} value={typed ?? map.name} onChangeText={(t) => { latest.current = t; setTyped(t); }} onEndEditing={keepName} selectTextOnFocus accessibilityLabel="Name" placeholder="Name" placeholderTextColor={colors.mute} />
        )}
        {byHand && <View style={{ marginTop: 10 }}>{folderChips}</View>}
        {newFolder !== null && (
          <View style={[s.wrap, { marginTop: 8, flexWrap: 'nowrap' }]}>
            <TextInput style={[s.input, { flex: 1 }]} autoFocus value={newFolder} onChangeText={setNewFolder} placeholder="Folder name" placeholderTextColor={colors.mute} accessibilityLabel="Folder name" />
            <Button label="Create" kind="primary" disabled={!newFolder.trim()} onPress={() => { const id = addFolder(newFolder.trim()); edit((m) => ({ ...m, folder: id, filed: 'user' })); setNewFolder(null); }} />
          </View>
        )}
        {plan && <Text style={s.meta}>{plan}</Text>}
      </ScrollView>
      <View style={[s.foot, { paddingBottom: insets.bottom + 12 }]}>
        <Button label={map.making ? 'Finish' : 'Save'} kind="primary" disabled={!byHand && !indoor && !map.name.trim()} onPress={() => { commit(); onNext(); }} />
      </View>
    </KeyboardAvoidingView>
  );
}

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: on }} onPress={onPress} style={[s.chip, on && s.chipOn]}>
      <Text style={[s.chipText, on && { color: '#fff' }]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  preview: { width: '100%', height: 190, borderRadius: 10, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.line },
  label: { fontSize: 14, fontWeight: '600', color: colors.ink, marginTop: 20, marginBottom: 8 },
  meta: { fontSize: 14, lineHeight: 20, color: colors.mute, marginTop: 10 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 40, minWidth: 44, maxWidth: '100%', paddingHorizontal: 14, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line },
  chipOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  chipText: { fontSize: 15, fontWeight: '600', color: colors.ink },
  input: { minHeight: 48, borderWidth: 1, borderColor: colors.line, borderRadius: 10, paddingHorizontal: 12, fontSize: 16, color: colors.ink, backgroundColor: colors.card },
  foot: { paddingHorizontal: 16, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.line, backgroundColor: colors.card },
});
