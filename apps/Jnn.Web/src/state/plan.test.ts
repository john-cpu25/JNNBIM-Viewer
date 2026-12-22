import { describe, expect, it, vi } from 'vitest';
import { createEmptyModel, type JnnModel } from '../domain/model';
import { runCommand, type CommandId } from '../lib/commands';
import type { Bounds, CameraState, SectionSpec, ViewerAdapter } from '../viewer/ViewerAdapter';
import { createInitialState, reducer } from './store';

const model: JnnModel = {
  ...createEmptyModel(),
  modelId: 'a.ifc',
  storeys: [
    { id: 'b', name: 'BASEMENT', elevation: 54, z: -4.65 },
    { id: 'g', name: 'GROUND', elevation: 56.6, z: -2.05 },
    { id: '1', name: 'LEVEL 1', elevation: 59.08, z: 0.43 },
  ],
};
const bounds: Bounds = { min: [-50, -70, -11], max: [55, 23, 27] };
const camera: CameraState = { position: [1, 2, 3], target: [0, 0, 0], projection: 'perspective' };
const before: SectionSpec = { kind: 'plane', axis: 'x', offset: 5, flipped: false };

const enter = () => {
  let s = createInitialState(model, 'light');
  s = reducer(s, { type: 'setSection', section: before });
  return reducer(s, { type: 'enterPlan', bounds, camera });
};
const cutTop = (s: ReturnType<typeof enter>) => (s.section?.kind === 'box' ? s.section.max[2] : NaN);

describe('flat plan', () => {
  it('opens on the ground storey, orthographic, cut 1.2 m above the floor as the viewer places it', () => {
    const s = enter();
    expect(s.plan?.storeyId).toBe('g');
    expect(s.projection).toBe('orthographic');
    expect(cutTop(s)).toBeCloseTo(-0.85);
  });

  it('follows the storey and the cut height, and stays orthographic', () => {
    let s = reducer(enter(), { type: 'setPlan', storeyId: '1' });
    expect(cutTop(s)).toBeCloseTo(1.63);
    s = reducer(s, { type: 'setPlan', cutHeight: 2 });
    expect(cutTop(s)).toBeCloseTo(2.43);
    expect(reducer(s, { type: 'setProjection', projection: 'perspective' }).projection).toBe('orthographic');
  });

  it('gives back the section and projection when closed', () => {
    const s = reducer(enter(), { type: 'exitPlan' });
    expect(s).toMatchObject({ plan: null, section: before, projection: 'perspective' });
  });

  it('ends when something else takes over the section', () => {
    expect(reducer(enter(), { type: 'setSection', section: null }).plan).toBeNull();
    expect(reducer(enter(), { type: 'selectStorey', storeyId: 'b' }).plan).toBeNull();
  });

  it('works without storeys', () => {
    const s = reducer(createInitialState({ ...model, storeys: [] }, 'light'), { type: 'enterPlan', bounds, camera: null });
    expect(s.plan?.storeyId).toBeNull();
    expect(cutTop(s)).toBeCloseTo(1.2);
  });
});

describe('small section box', () => {
  it('changes size around its centre', () => {
    let s = createInitialState(model, 'light');
    s = reducer(s, { type: 'setSection', section: { kind: 'box', min: [8, 8, 0], max: [12, 12, 4] } });
    s = reducer(s, { type: 'setSmallBoxSize', size: 10 });
    expect(s.section).toEqual({ kind: 'box', min: [5, 5, -3], max: [15, 15, 7] });
  });
});

describe('sections of a building that stands at an angle to its file', () => {
  const turned = { ...model, projectRotation: -6.679 };
  const viewer = {
    id: 'fake',
    capabilities: new Set(['sectionPlane', 'sectionBox']),
    getModelBounds: vi.fn((_id?: string, rotation?: number) => ({
      ok: true,
      value: rotation ? { min: [0, 0, 0], max: [40, 20, 9] } : { min: [-3, -5, 0], max: [42, 24, 9] },
    })),
    getBoundsOf: vi.fn(async () => ({ min: [1, 1, 0], max: [2, 2, 3] })),
  } as unknown as ViewerAdapter;
  const run = (id: CommandId, start = createInitialState(turned, 'light')) => {
    let s = start;
    runCommand(id, s, (a) => (s = reducer(s, a)), viewer);
    return () => s;
  };

  it('cuts along the building, through its own middle', () => {
    expect(run('sectionX')().section).toEqual({ kind: 'plane', axis: 'x', offset: 20, flipped: false, rotation: -6.679 });
    expect(run('sectionModelBox')().section).toMatchObject({ kind: 'box', max: [40.01, 20.01, 9.01], rotation: -6.679 });
  });

  it('keeps the angle when a box is resized, closed and opened again, and around a selection', async () => {
    let s = reducer(run('sectionModelBox')(), { type: 'setSmallBoxSize', size: 4 });
    expect(s.section?.rotation).toBe(-6.679);
    s = reducer(s, { type: 'setSection', section: null });
    expect(run('sectionBox', s)().section?.rotation).toBe(-6.679);
    const after = run('sectionSelection', { ...createInitialState(turned, 'light'), selection: ['a'] });
    await vi.waitFor(() => expect(after().section?.rotation).toBe(-6.679));
    expect(viewer.getBoundsOf).toHaveBeenCalledWith(['a'], -6.679);
  });

  it('adds nothing to files that are not turned', () => {
    const s = run('sectionX', createInitialState(model, 'light'))();
    expect(s.section).not.toHaveProperty('rotation');
  });
});
