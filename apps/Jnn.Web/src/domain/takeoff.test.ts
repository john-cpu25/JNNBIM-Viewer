import { describe, expect, it } from 'vitest';
import { collectTopFaces, coveredArea, isFloor, measureMesh } from './takeoff';

/** Box as a closed mesh, faces outwards. */
function box([x0, y0, z0]: number[], [x1, y1, z1]: number[]) {
  const positions = [
    [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
    [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1],
  ].flat() as number[];
  const quads = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];
  return { positions, indices: quads.flatMap(([a, b, c, d]) => [a!, b!, c!, a!, c!, d!]) };
}
const turn = (positions: number[], degrees: number) => {
  const [c, s] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
  const out = [...positions];
  for (let i = 0; i < out.length; i += 3) [out[i], out[i + 1]] = [positions[i]! * c - positions[i + 1]! * s, positions[i]! * s + positions[i + 1]! * c];
  return out;
};

describe('measureMesh', () => {
  it('gives the volume and the largest side of a slab and a wall', () => {
    const slab = box([0, 0, 0], [10, 6, 0.25]);
    expect(measureMesh(slab.positions, slab.indices).volume).toBeCloseTo(15, 6);
    expect(measureMesh(slab.positions, slab.indices).area).toBeCloseTo(60, 6);
    const wall = box([0, 0, 0], [8, 0.2, 3]);
    expect(measureMesh(wall.positions, wall.indices)).toEqual({ volume: expect.closeTo(4.8, 6), area: expect.closeTo(24, 6) });
  });

  it('does not depend on the way round, the angle or the place', () => {
    const slab = box([5000, 3000, 12], [5010, 3006, 12.25]);
    const inwards = [...slab.indices].reverse();
    expect(measureMesh(turn(slab.positions, -6.68), inwards).volume).toBeCloseTo(15, 4);
  });

  it('is right when the mesh misses a face', () => {
    const slab = box([20, 30, 3], [30, 36, 3.25]);
    // Two triangles per face, in the order bottom, top, then the four sides.
    for (let face = 0; face < 6; face++) {
      const holed = slab.indices.filter((_, i) => Math.floor(i / 6) !== face);
      expect(measureMesh(slab.positions, holed).volume).toBeCloseTo(15, 6);
    }
  });

  it('is zero without triangles', () => {
    expect(measureMesh([], [])).toEqual({ volume: 0, area: 0 });
  });
});

describe('coveredArea', () => {
  const tops = (...boxes: { positions: number[]; indices: number[] }[]) => {
    const out: number[] = [];
    for (const b of boxes) collectTopFaces(b.positions, b.indices, out);
    return out;
  };

  it('takes only the tops', () => {
    expect(tops(box([0, 0, 0], [10, 6, 0.25]))).toHaveLength(12);
    expect(coveredArea(tops(box([0, 0, 0], [10, 6, 0.25])))).toBeCloseTo(60, 6);
  });

  it('counts overlapping slabs once, at any height', () => {
    const area = coveredArea(tops(box([0, 0, 0], [10, 6, 0.25]), box([8, 2, 1], [12, 4, 1.25]), box([2, 2, -1], [3, 3, -0.5])));
    expect(area).toBeCloseTo(60 + 2 * 2, 6);
  });

  it('is right for a building at an angle to its file', () => {
    const [a, b] = [box([0, 0, 0], [10, 6, 0.25]), box([8, 2, 1], [12, 4, 1.25])];
    const area = coveredArea(tops({ ...a, positions: turn(a.positions, -6.68) }, { ...b, positions: turn(b.positions, -6.68) }));
    expect(area).toBeCloseTo(64, 2);
  });

  it('is right for slabs that cross at an angle', () => {
    // Two 10 x 1 strips crossing square to each other, turned by 45 degrees: 10 + 10 - 1.
    const [a, b] = [box([-5, -0.5, 0], [5, 0.5, 1]), box([-0.5, -5, 0], [0.5, 5, 1])];
    const area = coveredArea(tops({ ...a, positions: turn(a.positions, 45) }, { ...b, positions: turn(b.positions, 45) }));
    expect(area).toBeCloseTo(19, 1);
  });

  it('is zero for nothing', () => {
    expect(coveredArea([])).toBe(0);
  });
});

it('knows slabs by category', () => {
  expect(['IfcSlab', 'Slab', 'Floors', 'IfcSlabStandardCase'].every(isFloor)).toBe(true);
  expect(['IfcWall', 'IfcBeam', 'IfcStairFlight'].some(isFloor)).toBe(false);
});
