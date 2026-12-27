import { EMPTY_VISIBILITY, groupVisibility, hide, isGhosted, isolate, isSolid, isVisible, show, toggleGroup, visibleIds } from './visibility';

describe('visibility rules', () => {
  const all = ['a', 'b', 'c', 'd'];
  it('hides and shows', () => {
    const v = hide(EMPTY_VISIBILITY, ['a']);
    expect(isVisible('a', v)).toBe(false);
    expect(visibleIds(all, v).size).toBe(3);
    expect(isVisible('a', show(v, ['a']))).toBe(true);
  });
  it('isolates', () => {
    const v = isolate(['b', 'c']);
    expect([...visibleIds(all, v)]).toEqual(['b', 'c']);
  });
  it('hidden wins over isolation', () => {
    const v = hide(isolate(['b', 'c']), ['c']);
    expect([...visibleIds(all, v)]).toEqual(['b']);
  });
  it('showing an element outside an isolation adds it', () => {
    const v = show(isolate(['b']), ['d']);
    expect([...visibleIds(all, v)]).toEqual(['b', 'd']);
  });
  it('can leave the others on screen, see-through', () => {
    const v = isolate(['b'], true);
    expect(visibleIds(all, v).size).toBe(4);
    expect(all.filter((id) => isGhosted(id, v))).toEqual(['a', 'c', 'd']);
    expect(all.filter((id) => isSolid(id, v))).toEqual(['b']);
    // Hidden and shown again, a see-through element is see-through still.
    const without = hide(v, ['d']);
    expect([...visibleIds(all, without)]).toEqual(['a', 'b', 'c']);
    expect(all.filter((id) => isSolid(id, show(without, ['d'])))).toEqual(['b']);
    expect(isGhosted('d', show(without, ['d']))).toBe(true);
    // Nothing singled out: nothing see-through.
    expect(isGhosted('a', isolate([], true))).toBe(false);
  });
  it('reports group state and toggles', () => {
    const v = hide(EMPTY_VISIBILITY, ['a']);
    expect(groupVisibility(['a', 'b'], v)).toBe('partial');
    expect(groupVisibility(['b'], v)).toBe('visible');
    expect(groupVisibility(['a'], v)).toBe('hidden');
    expect(groupVisibility(['a', 'b'], toggleGroup(v, ['a', 'b']))).toBe('visible');
    expect(groupVisibility(['b', 'c'], toggleGroup(v, ['b', 'c']))).toBe('hidden');
  });
});
