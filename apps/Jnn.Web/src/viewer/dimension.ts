import type { CameraState, Vec3 } from './ViewerAdapter';
import { fromTurned } from './turnedBounds';

/** Plane dimensions are drawn on. `u` runs to the right on it, `normal` × `u` up. */
export interface WorkPlane {
  origin: Vec3;
  normal: Vec3;
  u: Vec3;
}

export type DimensionType = 'aligned' | 'linear';

/** A dimension as on a drawing: two measured points, witness lines and a dimension line between them. */
export interface Dimension {
  id: string;
  tool: 'length' | 'edge';
  plane: WorkPlane;
  /** Measured points, on the plane. */
  a: Vec3;
  b: Vec3;
  /** Direction measured along, on the plane. */
  dir: Vec3;
  /** A point the dimension line runs through. */
  at: Vec3;
}

export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const along = (p: Vec3, d: Vec3, t: number): Vec3 => [p[0] + d[0] * t, p[1] + d[1] * t, p[2] + d[2] * t];
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const distance = (a: Vec3, b: Vec3): number => Math.hypot(...sub(a, b));
export const unit = (v: Vec3): Vec3 => {
  const l = Math.hypot(...v);
  return l > 0 ? [v[0] / l, v[1] / l, v[2] / l] : v;
};
export const onPlane = (p: Vec3, plane: WorkPlane): Vec3 => along(p, plane.normal, -dot(sub(p, plane.origin), plane.normal));

const UP: Vec3 = [0, 0, 1];
/** Two directions this close (about half a degree) are the same. */
const SAME_DIRECTION = 0.99996;

/** Plane with a sensible right-hand direction: along the building when level, else level itself. */
export function workPlane(origin: Vec3, normal: Vec3, rotation = 0): WorkPlane {
  const n = unit(normal);
  if (Math.abs(n[2]) > SAME_DIRECTION) return { origin, normal: [0, 0, n[2] > 0 ? 1 : -1], u: fromTurned([1, 0, 0], rotation) };
  return { origin, normal: n, u: unit(cross(UP, n)) };
}

/** The building's own three directions. */
const buildingAxes = (rotation: number): Vec3[] => [UP, fromTurned([1, 0, 0], rotation), fromTurned([0, 1, 0], rotation)];

/** Direction towards the viewer of a flat view straight at a side of the building, else null. */
export function flatViewNormal(camera: CameraState, rotation: number): Vec3 | null {
  if (camera.projection !== 'orthographic') return null;
  const back = unit(sub(camera.position, camera.target));
  const axis = buildingAxes(rotation).find((n) => Math.abs(dot(n, back)) > SAME_DIRECTION);
  return axis ? (dot(axis, back) > 0 ? axis : along([0, 0, 0], axis, -1)) : null;
}

/**
 * Plane for two points when the user chose none: the building plane both lie on that faces the
 * viewer best. Points on no common building plane get the plane through them that faces the viewer.
 */
export function planeThrough(a: Vec3, b: Vec3, camera: CameraState, rotation: number): WorkPlane {
  const line = unit(sub(b, a));
  const back = unit(sub(camera.position, camera.target));
  const facing = (n: Vec3) => Math.abs(dot(n, back));
  const best = buildingAxes(rotation)
    .filter((n) => Math.abs(dot(n, line)) < 1e-3)
    .sort((p, q) => facing(q) - facing(p))[0];
  if (best) return workPlane(a, best, rotation);
  const across = along(back, line, -dot(back, line));
  // Looking along the line: any plane through it will do.
  return workPlane(a, Math.hypot(...across) > 1e-3 ? across : cross(line, Math.abs(line[2]) < 0.9 ? UP : [1, 0, 0]), rotation);
}

/** Level or upright, whichever the cursor asks for: beside the points it is upright, above or below them level. */
function linearDirection(plane: WorkPlane, a: Vec3, b: Vec3, cursor: Vec3): Vec3 {
  const v = cross(plane.normal, plane.u);
  const at = (p: Vec3): [number, number] => [dot(sub(p, plane.origin), plane.u), dot(sub(p, plane.origin), v)];
  const [[ax, ay], [bx, by], [cx, cy]] = [at(a), at(b), at(cursor)];
  if (Math.abs(ay - by) < 1e-3) return plane.u;
  if (Math.abs(ax - bx) < 1e-3) return v;
  const outside = (c: number, p: number, q: number) => Math.max(Math.min(p, q) - c, c - Math.max(p, q));
  return outside(cx, ax, bx) > outside(cy, ay, by) ? v : plane.u;
}

