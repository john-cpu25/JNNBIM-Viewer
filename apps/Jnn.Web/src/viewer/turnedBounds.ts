import type { Bounds, Vec3 } from './ViewerAdapter';
import { emptyBounds, expandByPoint, isEmpty, union } from '../domain/bounds';

/**
 * A building may stand at an angle to the axes of its file (project north vs true north).
 * "Turned" coordinates are measured along axes turned by `degrees` about the vertical
 * through the origin, so that X and Y run along the walls. Heights do not change.
 */
export function toTurned([x, y, z]: Vec3, degrees: number): Vec3 {
  if (!degrees) return [x, y, z];
  const rad = (degrees * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return [x * c + y * s, y * c - x * s, z];
}

export const fromTurned = (p: Vec3, degrees: number): Vec3 => toTurned(p, -degrees);

/** Spread into a section: files that are not turned keep sections without the field. */
export const turnedBy = (degrees: number | undefined): { rotation?: number } => (degrees ? { rotation: degrees } : {});

/** Box along the turned axes around a box along the file's axes. Contains it, but is larger. */
export function turnedBox(b: Bounds, degrees: number): Bounds {
  if (!degrees || isEmpty(b)) return b;
  let out = emptyBounds();
  for (const x of [b.min[0], b.max[0]])
    for (const y of [b.min[1], b.max[1]])
      for (const z of [b.min[2], b.max[2]]) out = expandByPoint(out, toTurned([x, y, z], degrees));
  return out;
}

const BATCH = 64;
/** Past this many elements the rest is taken by its box: a slightly larger result, never too small. */
const MAX_LOADED = 3000;

/**
 * Smallest box along the turned axes around a set of elements.
 *
 * Only the elements that could stick out are read: they are taken in order of how far their
 * own box reaches, until no remaining box reaches past the vertices already seen.
 *
 * @param boxes Box of each element along the file's axes; null for one without geometry.
 * @param load  Vertices (x, y, z in model coordinates) of the elements at the given indices.
 *              Elements it leaves out are taken by their box.
 */
export async function tightTurnedBounds(
  boxes: readonly (Bounds | null)[],
  degrees: number,
  load: (indices: number[]) => Promise<Map<number, ArrayLike<number>>>,
): Promise<Bounds | null> {
  const outer = boxes.map((b) => (b && !isEmpty(b) ? turnedBox(b, degrees) : null));
  const present = outer.flatMap((b, i) => (b ? [i] : []));
  if (present.length === 0) return null;
  if (!degrees) return present.map((i) => outer[i]!).reduce(union);

  const rad = (degrees * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  // How far something reaches towards +X, -X, +Y, -Y.
  const reach = [-Infinity, -Infinity, -Infinity, -Infinity];
  const reachOf = (b: Bounds) => [b.max[0], -b.min[0], b.max[1], -b.min[1]];
  const loaded = new Set<number>();

  for (let side = 0; side < 4; side++) {
    const order = [...present].sort((a, b) => reachOf(outer[b]!)[side]! - reachOf(outer[a]!)[side]!);
    for (let at = 0; at < order.length; ) {
      const batch: number[] = [];
      for (; at < order.length && batch.length < BATCH; at++) {
        const i = order[at]!;
        if (reachOf(outer[i]!)[side]! <= reach[side]!) at = order.length;
        else if (!loaded.has(i)) batch.push(i);
      }
      if (batch.length === 0) continue;
      if (loaded.size + batch.length > MAX_LOADED) {
        reach[side] = reachOf(outer[batch[0]!]!)[side]!;
        break;
      }
      const vertices = await load(batch);
      for (const i of batch) {
        loaded.add(i);
        const p = vertices.get(i);
        if (!p || p.length < 3) {
          reachOf(outer[i]!).forEach((v, k) => (reach[k] = Math.max(reach[k]!, v)));
          continue;
        }
        for (let k = 0; k + 2 < p.length; k += 3) {
          const u = p[k]! * c + p[k + 1]! * s;
          const v = p[k + 1]! * c - p[k]! * s;
          if (u > reach[0]!) reach[0] = u;
          if (-u > reach[1]!) reach[1] = -u;
          if (v > reach[2]!) reach[2] = v;
          if (-v > reach[3]!) reach[3] = -v;
        }
      }
    }
  }

  const heights = present.map((i) => outer[i]!);
  return {
    min: [-reach[1]!, -reach[3]!, heights.reduce((m, b) => Math.min(m, b.min[2]), Infinity)],
    max: [reach[0]!, reach[2]!, heights.reduce((m, b) => Math.max(m, b.max[2]), -Infinity)],
  };
}
