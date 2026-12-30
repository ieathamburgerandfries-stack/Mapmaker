import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { MapDoc } from './lib/types';
import { colors, Sheet } from './ui';

/** Making a map, in order. Numbers are what the user sees. */
export const PICTURE = 1, STRAIGHTEN = 2, PLACE = 3, WHITEN = 4, PATHS = 5, FINISH = 6;
export const stepName = (n: number) => ['', 'Picture', 'Straighten', 'Place it on the world', 'Whiten', 'Paths (optional)', 'Name and finish'][n];
const LAST = FINISH;

/** How far this map has come: every step up to here can be gone back to. */
export const reached = (m: MapDoc) => m.making ?? LAST;

/**
 * The bar over every step: which one this is, and a list to go back to any earlier one. Going back loses nothing by
 * itself; a step changes the map only when it is done again.
 */
export function StepBar(props: { step: number; reached: number; onStep: (n: number) => void; onExit: () => void; title?: string }) {
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  return (
    <>
      <View style={[s.bar, { paddingTop: insets.top + 6 }]}>
        <View style={s.row}>
          <Pressable accessibilityRole="button" accessibilityLabel="Save and leave" hitSlop={10} onPress={props.onExit}>
            <Text style={s.link}>‹ Maps</Text>
          </Pressable>
          <Text style={s.name} numberOfLines={1}>{props.title ?? ''}</Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={`Step ${props.step} of ${LAST}, ${stepName(props.step)}. Choose another step`} style={s.pick} onPress={() => setOpen(true)}>
          <Text style={s.count}>{`Step ${props.step} of ${LAST}`}</Text>
          <Text style={s.step} numberOfLines={1}>{stepName(props.step)}</Text>
          <Text style={s.arrow}>▾</Text>
        </Pressable>
        <View style={s.track}><View style={[s.fill, { width: `${(100 * props.step) / LAST}%` }]} /></View>
      </View>
      {open && (
        <View style={[StyleSheet.absoluteFill, { zIndex: 10 }]}>
          <Sheet title="Steps" onClose={() => setOpen(false)}>
            {Array.from({ length: LAST }, (_, i) => i + 1).map((n) => {
              const here = n === props.step, can = n <= props.reached;
              return (
                <Pressable key={n} accessibilityRole="button" accessibilityState={{ selected: here, disabled: !can }} disabled={!can || here}
                  style={[s.item, here && s.itemOn, !can && { opacity: 0.4 }]} onPress={() => { setOpen(false); props.onStep(n); }}>
                  <Text style={[s.num, here && { color: colors.accent }]}>{n}</Text>
                  <Text style={[s.itemText, here && { color: colors.accent }]}>{stepName(n)}</Text>
                  <Text style={s.state}>{here ? 'You are here' : can ? 'Do again' : 'Not yet'}</Text>
                </Pressable>
              );
            })}
          </Sheet>
        </View>
      )}
    </>
  );
}

const s = StyleSheet.create({
  bar: { backgroundColor: colors.card, paddingHorizontal: 14, borderBottomWidth: 1, borderBottomColor: colors.line },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  link: { fontSize: 16, color: colors.accent, fontWeight: '600', paddingVertical: 6 },
  name: { flex: 1, fontSize: 15, color: colors.mute, textAlign: 'right' },
  pick: { minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 8 },
  count: { fontSize: 14, color: colors.mute, fontWeight: '600' },
  step: { flexShrink: 1, fontSize: 19, fontWeight: '700', color: colors.ink },
  arrow: { fontSize: 16, color: colors.ink },
  track: { height: 3, marginHorizontal: -14, backgroundColor: colors.line },
  fill: { height: 3, backgroundColor: colors.accent },
  item: { minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, borderRadius: 10 },
  itemOn: { backgroundColor: '#e8f0fe' },
  num: { width: 20, fontSize: 16, fontWeight: '700', color: colors.mute, textAlign: 'center' },
  itemText: { flex: 1, fontSize: 16, fontWeight: '600', color: colors.ink },
  state: { fontSize: 13, color: colors.mute },
});