/** Dimension between two points on a plane, with its line through `at`. */
export function makeDimension(
  id: string,
  tool: Dimension['tool'],
  plane: WorkPlane,
  from: Vec3,
  to: Vec3,
  at: Vec3,
  type: DimensionType,
): Dimension {
  const [a, b, through] = [onPlane(from, plane), onPlane(to, plane), onPlane(at, plane)];
  const dir = type === 'linear' ? linearDirection(plane, a, b, through) : unit(sub(b, a));
  return { id, tool, plane, a, b, dir, at: through };
}

export const dimensionValue = (d: Dimension): number => Math.abs(dot(sub(d.b, d.a), d.dir));

/** Ends of the dimension line. */
export function dimensionLine(d: Dimension): [Vec3, Vec3] {
  const across = cross(d.plane.normal, d.dir);
  const end = (p: Vec3) => along(p, across, dot(sub(d.at, p), across));
  return [end(d.a), end(d.b)];
}

/** Text of a dimension: millimetres go without a unit, as on a drawing. */
export function dimensionText(metres: number, unitName: 'mm' | 'cm' | 'm', precision: number): string {
  if (unitName === 'mm') return String(Number((metres * 1000).toFixed(precision)));
  if (unitName === 'cm') return `${Number((metres * 100).toFixed(precision))} cm`;
  return `${metres.toFixed(precision)} m`;
}

export interface ScreenPoint {
  x: number;
  y: number;
}
export interface DimensionGraphic {
  lines: [ScreenPoint, ScreenPoint][];
  /** Slashes at both ends of the dimension line. */
  ticks: [ScreenPoint, ScreenPoint][];
  text: ScreenPoint & { angle: number; value: string };
}

/** Pixels: gap at the measured point, stretch past the dimension line, half a tick, text above the line. */
const GAP = 5;
const PAST = 7;
const TICK = 5;
const TEXT_LIFT = 9;
const CHAR_WIDTH = 7.2;

/** How a dimension looks on screen, or null when it is behind the camera. */
export function dimensionGraphic(
  d: Dimension,
  value: string,
  project: (p: Vec3) => ScreenPoint | null,
): DimensionGraphic | null {
  const [lineA, lineB] = dimensionLine(d);
  const [a, b, p, q] = [d.a, d.b, lineA, lineB].map(project);
  if (!a || !b || !p || !q) return null;
  const length = Math.hypot(q.x - p.x, q.y - p.y);
  if (length < 1) return null;
  const x = { x: (q.x - p.x) / length, y: (q.y - p.y) / length };

  const lines: DimensionGraphic['lines'] = [[p, q]];
  for (const [from, to] of [[a, p], [b, q]] as const) {
    const reach = Math.hypot(to.x - from.x, to.y - from.y);
    if (reach <= GAP) continue;
    const w = { x: (to.x - from.x) / reach, y: (to.y - from.y) / reach };
    lines.push([{ x: from.x + w.x * GAP, y: from.y + w.y * GAP }, { x: to.x + w.x * PAST, y: to.y + w.y * PAST }]);
  }
  // 45 degrees to the dimension line.
  const slash = { x: (x.x + x.y) * Math.SQRT1_2 * TICK * 1.4, y: (x.y - x.x) * Math.SQRT1_2 * TICK * 1.4 };
  const ticks = [p, q].map((e): [ScreenPoint, ScreenPoint] => [
    { x: e.x - slash.x, y: e.y - slash.y },
    { x: e.x + slash.x, y: e.y + slash.y },
  ]);

  // Read from below or from the right, as on a drawing.
  let angle = (Math.atan2(x.y, x.x) * 180) / Math.PI;
  if (angle > 89.9) angle -= 180;
  else if (angle <= -90.1) angle += 180;
  const rad = (angle * Math.PI) / 180;
  const up = { x: Math.sin(rad), y: -Math.cos(rad) };
  const width = value.length * CHAR_WIDTH;
  // Too short for the text: it goes past the end.
  const shift = width + 6 > length ? length / 2 + width / 2 + 8 : 0;
  return {
    lines: shift ? [...lines, [q, { x: q.x + x.x * (width + 8), y: q.y + x.y * (width + 8) }]] : lines,
    ticks,
    text: {
      x: (p.x + q.x) / 2 + x.x * shift + up.x * TEXT_LIFT,
      y: (p.y + q.y) / 2 + x.y * shift + up.y * TEXT_LIFT,
      angle,
      value,
    },
  };
}
