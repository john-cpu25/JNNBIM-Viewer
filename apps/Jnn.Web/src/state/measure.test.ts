import { beforeEach, describe, expect, it } from 'vitest';
import { createSampleModel } from '../domain/sampleModel';
import { makeDimension, workPlane } from '../viewer/dimension';
import type { TakeoffResult } from '../domain/takeoff';
import { createInitialState, reducer, type AppState, type Takeoff } from './store';

const floor = workPlane([0, 0, 0], [0, 0, 1]);
const dimension = (id: string, length: number) => makeDimension(id, 'length', floor, [0, 0, 0], [length, 0, 0], [0, 1, 0], 'aligned');
const result: TakeoffResult = {
  count: 3,
  volume: 12.3456,
  floorArea: 60,
  rows: [{ category: 'IfcSlab', count: 1, volume: 10, area: 62 }, { category: 'IfcWall', count: 2, volume: 2.3456, area: 24 }],
  center: [1, 2, 3],
};
const takeoff = (over: Partial<Takeoff>): Takeoff => ({ id: 'q', tool: 'volume', scope: 'storey', label: 'GROUND', result, ...over });

describe('list of measurements', () => {
  let s: AppState;
  beforeEach(() => {
    localStorage.clear();
    s = createInitialState(createSampleModel(), 'light');
  });

  it('holds dimensions, quantities and what the viewer measured', () => {
    s = reducer(s, { type: 'addDimension', dimension: dimension('d', 1.5) });
    s = reducer(s, { type: 'addTakeoff', takeoff: takeoff({}) });
    s = reducer(s, { type: 'setMeasurements', items: [{ id: 'a', tool: 'angle', value: 90, unit: 'deg', points: [] }] });
    expect(s.measurements.map((m) => [m.id, m.value, m.unit, m.label])).toEqual([
      ['d', 1500, 'mm', undefined],
      ['q', 12.35, 'm3', 'GROUND'],
      ['a', 90, 'deg', undefined],
    ]);
    // The viewer repeating its own list leaves the others alone.
    s = reducer(s, { type: 'setMeasurements', items: [] });
    expect(s.measurements.map((m) => m.id)).toEqual(['d', 'q']);
  });

  it('follows the unit', () => {
    s = reducer(s, { type: 'addDimension', dimension: dimension('d', 1.5) });
    s = reducer(s, { type: 'setMeasureSettings', settings: { unit: 'm', precision: 2 } });
    expect(s.measurements[0]).toMatchObject({ value: 1.5, unit: 'm' });
  });

  it('gives the floor area of a storey without overlaps, and the main side of an element', () => {
    s = reducer(s, { type: 'addTakeoff', takeoff: takeoff({ id: 'storey', tool: 'area' }) });
    s = reducer(s, { type: 'addTakeoff', takeoff: takeoff({ id: 'one', tool: 'area', scope: 'element', result: { ...result, rows: [result.rows[1]!] } }) });
    expect(s.measurements.map((m) => m.value)).toEqual([60, 24]);
  });

  it('measures the same storey again in place', () => {
    s = reducer(s, { type: 'addTakeoff', takeoff: takeoff({}) });
    s = reducer(s, { type: 'addTakeoff', takeoff: takeoff({ result: { ...result, volume: 20 } }) });
    expect(s.measurements.map((m) => m.value)).toEqual([20]);
  });

  it('deletes one and clears all', () => {
    for (const id of ['a', 'b']) s = reducer(s, { type: 'addDimension', dimension: dimension(id, 1) });
    s = reducer(s, { type: 'deleteMeasurement', id: 'a' });
    expect(s.dimensions.map((d) => d.id)).toEqual(['b']);
    s = reducer(s, { type: 'clearMeasurements' });
    expect([s.dimensions, s.takeoffs, s.measurements]).toEqual([[], [], []]);
  });

  it('takes the clicks from a section line being drawn', () => {
    s = reducer(s, { type: 'enterPlan', bounds: { min: [0, 0, 0], max: [10, 10, 10] }, camera: null });
    s = reducer(s, { type: 'setPlan', drawing: true });
    s = reducer(s, { type: 'setMeasurePanelOpen', open: true });
    expect(s.plan!.drawing).toBe(false);
    expect(s.measureTool).toBe('length');
  });
});
