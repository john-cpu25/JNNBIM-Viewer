import { beforeEach, describe, expect, it } from 'vitest';
import { createSampleModel } from '../domain/sampleModel';
import type { JnnModel } from '../domain/model';
import type { SavedSection } from '../lib/savedSections';
import type { SavedView } from '../lib/savedViews';
import type { Dimension } from '../viewer/dimension';
import type { Bounds, CameraState } from '../viewer/ViewerAdapter';
import { createInitialState, type Action } from './store';
import { createPanes, panesReducer, viewOf, type PanesAction, type PanesState } from './panes';
import { drawingOf, shownIn } from './tabs';

const bounds: Bounds = { min: [-20, -20, 0], max: [20, 20, 9] };
const section: SavedSection = {
  id: 's', name: 'Section 1', from: [-5, 0, 0], to: [5, 0, 0], rotation: 0, flipped: false, depth: null, heights: null, storeyId: null,
};

describe('two views', () => {
  const model = createSampleModel();
  const other: JnnModel = { ...model, modelId: 'other', name: 'other', elements: model.elements.slice(0, 5).map((e) => ({ ...e, id: `other:${e.id}`, modelId: 'other' })) };
  let s: PanesState;
  const act = (pane: number, action: Action) => (s = panesReducer(s, { type: 'in', pane, action }));
  const see = (i: 0 | 1) => viewOf(s.shared, s.panes[i]!.own);
  const ids = model.elements.slice(0, 3).map((e) => e.id);

  beforeEach(() => {
    localStorage.clear();
    s = createPanes(createInitialState(model, 'light'));
    s = panesReducer(s, { type: 'split' });
  });

  it('start with a plain second view, and work goes on in it', () => {
    act(0, { type: 'hide', ids });
    s = panesReducer(createPanes(see(0)), { type: 'split' });
    expect(s.panes).toHaveLength(2);
    expect(s.active).toBe(1);
    expect(see(1)).toMatchObject({ section: null, plan: null, projection: 'perspective' });
    expect(see(1).visibility.hidden.size).toBe(0);
    // Splitting again changes nothing.
    expect(panesReducer(s, { type: 'split' })).toBe(s);
  });

  it('share the selection and know where it was made', () => {
    act(1, { type: 'select', ids });
    expect(see(0).selection).toEqual(ids);
    expect(s.selectedIn).toBe(1);
    act(0, { type: 'toggleXray' });
    expect(s.selectedIn).toBe(1);
  });

  it('are cut, hidden, measured and coloured each on its own', () => {
    const before = s.panes[1];
    const actions: Action[] = [
      { type: 'hide', ids }, { type: 'toggleXray' }, { type: 'setColorFilter', on: true }, { type: 'setProjection', projection: 'orthographic' },
      { type: 'setSection', section: { kind: 'plane', axis: 'z', offset: 2, flipped: false } }, { type: 'setMeasurePanelOpen', open: true },
      { type: 'toggleGrid' },
      { type: 'hover', id: ids[0]! },
    ];
    for (const a of actions) act(0, a);
    // Not even a new object: the other view is not drawn again.
    expect(s.panes[1]).toBe(before);
    expect(see(0)).toMatchObject({ xray: true, colorFilter: true, projection: 'orthographic', measurePanelOpen: true });
  });

  it('show the same change of a section that is open in both', () => {
    act(0, { type: 'addSection', section });
    for (const pane of [0, 1]) act(pane, { type: 'openSection', id: 's', bounds });
    act(0, { type: 'updateSection', id: 's', patch: { heights: [1, 4], depth: 2 } });
    expect(see(1).section).toMatchObject({ min: [-5, 0, 1], max: [5, 2, 4] });
    expect(see(0).section).toEqual(see(1).section);
    act(1, { type: 'deleteSection', id: 's' });
    expect([see(0).sectionView, see(1).sectionView, see(0).section]).toEqual([null, null, null]);
  });

  it('get and lose files together', () => {
    act(0, { type: 'enterPlan', bounds });
    act(1, { type: 'appendModel', model: other });
    expect(s.shared.models.map((m) => m.modelId)).toEqual([model.modelId, 'other']);
    expect(see(0).plan).toBeNull();
    act(0, { type: 'toggleModelVisibility', modelId: 'other', visible: false });
    expect(see(1).visibility.hidden.has(other.elements[0]!.id)).toBe(true);
    // A second view opened now leaves the hidden file hidden too.
    const again = panesReducer(panesReducer(s, { type: 'close', pane: 1 }), { type: 'split' });
    expect(again.panes[1]!.own.visibility.hidden.has(other.elements[0]!.id)).toBe(true);
    act(1, { type: 'toggleXray' });
    act(0, { type: 'setModel', model: other });
    expect([see(0).xray, see(1).xray, see(1).visibility.hidden.size]).toEqual([false, false, 0]);
  });

  it('leave the one that is not closed as it is, under its own key', () => {
    act(1, { type: 'hide', ids });
    const kept = s.panes[1];
    const closed = panesReducer(s, { type: 'close', pane: 0 });
    expect(closed.panes).toEqual([kept]);
    expect(closed.active).toBe(1);
    // What comes late from the closed view is dropped.
    expect(panesReducer(closed, { type: 'in', pane: 0, action: { type: 'toggleXray' } })).toBe(closed);
    // The last one cannot be closed.
    expect(panesReducer(closed, { type: 'close', pane: 1 })).toBe(closed);
    expect(panesReducer(closed, { type: 'split' }).panes.map((p) => p.key)).toEqual([1, 2]);
  });
});

