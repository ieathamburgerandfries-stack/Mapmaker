import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Circle } from 'react-native-svg';

import { pxToGeo } from '../lib/georef';
import type { Neighbour } from '../lib/levels';
import type { LatLng, Px } from '../lib/types';
import { imageUri } from '../store';
import { Button, colors } from '../ui';
import { MapCanvas } from './MapCanvas';

/**
 * Placing one map with the help of another that is placed already: point at the same spot there,
 * and its real-world position carries over. No need to go and stand on it.
 */
export function BorrowPin({ from, onPick, onCancel }: { from: Neighbour[]; onPick: (g: LatLng) => void; onCancel: () => void }) {
  const insets = useSafeAreaInsets();
  const [at, setAt] = useState(0);
  const [spot, setSpot] = useState<Px | null>(null);
  const n = from[at];
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.bg, paddingTop: insets.top + 8 }]}>
      <Text style={s.title}>Tap the same spot on this map</Text>
      {from.length > 1 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={s.row}>
          {from.map((f, i) => (
            <Button key={f.map.id} label={f.map.name} kind={i === at ? 'primary' : 'plain'} onPress={() => { setAt(i); setSpot(null); }} />
          ))}
        </ScrollView>
      )}
      <MapCanvas key={n.map.id} uri={imageUri(n.map)} width={n.map.width} height={n.map.height} onTap={(p) => setSpot(p)}>
        {(k) => spot && <Circle cx={spot.x} cy={spot.y} r={10 * k} fill={colors.ok} fillOpacity={0.35} stroke={colors.ok} strokeWidth={3 * k} />}
      </MapCanvas>
      <View style={[s.row, { paddingVertical: 12, paddingBottom: insets.bottom + 12 }]}>
        <Button label="Cancel" style={{ flex: 1 }} onPress={onCancel} />
        <Button label="Use this spot" kind="primary" style={{ flex: 1 }} disabled={!spot} onPress={() => onPick(pxToGeo(n.ref, spot!))} />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  title: { fontSize: 18, fontWeight: '700', color: colors.ink, paddingHorizontal: 14, paddingBottom: 8 },
  row: { flexDirection: 'row', gap: 8, paddingHorizontal: 14, paddingBottom: 8 },
});
