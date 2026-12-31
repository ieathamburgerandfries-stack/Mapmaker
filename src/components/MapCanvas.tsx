import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Image, LayoutChangeEvent, PixelRatio, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import { tilesFor } from '../lib/tiling';
import type { Px } from '../lib/types';
import { useTiles } from '../tiles';
import { colors } from '../ui';

export type MapCanvasHandle = {
  /** Scrolls so that this image point sits in the middle of the view. */
  centerOn(p: Px, minZoom?: number): void;
  /** The image point in the middle of the view. */
  center(): Px;
};

type Props = {
  uri: string;
  width: number;
  height: number;
  /** `k` = image pixels per screen pixel at the current zoom (for hit-testing). */
  onTap?: (p: Px, k: number) => void;
  /** Count taps just outside the picture as taps on its edge, for marking corners that lie right on it. */
  edges?: boolean;
  /** Open here, at this zoom (1 = whole map), instead of on the whole map. */
  start?: { p: Px; zoom: number } | null;
  /**
   * SVG content drawn over the map, in image-pixel coordinates. Multiply sizes
   * by `k` to keep markers and line widths the same size on screen at any zoom.
   */
  children?: (k: number) => React.ReactNode;
};

const MIN_ZOOM = 0.6;
const MAX_ZOOM = 16;

/** The picture as laid out (w x h), `fit` screen points to a pixel of it, in a view of bw x bh. */
type Geom = { fit: number; w: number; h: number; bw: number; bh: number };
type Place = { s: number; x: number; y: number };

/** Keeps at least a strip of the map on screen, so that it cannot be lost. */
function kept(g: Geom, { s, x, y }: Place): Place {
  'worklet';
  const keep = 60, left = x + (g.w / 2) * (1 - s), top = y + (g.h / 2) * (1 - s);
  if (left > g.bw - keep) x -= left - (g.bw - keep);
  if (left + s * g.w < keep) x += keep - (left + s * g.w);
  if (top > g.bh - keep) y -= top - (g.bh - keep);
  if (top + s * g.h < keep) y += keep - (top + s * g.h);
  return { s, x, y };
}
/** View point -> point in the unscaled picture layout. */
function toLocal(g: Geom, { s, x, y }: Place, vx: number, vy: number) {
  'worklet';
  return { x: (vx - x - g.w / 2) / s + g.w / 2, y: (vy - y - g.h / 2) / s + g.h / 2 };
}
/** Zoom `s`, with picture-layout point `l` held under view point (vx, vy). */
function about(g: Geom, s: number, l: { x: number; y: number }, vx: number, vy: number): Place {
  'worklet';
  s = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, s));
  return kept(g, { s, x: vx - g.w / 2 - s * (l.x - g.w / 2), y: vy - g.h / 2 - s * (l.y - g.h / 2) });
}

/**
 * A pannable, pinch-zoomable picture with an SVG overlay.
 *
 * Fingers are followed on the phone's own drawing thread, so the map moves smoothly also while the app is busy. The picture
 * is laid out to fit the view, then moved with a translate + scale transform (scale is about the picture's centre, which
 * is what the `w / 2` terms above account for).
 */
