import type { Vec3 } from '../viewer/ViewerAdapter';

/** What the shape of one element amounts to. Metres. */
export interface ElementQuantity {
  volume: number;
  /** Largest flat side: the top of a slab, one side of a wall with its openings taken out. */
  area: number;
}

/** Upward faces flatter than this count as floor (60 degrees). */
const FLOOR_MIN_UP = 0.5;

/**
 * Volume and main side of a triangle mesh (x, y, z with +Z up).
 *
 * The volume can be added up along X, Y or Z, which gives the same for a closed mesh. Meshes from
 * IFC files often miss a few faces; that only disturbs the axes those faces look along. So the axis
 * whose faces balance out best is taken.
 */
export function measureMesh(positions: ArrayLike<number>, indices: ArrayLike<number>): ElementQuantity {
  if (indices.length < 3) return { volume: 0, area: 0 };
  // From a corner of the element: far from the origin the products lose their digits.
  const origin = [0, 1, 2].map((k) => positions[indices[0]! * 3 + k]!);
  const at = (i: number, k: number) => positions[indices[i]! * 3 + k]! - origin[k]!;
  const volume = [0, 0, 0];
  const net = [0, 0, 0];
  const gross = [0, 0, 0];
  const sides = new Map<string, number>();
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const [ax, ay, az] = [at(i, 0), at(i, 1), at(i, 2)];
    const [bx, by, bz] = [at(i + 1, 0), at(i + 1, 1), at(i + 1, 2)];
    const [cx, cy, cz] = [at(i + 2, 0), at(i + 2, 1), at(i + 2, 2)];
    // Twice the area of the triangle as seen along each axis.
    const normal = [
      (by - ay) * (cz - az) - (bz - az) * (cy - ay),
      (bz - az) * (cx - ax) - (bx - ax) * (cz - az),
      (bx - ax) * (cy - ay) - (by - ay) * (cx - ax),
    ];
    const double = Math.hypot(...normal);
    if (double < 1e-10) continue;
    const sum = [ax + bx + cx, ay + by + cy, az + bz + cz];
    for (let k = 0; k < 3; k++) {
      volume[k]! += (normal[k]! * sum[k]!) / 6;
      net[k]! += normal[k]!;
      gross[k]! += Math.abs(normal[k]!);
    }
    // `+ 0` turns -0 into 0, which prints differently.
    const key = normal.map((n) => Math.round((n / double) * 50) + 0).join();
    sides.set(key, (sides.get(key) ?? 0) + double / 2);
  }
  const gap = net.map((n, k) => (gross[k]! > 0 ? Math.abs(n) / gross[k]! : Infinity));
  // Z unless another axis is clearly better: floors and walls are measured from plans.
  const axis = [0, 1].reduce((best, k) => (gap[k]! < gap[best]! - 1e-4 ? k : best), 2);
  return { volume: Math.abs(volume[axis]!), area: Math.max(0, ...sides.values()) };
}

/** Appends the upward faces of a mesh, seen from above: x1, y1, x2, y2, x3, y3 per triangle. */
export function collectTopFaces(positions: ArrayLike<number>, indices: ArrayLike<number>, out: number[]): void {
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const [a, b, c] = [indices[i]! * 3, indices[i + 1]! * 3, indices[i + 2]! * 3];
    const [ax, ay, az] = [positions[a]!, positions[a + 1]!, positions[a + 2]!];
    const [ux, uy, uz] = [positions[b]! - ax, positions[b + 1]! - ay, positions[b + 2]! - az];
    const [vx, vy, vz] = [positions[c]! - ax, positions[c + 1]! - ay, positions[c + 2]! - az];
    const nz = ux * vy - uy * vx;
    if (nz <= 1e-10) continue;
    if (nz < FLOOR_MIN_UP * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, nz)) continue;
    out.push(ax, ay, positions[b]!, positions[b + 1]!, positions[c]!, positions[c + 1]!);
  }
}

/** Bands are never higher than this, so that slabs crossing inside one are still told apart. */
const MAX_BAND = 0.1;
const MAX_SPANS = 4_000_000;

