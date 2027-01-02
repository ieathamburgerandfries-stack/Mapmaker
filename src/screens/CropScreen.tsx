import React, { useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Image, LayoutChangeEvent, PanResponder, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Loupe } from '../components/Loupe';
import type { MapDoc, Px } from '../lib/types';
import { imageUri, updateMap } from '../store';
import { Button, colors, notify } from '../ui';
import { crop, look } from '../work';

type Box = { x0: number; y0: number; x1: number; y1: number };
/** What a finger has hold of: -1 the left or top side, 1 the right or bottom one, 0 neither. Both 0: the whole rectangle. */
type Hold = { h: -1 | 0 | 1; v: -1 | 0 | 1 };

/** Cuts a finished map down to a rectangle, dragged by its corners and sides. */
export function CropScreen({ map, onDone }: { map: MapDoc; onDone: () => void }) {
  const insets = useSafeAreaInsets(), uri = imageUri(map), { width, height } = map;
  const [stage, setStage] = useState<{ w: number; h: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [held, setHeld] = useState<Hold | null>(null);
  const [box, setBox] = useState<Box>({ x0: 0, y0: 0, x1: width, y1: height });
  const fit = stage ? Math.min((stage.w - 24) / width, (stage.h - 24) / height) : 1, ox = stage ? (stage.w - width * fit) / 2 : 0, oy = stage ? (stage.h - height * fit) / 2 : 0;
  /* eslint-disable react-hooks/refs -- read by the drag handler only, as in CornersScreen */
  const live = useRef({ fit, ox, oy, box });
  live.current = { fit, ox, oy, box };
  const moving = useRef<{ hold: Hold; from: Box }>({ hold: { h: 0, v: 0 }, from: box });
  const drag = useMemo(() => {
    const drop = () => setHeld(null), least = 0.08 * Math.min(width, height), into = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        const L = live.current, b = L.box, x = (e.nativeEvent.locationX - L.ox) / L.fit, y = (e.nativeEvent.locationY - L.oy) / L.fit;
        // A side is taken from within a finger's width of it, and never from so far in that the middle is lost.
        const near = (at: number, a: number, z: number) => { const r = Math.min(44 / L.fit, 0.3 * (z - a)); return at < a + r ? -1 : at > z - r ? 1 : 0; };
        const hold: Hold = { h: near(x, b.x0, b.x1), v: near(y, b.y0, b.y1) };
        moving.current = { hold, from: b };
        setHeld(hold);
      },
      onPanResponderMove: (_e, g) => {
        const { hold: { h, v }, from: b } = moving.current, dx = g.dx / live.current.fit, dy = g.dy / live.current.fit;
        if (!h && !v) { const mx = into(dx, -b.x0, width - b.x1), my = into(dy, -b.y0, height - b.y1); return setBox({ x0: b.x0 + mx, x1: b.x1 + mx, y0: b.y0 + my, y1: b.y1 + my }); }
        setBox({
          x0: h < 0 ? into(b.x0 + dx, 0, b.x1 - least) : b.x0, x1: h > 0 ? into(b.x1 + dx, b.x0 + least, width) : b.x1,
          y0: v < 0 ? into(b.y0 + dy, 0, b.y1 - least) : b.y0, y1: v > 0 ? into(b.y1 + dy, b.y0 + least, height) : b.y1,
        });
      },
      onPanResponderRelease: drop,
      onPanResponderTerminate: drop,
    });
  }, [width, height]);
  /* eslint-enable react-hooks/refs */

  const ring: Px[] = [{ x: box.x0, y: box.y0 }, { x: box.x1, y: box.y0 }, { x: box.x1, y: box.y1 }, { x: box.x0, y: box.y1 }];
  const same = box.x0 < 1 && box.y0 < 1 && box.x1 > width - 1 && box.y1 > height - 1;
  async function use() {
    if (same) return onDone();
    setBusy(true);
    try { await crop(map.id, ring); onDone(); } catch (e) { setBusy(false); notify('Could not crop it', String((e as Error)?.message ?? e)); }
  }
  /** Drawn once more from the photo: all of the board, or what the app takes for the map. Pins and placement stay. */
  function again(whole: boolean) {
    updateMap(map.id, (x) => ({ ...x, whole: whole || undefined, ring: undefined, ringBy: undefined, due: true }));
    look(map.id, true, true);
    onDone();
  }
  const X = (x: number) => ox + x * fit, Y = (y: number) => oy + y * fit, line = `M${X(box.x0)} ${Y(box.y0)}H${X(box.x1)}V${Y(box.y1)}H${X(box.x0)}Z`;
  const at = held && (held.h || held.v) ? { x: held.h < 0 ? box.x0 : held.h > 0 ? box.x1 : (box.x0 + box.x1) / 2, y: held.v < 0 ? box.y0 : held.v > 0 ? box.y1 : (box.y0 + box.y1) / 2 } : null;
  const mx = X((box.x0 + box.x1) / 2), my = Y((box.y0 + box.y1) / 2);

  return (
    <View style={[s.screen, { paddingTop: insets.top + 8 }]}>
      <Text style={s.title}>Crop</Text>
      <View style={s.stage} onLayout={(e: LayoutChangeEvent) => setStage({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
        {stage && (
          <>
            <Image source={{ uri }} resizeMode="stretch" style={{ position: 'absolute', left: ox, top: oy, width: width * fit, height: height * fit }} />
            <Svg style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]} width={stage.w} height={stage.h}>
              <Path d={`M0 0H${stage.w}V${stage.h}H0Z${line}`} fillRule="evenodd" fill="rgba(31,41,51,0.45)" />
              <Path d={line} fill="none" stroke={colors.accent} strokeWidth={2.5} />
            </Svg>
            {ring.map((p, i) => <View key={i} style={[s.knob, { pointerEvents: 'none', left: X(p.x) - 12, top: Y(p.y) - 12 }]} />)}
            {[[mx, Y(box.y0), 1], [mx, Y(box.y1), 1], [X(box.x0), my, 0], [X(box.x1), my, 0]].map(([x, y, level], i) => <View key={`s${i}`} style={[s.side, { pointerEvents: 'none' }, level ? { width: 30, height: 8, left: x - 15, top: y - 4 } : { width: 8, height: 30, left: x - 4, top: y - 15 }]} />)}
            <View {...drag.panHandlers} style={StyleSheet.absoluteFill} accessibilityLabel="Drag the corners or sides" />
            {at && <Loupe uri={uri} width={width} height={height} fit={fit} stageWidth={stage.w} quad={ring} open={false} at={{ ...at, sx: X(at.x), sy: Y(at.y) }} />}
          </>
        )}
        {busy && <View style={s.busy}><ActivityIndicator color="#fff" /></View>}
      </View>
      <View style={[s.panel, { paddingBottom: insets.bottom + 12 }]}>
        {!!(map.source ?? map.base) && (map.ring || map.whole) && (
          <View style={s.row}>
            {(map.whole || map.ringBy === 'user') && <Button label="Undo cropping" style={{ flex: 1 }} disabled={busy} onPress={() => again(false)} />}
            {!map.whole && <Button label="Show the whole board" style={{ flex: 1 }} disabled={busy} onPress={() => again(true)} />}
          </View>
        )}
        <View style={s.row}>
          <Button label="Cancel" style={{ flex: 1 }} disabled={busy} onPress={onDone} />
          <Button label="Crop" kind="primary" style={{ flex: 1 }} disabled={busy} onPress={() => void use()} />
        </View>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  title: { fontSize: 20, fontWeight: '700', color: colors.ink, paddingHorizontal: 16 },
  stage: { flex: 1, margin: 12, backgroundColor: '#fff', borderRadius: 10, overflow: 'hidden' },
  knob: { position: 'absolute', width: 24, height: 24, borderRadius: 12, borderWidth: 4, borderColor: colors.accent, backgroundColor: 'rgba(255,255,255,0.6)' },
  side: { position: 'absolute', borderRadius: 4, backgroundColor: '#fff', borderWidth: 2, borderColor: colors.accent },
  busy: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(31,41,51,0.5)' },
  panel: { backgroundColor: colors.card, paddingTop: 12, gap: 8, borderTopWidth: 1, borderTopColor: colors.line },
  row: { flexDirection: 'row', gap: 8, paddingHorizontal: 14 },
});
