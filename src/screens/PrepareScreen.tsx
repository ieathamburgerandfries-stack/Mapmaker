import React, { useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Image, LayoutChangeEvent, PanResponder, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Polygon } from 'react-native-svg';

import { loadPixels, savePixels } from '../imageio';
import { isConvexQuad, rectifiedSize, straighten } from '../lib/homography';
import { enhance } from '../lib/raster';
import type { Px } from '../lib/types';
import { newId } from '../store';
import { Button, colors, notify } from '../ui';

export type Prepared = { image: string; width: number; height: number };

/** Longest side, in pixels, of a picture after it has been straightened or restored. */
const WORK_EDGE = 1400;
const HANDLE = 44;

/**
 * Optional clean-up before a picture becomes a map:
 *  - Straighten: drag four handles onto the map's corners; the picture is
 *    re-projected as if photographed square-on.
 *  - Restore colours: undo fading and colour cast.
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
  const [doStraighten, setDoStraighten] = useState(true);
  const [doRestore, setDoRestore] = useState(false);
  const [busy, setBusy] = useState(false);
  // Corners in picture pixels: top-left, top-right, bottom-right, bottom-left.
  const [quad, setQuad] = useState<Px[]>(() => {
    const mx = width * 0.08, my = height * 0.08;
    return [{ x: mx, y: my }, { x: width - mx, y: my }, { x: width - mx, y: height - my }, { x: mx, y: height - my }];
  });

  const fit = box ? Math.min(box.w / width, box.h / height) : 1;
  const ox = box ? (box.w - width * fit) / 2 : 0;
  const oy = box ? (box.h - height * fit) / 2 : 0;
  // The drag handlers are created once but need the latest zoom and corner positions; they
  // read them through this ref, and only inside touch callbacks, never while rendering.
  /* eslint-disable react-hooks/refs */
  const live = useRef({ fit, quad });
  live.current = { fit, quad };

  const handles = useMemo(
    () =>
      [0, 1, 2, 3].map((i) => {
        let start: Px = { x: 0, y: 0 };
        return PanResponder.create({
          onStartShouldSetPanResponder: () => true,
          onPanResponderGrant: () => { start = live.current.quad[i]; },
          onPanResponderMove: (_e, g) => {
            const f = live.current.fit;
            const p = {
              x: Math.max(0, Math.min(width, start.x + g.dx / f)),
              y: Math.max(0, Math.min(height, start.y + g.dy / f)),
            };
            setQuad((q) => q.map((v, k) => (k === i ? p : v)));
          },
        });
      }),
    [width, height],
  );
  /* eslint-enable react-hooks/refs */

  const valid = !doStraighten || isConvexQuad(quad);

  async function apply() {
    setBusy(true);
    try {
      const { raster, scale } = await loadPixels(uri, width, height, WORK_EDGE);
      let out = raster;
      if (doStraighten) {
        const q = quad.map((p) => ({ x: p.x / scale, y: p.y / scale }));
        const flat = straighten(raster, q, rectifiedSize(q));
        if (!flat) throw new Error('Those corners cannot be straightened. Place them on the four corners of the map, in order.');
        out = flat;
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
        {doStraighten
          ? 'Drag the four handles onto the corners of the map. It will be flattened as if photographed square-on.'
          : 'Photographed square-on already? Leave straightening off.'}
      </Text>

      <View style={s.stage} onLayout={(e: LayoutChangeEvent) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
        {box && (
          <>
            <Image source={{ uri }} resizeMode="stretch"
              style={{ position: 'absolute', left: ox, top: oy, width: width * fit, height: height * fit }} />
            {doStraighten && (
              <>
                <Svg style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]} width={box.w} height={box.h}>
                  <Polygon
                    points={quad.map((p) => `${ox + p.x * fit},${oy + p.y * fit}`).join(' ')}
                    fill="rgba(26,115,232,0.12)" stroke={valid ? colors.accent : colors.danger} strokeWidth={2.5} />
                </Svg>
                {quad.map((p, i) => (
                  <View key={i} {...handles[i].panHandlers} accessibilityLabel={`Corner ${i + 1}`}
                    style={[s.handle, { left: ox + p.x * fit - HANDLE / 2, top: oy + p.y * fit - HANDLE / 2 }]}>
                    <View style={[s.knob, !valid && { borderColor: colors.danger }]} />
                  </View>
                ))}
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
          <Button label={`Straighten: ${doStraighten ? 'on' : 'off'}`} kind={doStraighten ? 'primary' : 'plain'}
            style={{ flex: 1 }} onPress={() => setDoStraighten(!doStraighten)} />
          <Button label={`Restore colours: ${doRestore ? 'on' : 'off'}`} kind={doRestore ? 'primary' : 'plain'}
            style={{ flex: 1 }} onPress={() => setDoRestore(!doRestore)} />
        </View>
        <Text style={s.hint}>
          {valid
            ? 'Restore colours brings back a faded or yellowed map.'
            : 'The corners are crossed over. Keep them in order: top-left, top-right, bottom-right, bottom-left.'}
        </Text>
        <View style={[s.row, { marginTop: 10 }]}>
          <Button label="Cancel" style={{ flex: 1 }} onPress={props.onCancel} />
          <Button label="Apply" kind="primary" style={{ flex: 1 }} disabled={busy || !valid || (!doStraighten && !doRestore)} onPress={apply} />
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
  handle: { position: 'absolute', width: HANDLE, height: HANDLE, alignItems: 'center', justifyContent: 'center' },
  knob: { width: 22, height: 22, borderRadius: 11, backgroundColor: '#fff', borderWidth: 4, borderColor: colors.accent },
  busy: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, backgroundColor: 'rgba(16,24,40,0.55)', alignItems: 'center', justifyContent: 'center', gap: 10 },
  busyText: { color: '#fff', fontSize: 15, fontWeight: '600' },
  panel: { backgroundColor: colors.card, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.line },
  row: { flexDirection: 'row', gap: 8, paddingHorizontal: 14 },
});
