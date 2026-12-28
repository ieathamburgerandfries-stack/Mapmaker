import React, { useState } from 'react';
import { Image, LayoutChangeEvent, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { MapDoc } from '../lib/types';
import { fileUri } from '../store';
import { colors } from '../ui';

let shown = true; // carried from map to map, for as long as the app is open

/** The map's legend, under the map at a readable size, wherever the map is looked at. A tap on its title hides it. */
export function Legend({ legend, most }: { legend: NonNullable<MapDoc['legend']>; /** Tallest it may be; longer ones scroll. */ most: number }) {
  const [open, setOpen] = useState(shown);
  const [width, setWidth] = useState(0);
  // As wide as there is room for, but no larger than a small legend needs to be read.
  const w = Math.min(width, legend.width, Math.max(240, (most * 1.6 * legend.width) / legend.height)), h = (w * legend.height) / legend.width;
  return (
    <View style={s.box} onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={open ? 'Hide the legend' : 'Show the legend'} style={s.head} onPress={() => { shown = !open; setOpen(!open); }}>
        <Text style={s.title}>Legend</Text>
        <Text style={s.toggle}>{open ? 'Hide ▾' : 'Show ▴'}</Text>
      </Pressable>
      {open && width > 0 && (
        <ScrollView style={{ maxHeight: most, flexGrow: 0 }} nestedScrollEnabled>
          <Image source={{ uri: fileUri(legend.image) }} style={{ width: w, height: h }} resizeMode="contain" accessibilityLabel="The map's legend" />
        </ScrollView>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  box: { borderBottomWidth: 1, borderBottomColor: colors.line, marginBottom: 10, paddingBottom: 4 },
  head: { flexDirection: 'row', alignItems: 'center', minHeight: 36 },
  title: { flex: 1, fontSize: 15, fontWeight: '700', color: colors.ink },
  toggle: { fontSize: 14, fontWeight: '600', color: colors.accent },
});
