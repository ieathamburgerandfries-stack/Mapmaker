import React from 'react';
import { Image, StyleSheet, View } from 'react-native';
import Svg, { Circle, Ellipse as SvgEllipse, Line, Polygon } from 'react-native-svg';

import type { Ellipse } from '../lib/homography';
import type { Px } from '../lib/types';
import { colors } from '../ui';

const SIZE = 156;

/**
 * A magnifying glass over the point being moved: the finger hides the very spot that matters, so
 * it is shown enlarged in a corner of the screen, with the shape's outline drawn over it.
 */
export function Loupe({ uri, width, height, fit, at, stageWidth, quad, ellipse }: {
  uri: string; width: number; height: number;
  /** Screen points per picture pixel in the main view. */
  fit: number;
  /** The point being moved, in picture pixels, and where it is on the stage. */
  at: Px & { sx: number; sy: number };
  stageWidth: number;
  quad?: Px[];
  ellipse?: Ellipse | null;
}) {
  // Enough that one picture pixel is easy to see, within reason for very small or very large pictures.
  const z = fit * Math.max(3, Math.min(8, 1.2 / fit));
  const X = (x: number) => SIZE / 2 + (x - at.x) * z, Y = (y: number) => SIZE / 2 + (y - at.y) * z;
  const left = at.sx < stageWidth / 2 && at.sy < SIZE + 70; // stay out from under the finger
  return (
    <View testID="loupe" style={[s.glass, left ? { right: 8 } : { left: 8 }, { pointerEvents: 'none' }]}>
      <Image source={{ uri }} resizeMode="stretch" style={{ position: 'absolute', left: X(0), top: Y(0), width: width * z, height: height * z }} />
      <Svg style={StyleSheet.absoluteFill} width={SIZE} height={SIZE}>
        {quad && <Polygon points={quad.map((p) => `${X(p.x)},${Y(p.y)}`).join(' ')} fill="none" stroke={colors.accent} strokeWidth={2} opacity={0.8} />}
        {ellipse && (
          <SvgEllipse cx={X(ellipse.cx)} cy={Y(ellipse.cy)} rx={ellipse.a * z} ry={ellipse.b * z}
            transform={`rotate(${(ellipse.angle * 180) / Math.PI} ${X(ellipse.cx)} ${Y(ellipse.cy)})`}
            fill="none" stroke={colors.accent} strokeWidth={2} opacity={0.8} />
        )}
        {[['#fff', 4], [colors.danger, 1.5]].map(([c, w]) => (
          <React.Fragment key={c}>
            {[[-18, 0, -5, 0], [5, 0, 18, 0], [0, -18, 0, -5], [0, 5, 0, 18]].map(([a, b, e, f]) => (
              <Line key={`${a},${b}`} x1={SIZE / 2 + a} y1={SIZE / 2 + b} x2={SIZE / 2 + e} y2={SIZE / 2 + f} stroke={c as string} strokeWidth={w as number} />
            ))}
          </React.Fragment>
        ))}
        <Circle cx={SIZE / 2} cy={SIZE / 2} r={1.5} fill={colors.danger} />
      </Svg>
    </View>
  );
}

const s = StyleSheet.create({
  glass: { position: 'absolute', top: 8, width: SIZE, height: SIZE, borderRadius: SIZE / 2, overflow: 'hidden', borderWidth: 3, borderColor: '#fff', backgroundColor: '#dde1e7' },
});
