import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyModel, type JnnModel } from '../domain/model';
import { runCommand, type CommandId } from '../lib/commands';
import type { Bounds, CameraState, SectionSpec, ViewerAdapter } from '../viewer/ViewerAdapter';
import type { SavedSection } from '../lib/savedSections';
import { loadViewRanges } from '../lib/viewRange';
import { createInitialState, openedSection, reducer, type AppState } from './store';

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

// The view range is remembered in the browser.
beforeEach(() => localStorage.clear());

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

  it('shows what lies above and below the floor as asked, and remembers it', () => {
    let s = reducer(enter(), { type: 'setPlan', cutHeight: 0, depth: 2 });
    const heights = () => (s.section?.kind === 'box' ? [s.section.min[2], s.section.max[2]] : []);
    // A finish exactly at the level stays.
    expect(heights()).toEqual([expect.closeTo(-4.05), expect.closeTo(-2)]);
    s = reducer(s, { type: 'setPlan', cutHeight: -0.4 });
    expect(heights()).toEqual([expect.closeTo(-4.05), expect.closeTo(-2.45)]);
    // Nothing would be left.
    s = reducer(s, { type: 'setPlan', depth: 0.3 });
    expect(s.plan).toMatchObject({ cutHeight: -0.4, depth: 2 });
    expect(enter().plan).toMatchObject({ cutHeight: -0.4, depth: 2 });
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

  it('puts a view box around the ground storey, along the building', () => {
    expect(run('sectionViewBox')().section).toEqual({
      kind: 'box',
      min: [-1, -1, expect.closeTo(-4.05)],
      max: [41, 21, expect.closeTo(-0.05)],
      rotation: -6.679,
    });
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

describe('section drawn on a plan', () => {
  const planCamera: CameraState = { position: [0, 0, 100], target: [0, 0, 0], projection: 'orthographic', viewHeight: 20 };
  const section = (over: Partial<SavedSection> = {}): SavedSection => ({
    id: 'a', name: 'Section 1', from: [-10, 5, 0], to: [20, 5, 0], rotation: 0, flipped: false,
    depth: loadViewRanges().sectionDepth, heights: null, storeyId: 'g', ...over,
  });
  const open = (s: AppState, id = 'a') => reducer(s, { type: 'openSection', id, bounds, camera: planCamera });
  const draw = () => open(reducer(reducer(enter(), { type: 'setPlan', drawing: true }), { type: 'addSection', section: section() }));
  const flip = (s: AppState) => reducer(s, { type: 'updateSection', id: 'a', patch: { flipped: true } });

  it('shows what lies up the sheet, as wide as the line, and the other side when flipped', () => {
    const s = draw();
    expect(s.plan).toBeNull();
    expect(s.section).toEqual({ kind: 'box', min: [-10, 5, -12], max: [20, 24, 28] });
    expect(flip(s).section).toEqual({ kind: 'box', min: [-10, -71, -12], max: [20, 5, 28] });
    // It must not replace the box the user set up.
    expect(s.lastSectionBox).toEqual({});
  });

  it('looks only as deep as asked, both ways, and remembers it for the next section', () => {
    const deep = (state: AppState, depth: number | null) =>
      reducer(reducer(state, { type: 'setSectionDepth', depth }), { type: 'updateSection', id: 'a', patch: { depth } });
    const s = deep(draw(), 2);
    expect(s.section).toMatchObject({ min: [-10, 5, -12], max: [20, 7, 28] });
    expect(flip(s).section).toMatchObject({ min: [-10, 3, -12], max: [20, 5, 28] });
    expect(draw().section).toMatchObject({ max: [20, 7, 28] });
    expect(deep(s, null).section).toMatchObject({ max: [20, 24, 28] });
  });

  it('goes back to the same plan at the same place, no longer drawing', () => {
    const s = reducer(reducer(draw(), { type: 'setProjection', projection: 'perspective' }), { type: 'returnToPlan' });
    expect(s).toMatchObject({ sectionView: null, projection: 'orthographic', plan: { storeyId: 'g', drawing: false, camera: planCamera } });
    expect(cutTop(s)).toBeCloseTo(-0.85);
    expect(reducer(s, { type: 'exitPlan' })).toMatchObject({ section: before, projection: 'perspective' });
  });

  it('gives back the 3D view when closed, and ends when another section is made', () => {
    expect(reducer(draw(), { type: 'closeSectionView' })).toMatchObject({ sectionView: null, plan: null, section: before, projection: 'perspective' });
    expect(reducer(draw(), { type: 'setSection', section: before }).sectionView).toBeNull();
  });

  it('is kept with its crop when it is closed and when the page is opened again', () => {
    let s = reducer(draw(), { type: 'updateSection', id: 'a', patch: { heights: [0, 6], name: 'Lift' } });
    expect(s.section).toMatchObject({ min: [-10, 5, 0], max: [20, 24, 6] });
    s = reducer(s, { type: 'closeSectionView' });
    expect(s.sections).toHaveLength(1);
    const again = createInitialState(model, 'light');
    expect(again.sections).toEqual([section({ heights: [0, 6], name: 'Lift' })]);
    // Opened from the list, it goes back to the 3D view it was opened from.
    const opened = open(again);
    expect(openedSection(opened)).toMatchObject({ name: 'Lift', bounds });
    expect(opened.section).toMatchObject({ max: [20, 24, 6] });
    expect(reducer(opened, { type: 'closeSectionView' })).toMatchObject({ section: null, sectionView: null, projection: 'perspective' });
  });

  it('opens another section in its place, and still knows the way back', () => {
    const s = open(reducer(draw(), { type: 'addSection', section: section({ id: 'b', from: [0, 0, 0], to: [4, 0, 0] }) }), 'b');
    expect(s.section).toMatchObject({ min: [0, 0, -12] });
    expect(reducer(s, { type: 'returnToPlan' }).plan?.storeyId).toBe('g');
    expect(reducer(s, { type: 'closeSectionView' }).section).toEqual(before);
  });

  it('closes when the section is deleted', () => {
    const s = reducer(draw(), { type: 'deleteSection', id: 'a' });
    expect(s).toMatchObject({ sections: [], sectionView: null, section: before });
    expect(createInitialState(model, 'light').sections).toEqual([]);
  });

  it('opens a plan from a section that was not opened from one', () => {
    let s = open(reducer(createInitialState(model, 'light'), { type: 'addSection', section: section({ storeyId: '1' }) }));
    runCommand('togglePlan', s, (a) => (s = reducer(s, a)), { getCamera: () => ({ ok: true, value: camera }), getModelBounds: () => ({ ok: true, value: bounds }), capabilities: new Set(['plan']) } as unknown as ViewerAdapter);
    expect(s).toMatchObject({ sectionView: null, plan: { storeyId: '1', previous: { section: null, projection: 'perspective' } } });
  });
});

describe('crop of a plan', () => {
  it('stays on the next storey and when the plan is opened again, until it is removed', () => {
    const crop = { min: [0, 0] as [number, number], max: [10, 8] as [number, number] };
    let s = reducer(enter(), { type: 'setPlanCrop', crop });
    expect(s.section).toMatchObject({ min: [0, 0, expect.any(Number)], max: [10, 8, expect.any(Number)] });
    s = reducer(s, { type: 'setPlan', storeyId: '1' });
    expect(s.section).toMatchObject({ min: [0, 0, expect.any(Number)] });
    s = reducer(reducer(s, { type: 'exitPlan' }), { type: 'enterPlan', bounds, camera });
    expect(s.section).toMatchObject({ max: [10, 8, expect.any(Number)] });
    expect(reducer(s, { type: 'setPlanCrop', crop: null }).section).toMatchObject({ min: [-51, -71, expect.any(Number)] });
  });
});
