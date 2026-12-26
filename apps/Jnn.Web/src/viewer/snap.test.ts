import { describe, expect, it } from 'vitest';
import type { SnapScene, Vec3 } from './ViewerAdapter';
import { clipEdge, cutPolygon, findSnap, footOn, joinLines } from './snap';
import { workPlane } from './dimension';

/** Straight from above, 100 px per metre; the camera is at z = 100. */
const top = (p: Vec3) => ({ x: p[0] * 100, y: -p[1] * 100, depth: 100 - p[2], w: 1 });
const all = { vertex: true, edge: true, face: true, middle: true, perpendicular: true };
const wall: SnapScene = { hit: { point: [2, 0.1, 0], normal: [0, 0, 1] }, edges: [[[0, 0, 0], [6, 0, 0]], [[0, 0.2, 0], [6, 0.2, 0]]] };
const at = (x: number, y: number) => ({ x: x * 100, y: -y * 100 });

describe('findSnap', () => {
  it('prefers corners, then the middle, then the edge, then the face', () => {
    expect(findSnap(wall, at(0.05, 0), top, all, null, null)).toMatchObject({ kind: 'endpoint', point: [0, 0, 0] });
    expect(findSnap(wall, at(3.02, 0), top, all, null, null)).toMatchObject({ kind: 'midpoint', point: [3, 0, 0] });
    const edge = findSnap(wall, at(1.5, 0.03), top, all, null, null)!;
    expect(edge.kind).toBe('nearest');
    expect(edge.point[0]).toBeCloseTo(1.5, 6);
    expect(findSnap(wall, at(1.5, 0.1), top, { ...all, edge: false, perpendicular: false }, null, null)).toMatchObject({ kind: 'face' });
  });

  it('gives the point square to the edge when measuring from another', () => {
    const s = findSnap(wall, at(4.5, 0.02), top, all, [1.25, -3, 0], null)!;
    expect(s.kind).toBe('perpendicular');
    expect(s.point).toEqual([1.25, 0, 0]);
    expect(findSnap(wall, at(4.5, 0.02), top, { ...all, perpendicular: false }, [1.25, -3, 0], null)!.kind).toBe('nearest');
  });

  it('is square on the plane, for an edge that climbs', () => {
    const ramp: SnapScene = { hit: null, edges: [[[0, 0, 0], [6, 0, 2]]] };
    const s = findSnap(ramp, at(4.5, 0), top, all, [1.25, -3, 0], workPlane([0, 0, 0], [0, 0, 1]))!;
    expect(s.point[0]).toBeCloseTo(1.25, 9);
    expect(s.point[2]).toBeCloseTo(0, 9);
  });

  it('leaves out what is hidden behind the surface under the cursor', () => {
    const below: SnapScene = { hit: { point: [2, 0, 5], normal: [0, 0, 1] }, edges: [[[0, 0, 0], [6, 0, 0]]] };
    expect(findSnap(below, at(1.5, 0), top, all, null, null)!.kind).toBe('face');
    expect(findSnap({ ...below, hit: null }, at(1.5, 0), top, all, null, null)!.kind).toBe('nearest');
  });

  it('finds the right place along an edge in perspective', () => {
    // Camera at the origin looking along +Y.
    const eye = (p: Vec3) => ({ x: (p[0] / p[1]) * 100, y: (-p[2] / p[1]) * 100, depth: p[1], w: p[1] });
    const s = findSnap({ hit: null, edges: [[[-2, 2, 0], [8, 8, 0]]] }, { x: 0, y: 0 }, eye, { ...all, middle: false }, null, null)!;
    expect(s.point[0]).toBeCloseTo(0, 6);
    expect(s.point[1]).toBeCloseTo(3.2, 6);
  });

  it('catches nothing far from everything', () => {
    expect(findSnap({ ...wall, hit: null }, at(1.5, 3), top, all, null, null)).toBeNull();
  });
});

