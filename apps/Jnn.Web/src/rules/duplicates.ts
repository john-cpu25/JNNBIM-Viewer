import type { ClashResult } from '../clash/narrowphase';
import { generateClashId } from '../clash/narrowphase';
import type { SerializedElementPayload } from '../clash/clash.worker';
import type { JnnElement } from '../domain/model';
import type { Bounds, Vec3 } from '../viewer/ViewerAdapter';

/** Two elements closer than this (metres) on every vertex are the same geometry. */
export const DUPLICATE_TOLERANCE = 0.001;

type Positions = Float32Array;

const within = (a: Vec3, b: Vec3, tol: number) =>
  Math.abs(a[0] - b[0]) <= tol && Math.abs(a[1] - b[1]) <= tol && Math.abs(a[2] - b[2]) <= tol;

/** Every vertex of `a` has a vertex of `b` within `tol` on each axis. */
function verticesCovered(a: Positions, b: Positions, tol: number): boolean {
  const cell = tol * 2;
  const grid = new Map<string, number[]>();
  const key = (x: number, y: number, z: number) => `${x},${y},${z}`;
  for (let i = 0; i < b.length; i += 3) {
    const k = key(Math.floor(b[i]! / cell), Math.floor(b[i + 1]! / cell), Math.floor(b[i + 2]! / cell));
    const list = grid.get(k);
    if (list) list.push(i);
    else grid.set(k, [i]);
  }
  for (let i = 0; i < a.length; i += 3) {
    const p: Vec3 = [a[i]!, a[i + 1]!, a[i + 2]!];
    const c = p.map((v) => Math.floor(v / cell));
    let found = false;
    for (let dx = -1; dx <= 1 && !found; dx++)
      for (let dy = -1; dy <= 1 && !found; dy++)
        for (let dz = -1; dz <= 1 && !found; dz++) {
          const list = grid.get(key(c[0]! + dx, c[1]! + dy, c[2]! + dz));
          found = !!list?.some((j) => within(p, [b[j]!, b[j + 1]!, b[j + 2]!], tol));
        }
    if (!found) return false;
  }
  return true;
}

/**
 * Finds elements of the same class drawn on top of each other.
 * Bounding boxes pick the candidates; when `loadGeometry` is available the
 * vertices decide, so crossing braces that only share a box are not reported.
 */
export async function findDuplicateElements(
  elements: readonly JnnElement[],
  boxes: ReadonlyMap<string, Bounds>,
  loadGeometry?: (ids: string[]) => Promise<SerializedElementPayload[]>,
  tol = DUPLICATE_TOLERANCE,
): Promise<ClashResult[]> {
  const items = elements
    .flatMap((el) => {
      const box = boxes.get(el.id);
      return box ? [{ el, box }] : [];
    })
    .sort((a, b) => a.box.min[0] - b.box.min[0]);

  const pairs: Array<[(typeof items)[number], (typeof items)[number]]> = [];
  for (let i = 0; i < items.length; i++) {
    const a = items[i]!;
    for (let j = i + 1; j < items.length; j++) {
      const b = items[j]!;
      if (b.box.min[0] - a.box.min[0] > tol) break;
      if (a.el.category === b.el.category && within(a.box.min, b.box.min, tol) && within(a.box.max, b.box.max, tol)) {
        pairs.push([a, b]);
      }
    }
  }
  if (pairs.length === 0) return [];

  let positions: Map<string, Positions> | null = null;
  if (loadGeometry) {
    const ids = [...new Set(pairs.flatMap(([a, b]) => [a.el.id, b.el.id]))];
    positions = new Map((await loadGeometry(ids)).map((g) => [String(g.id), new Float32Array(g.positions)]));
  }

  const results: ClashResult[] = [];
  for (const [a, b] of pairs) {
    if (positions) {
      const pa = positions.get(a.el.id);
      const pb = positions.get(b.el.id);
      if (!pa || !pb || !verticesCovered(pa, pb, tol) || !verticesCovered(pb, pa, tol)) continue;
    }
    const { min, max } = a.box;
    results.push({
      clashId: generateClashId('R-DUP-01', a.el.id, b.el.id),
      testId: 'R-DUP-01',
      aId: a.el.id,
      bId: b.el.id,
      aGuid: a.el.globalId ?? undefined,
      bGuid: b.el.globalId ?? undefined,
      type: 'Duplicates',
      distance: 0,
      point: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2],
      boxOverlap: { min, max },
    });
  }
  return results;
}
