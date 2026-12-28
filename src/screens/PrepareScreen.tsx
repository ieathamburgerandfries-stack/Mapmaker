import React, { useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Image, LayoutChangeEvent, PanResponder, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path, Polygon, Polyline } from 'react-native-svg';

import { Loupe } from '../components/Loupe';
import { loadPixels, savePixels } from '../imageio';
import { boardShape, crop, isConvexQuad, rectifiedSize, straighten } from '../lib/homography';
import { enhance, evenLightingAuto, isDark } from '../lib/raster';
import type { Px } from '../lib/types';
import { newId } from '../store';
import { Button, colors, confirmChoice, notify } from '../ui';

export type Prepared = { image: string; width: number; height: number };

/** Longest side, in pixels, of a picture after it has been straightened, restored or cropped. Enough to zoom in on. */
const WORK_EDGE = 2000;

/**
 * Optional clean-up before a picture becomes a map. Two jobs share this screen:
 *  - straighten: drag four handles onto the board's corners and it is re-projected as if
 *    photographed square-on. If the bottom is cut off, the top and two sides are enough.
 *    Even lighting removes shade and dimness; Restore colours undoes fading.
 *  - crop: keep only the part that matters (the map and its legend, not the park rules).
 * The point being moved is shown enlarged in a magnifying glass.
 */
