/** A point on the map image, in image pixels (origin top-left, y down). */
export type Px = { x: number; y: number };

/** A real-world position in WGS84 degrees. */
export type LatLng = { lat: number; lng: number };

/** Ties one spot on the image to one real-world position. */
export type ControlPoint = { id: string; px: Px; geo: LatLng };

/** Walkable network drawn by the user on top of the image. */
export type PathNode = { id: string; x: number; y: number };
export type PathEdge = { a: string; b: string };

export type MapKind = 'outdoor' | 'floorplan';

export type MapDoc = {
  id: string;
  name: string;
  kind: MapKind;
  /** File name inside the app's document directory (native) or a full URI (web). */
  image: string;
  width: number;
  height: number;
  controlPoints: ControlPoint[];
  nodes: PathNode[];
  edges: PathEdge[];
  createdAt: number;
};
