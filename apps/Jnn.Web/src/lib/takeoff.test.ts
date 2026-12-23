import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyModel, type JnnElement, type JnnModel } from '../domain/model';
import { createInitialState, reducer, type Action, type AppState } from '../state/store';
import type { ViewerAdapter } from '../viewer/ViewerAdapter';
import { runTakeoff } from './takeoff';

/** A box in the place of each element. */
const shapes: Record<string, [number[], number[]]> = {
  'a:slab': [[0, 0, 0], [10, 6, 0.2]],
  'a:slab2': [[9, 0, 0], [12, 6, 0.2]],
  'a:wall': [[0, 0, 0.2], [10, 0.2, 3.2]],
  'a:up': [[0, 0, 3.2], [10, 6, 3.4]],
  'b:slab': [[0, 0, 0], [50, 50, 0.2]],
  'a:roof': [[0, 0, 9], [10, 6, 9.1]],
};
const element = (id: string, category: string, storey: string | null) =>
  ({ id, modelId: id.split(':')[0]!, category, storey, name: id, quantities: [], properties: [] }) as unknown as JnnElement;
const elements = [
  element('a:slab', 'IfcSlab', 'GROUND'), element('a:slab2', 'IfcSlab', 'GROUND'), element('a:wall', 'IfcWall', 'GROUND'),
  element('a:up', 'IfcSlab', 'LEVEL 1'), element('b:slab', 'IfcSlab', 'GROUND'), element('a:site', 'IfcSite', null),
  element('a:roof', 'IfcSlab', null),
];
const model: JnnModel = {
  ...createEmptyModel(), modelId: 'a', elements,
  storeys: [{ id: 'g', name: 'GROUND', elevation: 0 }, { id: '1', name: 'LEVEL 1', elevation: 3.2 }, { id: '2', name: 'EMPTY', elevation: 6 }],
};
const extract = vi.fn(async (ids: readonly string[]) =>
  ids.flatMap((id) => {
    const shape = shapes[id];
    if (!shape) return [];
    const [[x0, y0, z0], [x1, y1, z1]] = shape as [[number, number, number], [number, number, number]];
    const positions = new Float32Array([
      x0, y0, z0, x1, y0, z0, x1, y1, z0, x0, y1, z0, x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1,
    ]);
    const quads = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];
    const indices = new Uint32Array(quads.flatMap(([a, b, c, d]) => [a!, b!, c!, a!, c!, d!]));
    return [{ id, positions: positions.buffer, indices: indices.buffer, box: { min: [x0, y0, z0], max: [x1, y1, z1] } }];
  }),
);
const viewer = { extractElementGeometries: extract } as unknown as ViewerAdapter;

describe('runTakeoff', () => {
  let s: AppState;
  const dispatch = (a: Action) => (s = reducer(s, a));
  const click = (tool: 'area' | 'volume', id: string) => runTakeoff(tool, { element: s.byId.get(id)! }, s, dispatch, viewer);
  beforeEach(() => {
    localStorage.clear();
    s = createInitialState(model, 'light');
  });

  it('takes the whole storey of the clicked element, in its own file only', async () => {
    await click('volume', 'a:wall');
    expect(s.selection).toEqual(['a:slab', 'a:slab2', 'a:wall']);
    expect(s.measurements).toMatchObject([{ tool: 'volume', label: 'GROUND', value: 12 + 3.6 + 6, unit: 'm3' }]);
    expect(s.takeoffs[0]!.result.rows.map((r) => [r.category, r.count])).toEqual([['IfcSlab', 2], ['IfcWall', 1]]);
  });

  it('gives the floor area once where slabs overlap, and lights up only the slabs', async () => {
    await click('area', 'a:wall');
    expect(s.selection).toEqual(['a:slab', 'a:slab2']);
    expect(s.measurements).toMatchObject([{ tool: 'area', value: 72, unit: 'm2' }]);
  });

  it('takes one element when asked to', async () => {
    dispatch({ type: 'setMeasureScope', scope: { area: 'element', volume: 'element' } });
    await click('volume', 'a:wall');
    await click('area', 'a:wall');
    expect(s.measurements.map((m) => [m.label, m.value])).toEqual([['a:wall', 6], ['a:wall', 30]]);
  });

  it('takes an element without a storey by itself, and says so', async () => {
    await click('volume', 'a:roof');
    expect(s.measurements).toMatchObject([{ label: 'a:roof', value: 6 }]);
    expect(s.notices).toHaveLength(1);
  });

  it('says why when there is nothing to measure', async () => {
    await runTakeoff('area', { storey: model.storeys[2]! }, s, dispatch, viewer);
    await runTakeoff('volume', { storey: model.storeys[2]! }, s, dispatch, viewer);
    expect(s.measurements).toEqual([]);
    expect(s.notices).toHaveLength(2);
  });

  it('reads the shapes of the same elements once', async () => {
    dispatch({ type: 'setMeasureScope', scope: { area: 'element', volume: 'element' } });
    await click('volume', 'a:up');
    extract.mockClear();
    await click('area', 'a:up');
    expect(extract).not.toHaveBeenCalled();
  });
});
