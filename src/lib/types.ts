/** A point on the map image, in image pixels (origin top-left, y down). */
export type Px = { x: number; y: number };

/** A real-world position in WGS84 degrees. */
export type LatLng = { lat: number; lng: number };

/** Ties one spot on the image to one real-world position. */
export type ControlPoint = { id: string; px: Px; geo: LatLng };

/** Walkable network drawn by the user on top of the image. */
export type PathNode = { id: string; x: number; y: number };
/** `inferred` marks a link the app guessed across a gap (something covering the map), not one it saw. */
export type PathEdge = {
  a: string;
  b: string;
  inferred?: boolean;
  /** Index into MapDoc.routes: which colour-coded route this stretch belongs to. */
  route?: number;
};

/** A pixel p of the straightened photo (`w` wide) is at (p - (x, y)) * k. */
export type From = { x: number; y: number; k: number; w: number };

export type MapKind = 'outdoor' | 'floorplan';

/** A photo as it was chosen. */
export type Upload = {
  image: string; width: number; height: number; lens?: number; takenAt?: LatLng;
  /** It is on the user's own computer; the phone keeps it only as long as the map is made on it. */ sent?: true;
  /** Not a photo, but several already made into one, on a map from before each was kept. */ joined?: true; flat?: boolean; cover?: Px[][];
};

export type MapDoc = {
  id: string;
  name: string;
  kind: MapKind;
  /** Id of the folder this map is filed in, if any. */
  folder?: string;
  /** File name inside the app's document directory (native) or a full URI (web). */
  image: string;
  width: number;
  height: number;
  controlPoints: ControlPoint[];
  nodes: PathNode[];
  edges: PathEdge[];
  /** Footpaths from OpenStreetMap near this map, kept for the alignment check overlay. */
  osm?: LatLng[][];
  /** Who drew the building outline in `osm`, if not OpenStreetMap. */
  outlineBy?: 'onemap';
  /** `nodes` and `edges` are the real roads and paths there, fetched once. This is where the map lay then. Without it they were drawn by an earlier version. */
  ways?: string;
  /** Colours of the route types found on this map (red, green, blue 0..255), as picked during detection. */
  routes?: [number, number, number][];
  /** Direction of north on the picture, radians, measured like Math.atan2(dy, dx) with y down. Up is -PI/2. */
  north?: number;
  /** Real-world size of one picture pixel, from the map's scale bar. */
  metersPerPx?: number;
  /** Floor plans: the building's outline on the picture (a polygon), found from its wall lines. */
  outline?: Px[];
  /** Where the photo was taken. For a sign, this is its "You are here" spot. */
  takenAt?: LatLng;
  /** Placed by its road junctions: these pins replace `controlPoints` for placing (six or more also bend the map locally). */
  roads?: { pins: ControlPoint[]; reach: number; noise: number };
  /** One floor of several cut from the same sheet. `spots` are the same lifts or stairs on every floor, in the same order. */
  sheet?: { id: string; order: number; spots: Px[] };
  /** Indoor: which building, and which of its floors ("1", "B1", or a name such as "Concourse"). */
  building?: string;
  floor?: string;
  /** 'user' once its name or folder was chosen by hand: then neither is changed by itself. */
  filed?: 'user';
  /** The user said this is not the same map as another of the same ground. */
  apart?: true;
  /** Still being made: the furthest step reached. Gone once finished. */
  making?: number;
  /** Pictures added together, to be made one after the other. */
  batch?: string;
  /** The picture as it came, so that the clean-up can be done again from the start. */
  source?: { image: string; width: number; height: number; lens?: number };
  /** Every photo ever chosen for this place, kept for the user's own computer. Only on a phone that is paired with one. */
  shots?: Upload[];
  /** On the computer: what the map was made from. `corners`: on the photo at this size. */
  made?: { photos: (Omit<Upload, 'image' | 'sent'> & { id: string })[]; corners?: { quad: Px[]; openBottom?: boolean; aspect?: number; width: number; height: number } };
  /** The map's picture before its paper was made white. Roads are easier to find on it. Same view as `image`, but smaller. */
  plain?: string;
  /** What is printed beside the map: its legend, warnings, a title. Shown under the map, and can be hidden. */
  legend?: { image: string; width: number; height: number };
  /** Several photos of the board combined into one: used in place of `source`. `flat`: straightened already. */
  base?: { image: string; width: number; height: number; flat?: boolean; /** The photos' outlines on it, if they leave parts of it bare. */ cover?: Px[][] };
  /** The board does not shine: no reflections are looked for. */
  matte?: boolean;
  /** A park map that keeps the photo's colours, rather than NParks' printed ones. */
  asPhoto?: boolean;
  /** A floor plan's outer wall on the picture, found while it was drawn. `outline` is the one in use. */
  walls?: Px[];
  /** Where "You are here" pointed on the plan, in picture pixels. */
  here?: Px;
  /** Corners of the board on the photo, if placed by hand. */
  corners?: { quad: Px[]; openBottom?: boolean; aspect?: number };
  /** The map's border on the picture, a polygon: nothing beyond it is map. */
  ring?: Px[];
  /** 'user' if it was drawn by hand: it is then kept when the picture is made again. */
  ringBy?: 'user';
  /** A board or a map of its own shape: keep what is around it. */
  whole?: boolean;
  /** Its final picture is still being drawn. `image` is the straightened photo until then. */
  due?: boolean;
  /** The final picture, drawn but not yet put in place: the user is working on the other one. */
  next?: { image: string; width: number; height: number; plain: string; legend?: { image: string; width: number; height: number }; from: From; walls?: Px[]; here?: Px; ring?: Px[] };
  /** How `image` lies on the straightened photo. */
  from?: From;
  createdAt: number;
  /** Last change, so that a backup never replaces newer work. Missing on maps made before backups existed. */
  changedAt?: number;
};
