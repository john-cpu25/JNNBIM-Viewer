import { beforeEach, describe, expect, it } from 'vitest';
import { createSampleModel } from '../domain/sampleModel';
import type { JnnModel } from '../domain/model';
import type { SavedSection } from '../lib/savedSections';
import type { Bounds } from '../viewer/ViewerAdapter';
import { createInitialState, type Action } from './store';
import { createPanes, panesReducer, viewOf, type PanesState } from './panes';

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
      { type: 'toggleGrid' }, { type: 'enterPlan', bounds, camera: null }, { type: 'setPlanCrop', crop: { min: [0, 0], max: [5, 5] } },
      { type: 'hover', id: ids[0]! },
    ];
    for (const a of actions) act(0, a);
    // Not even a new object: the other view is not drawn again.
    expect(s.panes[1]).toBe(before);
    expect(see(0)).toMatchObject({ xray: true, colorFilter: true, projection: 'orthographic', measurePanelOpen: true });
  });

  it('show the same change of a section that is open in both', () => {
    act(0, { type: 'addSection', section });
    for (const pane of [0, 1]) act(pane, { type: 'openSection', id: 's', bounds, camera: null });
    act(0, { type: 'updateSection', id: 's', patch: { heights: [1, 4], depth: 2 } });
    expect(see(1).section).toMatchObject({ min: [-5, 0, 1], max: [5, 2, 4] });
    expect(see(0).section).toEqual(see(1).section);
    act(1, { type: 'deleteSection', id: 's' });
    expect([see(0).sectionView, see(1).sectionView, see(0).section]).toEqual([null, null, null]);
  });

  it('get and lose files together', () => {
    act(0, { type: 'enterPlan', bounds, camera: null });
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