describe('tabs of a view', () => {
  const base = createSampleModel();
  const model: JnnModel = {
    ...base,
    storeys: [{ id: 'g', name: 'GROUND', elevation: 0, z: 0 }, { id: '1', name: 'LEVEL 1', elevation: 3, z: 3 }],
  };
  const ids = model.elements.slice(0, 3).map((e) => e.id);
  const from = (x: number): CameraState => ({ position: [x, 0, 0], target: [0, 0, 0], projection: 'perspective' });
  let s: PanesState;
  const send = (action: PanesAction) => (s = panesReducer(s, action));
  /** `x`: where the views look from when it happens. */
  const act = (action: Action, x = 0, pane = s.panes[0].key) => send({ type: 'in', pane, action, cameras: Object.fromEntries(s.panes.map((p) => [p.key, from(x + p.key * 100)])) });
  const see = (i = 0) => viewOf(s.shared, s.panes[i]!.own);
  const strip = (i = 0) => {
    const p = s.panes[i]!;
    return p.tabs.map((t) => `${t.id === p.tab ? '*' : ''}${drawingOf(shownIn(p, t)) ?? '3d'}`);
  };
  const dimension = { id: 'd', tool: 'length', a: [0, 0, 0], b: [1, 0, 0], dir: [1, 0, 0], at: [0, 1, 0], plane: { origin: [0, 0, 0], normal: [0, 0, 1], u: [1, 0, 0] } } as Dimension;

  beforeEach(() => {
    localStorage.clear();
    s = createPanes(createInitialState(model, 'light'));
    act({ type: 'addSection', section });
  });

  it('open a plan and a section next to the 3D view, each with what is hidden and dimensioned in it', () => {
    act({ type: 'hide', ids });
    act({ type: 'toggleXray' });
    act({ type: 'enterPlan', bounds }, 1);
    expect(strip()).toEqual(['3d', '*plan:g']);
    // Nothing is missing from a drawing that was just opened.
    expect(see()).toMatchObject({ xray: false, visibility: { hidden: new Set() }, projection: 'orthographic' });
    act({ type: 'addDimension', dimension });
    act({ type: 'openSection', id: 's', bounds }, 2);
    expect(strip()).toEqual(['3d', 'plan:g', '*section:s']);
    expect(see()).toMatchObject({ dimensions: [], measurements: [], projection: 'orthographic' });

    send({ type: 'showTab', pane: 0, tab: s.panes[0].tabs[0]!.id, cameras: { 0: from(3) } });
    expect(see()).toMatchObject({ xray: true, plan: null, sectionView: null, section: null, projection: 'perspective' });
    expect(see().visibility.hidden.size).toBe(3);
    expect(s.panes[0].look.camera).toEqual(from(1));
    send({ type: 'showTab', pane: 0, tab: s.panes[0].tabs[1]!.id, cameras: { 0: from(4) } });
    expect(see().plan?.storeyId).toBe('g');
    expect(see().measurements).toHaveLength(1);
    expect(s.panes[0].look.camera).toEqual(from(2));
  });

  it('come back to the front instead of opening twice', () => {
    act({ type: 'enterPlan', bounds });
    act({ type: 'show3d' });
    expect(strip()).toEqual(['*3d', 'plan:g']);
    act({ type: 'enterPlan', bounds });
    act({ type: 'openSection', id: 's', bounds });
    act({ type: 'enterPlan', bounds, storeyId: 'g' });
    act({ type: 'openSection', id: 's', bounds });
    expect(strip()).toEqual(['3d', 'plan:g', '*section:s']);
    act({ type: 'enterPlan', bounds, storeyId: '1' });
    expect(strip()).toEqual(['3d', 'plan:g', 'section:s', '*plan:1']);
    // The one that was open last.
    act({ type: 'show3d' });
    act({ type: 'enterPlan', bounds });
    expect(see().plan?.storeyId).toBe('1');
  });

  it('are closed by the bar of a drawing, back to 3D, and by their own cross, back to the last one', () => {
    act({ type: 'enterPlan', bounds });
    act({ type: 'openSection', id: 's', bounds });
    act({ type: 'closeSectionView' });
    expect(strip()).toEqual(['*3d', 'plan:g']);
    act({ type: 'enterPlan', bounds });
    act({ type: 'addDimension', dimension });
    act({ type: 'openSection', id: 's', bounds });
    send({ type: 'closeTab', pane: 0, tab: s.panes[0].tab });
    expect(strip()).toEqual(['3d', '*plan:g']);
    act({ type: 'exitPlan' });
    expect(strip()).toEqual(['*3d']);
    // What was dimensioned is there when it is opened again.
    act({ type: 'enterPlan', bounds });
    expect(see().dimensions).toHaveLength(1);
    // The last 3D view can go as long as a drawing is left, and comes back when it is needed.
    send({ type: 'closeTab', pane: 0, tab: s.panes[0].tabs[0]!.id });
    expect(strip()).toEqual(['*plan:g']);
    send({ type: 'closeTab', pane: 0, tab: s.panes[0].tab });
    expect(strip()).toEqual(['*3d']);
    expect(send({ type: 'closeTab', pane: 0, tab: s.panes[0].tab })).toBe(s);
  });

  it('leave a section that is cut otherwise, or a saved view, to the 3D view', () => {
    const cut = { kind: 'plane' as const, axis: 'x' as const, offset: 1, flipped: false };
    act({ type: 'openSection', id: 's', bounds });
    act({ type: 'setSection', section: cut });
    expect(strip()).toEqual(['*3d', 'section:s']);
    expect(see().section).toEqual(cut);
    act({ type: 'enterPlan', bounds });
    const view: SavedView = { id: 'v', name: 'v', camera: from(9), section: null, visibility: { hidden: ids, isolated: [] }, xray: false, thumbnail: '', createdAt: 1 };
    act({ type: 'applySavedView', view });
    expect(strip()).toEqual(['*3d', 'plan:g', 'section:s']);
    expect(see()).toMatchObject({ section: null, visibility: { hidden: new Set(ids) } });
    expect(s.panes[0].look).toEqual({ camera: from(9), animate: true });
  });

  it('follow the section they show: changed while away, or deleted', () => {
    act({ type: 'openSection', id: 's', bounds });
    act({ type: 'enterPlan', bounds });
    act({ type: 'updateSection', id: 's', patch: { heights: [1, 2] } });
    act({ type: 'openSection', id: 's', bounds });
    expect(see().section).toMatchObject({ min: [-5, 0, 1], max: [5, 21, 2] });
    act({ type: 'deleteSection', id: 's' });
    expect(strip()).toEqual(['3d', '*plan:g']);
    expect(s.shared.sections).toEqual([]);
  });

  it('show the same section the same way in both views', () => {
    send({ type: 'split' });
    act({ type: 'isolate', ids }, 0, 1);
    for (const pane of [0, 1]) act({ type: 'openSection', id: 's', bounds }, 0, pane);
    // Not the storey isolated in the 3D view beside it.
    expect(see(1).visibility.isolated.size).toBe(0);
    act({ type: 'hide', ids }, 0, 1);
    act({ type: 'addDimension', dimension }, 0, 1);
    expect(see(0).visibility).toEqual(see(1).visibility);
    expect(see(0).measurements).toHaveLength(1);
    // Also behind another tab, and when it is opened later.
    act({ type: 'enterPlan', bounds }, 0, 0);
    act({ type: 'showAll' }, 0, 1);
    expect(see(0).visibility.hidden.size).toBe(0);
    act({ type: 'openSection', id: 's', bounds }, 0, 0);
    expect(see(0).visibility.hidden.size).toBe(0);
  });

  it('can be put in another order and into the other view, which hands its drawings back when it closes', () => {
    act({ type: 'enterPlan', bounds });
    act({ type: 'openSection', id: 's', bounds });
    const [, plan, cut] = s.panes[0].tabs.map((t) => t.id);
    send({ type: 'moveTab', pane: 0, tab: cut!, to: 0, before: plan! });
    expect(strip()).toEqual(['3d', '*section:s', 'plan:g']);
    send({ type: 'split' });
    send({ type: 'moveTab', pane: 0, tab: cut!, to: 1, before: null, cameras: { 0: from(7), 1: from(8) } });
    expect([strip(0), strip(1), s.active]).toEqual([['3d', '*plan:g'], ['3d', '*section:s'], 1]);
    expect(s.panes[1]!.look.camera).toEqual(from(7));
    // Open there already: it only comes to the front.
    act({ type: 'openSection', id: 's', bounds }, 0, 0);
    act({ type: 'show3d' }, 0, 1);
    send({ type: 'moveTab', pane: 0, tab: s.panes[0].tab, to: 1, before: null });
    expect([strip(0), strip(1)]).toEqual([['3d', '*plan:g'], ['3d', '*section:s']]);
    send({ type: 'close', pane: 1 });
    expect(strip()).toEqual(['3d', '*plan:g', 'section:s']);
  });

  it('are measured with all files: plans and sections close when one comes or goes', () => {
    act({ type: 'enterPlan', bounds });
    act({ type: 'hide', ids });
    act({ type: 'openSection', id: 's', bounds });
    act({ type: 'appendModel', model: { ...model, modelId: 'other', elements: [{ ...model.elements[0]!, id: 'other:1', modelId: 'other' }] } });
    expect(strip()).toEqual(['*3d']);
    act({ type: 'enterPlan', bounds });
    act({ type: 'toggleModelVisibility', modelId: 'other', visible: false });
    act({ type: 'show3d' });
    expect(see().visibility.hidden.has('other:1')).toBe(true);
    // A tab opened now leaves the file out too.
    act({ type: 'openSection', id: 's', bounds });
    expect([...see().visibility.hidden]).toEqual(['other:1']);
    act({ type: 'setModel', model });
    expect(strip()).toEqual(['*3d']);
  });
});
