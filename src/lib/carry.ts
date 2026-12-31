import type { ControlPoint, From, MapDoc, Px } from './types';

/**
 * A map gets a new picture of the same board: cut to size, larger, whitened. Everything measured on the old one is carried
 * over, so that a map can be placed while its final picture is still being made.
 */
export function carry(m: MapDoc, to: From): Pick<MapDoc, 'controlPoints' | 'nodes' | 'roads' | 'outline' | 'here' | 'walls' | 'metersPerPx' | 'ring' | 'sheet' | 'from'> {
  // Without a record the old picture is the whole straightened photo, at whatever size.
  const was = m.from ?? { x: 0, y: 0, k: m.width / to.w, w: to.w }, r = to.w / was.w, k = (to.k * r) / was.k;
  const at = (p: Px): Px => ({ x: ((p.x / was.k + was.x) * r - to.x) * to.k, y: ((p.y / was.k + was.y) * r - to.y) * to.k }), pins = (l: ControlPoint[]) => l.map((c) => ({ ...c, px: at(c.px) }));
  return {
    controlPoints: pins(m.controlPoints), nodes: m.nodes.map((n) => ({ ...n, ...at(n) })),
    roads: m.roads && { pins: pins(m.roads.pins), reach: m.roads.reach * k, noise: m.roads.noise * k },
    outline: m.outline?.map(at), here: m.here && at(m.here), ring: m.ring?.map(at), walls: m.walls?.map(at), metersPerPx: m.metersPerPx && m.metersPerPx / k,
    sheet: m.sheet && { ...m.sheet, spots: m.sheet.spots.map(at) }, from: to,
  };
}
