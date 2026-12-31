import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Image, LayoutChangeEvent, PanResponder, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Loupe } from '../components/Loupe';
import { run } from '../engine';
import { ringOf } from '../lib/ring';
import type { MapDoc, Px } from '../lib/types';
import { imageUri, updateMap } from '../store';
import { Button, colors, notify } from '../ui';
import { crop, look, pictureOf } from '../work';

/**
 * What of the picture is map: a circle, or a shape with corners, as many as it takes. The rest (web addresses, park rules, the title) goes.
 * Starts from the circle the map is drawn in, if it has one.
 */
export function CropScreen({ map, onDone }: { map: MapDoc; onDone: () => void }) {
  const insets = useSafeAreaInsets(), uri = imageUri(map), { width, height } = map;
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  const [round, setRound] = useState(false);
  const [busy, setBusy] = useState(false);
  const [held, setHeld] = useState<number | null>(null);
  const m = 0.04, [quad, setQuad] = useState<Px[]>([{ x: width * m, y: height * m }, { x: width * (1 - m), y: height * m }, { x: width * (1 - m), y: height * (1 - m) }, { x: width * m, y: height * (1 - m) }]);
  /** The circle's middle, and a spot on its rim. */
  const [disc, setDisc] = useState<Px[]>([{ x: width / 2, y: height / 2 }, { x: width / 2 + 0.45 * Math.min(width, height), y: height / 2 }]);
  useEffect(() => {
    if (map.ring) return;
    let gone = false;
    run('ring', { image: pictureOf(map) }).then((r) => {
      if (!r || gone) return;
      if (!r.round) return setQuad(r.ring);
      const xs = r.ring.map((p) => p.x), ys = r.ring.map((p) => p.y), c = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
      setDisc([c, { x: c.x + (Math.max(...xs) - Math.min(...xs) + Math.max(...ys) - Math.min(...ys)) / 4, y: c.y }]);
      setRound(true);
    }, () => {});
    return () => { gone = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once
  }, []);

  const spots = round ? disc : quad, R = Math.hypot(disc[1].x - disc[0].x, disc[1].y - disc[0].y);
  const ring = useMemo(() => (round ? ringOf({ cx: disc[0].x, cy: disc[0].y, a: R, b: R, angle: 0 }, 240) : quad), [round, disc, R, quad]);
  const fit = box ? Math.min(box.w / width, box.h / height) : 1, ox = box ? (box.w - width * fit) / 2 : 0, oy = box ? (box.h - height * fit) / 2 : 0;
  /* eslint-disable react-hooks/refs -- read by the drag handler only, as in CornersScreen */
  const live = useRef({ fit, ox, oy, spots, round });
  live.current = { fit, ox, oy, spots, round };
  const moving = useRef({ which: -1, at: { x: 0, y: 0 } as Px, seen: { dx: 0, dy: 0 } });
  const drag = useMemo(() => {
    const drop = () => setHeld(null);
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        const L = live.current, t = { x: (e.nativeEvent.locationX - L.ox) / L.fit, y: (e.nativeEvent.locationY - L.oy) / L.fit };
        let near = 0, d = Infinity;
        L.spots.forEach((p, i) => { const q = Math.hypot(p.x - t.x, p.y - t.y); if (q < d) { d = q; near = i; } });
        // The rim can be taken anywhere; the handle comes to the finger.
        if (L.round) { const [c, e1] = L.spots, r = Math.hypot(e1.x - c.x, e1.y - c.y), off = Math.hypot(t.x - c.x, t.y - c.y); near = Math.abs(off - r) < off ? 1 : 0; if (near && off) { const p = { x: c.x + ((t.x - c.x) / off) * r, y: c.y + ((t.y - c.y) / off) * r }; setDisc([c, p]); moving.current = { which: 1, at: p, seen: { dx: 0, dy: 0 } }; return setHeld(1); } }
        // The middle of an edge, taken hold of, becomes a corner.
        else if (L.spots.length < 14) L.spots.some((a, i) => {
          const b = L.spots[(i + 1) % L.spots.length], p = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
          if (Math.hypot(p.x - t.x, p.y - t.y) > 0.8 * d) return false;
          const more = [...L.spots.slice(0, i + 1), p, ...L.spots.slice(i + 1)];
          setQuad(more); L.spots = more; near = i + 1;
          return true;
        });
        moving.current = { which: near, at: L.spots[near], seen: { dx: 0, dy: 0 } };
        setHeld(near);
      },
      onPanResponderMove: (_e, g) => {
        const v = moving.current, L = live.current, gear = Math.max(0.35, Math.min(1, 0.35 + (Math.hypot(g.vx, g.vy) - 0.04) * 2.5)), k = gear / L.fit;
        const p = { x: Math.max(0, Math.min(width, v.at.x + (g.dx - v.seen.dx) * k)), y: Math.max(0, Math.min(height, v.at.y + (g.dy - v.seen.dy) * k)) };
        const by = { x: p.x - v.at.x, y: p.y - v.at.y };
        v.at = p; v.seen = { dx: g.dx, dy: g.dy };
        if (!L.round) setQuad((l) => l.map((q, i) => (i === v.which ? p : q)));
        else if (v.which === 0) setDisc((l) => l.map((q) => ({ x: q.x + by.x, y: q.y + by.y })));
        else setDisc((l) => [l[0], p]);
      },
      onPanResponderRelease: drop,
      onPanResponderTerminate: drop,
    });
  }, [width, height]);
  /* eslint-enable react-hooks/refs */

  async function use() {
    setBusy(true);
    try { await crop(map.id, ring); onDone(); } catch (e) { setBusy(false); notify('Could not crop it', String((e as Error)?.message ?? e)); }
  }
  /** Drawn once more from the photo, with nothing left out. Pins and placement stay. */
  function whole() {
    updateMap(map.id, (x) => ({ ...x, whole: true, ringBy: undefined, due: true }));
    look(map.id, true, true);
    onDone();
  }
  const line = `M${ring.map((p) => `${(ox + p.x * fit).toFixed(1)} ${(oy + p.y * fit).toFixed(1)}`).join('L')}Z`;

  return (
    <View style={[s.screen, { paddingTop: insets.top + 8 }]}>
      <Text style={s.title}>Crop</Text>
      <View style={s.stage} onLayout={(e: LayoutChangeEvent) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
        {box && (
          <>
            <Image source={{ uri }} resizeMode="stretch" style={{ position: 'absolute', left: ox, top: oy, width: width * fit, height: height * fit }} />
            <Svg style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]} width={box.w} height={box.h}>
              <Path d={`M0 0H${box.w}V${box.h}H0Z${line}`} fillRule="evenodd" fill="rgba(31,41,51,0.45)" />
              <Path d={line} fill="none" stroke={colors.accent} strokeWidth={2.5} />
            </Svg>
            {spots.map((p, i) => <View key={i} style={[s.knob, { pointerEvents: 'none', left: ox + p.x * fit - 13, top: oy + p.y * fit - 13 }]} />)}
            {!round && quad.length < 14 && quad.map((p, i) => { const b = quad[(i + 1) % quad.length]; return <View key={`m${i}`} style={[s.mid, { pointerEvents: 'none', left: ox + ((p.x + b.x) / 2) * fit - 6, top: oy + ((p.y + b.y) / 2) * fit - 6 }]} />; })}
            <View {...drag.panHandlers} style={StyleSheet.absoluteFill} accessibilityLabel="Drag the border" />
            {held !== null && <Loupe uri={uri} width={width} height={height} fit={fit} stageWidth={box.w} quad={ring} open={false} at={{ ...spots[held], sx: ox + spots[held].x * fit, sy: oy + spots[held].y * fit }} />}
          </>
        )}
        {busy && <View style={s.busy}><ActivityIndicator color="#fff" /></View>}
      </View>
      <View style={[s.panel, { paddingBottom: insets.bottom + 12 }]}>
        <View style={s.row}>
          <Button label="Circle" kind={round ? 'primary' : 'plain'} style={{ flex: 1 }} disabled={busy} onPress={() => setRound(true)} />
          <Button label="Corners" kind={round ? 'plain' : 'primary'} style={{ flex: 1 }} disabled={busy} onPress={() => setRound(false)} />
        </View>
        <View style={s.row}>
          <Button label="Cancel" style={{ flex: 1 }} disabled={busy} onPress={onDone} />
          {!!map.ring && !!(map.source ?? map.base) && <Button label="Undo cropping" style={{ flex: 1 }} disabled={busy} onPress={whole} />}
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
  knob: { position: 'absolute', width: 26, height: 26, borderRadius: 13, borderWidth: 4, borderColor: colors.accent, backgroundColor: 'rgba(255,255,255,0.25)' },
  mid: { position: 'absolute', width: 12, height: 12, borderRadius: 6, backgroundColor: '#fff', borderWidth: 2, borderColor: colors.accent },
  busy: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(31,41,51,0.5)' },
  panel: { backgroundColor: colors.card, paddingTop: 12, gap: 8, borderTopWidth: 1, borderTopColor: colors.line },
  row: { flexDirection: 'row', gap: 8, paddingHorizontal: 14 },
});