export function PrepareScreen(props: {
  job: 'straighten' | 'crop';
  uri: string;
  width: number;
  height: number;
  /** The photo's 35 mm-equivalent focal length, if it says. */
  lens?: number;
  onDone: (p: Prepared) => void;
  onCancel: () => void;
}) {
  const { uri, width, height, job } = props;
  const cropping = job === 'crop';
  const insets = useSafeAreaInsets();
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  const [reshape, setReshape] = useState(true);
  const [openBottom, setOpenBottom] = useState(false);
  const [wide, setWide] = useState(false);
  const [doLight, setDoLight] = useState(false);
  const [doRestore, setDoRestore] = useState(false);
  const [busy, setBusy] = useState(false);
  const handlesOn = cropping || reshape;
  // Corners in picture pixels: top-left, top-right, bottom-right, bottom-left.
  const [quad, setQuad] = useState<Px[]>(() => {
    const m = cropping ? 0.02 : 0.08, mx = width * m, my = height * m;
    return [{ x: mx, y: my }, { x: width - mx, y: my }, { x: width - mx, y: height - my }, { x: mx, y: height - my }];
  });
  /** Which point is under the finger, while it is. */
  const [held, setHeld] = useState<number | null>(null);
  const lens = props.lens ?? (wide ? 13 : undefined);
  const board = useMemo(
    () => (cropping || !isConvexQuad(quad) ? null : boardShape(quad, width, height, lens, openBottom)),
    [cropping, quad, width, height, lens, openBottom],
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
        // Cropping keeps a true rectangle: the neighbours follow along their shared sides.
        if (cropping && i === (k ^ 1)) return { x: v.x, y: q.y };
        if (cropping && i === 3 - k) return { x: q.x, y: v.y };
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
  }, [width, height, cropping]);
  /* eslint-enable react-hooks/refs */

  const cropW = quad[1].x - quad[0].x, cropH = quad[3].y - quad[0].y;
  const valid = cropping ? cropW > width * 0.05 && cropH > height * 0.05 : !reshape || !!board;

  async function apply() {
    setBusy(true);
    try {
      // Cropping to a small part: read the picture larger, so that part keeps its detail.
      const edge = cropping ? Math.min(4000, WORK_EDGE / Math.max(0.01, Math.max(cropW, cropH) / Math.max(width, height))) : WORK_EDGE;
      const { raster, scale } = await loadPixels(uri, width, height, edge);
      let out = raster;
      if (cropping) out = crop(raster, quad[0].x / scale, quad[0].y / scale, quad[2].x / scale, quad[2].y / scale);
      else if (reshape && board) {
        const q = board.quad.map((p) => ({ x: p.x / scale, y: p.y / scale }));
        // As wide as the board is in the photo at its widest, and as tall as its true shape makes it.
        const w = rectifiedSize(q).w, k = Math.min(1, WORK_EDGE / Math.max(w, w / board.aspect));
        const flat = straighten(raster, q, { w: Math.max(2, Math.round(w * k)), h: Math.max(2, Math.round((w * k) / board.aspect)) }, openBottom);
        if (!flat) throw new Error('Those corners cannot be straightened. Place them on the four corners of the map, in order.');
        out = flat;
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
      <Text style={s.title}>{cropping ? 'Crop' : 'Straighten the picture'}</Text>
      <Text style={s.hint}>
        {cropping
          ? 'Drag the corners to keep only the map and its legend.'
          : !reshape
            ? 'Photographed square-on already? Leave the shape as it is.'
            : openBottom
              ? 'Top handles: the board\'s top corners. Bottom handles: anywhere further down its left and right edges, as low as you can still see them.'
              : 'Drag the four handles onto the corners of the board. It will be flattened as if photographed square-on.'}
      </Text>

      <View style={s.stage} onLayout={(e: LayoutChangeEvent) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
        {box && (
          <>
            <Image source={{ uri }} resizeMode="stretch"
              style={{ position: 'absolute', left: ox, top: oy, width: width * fit, height: height * fit }} />
            {handlesOn && (
              <>
                <Svg style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]} width={box.w} height={box.h}>
                  {cropping ? (
                    <Path fill="rgba(16,24,40,0.55)" fillRule="evenodd"
                      d={`M${ox} ${oy}h${width * fit}v${height * fit}h${-width * fit}z M${ox + quad[0].x * fit} ${oy + quad[0].y * fit}h${cropW * fit}v${cropH * fit}h${-cropW * fit}z`} />
                  ) : openBottom && board ? (
                    // The board as worked out, running off the picture.
                    <Polygon points={line(board.quad)} fill="rgba(26,115,232,0.10)" stroke={colors.accent} strokeWidth={2} strokeDasharray="7 5" />
                  ) : null}
                  {openBottom && !cropping
                    ? <Polyline points={line([quad[3], quad[0], quad[1], quad[2]])} fill="none" stroke={valid ? colors.accent : colors.danger} strokeWidth={2.5} />
                    : <Polygon points={line(quad)} fill={cropping ? 'none' : 'rgba(26,115,232,0.12)'} stroke={valid ? colors.accent : colors.danger} strokeWidth={2.5} />}
                </Svg>
                {quad.map((p, i) => (
                  <View key={i} style={[s.knob, { pointerEvents: 'none' }, { left: ox + p.x * fit - 13, top: oy + p.y * fit - 13 }, !valid && { borderColor: colors.danger }]} />
                ))}
                {/* One sheet over everything takes the touches, so positions are always measured from the same corner. */}
                <View {...drag.panHandlers} style={StyleSheet.absoluteFill} accessibilityLabel="Drag the corners" />
                {held !== null && (
                  <Loupe uri={uri} width={width} height={height} fit={fit} stageWidth={box.w} quad={quad} open={openBottom && !cropping}
                    at={{ ...quad[held], sx: ox + quad[held].x * fit, sy: oy + quad[held].y * fit }} />
                )}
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
        {!cropping && (
          <>
            <View style={s.row}>
              <Button label={`Straighten: ${reshape ? 'on' : 'off'}`} kind={reshape ? 'primary' : 'plain'} style={{ flex: 1 }} onPress={() => setReshape(!reshape)} />
              <Button label={openBottom ? 'Bottom is cut off ✓' : 'Bottom is cut off'} kind={openBottom && reshape ? 'primary' : 'plain'} disabled={!reshape}
                style={{ flex: 1 }} onPress={() => setOpenBottom(!openBottom)} />
            </View>
            <View style={[s.row, { marginTop: 8 }]}>
              <Button label={`Even lighting: ${doLight ? 'on' : 'off'}`} kind={doLight ? 'primary' : 'plain'}
                style={{ flex: 1 }} onPress={() => setDoLight(!doLight)} />
              <Button label={`Restore colours: ${doRestore ? 'on' : 'off'}`} kind={doRestore ? 'primary' : 'plain'}
                style={{ flex: 1 }} onPress={() => setDoRestore(!doRestore)} />
            </View>
            {openBottom && reshape && !props.lens && (
              <View style={[s.row, { marginTop: 8 }]}>
                <Button label={wide ? 'Taken with the 0.5× lens' : 'Taken with the normal lens'} style={{ flex: 1 }} onPress={() => setWide(!wide)} />
              </View>
            )}
          </>
        )}
        <Text style={s.hint}>
          {cropping
            ? valid ? 'The rest is left out. To change your mind, go back and choose the picture again.' : 'That is too small to be a map.'
            : !valid
              ? 'Those corners do not make a board. Keep them in order: top-left, top-right, bottom-right, bottom-left.'
              : openBottom && reshape
                ? 'A sign\'s top is level and its sides are upright, so three edges are enough. The dashed line is where the rest should be.'
                : 'Even lighting removes shade and dimness. Restore colours brings back a faded or yellowed map.'}
        </Text>
        <View style={[s.row, { marginTop: 10 }]}>
          <Button label="Cancel" style={{ flex: 1 }} onPress={props.onCancel} />
          <Button label={cropping ? 'Crop' : 'Apply'} kind="primary" style={{ flex: 1 }} disabled={busy || !valid || (!cropping && !reshape && !doRestore && !doLight)} onPress={apply} />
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
  busy: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, backgroundColor: 'rgba(16,24,40,0.55)', alignItems: 'center', justifyContent: 'center', gap: 10 },
  busyText: { color: '#fff', fontSize: 15, fontWeight: '600' },
  panel: { backgroundColor: colors.card, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.line },
  row: { flexDirection: 'row', gap: 8, paddingHorizontal: 14 },
});
