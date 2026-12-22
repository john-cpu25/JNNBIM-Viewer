import { describe, expect, it, vi } from 'vitest';
import type { Bounds, Vec3 } from './ViewerAdapter';
import { fromTurned, tightTurnedBounds, toTurned, turnedBox, turnedBy } from './turnedBounds';

/** Corners of a box that is straight along axes turned by `deg`, in file coordinates. */
const corners = (min: Vec3, max: Vec3, deg: number): number[] =>
  [min[0], max[0]].flatMap((x) =>
    [min[1], max[1]].flatMap((y) => [min[2], max[2]].flatMap((z) => fromTurned([x, y, z], deg))),
  );
const boxOf = (p: number[]): Bounds => {
  const at = (k: number) => p.filter((_, i) => i % 3 === k);
  return {
    min: [Math.min(...at(0)), Math.min(...at(1)), Math.min(...at(2))],
    max: [Math.max(...at(0)), Math.max(...at(1)), Math.max(...at(2))],
  };
};
const expectBounds = (b: Bounds | null, min: Vec3, max: Vec3) => {
  for (let i = 0; i < 3; i++) {
    expect(b!.min[i]).toBeCloseTo(min[i]!, 4);
    expect(b!.max[i]).toBeCloseTo(max[i]!, 4);
  }
};

describe('turned coordinates', () => {
  it('measures along the turned axes and goes back', () => {
    const p = toTurned([0, 1, 5], 90);
    expect(p[0]).toBeCloseTo(1);
    expect(p[1]).toBeCloseTo(0);
    expect(p[2]).toBe(5);
    fromTurned(toTurned([3, -7, 2], -120.91), -120.91).forEach((v, i) => expect(v).toBeCloseTo([3, -7, 2][i]!));
  });

  it('leaves files that are not turned alone', () => {
    const b: Bounds = { min: [0, 0, 0], max: [1, 2, 3] };
    expect(turnedBox(b, 0)).toBe(b);
    expect(turnedBy(0)).toEqual({});
    expect(turnedBy(undefined)).toEqual({});
  });
});

describe('tightTurnedBounds', () => {
  it.each([-6.679, -120.91, 45])('finds the building exactly at %s degrees, reading only outer elements', async (deg) => {
    // A 40 x 20 m building: slab-free grid of 1 m blocks, so that every element is small.
    const items: number[][] = [];
    for (let x = 0; x < 40; x++) for (let y = 0; y < 20; y++) items.push(corners([x, y, 0], [x + 1, y + 1, 3], deg));
    const load = vi.fn(async (indices: number[]) => new Map(indices.map((i) => [i, items[i]!])));
    const bounds = await tightTurnedBounds(items.map(boxOf), deg, load);
    expectBounds(bounds, [0, 0, 0], [40, 20, 3]);
    expect(load.mock.calls.flatMap(([i]) => i).length).toBeLessThan(items.length);
    // The plain box is larger, which is why the vertices are read.
    expect(turnedBox(items.map(boxOf).reduce((a, b) => boxOf([...a.min, ...a.max, ...b.min, ...b.max])), deg).max[0]).toBeGreaterThan(41);
  });

  it('takes an element without vertices by its box, and never returns too small a result', async () => {
    const item = corners([0, 0, 0], [10, 2, 3], 30);
    const bounds = await tightTurnedBounds([boxOf(item), null], 30, async () => new Map());
    expect(bounds).toEqual(turnedBox(boxOf(item), 30));
    expect(await tightTurnedBounds([null], 30, async () => new Map())).toBeNull();
  });
});
