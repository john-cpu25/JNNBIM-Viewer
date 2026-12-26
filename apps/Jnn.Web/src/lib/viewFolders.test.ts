import { beforeEach, describe, expect, it } from 'vitest';
import { allFolders, folderName, folderTree, freeFolder, isWithin, loadFolders, movedPath, saveFolders } from './viewFolders';

const items = [
  { id: 'a', name: 'A', folder: 'Basement/Ramp' },
  { id: 'b', name: 'B', folder: 'Basement' },
  { id: 'c', name: 'C' },
];

describe('folders of saved views', () => {
  beforeEach(() => localStorage.clear());

  it('are the remembered ones and those the views are in, with the ones above', () => {
    expect(allFolders(['Level 10', 'Level 2'], items)).toEqual(['Basement', 'Basement/Ramp', 'Level 2', 'Level 10']);
  });

  it('become a tree that counts what is below', () => {
    const [basement, empty] = folderTree(['Empty'], items);
    expect(basement).toMatchObject({ path: 'Basement', count: 2, items: [items[1]], folders: [{ name: 'Ramp', count: 1, items: [items[0]] }] });
    expect(empty).toMatchObject({ path: 'Empty', count: 0 });
  });

  it('take along what is in them', () => {
    expect(movedPath('Basement/Ramp', 'Basement', 'P1')).toBe('P1/Ramp');
    expect(movedPath('Basement', 'Basement', 'Cores/Basement')).toBe('Cores/Basement');
    expect(movedPath('Basement 2', 'Basement', 'P1')).toBe('Basement 2');
    // Taken away: the rest moves up.
    expect(movedPath('Basement/Ramp', 'Basement', '')).toBe('Ramp');
    expect(movedPath('Basement', 'Basement', '')).toBe('');
    expect(movedPath('A/B/C', 'A/B', 'A')).toBe('A/C');
    expect(isWithin('Basement 2', 'Basement')).toBe(false);
  });

  it('get a name that is free and has no slash in it', () => {
    expect(freeFolder('', 'Folder', ['Folder 1'])).toBe('Folder 2');
    expect(freeFolder('Basement', 'Folder', ['Folder 1'])).toBe('Basement/Folder 1');
    expect(folderName('  Lift /  stair ')).toBe('Lift - stair');
  });

  it('are kept for the set of files, and broken data is left out', () => {
    expect(saveFolders('x', ['A', 'A/B'])).toBe(true);
    expect(loadFolders('x')).toEqual(['A', 'A/B']);
    expect(loadFolders('y')).toEqual([]);
    localStorage.setItem('jnn-view-folders-x', '[1,"A",""]');
    expect(loadFolders('x')).toEqual(['A']);
    localStorage.setItem('jnn-view-folders-x', '{');
    expect(loadFolders('x')).toEqual([]);
  });
});
