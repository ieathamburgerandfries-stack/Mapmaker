import React, { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import {
  Animated,
  GestureResponderEvent,
  Image,
  LayoutChangeEvent,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Svg from 'react-native-svg';

import type { Px } from '../lib/types';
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
/** Two taps this close in time (ms) and place (points) are a double tap. */
const DOUBLE_MS = 280, DOUBLE_NEAR = 30;

/**
 * A pannable, pinch-zoomable picture with an SVG overlay.
 *
 * Built on React Native's own PanResponder and Animated so it needs no extra
 * native modules. The picture is laid out to fit the view, then moved with a
 * translate + scale transform (scale is about the picture's centre, which is
 * what the `c` terms below account for).
 */
export const MapCanvas = forwardRef<MapCanvasHandle, Props>(function MapCanvas(
  { uri, width, height, onTap, edges, start, children },
  ref,
) {
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState(1);

  const scale = useRef(new Animated.Value(1)).current;
  const tx = useRef(new Animated.Value(0)).current;
  const ty = useRef(new Animated.Value(0)).current;
  const cur = useRef({ s: 1, x: 0, y: 0 });
  const container = useRef<React.ComponentRef<typeof View>>(null);
  const pageOrigin = useRef({ x: 0, y: 0 });

  // The picture is laid out once, to fit the view as first measured. Later size
  // changes (the bottom panel growing, the keyboard opening) must not reset the
  // user's pan and zoom, so they only move the edges used for clamping.
  const [first, setFirst] = useState<{ w: number; h: number } | null>(null);
  if (box && !first) setFirst(box);
  const fit = first ? Math.min(first.w / width, first.h / height) : 1;
  const geom = useRef({ fit, w: 0, h: 0, bw: 0, bh: 0 });
  geom.current = { fit, w: width * fit, h: height * fit, bw: box?.w ?? 0, bh: box?.h ?? 0 };
  const startRef = useRef(start); // only the opening view: later changes are the user's own
  const tapRef = useRef(onTap);
  tapRef.current = onTap;
  const slackRef = useRef(0);
  slackRef.current = edges ? 40 : 0;

  const api = useMemo(() => {
    const apply = (s: number, x: number, y: number) => {
      const g = geom.current;
      // Keep at least a strip of the map on screen so it cannot be lost.
      const keep = 60;
      const left = (v: number) => v + (g.w / 2) * (1 - s);
      const top = (v: number) => v + (g.h / 2) * (1 - s);
      if (left(x) > g.bw - keep) x -= left(x) - (g.bw - keep);
      if (left(x) + s * g.w < keep) x += keep - (left(x) + s * g.w);
      if (top(y) > g.bh - keep) y -= top(y) - (g.bh - keep);
      if (top(y) + s * g.h < keep) y += keep - (top(y) + s * g.h);
      cur.current = { s, x, y };
      scale.setValue(s);
      tx.setValue(x);
      ty.setValue(y);
    };
    /** View point (relative to the container) -> point in the unscaled picture layout. */
    const toLocal = (vx: number, vy: number) => {
      const { s, x, y } = cur.current;
      const g = geom.current;
      return { x: (vx - x - g.w / 2) / s + g.w / 2, y: (vy - y - g.h / 2) / s + g.h / 2 };
    };
    /** Sets zoom `s` while holding picture-layout point `local` under view point (vx, vy). */
    const zoomAbout = (s: number, local: Px, vx: number, vy: number) => {
      const g = geom.current;
      s = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, s));
      apply(s, vx - g.w / 2 - s * (local.x - g.w / 2), vy - g.h / 2 - s * (local.y - g.h / 2));
    };
    const zoomBy = (factor: number) => {
      const g = geom.current;
      zoomAbout(cur.current.s * factor, toLocal(g.bw / 2, g.bh / 2), g.bw / 2, g.bh / 2);
      setZoom(cur.current.s);
    };
    /** Glides to zoom `s` with `local` held under (vx, vy). */
    const glide = (s: number, local: Px, vx: number, vy: number) => {
      const from = cur.current.s, t0 = Date.now();
      const step = () => {
        const t = Math.min(1, (Date.now() - t0) / 180);
        zoomAbout(from * (s / from) ** t, local, vx, vy);
        if (t < 1) requestAnimationFrame(step); else setZoom(cur.current.s);
      };
      step();
    };
    /** The whole map, centred in the space there is now. */
    const showAll = () => {
      const g = geom.current;
      apply(Math.min(g.bw / g.w, g.bh / g.h), 0, 0);
      const { s } = cur.current;
      apply(s, (g.bw - g.w) / 2, (g.bh - g.h) / 2);
      setZoom(s);
    };
    return { apply, toLocal, zoomAbout, zoomBy, glide, showAll };
  }, [scale, tx, ty]);

  // Start with the whole map centred.
  useEffect(() => {
    if (!first) return;
    api.apply(1, (first.w - width * fit) / 2, (first.h - height * fit) / 2);
    setZoom(1);
    const at = startRef.current;
    if (at) {
      api.zoomAbout(at.zoom, { x: at.p.x * fit, y: at.p.y * fit }, first.w / 2, first.h / 2);
      setZoom(at.zoom);
    }
  }, [first, width, height, fit, api]);

  useImperativeHandle(ref, () => ({
    center() {
      const g = geom.current, l = api.toLocal(g.bw / 2, g.bh / 2);
      return { x: l.x / g.fit, y: l.y / g.fit };
    },
    centerOn(p, minZoom) {
      const g = geom.current;
      const s = Math.max(cur.current.s, minZoom ?? 0);
      api.zoomAbout(s, { x: p.x * g.fit, y: p.y * g.fit }, g.bw / 2, g.bh / 2);
      setZoom(cur.current.s);
    },
  }));

  const pan = useMemo(() => {
    const g = {
      fingers: 0,
      startS: 1, startX: 0, startY: 0,
      x0: 0, y0: 0, d0: 1,
      focal: { x: 0, y: 0 },
      downX: 0, downY: 0, downAt: 0,
      moved: false,
    };
    // A single tap waits a moment, in case it is the first half of a double tap.
    let waiting: { timer: ReturnType<typeof setTimeout>; run: () => void; x: number; y: number } | null = null;
    const rel = (t: { pageX: number; pageY: number }) => ({
      x: t.pageX - pageOrigin.current.x,
      y: t.pageY - pageOrigin.current.y,
    });
    /** (Re)starts tracking whenever the number of fingers on screen changes. */
    const begin = (e: GestureResponderEvent) => {
      const t = e.nativeEvent.touches;
      g.fingers = Math.min(t.length, 2);
      g.startS = cur.current.s;
      g.startX = cur.current.x;
      g.startY = cur.current.y;
      if (t.length >= 2) {
        const a = rel(t[0]), b = rel(t[1]);
        g.d0 = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
        g.focal = api.toLocal((a.x + b.x) / 2, (a.y + b.y) / 2);
        g.moved = true; // a two-finger gesture is never a tap
      } else if (t.length === 1) {
        g.x0 = t[0].pageX;
        g.y0 = t[0].pageY;
      }
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        container.current?.measure((_x, _y, _w, _h, px, py) => {
          if (typeof px === 'number') pageOrigin.current = { x: px, y: py };
        });
        g.moved = false;
        g.downAt = Date.now();
        g.downX = e.nativeEvent.pageX;
        g.downY = e.nativeEvent.pageY;
        begin(e);
      },
      onPanResponderMove: (e) => {
        const t = e.nativeEvent.touches;
        if (Math.min(t.length, 2) !== g.fingers) return begin(e);
        if (t.length >= 2) {
          const a = rel(t[0]), b = rel(t[1]);
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          api.zoomAbout(g.startS * (d / g.d0), g.focal, (a.x + b.x) / 2, (a.y + b.y) / 2);
        } else if (t.length === 1) {
          const dx = t[0].pageX - g.x0, dy = t[0].pageY - g.y0;
          if (Math.hypot(t[0].pageX - g.downX, t[0].pageY - g.downY) > 8) g.moved = true;
          if (g.moved) api.apply(g.startS, g.startX + dx, g.startY + dy);
        }
      },
      onPanResponderRelease: () => {
        setZoom(cur.current.s);
        if (g.moved || Date.now() - g.downAt > 500) return;
        const geo = geom.current;
        const vx = g.downX - pageOrigin.current.x, vy = g.downY - pageOrigin.current.y, l = api.toLocal(vx, vy);
        if (waiting) {
          const w = waiting;
          clearTimeout(w.timer);
          waiting = null;
          if (Math.hypot(w.x - g.downX, w.y - g.downY) < DOUBLE_NEAR) {
            // Double tap: closer, and closer again; from close up, back to the whole map.
            if (cur.current.s > 6) api.showAll(); else api.glide(cur.current.s * 2.5, l, vx, vy);
            return;
          }
          w.run(); // two quick taps in different places are two taps
        }
        const W = geo.w / geo.fit, H = geo.h / geo.fit, off = slackRef.current / (geo.fit * cur.current.s);
        const p = { x: l.x / geo.fit, y: l.y / geo.fit };
        if (p.x < -off || p.y < -off || p.x > W + off || p.y > H + off) return;
        p.x = Math.min(W, Math.max(0, p.x)); p.y = Math.min(H, Math.max(0, p.y));
        const k = 1 / (geo.fit * cur.current.s), run = () => { waiting = null; tapRef.current?.(p, k); };
        waiting = { timer: setTimeout(run, DOUBLE_MS), run, x: g.downX, y: g.downY };
      },
    });
  }, [api]);

  const onLayout = (e: LayoutChangeEvent) => {
    const { width: w, height: h } = e.nativeEvent.layout;
    setBox((b) => (b && b.w === w && b.h === h ? b : { w, h }));
    container.current?.measure((_x, _y, _w, _h, px, py) => {
      if (typeof px === 'number') pageOrigin.current = { x: px, y: py };
    });
  };

  const g = geom.current;
  return (
    <View style={styles.wrap}>
      <View ref={container} style={[styles.surface, webNoBrowserGestures]} onLayout={onLayout} {...pan.panHandlers}>
        {first && (
          <Animated.View
            style={{
              position: 'absolute', left: 0, top: 0, width: g.w, height: g.h,
              pointerEvents: 'none',
              transform: [{ translateX: tx }, { translateY: ty }, { scale }],
            }}>
            {/* Laid out at its full size and scaled down to fit: phones keep only as many pixels as a
                picture's layout asks for, so one laid out small would be a blur when zoomed into. */}
            <Image source={{ uri }} resizeMode="stretch" resizeMethod="scale"
              style={{ position: 'absolute', left: (g.w - width) / 2, top: (g.h - height) / 2, width, height, transform: [{ scale: fit }] }} />
            <Svg style={StyleSheet.absoluteFill} width={g.w} height={g.h} viewBox={`0 0 ${width} ${height}`}>
              {children?.(1 / (fit * zoom))}
            </Svg>
          </Animated.View>
        )}
      </View>
      <View style={styles.zoom}>
        <Pressable accessibilityLabel="Zoom in" style={styles.zoomBtn} onPress={() => api.zoomBy(1.6)}>
          <Text style={styles.zoomText}>+</Text>
        </Pressable>
        <View style={{ height: 1, backgroundColor: colors.line }} />
        <Pressable accessibilityLabel="Zoom out" style={styles.zoomBtn} onPress={() => api.zoomBy(1 / 1.6)}>
          <Text style={styles.zoomText}>−</Text>
        </Pressable>
        <View style={{ height: 1, backgroundColor: colors.line }} />
        <Pressable accessibilityLabel="Show the whole map" style={styles.zoomBtn} onPress={api.showAll}>
          <Text style={[styles.zoomText, { fontSize: 13, lineHeight: 18, fontWeight: '600' }]}>Fit</Text>
        </Pressable>
      </View>
    </View>
  );
});

/** In a browser, stop the page itself from scrolling or zooming under the map. */
const webNoBrowserGestures =
  Platform.OS === 'web' ? ({ touchAction: 'none', userSelect: 'none' } as object) : null;

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  surface: { flex: 1, overflow: 'hidden', backgroundColor: '#dde1e7' },
  zoom: {
    position: 'absolute', right: 12, top: 12, borderRadius: 10, backgroundColor: colors.card,
    borderWidth: 1, borderColor: colors.line, overflow: 'hidden',
  },
  zoomBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  zoomText: { fontSize: 24, lineHeight: 28, color: colors.ink },
});
