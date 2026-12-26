import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  axisDragParam,
  boxForStorey,
  clampBox,
  cropSection,
  lineSectionBox,
  lineSectionDirection,
  MIN_CROP,
  moveCropEdge,
  moveSection,
  planBox,
  planeFromHit,
  sectionCrop,
  sectionFootprint,
  sectionLine,
  uncropSection,
  snapValue,
} from './sectionMath';
import { fromTurned, toTurned } from './turnedBounds';
import type { Bounds, Vec3 } from './ViewerAdapter';

describe('sectionMath', () => {
  describe('axisDragParam', () => {
    it('computes parameter t along axis perpendicular to view direction', () => {
      // Ray from (0, 0, 10) in direction (0, 0, -1)
      const o = new THREE.Vector3(0, 0, 10);
      const r = new THREE.Vector3(0, 0, -1);
      // Axis along X through p0 = (0, 0, 0)
      const p0 = new THREE.Vector3(0, 0, 0);
      const d = new THREE.Vector3(1, 0, 0);

      const t = axisDragParam(o, r, p0, d);
      expect(t).not.toBeNull();
      expect(t).toBeCloseTo(0, 4);

      // Ray offset by 3 units along X: (3, 0, 10) -> (3, 0, -1)
      const oOffset = new THREE.Vector3(3, 0, 10);
      const tOffset = axisDragParam(oOffset, r, p0, d);
      expect(tOffset).not.toBeNull();
      expect(tOffset).toBeCloseTo(3, 4);
    });

    it('returns null when axis is nearly parallel to view ray', () => {
      const o = new THREE.Vector3(0, 0, 10);
      const r = new THREE.Vector3(0, 0, -1);
      const p0 = new THREE.Vector3(0, 0, 0);
      const d = new THREE.Vector3(0, 0, 1); // parallel to ray

      expect(axisDragParam(o, r, p0, d)).toBeNull();
    });
  });

  describe('snapValue', () => {
    it('snaps to specified step', () => {
      expect(snapValue(1.234, 0.1)).toBeCloseTo(1.2, 4);
      expect(snapValue(1.267, 0.1)).toBeCloseTo(1.3, 4);
      expect(snapValue(1.234, 0.01)).toBeCloseTo(1.23, 4);
      expect(snapValue(1.234, 0)).toBe(1.234);
    });
  });

  describe('clampBox', () => {
    const limits: Bounds = { min: [-10, -10, 0], max: [10, 10, 10] };
    const min: Vec3 = [0, 0, 0];
    const max: Vec3 = [5, 5, 5];

    it('clamps min value to avoid min >= max and limits - 10', () => {
      // Trying to move min X above max X - 0.1
      expect(clampBox(min, max, 0, 'min', 5.5, limits)).toBeCloseTo(4.9, 4);
      // Trying to move min X far below limits.min[0] - 10 (-20)
      expect(clampBox(min, max, 0, 'min', -25, limits)).toBeCloseTo(-20, 4);
      // Normal valid min value
      expect(clampBox(min, max, 0, 'min', 2, limits)).toBe(2);
    });

    it('clamps max value to avoid max <= min and limits + 10', () => {
      // Trying to move max X below min X + 0.1
      expect(clampBox(min, max, 0, 'max', -1, limits)).toBeCloseTo(0.1, 4);
      // Trying to move max X far above limits.max[0] + 10 (20)
      expect(clampBox(min, max, 0, 'max', 25, limits)).toBeCloseTo(20, 4);
      // Normal valid max value
      expect(clampBox(min, max, 0, 'max', 4, limits)).toBe(4);
    });
  });

  describe('planeFromHit', () => {
    const hitPoint: Vec3 = [3, 4, 2];
    const viewDir: Vec3 = [0, -1, 0];

    it('determines axis and flipped state for 6 cardinal normals', () => {
      // +X
      expect(planeFromHit(hitPoint, [1, 0, 0], viewDir)).toEqual({
        axis: 'x',
        offset: 3,
        flipped: false,
      });
      // -X
      expect(planeFromHit(hitPoint, [-1, 0, 0], viewDir)).toEqual({
        axis: 'x',
        offset: 3,
        flipped: true,
      });
      // +Y
      expect(planeFromHit(hitPoint, [0, 1, 0], viewDir)).toEqual({
        axis: 'y',
        offset: 4,
        flipped: false,
      });
      // -Y
      expect(planeFromHit(hitPoint, [0, -1, 0], viewDir)).toEqual({
        axis: 'y',
        offset: 4,
        flipped: true,
      });
      // +Z
      expect(planeFromHit(hitPoint, [0, 0, 1], viewDir)).toEqual({
        axis: 'z',
        offset: 2,
        flipped: false,
      });
      // -Z
      expect(planeFromHit(hitPoint, [0, 0, -1], viewDir)).toEqual({
        axis: 'z',
        offset: 2,
        flipped: true,
      });
    });

    it('falls back to view direction when normal is null', () => {
      // viewDir = [0, -1, 0] -> normal fallback = [0, 1, 0] -> axis Y, flipped false
      expect(planeFromHit(hitPoint, null, [0, -1, 0])).toEqual({
        axis: 'y',
        offset: 4,
        flipped: false,
      });
    });
  });

  describe('boxForStorey', () => {
    const storeys = [
      { elevation: 0.0, name: 'Tầng 1' },
      { elevation: 3.6, name: 'Tầng 2' },
      { elevation: 7.2, name: 'Tầng 3' },
    ];
    const current = { min: [-5, -5, 0] as Vec3, max: [5, 5, 10] as Vec3 };
    const bounds: Bounds = { min: [-10, -10, 0], max: [10, 10, 9] };

    it('fits middle storey', () => {
      // Index 1 = Tầng 2 (3.6m to 7.2m)
      const res = boxForStorey(storeys, 1, current, bounds);
      expect(res.min[2]).toBeCloseTo(3.55, 4); // 3.6 - 0.05
      expect(res.max[2]).toBeCloseTo(7.15, 4); // 7.2 - 0.05
      expect(res.min[0]).toBe(-5);
      expect(res.max[1]).toBe(5);
    });

    it('fits top storey using model bounds + 0.5m', () => {
      // Index 2 = Tầng 3 (7.2m to bounds.max[2] + 0.5 = 9.5m)
      const res = boxForStorey(storeys, 2, current, bounds);
      expect(res.min[2]).toBeCloseTo(7.15, 4);
      expect(res.max[2]).toBeCloseTo(9.5, 4);
    });
  });
});

