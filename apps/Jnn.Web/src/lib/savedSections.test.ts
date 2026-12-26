import { beforeEach, describe, expect, it } from 'vitest';
import { loadSections, mergeSections, nextSectionName, saveSections, type SavedSection } from './savedSections';

const section = (id: string, over: Partial<SavedSection> = {}): SavedSection => ({
  id, name: `Section ${id}`, from: [0, 0, 0], to: [5, 0, 0], rotation: -6.68, flipped: false, depth: 2, heights: [0, 3], storeyId: 'g', ...over,
});

describe('saved sections', () => {
  beforeEach(() => localStorage.clear());

  it('come back for the same files only', () => {
    saveSections('a.ifc+b.ifc', [section('1'), section('2', { depth: null, heights: null })]);
    expect(loadSections('a.ifc+b.ifc').map((s) => s.id)).toEqual(['1', '2']);
    expect(loadSections('a.ifc')).toEqual([]);
    saveSections('a.ifc+b.ifc', []);
    expect(localStorage).toHaveLength(0);
  });

  it('leave out what is damaged', () => {
    const damaged = [
      null, { id: 'x' }, section('1'), { ...section('2'), from: [0, null, 0] }, { ...section('3'), heights: [3, 0] }, { ...section('4'), depth: -1 },
    ];
    localStorage.setItem('jnn-sections-a_ifc', JSON.stringify(damaged));
    expect(loadSections('a.ifc').map((s) => s.id)).toEqual(['1']);
    localStorage.setItem('jnn-sections-a_ifc', '{');
    expect(loadSections('a.ifc')).toEqual([]);
  });

  it('get the first free number and are joined once each', () => {
    expect(nextSectionName('Section', [section('1'), section('3')])).toBe('Section 2');
    expect(mergeSections([section('1', { name: 'mine' }), section('2')], [section('1'), section('0')]).map((s) => s.name)).toEqual(['mine', 'Section 0', 'Section 2']);
  });
});
