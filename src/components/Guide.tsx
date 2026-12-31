import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GUIDE } from '../guide.generated';
import { blocksOf, Span } from '../lib/markdown';
import { colors } from '../ui';

const Spans = ({ of }: { of: Span[] }) => <>{of.map((t, i) => <Text key={i} style={[t.bold && s.bold, t.italic && s.italic, t.code && s.code]}>{t.text}</Text>)}</>;

/** The capture guide (docs/CAPTURE_GUIDE.md), over the whole screen. */
export function Guide({ onClose }: { onClose: () => void }) {
  const insets = useSafeAreaInsets(), blocks = useMemo(() => blocksOf(GUIDE), []);
  return (
    <View style={[StyleSheet.absoluteFill, s.screen, { paddingTop: insets.top }]}>
      <View style={s.bar}><Pressable accessibilityRole="button" accessibilityLabel="Close the guide" hitSlop={12} onPress={onClose}><Text style={s.close}>Close</Text></Pressable></View>
      <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: insets.bottom + 32 }}>
        {blocks.map((b, i) => b.kind === 'head' ? <Text key={i} accessibilityRole="header" style={[s.head, { fontSize: [26, 21, 17][b.level - 1] ?? 16 }]}><Spans of={b.spans} /></Text>
          : b.kind === 'item' ? <View key={i} style={s.item}><Text style={[s.text, s.mark]}>{b.mark}</Text><Text style={[s.text, { flex: 1 }]}><Spans of={b.spans} /></Text></View>
            : b.kind === 'row' ? <View key={i} style={s.card}>{b.cells.map((c, j) => <Text key={j} style={[s.text, j > 0 && { marginTop: 4 }]}>{j > 0 && !!c.name && <Text style={s.name}>{`${c.name}: `}</Text>}<Spans of={c.spans} /></Text>)}</View>
              : <Text key={i} style={[s.text, { marginTop: 10 }]}><Spans of={b.spans} /></Text>)}
      </ScrollView>
    </View>
  );
}

/** A small i that opens the guide. `onOpen`: the screen shows it, since it has to lie over everything. */
export function InfoButton({ onOpen }: { onOpen: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="How to capture a map" hitSlop={10} onPress={onOpen} style={({ pressed }) => [s.info, pressed && { opacity: 0.6 }]}>
      <Text style={s.i}>i</Text>
    </Pressable>
  );
}
export const useGuide = () => { const [open, setOpen] = useState(false); return { open: () => setOpen(true), view: open ? <Guide onClose={() => setOpen(false)} /> : null }; };

const s = StyleSheet.create({
  screen: { backgroundColor: colors.card, zIndex: 20 },
  bar: { height: 48, alignItems: 'flex-end', justifyContent: 'center', paddingHorizontal: 18, borderBottomWidth: 1, borderBottomColor: colors.line },
  close: { fontSize: 16, fontWeight: '600', color: colors.accent },
  head: { fontWeight: '700', color: colors.ink, marginTop: 20, marginBottom: 4 },
  text: { fontSize: 16, lineHeight: 23, color: colors.ink },
  item: { flexDirection: 'row', gap: 8, marginTop: 6 },
  mark: { minWidth: 16 },
  card: { borderWidth: 1, borderColor: colors.line, borderRadius: 10, padding: 12, marginTop: 8 },
  name: { color: colors.mute },
  bold: { fontWeight: '700' },
  italic: { fontStyle: 'italic' },
  code: { fontFamily: 'Menlo', fontSize: 14 },
  info: { width: 26, height: 26, borderRadius: 13, borderWidth: 1.5, borderColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  i: { fontSize: 15, lineHeight: 18, fontWeight: '700', fontStyle: 'italic', color: colors.accent },
});