describe('section line on a plan', () => {
  it('snaps to the walls of a turned building, keeping its start', () => {
    const rot = -6.679;
    const near = fromTurned([10, 0.4, 0], rot);
    const { to, rotation, length } = sectionLine([0, 0, 0], near, rot);
    expect(rotation).toBeCloseTo(rot, 9);
    expect(length).toBeCloseTo(10, 6);
    expect(toTurned(to, rot)[1]).toBeCloseTo(0, 9);
    expect(sectionLine([0, 0, 0], near, rot, false).rotation).not.toBeCloseTo(rot, 1);
    // 20 degrees off the walls is meant.
    expect(sectionLine([0, 0, 0], fromTurned([10, 0, 0], rot + 20), rot).rotation).toBeCloseTo(rot + 20, 6);
  });

  it.each([0, 37, -120.91, 180])('keeps what is left of the line and looks at it, line at %s degrees', (rotation) => {
    const from = fromTurned([2, 3, 0], rotation);
    const to = fromTurned([12, 3, 0], rotation);
    const bounds = { min: [-20, -20, 0] as Vec3, max: [20, 20, 9] as Vec3 };
    const shape = { from, to, rotation, flipped: false, depth: null, heights: null };
    const box = lineSectionBox(shape, bounds);
    [2, 3, -1].forEach((v, i) => expect(box.min[i]).toBeCloseTo(v));
    [12, 21, 10].forEach((v, i) => expect(box.max[i]).toBeCloseTo(v));
    // The camera stands on the side that is cut away.
    expect(toTurned(lineSectionDirection(rotation, false), rotation)[1]).toBeCloseTo(-1);
    expect(lineSectionBox({ ...shape, flipped: true }, bounds).max[1]).toBeCloseTo(3);
    expect(toTurned(lineSectionDirection(rotation, true), rotation)[1]).toBeCloseTo(1);
  });
});

