import React, { useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Image, LayoutChangeEvent, PanResponder, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Ellipse as SvgEllipse, Polygon } from 'react-native-svg';

import { Loupe } from '../components/Loupe';
import { loadPixels, savePixels } from '../imageio';
import { fitRim, isConvexQuad, rectifiedSize, straighten, unsquash } from '../lib/homography';
import { enhance, evenLightingAuto, isDark } from '../lib/raster';
import type { Px } from '../lib/types';
import { newId } from '../store';
import { Button, colors, confirmChoice, notify } from '../ui';

export type Prepared = { image: string; width: number; height: number };

/** Longest side, in pixels, of a picture after it has been straightened or restored. */
const WORK_EDGE = 1400;

/**
 * Optional clean-up before a picture becomes a map:
 *  - Corners: drag four handles onto the map's corners; the picture is
 *    re-projected as if photographed square-on.
 *  - Circle: for maps drawn inside a circle, tap five or more points along its rim;
 *    the picture is stretched until the circle is round again.
 * Whatever is being moved is shown enlarged in a magnifying glass.
 *  - Even lighting: remove shade and dimness. Restore colours: undo fading.
 */
export function PrepareScreen(props: {
  uri: string;
  width: number;
  height: number;
  onDone: (p: Prepared) => void;
  onCancel: () => void;
}) {
  const { uri, width, height } = props;
  const insets = useSafeAreaInsets();
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  const [shape, setShape] = useState<'corners' | 'circle' | 'off'>('corners');
  const doStraighten = shape !== 'off';
  const [doLight, setDoLight] = useState(false);
  const [doRestore, setDoRestore] = useState(false);
  const [busy, setBusy] = useState(false);
  // Corners in picture pixels: top-left, top-right, bottom-right, bottom-left.
  const [quad, setQuad] = useState<Px[]>(() => {
    const mx = width * 0.08, my = height * 0.08;
    return [{ x: mx, y: my }, { x: width - mx, y: my }, { x: width - mx, y: height - my }, { x: mx, y: height - my }];
  });

  // Points tapped along the rim of the map's circle.
  const [rim, setRim] = useState<Px[]>([]);
  const { ellipse, stray, error } = useMemo(() => fitRim(rim), [rim]);
  /** Which point is under the finger, while it is. */
  const [held, setHeld] = useState<number | null>(null);

  const fit = box ? Math.min(box.w / width, box.h / height) : 1;
  const ox = box ? (box.w - width * fit) / 2 : 0;
  const oy = box ? (box.h - height * fit) / 2 : 0;
  // The drag handler is created once but needs the latest zoom and point positions; it
  // reads them through this ref, and only inside touch callbacks, never while rendering.
  /* eslint-disable react-hooks/refs */
  const live = useRef({ fit, ox, oy, quad, rim, shape });
  live.current = { fit, ox, oy, quad, rim, shape };

  const moving = useRef({ which: -1, at: { x: 0, y: 0 } as Px, seen: { dx: 0, dy: 0 } });
  const drag = useMemo(() => {
    const m = moving;
    const put = (p: Px) => {
      m.current.at = { x: Math.max(0, Math.min(width, p.x)), y: Math.max(0, Math.min(height, p.y)) };
      const q = m.current.at, k = m.current.which;
      (live.current.shape === 'circle' ? setRim : setQuad)((l) => (k < l.length ? l.map((v, i) => (i === k ? q : v)) : [...l, q]));
    };
    const drop = () => setHeld(null);
    return PanResponder.create({
      onStartShouldSetPanResponder: () => live.current.shape !== 'off',
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        const L = live.current, circle = L.shape === 'circle', list = circle ? L.rim : L.quad;
        const touch = { x: (e.nativeEvent.locationX - L.ox) / L.fit, y: (e.nativeEvent.locationY - L.oy) / L.fit };
        let near = -1, d = (circle ? 24 : 80) / L.fit; // corners are few and far apart, so grab generously
        list.forEach((p, i) => { const t = Math.hypot(p.x - touch.x, p.y - touch.y); if (t < d) { d = t; near = i; } });
        m.current = { which: near, at: near >= 0 ? list[near] : touch, seen: { dx: 0, dy: 0 } };
        if (near < 0 && circle) { m.current.which = list.length; put(touch); } // a new point, which can be slid into place before letting go
        if (m.current.which >= 0) setHeld(m.current.which);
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

  const valid = shape === 'off' || (shape === 'corners' ? isConvexQuad(quad) : !!ellipse && ellipse.a / ellipse.b < 4);

  async function apply() {
    setBusy(true);
    try {
      const { raster, scale } = await loadPixels(uri, width, height, WORK_EDGE);
      let out = raster;
      if (shape === 'corners') {
        const q = quad.map((p) => ({ x: p.x / scale, y: p.y / scale }));
        const flat = straighten(raster, q, rectifiedSize(q));
        if (!flat) throw new Error('Those corners cannot be straightened. Place them on the four corners of the map, in order.');
        out = flat;
      } else if (shape === 'circle' && ellipse) {
        out = unsquash(raster, { ...ellipse, cx: ellipse.cx / scale, cy: ellipse.cy / scale, a: ellipse.a / scale, b: ellipse.b / scale });
      }
      if (doLight) {
        // A white-on-black board is corrected as its negative. Say so, and let the user overrule the guess.
        const dark = isDark(out)
          ? await confirmChoice('This looks like a white-on-black print', 'Mapmaker will correct the lighting on its negative and turn it back. Choose "Treat as normal" if the picture is really dark-on-light and just badly lit.', 'Correct as negative', 'Treat as normal')
          : false;
        out = evenLightingAuto(out, dark);
      }
      if (doRestore) out = enhance(out);
      props.onDone({ image: await savePixels(out, newId()), width: out.w, height: out.h });
    } catch (e) {
      notify('Could not prepare the picture', String((e as Error)?.message ?? e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={[s.screen, { paddingTop: insets.top + 8 }]}>
      <Text style={s.title}>Prepare the picture</Text>
      <Text style={s.hint}>
        {shape === 'corners'
          ? 'Drag the four handles onto the corners of the map. It will be flattened as if photographed square-on.'
          : shape === 'circle'
            ? 'For a map drawn inside a circle: tap along the circle\'s rim, all the way round. It will be stretched until round.'
            : 'Photographed square-on already? Leave the shape as it is.'}
      </Text>

      <View style={s.stage} onLayout={(e: LayoutChangeEvent) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
        {box && (
          <>
            <Image source={{ uri }} resizeMode="stretch"
              style={{ position: 'absolute', left: ox, top: oy, width: width * fit, height: height * fit }} />
            {doStraighten && (
              <>
                <Svg style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]} width={box.w} height={box.h}>
                  {shape === 'corners' ? (
                    <Polygon
                      points={quad.map((p) => `${ox + p.x * fit},${oy + p.y * fit}`).join(' ')}
                      fill="rgba(26,115,232,0.12)" stroke={valid ? colors.accent : colors.danger} strokeWidth={2.5} />
                  ) : ellipse ? (
                    <SvgEllipse
                      cx={ox + ellipse.cx * fit} cy={oy + ellipse.cy * fit} rx={ellipse.a * fit} ry={ellipse.b * fit}
                      transform={`rotate(${(ellipse.angle * 180) / Math.PI} ${ox + ellipse.cx * fit} ${oy + ellipse.cy * fit})`}
                      fill="rgba(26,115,232,0.12)" stroke={valid ? colors.accent : colors.danger} strokeWidth={2.5} />
                  ) : null}
                </Svg>
                {(shape === 'circle' ? rim : quad).map((p, i) => (
                  <View key={i} style={[s.knob, shape === 'circle' && s.dot, { pointerEvents: 'none' },
                    { left: ox + p.x * fit - (shape === 'circle' ? 8 : 13), top: oy + p.y * fit - (shape === 'circle' ? 8 : 13) },
                    (shape === 'circle' ? stray[i] : !valid) && { borderColor: colors.danger }]} />
                ))}
                {/* One sheet over everything takes the touches, so positions are always measured from the same corner. */}
                <View {...drag.panHandlers} style={StyleSheet.absoluteFill} accessibilityLabel={shape === 'circle' ? 'Tap points along the rim' : 'Drag the corners'} />
                {held !== null && (shape === 'circle' ? rim : quad)[held] && (() => {
                  const p = (shape === 'circle' ? rim : quad)[held];
                  return (
                    <Loupe uri={uri} width={width} height={height} fit={fit} stageWidth={box.w}
                      at={{ ...p, sx: ox + p.x * fit, sy: oy + p.y * fit }}
                      quad={shape === 'corners' ? quad : undefined} ellipse={shape === 'circle' ? ellipse : undefined} />
                  );
                })()}
              </>
            )}
          </>
        )}
        {busy && (
          <View style={s.busy}>
            <ActivityIndicator size="large" color="#fff" />
            <Text style={s.busyText}>Working on the picture…</Text>
          </View>
        )}
      </View>

      <View style={[s.panel, { paddingBottom: insets.bottom + 12 }]}>
        <View style={s.row}>
          {(['corners', 'circle', 'off'] as const).map((k) => (
            <Button key={k} label={k === 'corners' ? 'Corners' : k === 'circle' ? 'Circle' : 'Neither'}
              kind={shape === k ? 'primary' : 'plain'} style={{ flex: 1 }} onPress={() => setShape(k)} />
          ))}
        </View>
        {shape === 'circle' && (
          <View style={[s.row, { marginTop: 8, alignItems: 'center' }]}>
            <Text style={[s.hint, { flex: 1, marginTop: 0, paddingHorizontal: 2 }]}>
              {rim.length < 5
                ? `${rim.length} of at least 5 points`
                : !ellipse ? 'No ellipse fits these points yet'
                  : `${rim.length} points, typically ${error < 1 ? 'under 1' : Math.round(error)} px from the line${stray.some(Boolean) ? ' · red ones left out' : ''}`}
            </Text>
            <Button label="Undo" disabled={!rim.length} onPress={() => setRim((l) => l.slice(0, -1))} />
            <Button label="Clear" disabled={!rim.length} onPress={() => setRim([])} />
          </View>
        )}
        <View style={[s.row, { marginTop: 8 }]}>
          <Button label={`Even lighting: ${doLight ? 'on' : 'off'}`} kind={doLight ? 'primary' : 'plain'}
            style={{ flex: 1 }} onPress={() => setDoLight(!doLight)} />
          <Button label={`Restore colours: ${doRestore ? 'on' : 'off'}`} kind={doRestore ? 'primary' : 'plain'}
            style={{ flex: 1 }} onPress={() => setDoRestore(!doRestore)} />
        </View>
        <Text style={s.hint}>
          {valid
            ? 'Even lighting removes shade and dimness. Restore colours brings back a faded or yellowed map.'
            : shape === 'corners'
              ? 'The corners are crossed over. Keep them in order: top-left, top-right, bottom-right, bottom-left.'
              : rim.length < 5 ? 'Eight or so points, spread right round, give a steadier fit than five.' : 'Those points do not make an ellipse. Spread them round the rim.'}
        </Text>
        <View style={[s.row, { marginTop: 10 }]}>
          <Button label="Cancel" style={{ flex: 1 }} onPress={props.onCancel} />
          <Button label="Apply" kind="primary" style={{ flex: 1 }} disabled={busy || !valid || (!doStraighten && !doRestore && !doLight)} onPress={apply} />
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
  dot: { width: 16, height: 16, borderRadius: 8, borderWidth: 3 },
  busy: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, backgroundColor: 'rgba(16,24,40,0.55)', alignItems: 'center', justifyContent: 'center', gap: 10 },
  busyText: { color: '#fff', fontSize: 15, fontWeight: '600' },
  panel: { backgroundColor: colors.card, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.line },
  row: { flexDirection: 'row', gap: 8, paddingHorizontal: 14 },
});
