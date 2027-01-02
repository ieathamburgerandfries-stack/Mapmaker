import React, { useMemo, useRef, useState } from 'react';
import { Image, LayoutChangeEvent, PanResponder, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Polygon, Polyline } from 'react-native-svg';

import { Loupe } from '../components/Loupe';
import { boardShape, isConvexQuad } from '../lib/homography';
import type { Px } from '../lib/types';
import { Button, colors } from '../ui';

/**
 * Placing the board's corners by hand, for when the photo could not be straightened by itself: four handles, each shown
 * enlarged in a magnifying glass while it moves. If the bottom of the board is cut off, the top and two sides are enough.
 */
export function CornersScreen(props: {
  uri: string;
  width: number;
  height: number;
  /** The photo's 35 mm-equivalent focal length, if it says. */
  lens?: number;
  /** Where the corners are thought to be, or were put last time. */
  start?: { quad: Px[]; openBottom?: boolean };
  onDone: (corners: { quad: Px[]; openBottom?: boolean }, lens?: number) => void;
  onCancel: () => void;
}) {
  const { uri, width, height } = props;
  const insets = useSafeAreaInsets();
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  const [openBottom, setOpenBottom] = useState(!!props.start?.openBottom);
  const [wide, setWide] = useState(false);
  // Corners in picture pixels: top-left, top-right, bottom-right, bottom-left.
  const [quad, setQuad] = useState<Px[]>(() => {
    if (props.start) return props.start.quad.map((p) => ({ x: Math.max(0, Math.min(width, p.x)), y: Math.max(0, Math.min(height, p.y)) }));
    const m = 0.08, mx = width * m, my = height * m;
    return [{ x: mx, y: my }, { x: width - mx, y: my }, { x: width - mx, y: height - my }, { x: mx, y: height - my }];
  });
  /** Which point is under the finger, while it is. */
  const [held, setHeld] = useState<number | null>(null);
  const lens = props.lens ?? (wide ? 13 : undefined);
  const board = useMemo(
    () => (!isConvexQuad(quad) ? null : boardShape(quad, width, height, lens, openBottom)),
    [quad, width, height, lens, openBottom],
  );

  const fit = box ? Math.min(box.w / width, box.h / height) : 1;
  const ox = box ? (box.w - width * fit) / 2 : 0;
  const oy = box ? (box.h - height * fit) / 2 : 0;
  const line = (l: Px[]) => l.map((p) => `${ox + p.x * fit},${oy + p.y * fit}`).join(' ');
  // The drag handler is created once but needs the latest zoom and point positions; it
  // reads them through this ref, and only inside touch callbacks, never while rendering.
  /* eslint-disable react-hooks/refs */
  const live = useRef({ fit, ox, oy, quad });
  live.current = { fit, ox, oy, quad };
  const moving = useRef({ which: -1, at: { x: 0, y: 0 } as Px, seen: { dx: 0, dy: 0 } });
  const drag = useMemo(() => {
    const m = moving;
    const put = (p: Px) => {
      const q = { x: Math.max(0, Math.min(width, p.x)), y: Math.max(0, Math.min(height, p.y)) }, k = m.current.which;
      m.current.at = q;
      setQuad((l) => l.map((v, i) => {
        if (i === k) return q;
        return v;
      }));
    };
    const drop = () => setHeld(null);
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        const L = live.current;
        const touch = { x: (e.nativeEvent.locationX - L.ox) / L.fit, y: (e.nativeEvent.locationY - L.oy) / L.fit };
        let near = -1, d = 90 / L.fit; // corners are few and far apart, so grab generously
        L.quad.forEach((p, i) => { const t = Math.hypot(p.x - touch.x, p.y - touch.y); if (t < d) { d = t; near = i; } });
        m.current = { which: near, at: near >= 0 ? L.quad[near] : touch, seen: { dx: 0, dy: 0 } };
        if (near >= 0) setHeld(near);
      },
      onPanResponderMove: (_e, g) => {
        if (m.current.which < 0) return;
        // Slow movement is geared down to about a third, for the last few pixels.
        const speed = Math.hypot(g.vx, g.vy), gear = Math.max(0.35, Math.min(1, 0.35 + (speed - 0.04) * 2.5));
        const k = gear / live.current.fit;
        const { at, seen } = m.current;
        const next = { x: at.x + (g.dx - seen.dx) * k, y: at.y + (g.dy - seen.dy) * k };
        m.current.seen = { dx: g.dx, dy: g.dy };
        put(next);
      },
      onPanResponderRelease: drop,
      onPanResponderTerminate: drop,
    });
  }, [width, height]);
  /* eslint-enable react-hooks/refs */

  const valid = !!board;

  return (
    <View style={[s.screen, { paddingTop: insets.top + 8 }]}>
      <Text style={s.title}>Corners of the board</Text>
      <Text style={s.hint}>
        {openBottom
              ? 'Top handles: the board\'s top corners. Bottom handles: anywhere further down its left and right edges, as low as you can still see them.'
              : 'Drag the four handles onto the corners of the whole board, not of the map on it. What is cut away is chosen later.'}
      </Text>

      <View style={s.stage} onLayout={(e: LayoutChangeEvent) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
        {box && (
          <>
            <Image source={{ uri }} resizeMode="stretch"
              style={{ position: 'absolute', left: ox, top: oy, width: width * fit, height: height * fit }} />
            <>
                <Svg style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]} width={box.w} height={box.h}>
                  {openBottom && board ? (
                    // The board as worked out, running off the picture.
                    <Polygon points={line(board.quad)} fill="rgba(26,115,232,0.10)" stroke={colors.accent} strokeWidth={2} strokeDasharray="7 5" />
                  ) : null}
                  {openBottom
                    ? <Polyline points={line([quad[3], quad[0], quad[1], quad[2]])} fill="none" stroke={valid ? colors.accent : colors.danger} strokeWidth={2.5} />
                    : <Polygon points={line(quad)} fill="rgba(26,115,232,0.12)" stroke={valid ? colors.accent : colors.danger} strokeWidth={2.5} />}
                </Svg>
                {quad.map((p, i) => (
                  <View key={i} style={[s.knob, { pointerEvents: 'none' }, { left: ox + p.x * fit - 13, top: oy + p.y * fit - 13 }, !valid && { borderColor: colors.danger }]} />
                ))}
                {/* One sheet over everything takes the touches, so positions are always measured from the same corner. */}
                <View {...drag.panHandlers} style={StyleSheet.absoluteFill} accessibilityLabel="Drag the corners" />
                {held !== null && (
                  <Loupe uri={uri} width={width} height={height} fit={fit} stageWidth={box.w} quad={quad} open={openBottom}
                    at={{ ...quad[held], sx: ox + quad[held].x * fit, sy: oy + quad[held].y * fit }} />
                )}
              </>
          </>
        )}
      </View>

      <View style={[s.panel, { paddingBottom: insets.bottom + 12 }]}>
        <View style={s.row}>
          <Button label={openBottom ? 'Bottom is cut off ✓' : 'Bottom is cut off'} kind={openBottom ? 'primary' : 'plain'} style={{ flex: 1 }} onPress={() => setOpenBottom(!openBottom)} />
          {openBottom && !props.lens && <Button label={wide ? 'Taken with the 0.5× lens' : 'Taken with the normal lens'} style={{ flex: 1 }} onPress={() => setWide(!wide)} />}
        </View>
        <Text style={s.hint}>
          {!valid
            ? 'Those corners do not make a board. Keep them in order: top-left, top-right, bottom-right, bottom-left.'
            : openBottom
              ? 'A sign\'s top is level and its sides are upright, so three edges are enough. The dashed line is where the rest should be.'
              : 'Everything outside the corners is left out.'}
        </Text>
        <View style={[s.row, { marginTop: 10 }]}>
          <Button label="Cancel" style={{ flex: 1 }} onPress={props.onCancel} />
          <Button label="Straighten" kind="primary" style={{ flex: 1 }} disabled={!valid} onPress={() => props.onDone({ quad, ...(openBottom ? { openBottom } : {}) }, wide ? 13 : undefined)} />
        </View>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  title: { fontSize: 20, fontWeight: '700', color: colors.ink, paddingHorizontal: 16 },
  hint: { fontSize: 13, lineHeight: 18, color: colors.mute, paddingHorizontal: 16, marginTop: 4 },
  stage: { flex: 1, margin: 12, backgroundColor: '#dde1e7', borderRadius: 10, overflow: 'hidden' },
  // Hollow, so the corner itself stays visible.
  knob: { position: 'absolute', width: 26, height: 26, borderRadius: 13, borderWidth: 4, borderColor: colors.accent, backgroundColor: 'rgba(255,255,255,0.25)' },
  panel: { backgroundColor: colors.card, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.line },
  row: { flexDirection: 'row', gap: 8, paddingHorizontal: 14 },
});