describe('cropping', () => {
  const bounds: Bounds = { min: [-20, -20, 0], max: [20, 20, 9] };
  const shape = (rotation: number, over = {}) => ({
    from: fromTurned([2, 3, 0], rotation), to: fromTurned([12, 3, 0], rotation), rotation, flipped: false, depth: null as number | null, heights: null, ...over,
  });
  const near = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 6));

  it('stops a side short of the opposite one', () => {
    const rect = { min: [0, 0] as [number, number], max: [10, 5] as [number, number] };
    expect(moveCropEdge(rect, 'left', 4)).toEqual({ min: [4, 0], max: [10, 5] });
    expect(moveCropEdge(rect, 'left', 40).min[0]).toBeCloseTo(10 - MIN_CROP);
    expect(moveCropEdge(rect, 'top', -3).max[1]).toBeCloseTo(MIN_CROP);
    expect(rect).toEqual({ min: [0, 0], max: [10, 5] });
  });

  it('shows part of a plan', () => {
    const range = { above: 1.2, below: 1.5 };
    expect(planBox(3, range, bounds)).toEqual({ min: [-21, -21, 1.5], max: [21, 21, 4.2] });
    expect(planBox(3, range, bounds, { min: [0, 1], max: [5, 6] })).toEqual({ min: [0, 1, 1.5], max: [5, 6, 4.2] });
  });

  it.each([0, -6.6786, -120.91])('crops a section sideways by its ends and upwards by its heights, line at %s degrees', (rotation) => {
    const s = shape(rotation);
    near([...sectionCrop(s, bounds).min, ...sectionCrop(s, bounds).max], [2, -1, 12, 10]);
    const wider = { ...s, ...cropSection(s, bounds, 'right', 15) };
    near([...sectionCrop(wider, bounds).max], [15, 10]);
    // The cut stays where it was.
    expect(toTurned(wider.to, rotation)[1]).toBeCloseTo(3, 9);
    const lower = { ...wider, ...cropSection(wider, bounds, 'top', 4) };
    near([...sectionCrop(lower, bounds).min, ...sectionCrop(lower, bounds).max], [2, -1, 15, 4]);
    const whole = { ...lower, ...uncropSection(lower, bounds) };
    near([...sectionCrop(whole, bounds).min, ...sectionCrop(whole, bounds).max], [-21, -1, 21, 10]);
  });

  it.each([[false, 'bottom', 'top', 7], [true, 'top', 'bottom', -1]] as const)(
    'moves the line and the depth from the plan (looking the other way: %s)',
    (flipped, line, far, deep) => {
      const s = shape(-6.6786, { flipped, depth: 2 });
      near(sectionFootprint(s, bounds).min, [2, flipped ? 1 : 3]);
      const moved = { ...s, ...moveSection(s, bounds, line, 5) };
      expect(toTurned(moved.from, s.rotation)[1]).toBeCloseTo(5, 9);
      expect(toTurned(moved.to, s.rotation)[1]).toBeCloseTo(5, 9);
      expect(moved.depth).toBe(2);
      expect(moveSection(s, bounds, far, deep)).toEqual({ depth: expect.closeTo(4, 9) });
      // Pulled past the line it stops in front of it.
      expect(moveSection(s, bounds, far, flipped ? 8 : 0)).toEqual({ depth: MIN_CROP });
      expect(moveSection(s, bounds, 'left', 0)).toHaveProperty('from');
    },
  );
});
