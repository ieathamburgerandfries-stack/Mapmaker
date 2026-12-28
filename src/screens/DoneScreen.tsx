import React, { useState } from 'react';
import { Image, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { savePdf } from '../keep';
import { refOf } from '../lib/levels';
import { isGround, pathTo } from '../lib/library';
import type { MapDoc } from '../lib/types';
import { imageUri, useMaps } from '../store';
import { Button, colors, notify } from '../ui';

/** Step 6: the end of making a map, said plainly, with what was made and what can be done with it. */
export function DoneScreen(props: {
  map: MapDoc;
  /** Others from the same sheet that were finished along with it. */
  along: MapDoc[];
  /** The next of several pictures added together, if any is left. */
  next?: { map: MapDoc; at: number; of: number };
  onOpen: () => void; onNext: () => void; onAdd: () => void; onHome: () => void; onChange: () => void; onPlace: () => void;
}) {
  const { map, along, next } = props;
  const insets = useSafeAreaInsets();
  const { maps, folders } = useMaps();
  const [busy, setBusy] = useState(false);
  const placed = !!refOf(map, maps), where = pathTo(folders, map.folder).map((f) => f.name).join(' › ');
  const line = (ok: boolean, text: string) => (
    <View style={s.line}><Text style={[s.mark, { color: ok ? colors.ok : colors.warn }]}>{ok ? '✓' : '–'}</Text><Text style={s.lineText}>{text}</Text></View>
  );
  return (
    <View style={[s.screen, { paddingTop: insets.top }]}>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 24 }}>
        <View style={s.tick}><Text style={s.tickText}>✓</Text></View>
        <Text style={s.title}>{along.length ? `${along.length + 1} maps finished` : 'Map finished'}</Text>
        <Text style={s.thanks}>Thanks for contributing. It is saved on this phone and ready to use.</Text>
        <Image source={{ uri: imageUri(map) }} style={s.preview} resizeMode="contain" />
        <Text style={s.name}>{map.name}</Text>
        <Text style={s.where}>{where ? `In ${where}` : 'Not in a folder'}</Text>
        {along.map((m) => <Text key={m.id} style={s.where}>{`and ${m.name}`}</Text>)}
        <View style={{ marginTop: 14, gap: 6 }}>
          {line(placed, placed ? 'Placed on the world: it can show where you are' : 'Not placed yet: it works as a picture, without your position')}
          {map.legend && line(true, 'Its legend is kept apart: under the map, and on the PDF')}
          {line(map.edges.length > 0, map.edges.length ? 'Paths drawn: it can plan routes' : 'No paths: it shows your position but plans no routes')}
        </View>
        {map.kind === 'floorplan' && placed && (
          <Text style={s.note}>
            {isGround(map.floor)
              ? `The outline from ${map.outlineBy === 'onemap' ? 'OneMap' : 'OpenStreetMap'} is the building at ground level, which is this floor.`
              : `Bear in mind: ${map.outlineBy === 'onemap' ? 'OneMap' : 'OpenStreetMap'} only shows the building’s outline at ground level. If this floor is larger or smaller than that, it may be a few metres off.`}
          </Text>
        )}
      </ScrollView>
      <View style={[s.foot, { paddingBottom: insets.bottom + 12 }]}>
        {next && <Button label={`Next picture (${next.at} of ${next.of})`} kind="primary" onPress={props.onNext} />}
        {!placed && !next && <Button label="Place it now" kind="primary" onPress={props.onPlace} />}
        <Button label="Open the map" kind={next || !placed ? 'plain' : 'primary'} onPress={props.onOpen} />
        <View style={s.row}>
          <Button label={busy ? 'Preparing…' : 'Save as PDF'} disabled={busy} style={s.half}
            onPress={() => { setBusy(true); setTimeout(() => savePdf([map, ...along], along.length && map.building ? map.building : where ? `${where} - ${map.name}` : map.name).catch((e) => notify('Could not make the PDF', String((e as Error)?.message ?? e))).finally(() => setBusy(false)), 50); }} />
          <Button label="Change name or folder" style={s.half} onPress={props.onChange} />
          {!next && <Button label="Add another" style={s.half} onPress={props.onAdd} />}
          <Button label="All maps" style={s.half} onPress={props.onHome} />
        </View>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  tick: { alignSelf: 'center', width: 64, height: 64, borderRadius: 32, backgroundColor: colors.ok, alignItems: 'center', justifyContent: 'center', marginTop: 12 },
  tickText: { fontSize: 34, color: '#fff', fontWeight: '700', lineHeight: 40 },
  title: { fontSize: 26, fontWeight: '700', color: colors.ink, textAlign: 'center', marginTop: 12 },
  thanks: { fontSize: 16, lineHeight: 22, color: colors.mute, textAlign: 'center', marginTop: 6 },
  preview: { width: '100%', height: 230, borderRadius: 12, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.line, marginTop: 18 },
  name: { fontSize: 19, fontWeight: '700', color: colors.ink, marginTop: 14 },
  where: { fontSize: 15, color: colors.mute, marginTop: 2 },
  line: { flexDirection: 'row', gap: 8 },
  mark: { width: 18, fontSize: 16, fontWeight: '700' },
  lineText: { flex: 1, fontSize: 15, lineHeight: 21, color: colors.ink },
  note: { fontSize: 14, lineHeight: 20, color: colors.mute, marginTop: 14 },
  foot: { paddingHorizontal: 16, paddingTop: 12, gap: 8, borderTopWidth: 1, borderTopColor: colors.line, backgroundColor: colors.card },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  half: { flexGrow: 1 },
});
