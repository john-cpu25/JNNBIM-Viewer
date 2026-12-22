import { beforeEach, describe, expect, it } from 'vitest';
import { createSampleModel } from '../domain/sampleModel';
import { createInitialState, reducer } from '../state/store';
import { elementColors } from './categoryColors';

describe('colours by category', () => {
  beforeEach(() => localStorage.clear());
  const model = createSampleModel();
  const category = model.elements[0]!.category;

  it('starts off and without any colour', () => {
    expect(createInitialState(model, 'light')).toMatchObject({ colorFilter: false, categoryColors: {} });
  });

  it('paints only categories the user gave a colour', () => {
    const s = reducer(createInitialState(model, 'light'), { type: 'setCategoryColor', category, color: '#ff8800' });
    const painted = elementColors(model.elements, s.categoryColors);
    expect(painted.size).toBe(model.elements.filter((e) => e.category === category).length);
    expect(new Set(painted.values())).toEqual(new Set(['#ff8800']));
  });

  it('remembers the colours but opens with the filter off', () => {
    let s = reducer(createInitialState(model, 'light'), { type: 'setColorFilter', on: true });
    s = reducer(s, { type: 'setCategoryColor', category, color: '#ff8800' });
    s = reducer(s, { type: 'setCategoryColor', category: 'IfcSlab', color: '#0088ff' });
    s = reducer(s, { type: 'setCategoryColor', category: 'IfcSlab', color: null });
    expect(createInitialState(model, 'light')).toMatchObject({ colorFilter: false, categoryColors: { [category]: '#ff8800' } });
    expect(reducer(s, { type: 'setCategoryColor', color: null }).categoryColors).toEqual({});
    expect(createInitialState(model, 'light').categoryColors).toEqual({});
  });

  it('ignores damaged storage', () => {
    localStorage.setItem('jnn-category-colors', '{"IfcWall":"red;x","IfcSlab":"#112233"}');
    expect(createInitialState(model, 'light').categoryColors).toEqual({ IfcSlab: '#112233' });
    localStorage.setItem('jnn-category-colors', 'null');
    expect(createInitialState(model, 'light').categoryColors).toEqual({});
  });
});
