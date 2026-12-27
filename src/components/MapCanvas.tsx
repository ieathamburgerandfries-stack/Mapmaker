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
};

type Props = {
  uri: string;
  width: number;
  height: number;
  /** `k` = image pixels per screen pixel at the current zoom (for hit-testing). */
  onTap?: (p: Px, k: number) => void;
  /**
   * SVG content drawn over the map, in image-pixel coordinates. Multiply sizes
   * by `k` to keep markers and line widths the same size on screen at any zoom.
   */
  children?: (k: number) => React.ReactNode;
};

const MIN_ZOOM = 0.6;
const MAX_ZOOM = 12;

/**
 * A pannable, pinch-zoomable picture with an SVG overlay.
 *
 * Built on React Native's own PanResponder and Animated so it needs no extra
 * native modules. The picture is laid out to fit the view, then moved with a
 * translate + scale transform (scale is about the picture's centre, which is
 * what the `c` terms below account for).
 */
export const MapCanvas = forwardRef<MapCanvasHandle, Props>(function MapCanvas(
  { uri, width, height, onTap, children },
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
  const tapRef = useRef(onTap);
  tapRef.current = onTap;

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
    return { apply, toLocal, zoomAbout, zoomBy };
  }, [scale, tx, ty]);

  // Start with the whole map centred.
  useEffect(() => {
    if (!first) return;
    api.apply(1, (first.w - width * fit) / 2, (first.h - height * fit) / 2);
    setZoom(1);
  }, [first, width, height, fit, api]);

  useImperativeHandle(ref, () => ({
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
        const l = api.toLocal(g.downX - pageOrigin.current.x, g.downY - pageOrigin.current.y);
        const p = { x: l.x / geo.fit, y: l.y / geo.fit };
        if (p.x < 0 || p.y < 0 || p.x > geo.w / geo.fit || p.y > geo.h / geo.fit) return;
        tapRef.current?.(p, 1 / (geo.fit * cur.current.s));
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
            <Image source={{ uri }} style={{ width: g.w, height: g.h }} resizeMode="stretch" />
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
