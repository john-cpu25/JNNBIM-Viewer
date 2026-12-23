import type { MeasureSettings, SnapScene, Vec3 } from './ViewerAdapter';
import { along, distance, dot, onPlane, sub, type WorkPlane } from './dimension';

export type SnapKind = 'endpoint' | 'midpoint' | 'perpendicular' | 'nearest' | 'face';

export interface Snap {
  kind: SnapKind;
  /** On the model. */
  point: Vec3;
  /** Edge it was found on. */
  edge?: [Vec3, Vec3];
}

export interface ScreenDepth {
  x: number;
  y: number;
  /** Distance in front of the camera, along its line of sight. */
  depth: number;
  /** 1 in a flat view, the depth in perspective: needed to divide an edge on screen. */
  w: number;
}

/** Pixels within which a point or an edge catches the cursor. */
const REACH = { endpoint: 11, midpoint: 7, edge: 9 };
/** Metres a point may lie behind the surface under the cursor and still be seen. */
const HIDDEN = 0.02;

/** Foot of the perpendicular from `from` on the line through an edge; null when `from` is on it. */
export function footOn(from: Vec3, [a, b]: [Vec3, Vec3]): Vec3 | null {
  const e = sub(b, a);
  const l2 = dot(e, e);
  if (l2 < 1e-8) return null;
  const foot = along(a, e, dot(sub(from, a), e) / l2);
  return distance(foot, from) > 1e-3 ? foot : null;
}

/**
 * Point the cursor means, from the edges of the elements under it.
 *
 * `from` is the point measured from: an edge then gives the point square to it, wherever along the
 * edge the cursor is, so that the dimension is the true distance to that edge. With a `plane` the
 * edges are taken as they appear on it.
 */
export function findSnap(
  scene: SnapScene,
  cursor: { x: number; y: number },
  project: (p: Vec3) => ScreenDepth | null,
  snap: MeasureSettings['snap'],
  from: Vec3 | null,
  plane: WorkPlane | null,
): Snap | null {
  const { hit } = scene;
  const hitDepth = hit ? (project(hit.point)?.depth ?? Infinity) : Infinity;
  const seen = (p: Vec3, depth: number) =>
    !hit || depth <= hitDepth + HIDDEN || (hit.normal !== undefined && Math.abs(dot(sub(p, hit.point), hit.normal)) < 0.005);
  const flat = (p: Vec3) => (plane ? onPlane(p, plane) : p);

  const best: Partial<Record<'endpoint' | 'midpoint' | 'edge', { d: number; depth: number; point: Vec3; edge: [Vec3, Vec3] }>> = {};
  const offer = (kind: 'endpoint' | 'midpoint' | 'edge', p: Vec3, s: ScreenDepth, edge: [Vec3, Vec3]) => {
    const d = Math.hypot(s.x - cursor.x, s.y - cursor.y);
    if (d > REACH[kind]) return;
    const cur = best[kind];
    // Of two on the same spot the one in front.
    if (cur && (d > cur.d + 0.5 || (d > cur.d - 0.5 && s.depth >= cur.depth))) return;
    if (seen(p, s.depth)) best[kind] = { d, depth: s.depth, point: p, edge };
  };

  for (const [a, b] of scene.edges) {
    const [pa, pb] = [project(a), project(b)];
    if (!pa || !pb) continue;
    const reach = REACH.endpoint;
    if (Math.min(pa.x, pb.x) > cursor.x + reach || Math.max(pa.x, pb.x) < cursor.x - reach) continue;
    if (Math.min(pa.y, pb.y) > cursor.y + reach || Math.max(pa.y, pb.y) < cursor.y - reach) continue;
    const edge: [Vec3, Vec3] = [a, b];
    if (snap.vertex) {
      offer('endpoint', a, pa, edge);
      offer('endpoint', b, pb, edge);
    }
    const [ex, ey] = [pb.x - pa.x, pb.y - pa.y];
    const l2 = ex * ex + ey * ey;
    // Seen end-on, an edge is a point.
    if (l2 < 1) continue;
    if (snap.middle !== false) {
      const middle = along(a, sub(b, a), 0.5);
      const pm = project(middle);
      if (pm) offer('midpoint', middle, pm, edge);
    }
    if (snap.edge || snap.perpendicular !== false) {
      const t = Math.min(1, Math.max(0, ((cursor.x - pa.x) * ex + (cursor.y - pa.y) * ey) / l2));
      const real = t / pb.w / ((1 - t) / pa.w + t / pb.w);
      const near = along(a, sub(b, a), real);
      const pn = project(near);
      if (pn) offer('edge', near, pn, edge);
    }
  }

  if (best.endpoint) return { kind: 'endpoint', point: best.endpoint.point, edge: best.endpoint.edge };
  if (best.midpoint) return { kind: 'midpoint', point: best.midpoint.point, edge: best.midpoint.edge };
  if (best.edge) {
    const { edge, point } = best.edge;
    const foot = from && snap.perpendicular !== false ? footOn(flat(from), [flat(edge[0]), flat(edge[1])]) : null;
    if (foot) return { kind: 'perpendicular', point: foot, edge };
    if (snap.edge) return { kind: 'nearest', point, edge };
  }
  return hit && snap.face ? { kind: 'face', point: hit.point } : null;
}

/** Part of an edge on the kept side of every plane (`n · p + d >= 0`), or null when nothing is left. */
export function clipEdge([a, b]: [Vec3, Vec3], planes: readonly { n: Vec3; d: number }[]): [Vec3, Vec3] | null {
  let [t0, t1] = [0, 1];
  for (const { n, d } of planes) {
    const [da, db] = [dot(n, a) + d, dot(n, b) + d];
    if (da < -1e-6 && db < -1e-6) return null;
    if (da >= -1e-6 && db >= -1e-6) continue;
    const t = da / (da - db);
    if (da < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
  }
  if (t0 >= t1) return null;
  const e = sub(b, a);
  return [t0 > 0 ? along(a, e, t0) : a, t1 < 1 ? along(a, e, t1) : b];
}

/** Where a plane cuts through a polygon: the outline a section shows. */
export function cutPolygon(points: readonly Vec3[], { n, d }: { n: Vec3; d: number }): [Vec3, Vec3][] {
  const side = points.map((p) => dot(n, p) + d);
  const hits: Vec3[] = [];
  for (let i = 0; i < points.length; i++) {
    const j = (i + 1) % points.length;
    if (side[i]! >= 0 === side[j]! >= 0) continue;
    hits.push(along(points[i]!, sub(points[j]!, points[i]!), side[i]! / (side[i]! - side[j]!)));
  }
  if (hits.length < 2) return [];
  // Along the cut, the polygon is entered and left in turns.
  let far = hits[1]!;
  for (const h of hits) if (distance(h, hits[0]!) > distance(far, hits[0]!)) far = h;
  const dir = sub(far, hits[0]!);
  hits.sort((p, q) => dot(p, dir) - dot(q, dir));
  const out: [Vec3, Vec3][] = [];
  for (let i = 0; i + 1 < hits.length; i += 2) if (distance(hits[i]!, hits[i + 1]!) > 1e-4) out.push([hits[i]!, hits[i + 1]!]);
  return out;
}