export const MapCanvas = forwardRef<MapCanvasHandle, Props>(function MapCanvas(
  { uri, width, height, onTap, edges, start, children },
  ref,
) {
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  /** Where the map came to rest: what is drawn over it is drawn anew for that. */
  const [{ rest, last }, setRests] = useState<{ rest: Place; /** The size before this one. */ last: number }>({ rest: { s: 1, x: 0, y: 0 }, last: 1 });
  const rested = useCallback((p: Place) => setRests((r) => ({ rest: p, last: Math.abs(p.s / r.rest.s - 1) > 0.01 ? r.rest.s : r.last })), []);

  // The picture is laid out once, to fit the view as first measured. Later size
  // changes (the bottom panel growing, the keyboard opening) must not reset the
  // user's pan and zoom, so they only move the edges used for clamping.
  const [first, setFirst] = useState<{ w: number; h: number } | null>(null);
  if (box && !first) setFirst(box);
  const fit = first ? Math.min(first.w / width, first.h / height) : 1;
  const g = useMemo<Geom>(() => ({ fit, w: width * fit, h: height * fit, bw: box?.w ?? 0, bh: box?.h ?? 0 }), [fit, width, height, box]);
  const geom = useSharedValue<Geom>(g), at = useSharedValue<Place>({ s: 1, x: 0, y: 0 });
  /** The same, for this side: asking the drawing thread takes time. */
  const here = useRef<Place>({ s: 1, x: 0, y: 0 });
  const startRef = useRef(start); // only the opening view: later changes are the user's own
  const tapRef = useRef(onTap);
  useEffect(() => { tapRef.current = onTap; });
  useEffect(() => { geom.value = g; }, [g, geom]);

  const api = useMemo(() => {
    const go = (p: Place, glide = false) => { here.current = p; at.value = glide ? withTiming(p, { duration: 180 }) : p; rested(p); };
    return {
      go,
      zoomBy: (g: Geom, factor: number) => go(about(g, here.current.s * factor, toLocal(g, here.current, g.bw / 2, g.bh / 2), g.bw / 2, g.bh / 2)),
      /** The whole map, centred in the space there is now. */
      showAll: (g: Geom) => { const s = Math.max(MIN_ZOOM, Math.min(g.bw / g.w, g.bh / g.h)); go({ s, x: (g.bw - g.w) / 2, y: (g.bh - g.h) / 2 }); },
    };
  }, [at, rested]);

  // Start with the whole map centred.
  useEffect(() => {
    if (!first) return;
    const whole: Geom = { fit, w: width * fit, h: height * fit, bw: first.w, bh: first.h }, o = startRef.current;
    api.go(o ? about(whole, o.zoom, { x: o.p.x * fit, y: o.p.y * fit }, first.w / 2, first.h / 2) : { s: 1, x: (first.w - width * fit) / 2, y: (first.h - height * fit) / 2 });
  }, [first, width, height, fit, api]);

  useImperativeHandle(ref, () => ({
    center() { const l = toLocal(g, here.current, g.bw / 2, g.bh / 2); return { x: l.x / g.fit, y: l.y / g.fit }; },
    centerOn(p, minZoom) { api.go(about(g, Math.max(here.current.s, minZoom ?? 0), { x: p.x * g.fit, y: p.y * g.fit }, g.bw / 2, g.bh / 2), true); },
  }));

  const slack = edges ? 40 : 0;
  const gesture = useMemo(() => {
    const settled = (p: Place) => { here.current = p; rested(p); };
    const tapped = (vx: number, vy: number, p: Place, g: Geom) => {
      const l = toLocal(g, p, vx, vy), W = g.w / g.fit, H = g.h / g.fit, off = slack / (g.fit * p.s), x = l.x / g.fit, y = l.y / g.fit;
      if (x < -off || y < -off || x > W + off || y > H + off) return;
      tapRef.current?.({ x: Math.min(W, Math.max(0, x)), y: Math.min(H, Math.max(0, y)) }, 1 / (g.fit * p.s));
    };
    const pan = Gesture.Pan().minDistance(8).averageTouches(true)
      .onStart(() => { 'worklet'; cancelAnimation(at); })
      .onChange((e) => { 'worklet'; at.value = kept(geom.value, { s: at.value.s, x: at.value.x + e.changeX, y: at.value.y + e.changeY }); })
      .onFinalize(() => { 'worklet'; scheduleOnRN(settled, at.value); });
    const pinch = Gesture.Pinch()
      .onStart(() => { 'worklet'; cancelAnimation(at); })
      .onChange((e) => { 'worklet'; at.value = about(geom.value, at.value.s * e.scaleChange, toLocal(geom.value, at.value, e.focalX, e.focalY), e.focalX, e.focalY); })
      .onFinalize(() => {
        'worklet';
        // Squeezed smaller than the whole map: back to the whole map, in the middle.
        const g = geom.value, all = Math.max(MIN_ZOOM, Math.min(1, g.bw / g.w, g.bh / g.h)), to = at.value.s < all ? { s: all, x: (g.bw - g.w) / 2, y: (g.bh - g.h) / 2 } : at.value;
        if (to !== at.value) at.value = withTiming(to, { duration: 180 });
        scheduleOnRN(settled, to);
      });
    const one = Gesture.Tap().maxDuration(500).maxDistance(8)
      .onEnd((e, ok) => { 'worklet'; if (ok) scheduleOnRN(tapped, e.x, e.y, at.value, geom.value); });
    return Gesture.Simultaneous(pan, pinch, one);
  }, [at, geom, slack, rested]);

  const moved = useAnimatedStyle(() => ({ transform: [{ translateX: at.value.x }, { translateY: at.value.y }, { scale: at.value.s }] }));
  // The overlay is as large as the view (and a bit), not as the zoomed map, so that its lines are sharp at any zoom. While
  // fingers move the map it is moved along, as it is.
  const mx = Math.round(g.bw * 0.3), my = Math.round(g.bh * 0.3), S = rest.s * g.fit, left = rest.x + (g.w / 2) * (1 - rest.s), top = rest.y + (g.h / 2) * (1 - rest.s);
  const along = useAnimatedStyle(() => {
    const p = at.value, r = p.s / rest.s, cx = g.bw / 2, cy = g.bh / 2;
    return { transform: [{ translateX: p.x + (g.w / 2) * (1 - p.s) - r * left - cx + r * cx }, { translateY: p.y + (g.h / 2) * (1 - p.s) - r * top - cy + r * cy }, { scale: r }] };
  }, [rest, g, left, top]);
  const onLayout = (e: LayoutChangeEvent) => {
    const { width: w, height: h } = e.nativeEvent.layout;
    setBox((b) => (b && b.w === w && b.h === h ? b : { w, h }));
  };
  // The picture laid out to fit: right for the whole map, and there at once. Closer by, its squares are drawn over it (see tiles.ts).
  const picture = useMemo(() => <Image source={{ uri }} resizeMode="stretch" resizeMethod="scale" style={{ position: 'absolute', left: 0, top: 0, width: g.w, height: g.h }} />, [uri, g.w, g.h]);
  const ratio = PixelRatio.get(), large = !!first && Math.max(width, height) > 1.25 * ratio * Math.max(g.w, g.h);
  const [tiles, aim] = useTiles(uri, width, height, large);
  const squares = tiles && rest.s > 1.05 ? tilesFor(tiles.levels, S, left, top, { x0: -mx / 2, y0: -my / 2, x1: g.bw + mx / 2, y1: g.bh + my / 2 }, ratio) : [];
  // An iPhone reads a picture for the size it is first shown at, and never again when it is shown larger: enlarged, it only gets
  // blurred. So each size on the screen gets pictures of its own (`key`), over those of the size before while they are being read.
  const sizeOf = (s: number, f: number) => Math.min(1, (s * g.fit * ratio) / f).toFixed(3), levelAt = (s: number) => (tiles ? tilesFor(tiles.levels, s * g.fit, 0, 0, { x0: 0, y0: 0, x1: 1, y1: 1 }, ratio)[0]?.level ?? 0 : 0), before = levelAt(last);
  const under = tiles && rest.s > 1.05 && last > 1.05 && (before !== levelAt(rest.s) || sizeOf(last, tiles.levels[before].f) !== sizeOf(rest.s, tiles.levels[before].f)) ? tilesFor(tiles.levels, S, left, top, { x0: 0, y0: 0, x1: g.bw, y1: g.bh }, ratio, before) : [];
  const inView = squares.filter((t) => t.left < g.bw && t.top < g.bh && t.left + t.width > 0 && t.top + t.height > 0), blurred = inView.some((t) => !tiles!.uris[t.level][t.n]), level = squares[0]?.level ?? 0, wanted = [...inView, ...squares].map((t) => t.n).join();
  // Until the squares are there, or should they fail: the whole picture once more, read for this size, as far as memory allows.
  const c = Math.min(rest.s, Math.max(1, Math.sqrt(12e6 / (g.w * g.h * ratio * ratio || 1)))), W = g.w * c, T = g.h * c, up = rest.s / c;
  const whole = (blurred || !tiles) && <Image key={`whole ${c.toFixed(2)}`} source={{ uri }} resizeMode="stretch" resizeMethod="scale" fadeDuration={0} style={{ position: 'absolute', left: left + (g.w * rest.s - W) / 2, top: top + (g.h * rest.s - T) / 2, width: W, height: T, transform: [{ scale: up }] }} />;
  useEffect(() => { if (wanted) aim(level, wanted.split(',').map(Number)); }, [aim, level, wanted]);

  return (
    <View style={styles.wrap}>
      <GestureDetector gesture={gesture}>
        <View style={[styles.surface, webNoBrowserGestures]} onLayout={onLayout} collapsable={false}>
        {first && (
          <Animated.View style={[{ position: 'absolute', left: 0, top: 0, width: g.w, height: g.h, pointerEvents: 'none' }, moved]}>
            {picture}
          </Animated.View>
        )}
        {large && rest.s > 1.05 && (
          <Animated.View style={[{ position: 'absolute', left: 0, top: 0, width: g.bw, height: g.bh, pointerEvents: 'none' }, along]}>
            {whole}
            {[...under.map((t) => ({ t, s: last })), ...squares.map((t) => ({ t, s: rest.s }))].map(({ t, s }) => {
              const src = tiles!.uris[t.level][t.n];
              return src && <Image key={`${t.key} ${sizeOf(s, tiles!.levels[t.level].f)}`} source={{ uri: src }} resizeMode="stretch" resizeMethod="scale" fadeDuration={0} style={{ position: 'absolute', left: t.left, top: t.top, width: t.width, height: t.height }} />;
            })}
          </Animated.View>
        )}
        {first && children && (
          <Animated.View style={[{ position: 'absolute', left: -mx, top: -my, width: g.bw + 2 * mx, height: g.bh + 2 * my, pointerEvents: 'none' }, along]}>
            <Svg width={g.bw + 2 * mx} height={g.bh + 2 * my} viewBox={`${(-mx - left) / S} ${(-my - top) / S} ${(g.bw + 2 * mx) / S} ${(g.bh + 2 * my) / S}`}>
              {children(1 / S)}
            </Svg>
          </Animated.View>
        )}
        </View>
      </GestureDetector>
      {blurred && <View style={styles.wait}><Text style={styles.waitText}>{tiles?.error ? `Cannot be shown sharper: ${tiles.error}` : 'Sharpening…'}</Text></View>}
      {/* Two fingers zoom. A computer has a mouse instead, so only there: buttons. */}
      {Platform.OS === 'web' && <View style={styles.zoom}>
        <Pressable accessibilityLabel="Zoom in" style={styles.zoomBtn} onPress={() => api.zoomBy(g, 1.6)}>
          <Text style={styles.zoomText}>+</Text>
        </Pressable>
        <View style={{ height: 1, backgroundColor: colors.line }} />
        <Pressable accessibilityLabel="Zoom out" style={styles.zoomBtn} onPress={() => api.zoomBy(g, 1 / 1.6)}>
          <Text style={styles.zoomText}>−</Text>
        </Pressable>
        <View style={{ height: 1, backgroundColor: colors.line }} />
        <Pressable accessibilityLabel="Show the whole map" style={styles.zoomBtn} onPress={() => api.showAll(g)}>
          <Text style={[styles.zoomText, { fontSize: 13, lineHeight: 18, fontWeight: '600' }]}>Fit</Text>
        </Pressable>
      </View>}
    </View>
  );
});

/** In a browser, stop the page itself from scrolling or zooming under the map. */
const webNoBrowserGestures =
  Platform.OS === 'web' ? ({ touchAction: 'none', userSelect: 'none' } as object) : null;

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  surface: { flex: 1, overflow: 'hidden', backgroundColor: '#fff' },
  zoom: {
    position: 'absolute', right: 12, top: 12, borderRadius: 10, backgroundColor: colors.card,
    borderWidth: 1, borderColor: colors.line, overflow: 'hidden',
  },
  wait: { position: 'absolute', alignSelf: 'center', bottom: 12, maxWidth: '80%', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14, backgroundColor: 'rgba(31,41,51,0.8)', pointerEvents: 'none' },
  waitText: { color: '#fff', fontSize: 13, fontWeight: '600' },
  zoomBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  zoomText: { fontSize: 24, lineHeight: 28, color: colors.ink },
});
