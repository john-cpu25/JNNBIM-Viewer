import { describe, expect, it } from 'vitest';
import type { CameraState, Vec3 } from './ViewerAdapter';
import {
  dimensionGraphic, dimensionLine, dimensionText, dimensionValue, flatViewNormal, makeDimension, planeThrough, workPlane,
} from './dimension';

const near = (a: Vec3, b: Vec3) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 6));
const iso: CameraState = { position: [20, -20, 15], target: [0, 0, 0], projection: 'perspective' };
const floor = workPlane([0, 0, 3], [0, 0, 1]);

describe('dimensions', () => {
  it('measure on the plane, whatever the height of the points', () => {
    const d = makeDimension('d', 'length', floor, [0, 0, 0], [3, 4, 7], [0, 5, 3], 'aligned');
    expect(dimensionValue(d)).toBeCloseTo(5, 9);
    near(d.a, [0, 0, 3]);
    near(d.b, [3, 4, 3]);
  });

  it('run the dimension line through the placed point, square to the witness lines', () => {
    const [a, b] = dimensionLine(makeDimension('d', 'length', floor, [0, 0, 3], [6, 0, 3], [2, 1.5, 3], 'aligned'));
    near(a, [0, 1.5, 3]);
    near(b, [6, 1.5, 3]);
  });

  it('are level or upright depending on where they are placed', () => {
    const value = (at: Vec3) => dimensionValue(makeDimension('d', 'length', floor, [0, 0, 3], [6, 2, 3], at, 'linear'));
    expect(value([3, 5, 3])).toBeCloseTo(6, 9);
    expect(value([9, 1, 3])).toBeCloseTo(2, 9);
    // Points level with each other have no height to measure.
    expect(dimensionValue(makeDimension('d', 'length', floor, [0, 0, 3], [6, 0, 3], [9, 0.1, 3], 'linear'))).toBeCloseTo(6, 9);
  });

  it('follow the walls of a building at an angle to its file', () => {
    const plane = workPlane([0, 0, 0], [0, 0, 1], 30);
    const [c, s] = [Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)];
    const d = makeDimension('d', 'length', plane, [0, 0, 0], [6 * c - 2 * s, 6 * s + 2 * c, 0], [3 * c - 8 * s, 3 * s + 8 * c, 0], 'linear');
    expect(dimensionValue(d)).toBeCloseTo(6, 9);
  });

  it('write millimetres without a unit', () => {
    expect(dimensionText(1.5, 'mm', 1)).toBe('1500');
    expect(dimensionText(1.50049, 'mm', 1)).toBe('1500.5');
    expect(dimensionText(1.5, 'm', 2)).toBe('1.50 m');
  });
});

describe('planes', () => {
  it('knows the plane of a flat view, and that perspective has none', () => {
    const top: CameraState = { position: [0, 0, 50], target: [0, 0, 0], projection: 'orthographic' };
    near(flatViewNormal(top, 0)!, [0, 0, 1]);
    near(flatViewNormal({ ...top, position: [0, -50, 0] }, 0)!, [0, -1, 0]);
    expect(flatViewNormal({ ...top, projection: 'perspective' }, 0)).toBeNull();
    expect(flatViewNormal({ ...top, position: [10, -50, 0] }, 0)).toBeNull();
  });

  it('keeps the true length between any two points', () => {
    const pairs: [Vec3, Vec3][] = [[[0, 0, 0], [5, 0, 0]], [[0, 0, 0], [0, 0, 3]], [[0, 0, 0], [2, 3, 6]]];
    for (const [a, b] of pairs) {
      const d = makeDimension('d', 'length', planeThrough(a, b, iso, 0), a, b, [1, 1, 1], 'aligned');
      expect(dimensionValue(d)).toBeCloseTo(Math.hypot(...b), 9);
    }
  });

  it('takes the plane that faces the viewer', () => {
    const above: CameraState = { ...iso, position: [3, -3, 40] };
    near(planeThrough([0, 0, 0], [5, 0, 0], above, 0).normal, [0, 0, 1]);
    const low: CameraState = { ...iso, position: [3, -40, 3] };
    expect(Math.abs(planeThrough([0, 0, 0], [5, 0, 0], low, 0).normal[1])).toBeCloseTo(1, 6);
  });
});

describe('how a dimension looks', () => {
  const project = (p: Vec3) => ({ x: p[0] * 100, y: -p[1] * 100 });
  const graphic = (from: Vec3, to: Vec3, at: Vec3, text = '1500') =>
    dimensionGraphic(makeDimension('d', 'length', workPlane([0, 0, 0], [0, 0, 1]), from, to, at, 'aligned'), text, project)!;

  it('has a line, two witness lines that leave a gap, two ticks and text above the line', () => {
    const g = graphic([0, 0, 0], [3, 0, 0], [0, 1, 0]);
    expect(g.lines).toHaveLength(3);
    expect(g.ticks).toHaveLength(2);
    expect(g.lines[1]![0].y).toBeCloseTo(-5, 6);
    expect(g.lines[1]![1].y).toBeLessThan(-100);
    expect(g.text.x).toBeCloseTo(150, 6);
    expect(g.text.y).toBeLessThan(-100);
    expect(g.text.angle).toBeCloseTo(0, 6);
  });

  it('is never upside down', () => {
    for (const to of [[-3, 0, 0], [0, 3, 0], [0, -3, 0], [-2, -2, 0], [2, -2, 0]] as Vec3[]) {
      const { angle } = graphic([0, 0, 0], to, [0, 0, 0]).text;
      expect(angle).toBeGreaterThanOrEqual(-90.1);
      expect(angle).toBeLessThan(90);
    }
  });

  it('puts text that does not fit next to the line', () => {
    expect(graphic([0, 0, 0], [0.2, 0, 0], [0, 1, 0]).text.x).toBeGreaterThan(20);
  });

  it('is left out when a point is behind the camera', () => {
    const d = makeDimension('d', 'length', floor, [0, 0, 3], [6, 0, 3], [2, 1, 3], 'aligned');
    expect(dimensionGraphic(d, '1', () => null)).toBeNull();
  });
});
