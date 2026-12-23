import { beforeEach, describe, expect, it } from 'vitest';
import { isRange, loadViewRanges, saveViewRanges } from './viewRange';

describe('view ranges', () => {
  beforeEach(() => localStorage.clear());

  it('starts with the usual plan, and 2 m either way for a view box', () => {
    expect(loadViewRanges()).toEqual({ plan: { above: 1.2, below: 1.5 }, box: { above: 2, below: 2 }, sectionDepth: null });
  });

  it('comes back as it was left', () => {
    const ranges = { plan: { above: -0.4, below: 2 }, box: { above: 2, below: 0 }, sectionDepth: 3 };
    saveViewRanges(ranges);
    expect(loadViewRanges()).toEqual(ranges);
  });

  it('ignores what makes no sense', () => {
    localStorage.setItem('jnn-view-range', JSON.stringify({ plan: { above: -2, below: 1 }, box: 'x', sectionDepth: -1 }));
    expect(loadViewRanges().plan).toEqual({ above: 1.2, below: 1.5 });
    expect(loadViewRanges().box).toEqual({ above: 2, below: 2 });
    expect(loadViewRanges().sectionDepth).toBeNull();
    expect(isRange({ above: 1, below: -0.5 })).toBe(false);
    expect(isRange({ above: Number.NaN, below: 1 })).toBe(false);
  });
});