/**
 * Area covered by triangles (as from `collectTopFaces`); where they overlap it counts once.
 *
 * The plan is cut into bands at the corners of the triangles. Between two corners every side is
 * straight, so the width halfway up a band times its height is exact.
 */
export function coveredArea(triangles: ArrayLike<number>): number {
  const n = Math.floor(triangles.length / 6);
  if (n === 0) return 0;
  const y = (t: number, k: number) => triangles[t * 6 + k * 2 + 1]!;
  let bands: number[] = [];
  let first: Int32Array;
  let last: Int32Array;
  // Corners closer than the tolerance share a band edge; coarser only for very large inputs.
  for (let tolerance = 0.001; ; tolerance *= 4) {
    const keys = new Set<number>();
    for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) keys.add(Math.round(y(t, k) / tolerance));
    const corners = [...keys].sort((a, b) => a - b).map((k) => k * tolerance);
    bands = [corners[0]!];
    for (let i = 1; i < corners.length; i++) {
      const [from, to] = [corners[i - 1]!, corners[i]!];
      const parts = Math.ceil((to - from) / Math.max(MAX_BAND, tolerance));
      for (let p = 1; p <= parts; p++) bands.push(p === parts ? to : from + ((to - from) * p) / parts);
    }
    const bandAt = (v: number) => {
      let [lo, hi] = [0, bands.length - 1];
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (bands[mid]! < v) lo = mid + 1;
        else hi = mid;
      }
      return lo;
    };
    first = new Int32Array(n);
    last = new Int32Array(n);
    let spans = 0;
    for (let t = 0; t < n; t++) {
      const low = Math.min(y(t, 0), y(t, 1), y(t, 2));
      const high = Math.max(y(t, 0), y(t, 1), y(t, 2));
      first[t] = bandAt(low - tolerance);
      last[t] = Math.min(bands.length - 1, bandAt(high));
      spans += last[t]! - first[t]!;
    }
    if (spans <= MAX_SPANS || tolerance > 0.05) break;
  }

  const rows: number[][] = Array.from({ length: bands.length - 1 }, () => []);
  for (let t = 0; t < n; t++) {
    for (let row = first[t]!; row < last[t]!; row++) {
      const mid = (bands[row]! + bands[row + 1]!) / 2;
      let [left, right] = [Infinity, -Infinity];
      for (let k = 0; k < 3; k++) {
        const [x1, y1] = [triangles[t * 6 + k * 2]!, y(t, k)];
        const next = (k + 1) % 3;
        const [x2, y2] = [triangles[t * 6 + next * 2]!, y(t, next)];
        if (y1 > mid === y2 > mid) continue;
        const x = x1 + ((mid - y1) / (y2 - y1)) * (x2 - x1);
        if (x < left) left = x;
        if (x > right) right = x;
      }
      if (right > left) rows[row]!.push(left, right);
    }
  }

  let area = 0;
  rows.forEach((spans, row) => {
    if (spans.length === 0) return;
    const order = Array.from({ length: spans.length / 2 }, (_, i) => i * 2).sort((a, b) => spans[a]! - spans[b]!);
    let width = 0;
    let end = -Infinity;
    for (const i of order) {
      const [from, to] = [spans[i]!, spans[i + 1]!];
      if (to <= end) continue;
      width += to - Math.max(from, end);
      end = to;
    }
    area += width * (bands[row + 1]! - bands[row]!);
  });
  return area;
}

export interface TakeoffRow extends ElementQuantity {
  category: string;
  count: number;
}

/** Volume and area of a set of elements. */
export interface TakeoffResult {
  /** Elements with a shape. */
  count: number;
  volume: number;
  /** Floor area of the slabs seen from above, overlaps counted once. 0 without slabs. */
  floorArea: number;
  /** Largest volume first. */
  rows: TakeoffRow[];
  /** Middle of the elements, where a label goes. */
  center: Vec3 | null;
}

/** Slabs make up the floor area. */
export const isFloor = (category: string): boolean => /^(ifc)?(slab|floor)/i.test(category);
