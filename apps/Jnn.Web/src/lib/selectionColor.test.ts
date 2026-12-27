import { beforeEach, describe, expect, it } from 'vitest';
import { SELECTION_COLOR, hoverColor, loadSelectionColor, saveSelectionColor } from './selectionColor';

describe('selection colour', () => {
  beforeEach(() => localStorage.clear());

  it('is remembered, and orange until one is picked', () => {
    expect(loadSelectionColor()).toBe(SELECTION_COLOR);
    saveSelectionColor('#1c7ed6');
    expect(loadSelectionColor()).toBe('#1c7ed6');
  });

  it('ignores what is not a colour', () => {
    localStorage.setItem('jnn-selection-color', 'red;');
    expect(loadSelectionColor()).toBe(SELECTION_COLOR);
  });

  it('is lighter under the cursor', () => {
    expect(hoverColor('#000000')).toBe('#666666');
    expect(hoverColor('#1c7ed6')).toBe('#77b2e6');
    expect(hoverColor(SELECTION_COLOR)).not.toBe(SELECTION_COLOR);
  });
});