it('has no foot for a point on the edge', () => {
  expect(footOn([2, 0, 0], [[0, 0, 0], [6, 0, 0]])).toBeNull();
});

describe('edges in a section', () => {
  const below2 = { n: [0, 0, -1] as Vec3, d: 2 };
  it('end at the cut', () => {
    expect(clipEdge([[0, 0, 0], [0, 0, 4]], [below2])).toEqual([[0, 0, 0], [0, 0, 2]]);
    expect(clipEdge([[0, 0, 4], [0, 0, 0]], [below2])).toEqual([[0, 0, 2], [0, 0, 0]]);
    expect(clipEdge([[0, 0, 3], [5, 0, 3]], [below2])).toBeNull();
    expect(clipEdge([[0, 0, 1], [5, 0, 1]], [below2])).toEqual([[0, 0, 1], [5, 0, 1]]);
  });

  it('follow the outline of the cut, also through a U-shaped side', () => {
    const side: Vec3[] = [[0, 0, 0], [6, 0, 0], [6, 0, 4]];
    const xs = (points: Vec3[]) =>
      cutPolygon(points, below2).map(([a, b]) => [a[0], b[0]].sort((x, y) => x - y)).sort((p, q) => p[0]! - q[0]!);
    expect(xs(side)).toEqual([[3, 6]]);
    const u: Vec3[] = [[0, 0, 0], [6, 0, 0], [6, 0, 4], [5, 0, 4], [5, 0, 1], [1, 0, 1], [1, 0, 4], [0, 0, 4]];
    expect(xs(u)).toEqual([[0, 1], [5, 6]]);
  });
});

describe('joinLines', () => {
  const sorted = (lines: [Vec3, Vec3][]) =>
    lines.map((l) => l.map((p) => p.map((v) => Math.round(v * 1000) / 1000).join()).sort().join(' ')).sort();

  it('puts the pieces of a side together, whichever way they run', () => {
    // A cut slab as the engine gives it: every side in two pieces, one per triangle.
    const [w, h] = [6, 0.3];
    const pieces: [Vec3, Vec3][] = [
      [[0, 0, 0], [2, 0, 0]], [[w, 0, 0], [2.00001, 0, 0]],
      [[w, 0, 0], [w, 0, 0.1]], [[w, 0, 0.1], [w, 0, h]],
      [[w, 0, h], [4, 0, h]], [[0, 0, h], [4, 0, h]],
      [[0, 0, 0], [0, 0, h]],
    ];
    expect(sorted(joinLines(pieces))).toEqual(sorted([[[0, 0, 0], [w, 0, 0]], [[w, 0, 0], [w, 0, h]], [[w, 0, h], [0, 0, h]], [[0, 0, 0], [0, 0, h]]]));
  });

  it('keeps the corner where another element ends', () => {
    const lines = joinLines([[[0, 0, 0], [3, 0, 0]], [[3, 0, 0], [6, 0, 0]], [[3, 0, 0], [3, 0, 1]]]);
    expect(lines).toHaveLength(3);
  });

  it('draws a side two elements share once, and bends stay bends', () => {
    expect(joinLines([[[0, 0, 0], [3, 0, 0]], [[3, 0, 0], [0, 0, 0]], [[0, 0, 0], [0, 0, 0]]])).toHaveLength(1);
    expect(joinLines([[[0, 0, 0], [3, 0, 0]], [[3, 0, 0], [6, 0, 0.1]]])).toHaveLength(2);
  });

  it('comes to an end on a closed line', () => {
    const ring = Array.from({ length: 8 }, (_, i): Vec3 => [Math.cos((i * Math.PI) / 4), 0, Math.sin((i * Math.PI) / 4)]);
    expect(joinLines(ring.map((p, i): [Vec3, Vec3] => [p, ring[(i + 1) % 8]!]))).toHaveLength(8);
  });
});
