import * as THREE from 'three';
import { storeyZ } from '../domain/model';
import { fromTurned, toTurned } from './turnedBounds';
import type { HeightRange } from '../lib/viewRange';
import type { Bounds, SectionAxis, Vec3 } from './ViewerAdapter';

/**
 * Calculates parameter t along a 3D axis closest to the mouse ray.
 *
 * @param o Origin of the ray (Three.js coordinates)
 * @param r Normalized direction of the ray (Three.js coordinates)
 * @param p0 Handle point on the axis (Three.js coordinates)
 * @param d Normalized direction of the axis (Three.js coordinates)
 * @returns t in units along d, or null if axis is nearly parallel to view ray
 */
export function axisDragParam(
  o: THREE.Vector3,
  r: THREE.Vector3,
  p0: THREE.Vector3,
  d: THREE.Vector3,
): number | null {
  const w0 = p0.clone().sub(o);
  const b = d.dot(r);
  const denom = 1 - b * b;
  if (Math.abs(denom) < 1e-3) return null; // Axis nearly parallel to ray
  const dw = d.dot(w0);
  const rw = r.dot(w0);
  return (b * rw - dw) / denom;
}

export function snapValue(v: number, step: number): number {
  if (step <= 0) return v;
  return Math.round(v / step) * step;
}

export function clampBox(
  min: Vec3,
  max: Vec3,
  axis: 0 | 1 | 2,
  side: 'min' | 'max',
  value: number,
  limits: Bounds,
  minSize = 0.1,
): number {
  const lo = limits.min[axis] - 10;
  const hi = limits.max[axis] + 10;
  return side === 'min'
    ? Math.min(Math.max(value, lo), max[axis] - minSize)
    : Math.max(Math.min(value, hi), min[axis] + minSize);
}

export function planeFromHit(
  point: Vec3,
  normal: Vec3 | null,
  viewDir: Vec3,
): { axis: SectionAxis; offset: number; flipped: boolean } {
  let n = normal;
  if (!n || (Math.abs(n[0]) < 1e-4 && Math.abs(n[1]) < 1e-4 && Math.abs(n[2]) < 1e-4)) {
    // Fallback: plane facing opposite of camera view direction
    n = [-viewDir[0], -viewDir[1], -viewDir[2]];
  }

  const absX = Math.abs(n[0]);
  const absY = Math.abs(n[1]);
  const absZ = Math.abs(n[2]);

  let axis: SectionAxis = 'z';
  let maxComponent = absZ;
  if (absX >= maxComponent && absX >= absY) {
    axis = 'x';
    maxComponent = absX;
  } else if (absY >= maxComponent) {
    axis = 'y';
  }

  const axisIdx = axis === 'x' ? 0 : axis === 'y' ? 1 : 2;
  const offset = snapValue(point[axisIdx], 0.01);
  const flipped = n[axisIdx] < 0;

  return { axis, offset, flipped };
}

type StoreyLike = { elevation: number; z?: number; name?: string };

/** Lowest gap that counts as a real storey: buildings on one site often have levels 0.3 m apart. */
const MIN_STOREY_HEIGHT = 1.8;

/** Vertical range of a storey: from just below its floor to just below the next floor. */
export function storeyRange(storeys: readonly StoreyLike[], storey: StoreyLike, topOfModel: number): [number, number] {
  const z = storeyZ(storey);
  const next = Math.min(...storeys.map(storeyZ).filter((other) => other >= z + MIN_STOREY_HEIGHT));
  return [z - 0.05, Number.isFinite(next) ? next - 0.05 : Math.max(topOfModel, z) + 0.5];
}

export function boxForStorey(
  storeys: readonly StoreyLike[],
  index: number,
  current: { min: Vec3; max: Vec3 },
  bounds: Bounds,
): { min: Vec3; max: Vec3 } {
  if (storeys.length === 0 || index < 0 || index >= storeys.length) return current;
  const sorted = [...storeys].sort((a, b) => storeyZ(a) - storeyZ(b));
  const [zMin, zMax] = storeyRange(sorted, sorted[index]!, bounds.max[2]);

  return {
    min: [current.min[0], current.min[1], zMin],
    max: [current.max[0], current.max[1], zMax],
  };
}

/** Cube of `size` metres around a point. */
export function cubeAround(center: Vec3, size: number): { min: Vec3; max: Vec3 } {
  const half = size / 2;
  return {
    min: [center[0] - half, center[1] - half, center[2] - half],
    max: [center[0] + half, center[1] + half, center[2] + half],
  };
}

/** Keeps a floor that lies exactly at its level when the range starts or ends there. */
const FLOOR_MARGIN = 0.05;

/** Heights shown around a floor: `below` it to `above` it. */
export const rangeAround = (floorZ: number, { above, below }: HeightRange): [number, number] => [
  floorZ - (below || FLOOR_MARGIN),
  floorZ + (above || FLOOR_MARGIN),
];

/** Box over the whole footprint, for a range of heights around a floor: a plan, or the view box of a storey. */
export function planBox(floorZ: number, range: HeightRange, bounds: Bounds): { min: Vec3; max: Vec3 } {
  const [low, high] = rangeAround(floorZ, range);
  return {
    min: [bounds.min[0] - 1, bounds.min[1] - 1, low],
    max: [bounds.max[0] + 1, bounds.max[1] + 1, high],
  };
}

/** Closer than this to a multiple of 45 degrees from the walls, a drawn section line is meant to be on it. */
const LINE_SNAP = 4;

/**
 * Section line drawn on a plan: its end, and its direction in degrees from the file's X axis.
 * `buildingRotation` is the direction of the building's X axis; `snap` turns the line onto the walls.
 */
export function sectionLine(from: Vec3, to: Vec3, buildingRotation: number, snap = true): { to: Vec3; rotation: number; length: number } {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const angle = THREE.MathUtils.radToDeg(Math.atan2(dy, dx));
  const onWalls = Math.round((angle - buildingRotation) / 45) * 45 + buildingRotation;
  const snapped = snap && Math.abs(angle - onWalls) < LINE_SNAP;
  const raw = snapped ? onWalls : angle;
  const rotation = raw > 180 ? raw - 360 : raw <= -180 ? raw + 360 : raw;
  if (!snapped) return { to, rotation, length: Math.hypot(dx, dy) };
  const a = toTurned(from, rotation);
  const x = toTurned(to, rotation)[0];
  return { to: fromTurned([x, a[1], to[2]], rotation), rotation, length: x - a[0] };
}

/**
 * Section box behind a line drawn on a plan, along axes turned by the line's `rotation`: as wide
 * as the line, reaching to the far side of the model or `depth` metres. As in Revit, a line drawn
 * from left to right looks up the sheet; `flipped` looks the other way.
 */
export function lineSectionBox(
  from: Vec3,
  to: Vec3,
  rotation: number,
  flipped: boolean,
  bounds: Bounds,
  depth: number | null = null,
): { min: Vec3; max: Vec3 } {
  const [x1, y] = toTurned(from, rotation);
  const [x2] = toTurned(to, rotation);
  const far = depth ? (flipped ? y - depth : y + depth) : flipped ? Math.min(bounds.min[1], y) - 1 : Math.max(bounds.max[1], y) + 1;
  return {
    min: [x1, Math.min(y, far), bounds.min[2] - 1],
    max: [x2, Math.max(y, far), bounds.max[2] + 1],
  };
}

/** From what a drawn section shows towards the viewer. */
export const lineSectionDirection = (rotation: number, flipped: boolean): Vec3 => fromTurned([0, flipped ? 1 : -1, 0], rotation);
