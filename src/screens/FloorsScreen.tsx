import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Circle, G, Line, Rect, Text as SvgText } from 'react-native-svg';

import { MapCanvas } from '../components/MapCanvas';
import type { Px } from '../lib/types';
import { Button, colors } from '../ui';

export type Floor = { name: string; a: Px; b: Px; /** The same lifts or stairs on every floor, in the same order. */ spots: Px[] };

/**
 * Several floors drawn on one sheet. Each is boxed by tapping two opposite corners, then a lift (or stair, or column) that
 * runs through every floor is tapped on each: that ties them together, so placing any one of them places all.
 */
export function FloorsScreen({ uri, width, height, suggest = [], onDone, onCancel }: {
  uri: string; width: number; height: number;
  /** Separate drawings already found on the sheet: a tap inside one boxes it. */
  suggest?: { x0: number; y0: number; x1: number; y1: number }[];
  onDone: (f: Floor[]) => void; onCancel: () => void }) {
  const insets = useSafeAreaInsets();
  const [floors, setFloors] = useState<Floor[]>([]);
  const [corner, setCorner] = useState<Px | null>(null);
  const [step, setStep] = useState<'boxes' | 'spots'>('boxes');
  const inside = (f: Floor, p: Px) => p.x >= f.a.x && p.y >= f.a.y && p.x <= f.b.x && p.y <= f.b.y;
  const round = Math.min(...floors.map((f) => f.spots.length), 2); // which shared spot is being marked: first, or second
  const waiting = step === 'spots' ? floors.filter((f) => f.spots.length === round && round < 2) : [];

  const free = suggest.filter((b) => (b.x1 - b.x0) * (b.y1 - b.y0) > 0.02 * width * height && !floors.some((f) => inside(f, { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 })));

  function tap(p: Px, k: number) {
    if (step === 'spots') {
      const i = floors.findIndex((f) => inside(f, p));
      if (i < 0) return;
      // Tapping a floor that has this spot already moves it.
      return setFloors((l) => l.map((f, k) => (k !== i ? f : { ...f, spots: f.spots.length > round || round === 2 ? [...f.spots.slice(0, -1), p] : [...f.spots, p] })));
    }
    if (!corner) {
      // Well inside a drawing that was found: that one. By its edge, or elsewhere: a box of the user's own.
      const near = (b: (typeof free)[number]) => Math.min(p.x - b.x0, b.x1 - p.x, p.y - b.y0, b.y1 - p.y) < Math.min(22 * k, 0.2 * (b.y1 - b.y0), 0.2 * (b.x1 - b.x0));
      const hit = free.filter((b) => p.x > b.x0 && p.x < b.x1 && p.y > b.y0 && p.y < b.y1 && !near(b)).sort((a, b) => (a.x1 - a.x0) * (a.y1 - a.y0) - (b.x1 - b.x0) * (b.y1 - b.y0))[0];
      if (!hit) return setCorner(p);
      return setFloors((l) => [...l, { name: `Floor ${l.length + 1}`, a: { x: hit.x0, y: hit.y0 }, b: { x: hit.x1, y: hit.y1 }, spots: [] }]);
    }
    const a = { x: Math.min(p.x, corner.x), y: Math.min(p.y, corner.y) }, b = { x: Math.max(p.x, corner.x), y: Math.max(p.y, corner.y) };
    setCorner(null);
    if (b.x - a.x < width * 0.05 || b.y - a.y < height * 0.03) return; // a slip, not a floor
    setFloors((l) => [...l, { name: `Floor ${l.length + 1}`, a, b, spots: [] }]);
  }

  return (
    <View style={[s.screen, { paddingTop: insets.top + 8 }]}>
      <Text style={s.title}>{step === 'boxes' ? 'Box each floor' : 'Tie the floors together'}</Text>
      <Text style={s.hint}>
        {step === 'boxes'
          ? corner ? 'Now tap the opposite corner.' : `${free.length ? 'Tap inside a dashed box to use it, or tap two opposite corners of' : 'Tap two opposite corners of'} ${floors.length ? 'the next floor, or continue' : 'a floor'}. Leave titles and legends out.`
          : waiting.length
            ? `Tap ${round === 0 ? 'one lift or stair that runs through every floor' : 'a second one, far from the first (optional)'}. Still to do: ${waiting.map((f) => f.name).join(', ')}.`
            : 'Done. Tap a floor again to move its last mark.'}
      </Text>
      <View style={{ flex: 1, marginTop: 8 }}>
        <MapCanvas uri={uri} width={width} height={height} onTap={tap} edges={step === 'boxes'}>
          {(k) => (
            <G>
              {step === 'boxes' && !corner && free.map((b, i) => (
                <Rect key={`s${i}`} x={b.x0} y={b.y0} width={b.x1 - b.x0} height={b.y1 - b.y0} fill="none" stroke={colors.mute} strokeWidth={1.5 * k} strokeDasharray={`${6 * k} ${5 * k}`} />
              ))}
              {floors.map((f, i) => (
                <G key={i}>
                  <Rect x={f.a.x} y={f.a.y} width={f.b.x - f.a.x} height={f.b.y - f.a.y} fill={colors.accent} fillOpacity={0.08} stroke={colors.accent} strokeWidth={2.5 * k} />
                  <SvgText x={f.a.x + 6 * k} y={f.a.y + 16 * k} fontSize={13 * k} fontWeight="700" fill={colors.accent}>{f.name}</SvgText>
                  {f.spots.map((p, j) => (
                    <G key={j}>
                      <Circle cx={p.x} cy={p.y} r={9 * k} fill={j ? colors.warn : colors.ok} fillOpacity={0.35} stroke={j ? colors.warn : colors.ok} strokeWidth={2.5 * k} />
                      <Circle cx={p.x} cy={p.y} r={1.5 * k} fill={j ? colors.warn : colors.ok} />
                    </G>
                  ))}
                </G>
              ))}
              {corner && [[1, 0], [0, 1]].map(([x, y]) => (
                <Line key={x} x1={corner.x - 14 * k * x} y1={corner.y - 14 * k * y} x2={corner.x + 14 * k * x} y2={corner.y + 14 * k * y} stroke={colors.danger} strokeWidth={2.5 * k} />
              ))}
            </G>
          )}
        </MapCanvas>
      </View>
      <View style={[s.panel, { paddingBottom: insets.bottom + 12 }]}>
        {/* One line only, for the floor just boxed: a list would grow over the picture being tapped. */}
        {step === 'boxes' && (
          <View style={[s.row, { marginBottom: 8 }]}>
            <TextInput style={s.input} value={floors[floors.length - 1]?.name ?? ''} editable={floors.length > 0} placeholder="Its name" placeholderTextColor={colors.mute} selectTextOnFocus accessibilityLabel={`Name of floor ${floors.length}`}
              onChangeText={(name) => setFloors((l) => l.map((g, k) => (k === l.length - 1 ? { ...g, name } : g)))} />
            <Button label="Undo" disabled={!floors.length && !corner} onPress={() => (corner ? setCorner(null) : setFloors((l) => l.slice(0, -1)))} />
          </View>
        )}
        <View style={s.row}>
          <Button label={step === 'boxes' ? 'Cancel' : 'Back'} style={{ flex: 1 }} onPress={() => (step === 'boxes' ? onCancel() : setStep('boxes'))} />
          {step === 'boxes'
            ? <Button label="Continue" kind="primary" style={{ flex: 1 }} disabled={floors.length < 2} onPress={() => setStep('spots')} />
            : <Button label="Use these floors" kind="primary" style={{ flex: 1 }} disabled={floors.some((f) => !f.spots.length)}
                // A second mark counts only if every floor has it.
                onPress={() => onDone(floors.map((f) => ({ ...f, name: f.name.trim() || 'Floor', spots: f.spots.slice(0, Math.min(...floors.map((g) => g.spots.length))) })))} />}
        </View>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  title: { fontSize: 20, fontWeight: '700', color: colors.ink, paddingHorizontal: 16 },
  hint: { fontSize: 13, lineHeight: 18, color: colors.mute, paddingHorizontal: 16, marginTop: 4 },
  panel: { backgroundColor: colors.card, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.line },
  row: { flexDirection: 'row', gap: 8, paddingHorizontal: 14 },
  input: { flex: 1, minWidth: 0, minHeight: 44, borderWidth: 1, borderColor: colors.line, borderRadius: 10, paddingHorizontal: 12, fontSize: 15, color: colors.ink },
});
