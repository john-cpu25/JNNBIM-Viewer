import { describe, expect, it } from 'vitest';
import { createEmptyModel } from '../domain/model';
import { createInitialState, reducer, savedViewsKey } from '../state/store';
import { mergeSavedViews, type SavedView } from './savedViews';
import { exportSavedViewsReport } from './savedViewsReport';

const view = (id: string, createdAt: number, extra: Partial<SavedView> = {}): SavedView => ({
  id,
  name: `View ${id}`,
  camera: { position: [1, 2, 3], target: [0, 0, 0], projection: 'perspective' },
  section: null,
  visibility: { hidden: [], isolated: [] },
  xray: false,
  thumbnail: 'data:image/jpeg;base64,AAAA',
  createdAt,
  ...extra,
});

describe('saved views report', () => {
  it('lists views in the order they were made, with section and note, and escapes text', () => {
    const html = exportSavedViewsReport(
      [
        view('b', 2, { note: '<script>alert(1)</script>', section: { kind: 'plane', axis: 'z', offset: 1.5, flipped: false } }),
        view('a', 1),
      ],
      'A & B.ifc',
      'vi',
    );
    expect(html.indexOf('1. View a')).toBeGreaterThan(0);
    expect(html.indexOf('2. View b')).toBeGreaterThan(html.indexOf('1. View a'));
    expect(html).toContain('Z = 1.50 m');
    expect(html).toContain('A &amp; B.ifc');
    expect(html).not.toContain('<script>');
  });
});

describe('saved views of several models', () => {
  const model = (modelId: string) => ({ ...createEmptyModel(), modelId, name: modelId });

  it('come back when the same models are opened again, in any order', () => {
    localStorage.clear();
    let s = createInitialState(model('a.ifc'), 'light');
    s = reducer(s, { type: 'appendModel', model: model('b.ifc') });
    s = reducer(s, { type: 'addSavedView', view: view('ab', 1) });

    let reopened = createInitialState(model('b.ifc'), 'light');
    expect(reopened.savedViews).toEqual([]);
    reopened = reducer(reopened, { type: 'appendModel', model: model('a.ifc') });
    expect(reopened.savedViews.map((v) => v.id)).toEqual(['ab']);
    expect(savedViewsKey(reopened.models)).toBe('a.ifc+b.ifc');
  });

  it('merge without duplicates, newest first', () => {
    expect(mergeSavedViews([view('x', 3)], [view('x', 3), view('y', 5)]).map((v) => v.id)).toEqual(['y', 'x']);
  });
});
