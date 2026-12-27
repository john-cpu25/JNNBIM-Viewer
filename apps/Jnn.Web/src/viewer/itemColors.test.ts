import { describe, expect, it } from 'vitest';
import { ItemColors } from './itemColors';

const none = new Map<number, string>();

describe('ItemColors', () => {
  it('gives an item its colour back when the highlight over it goes', () => {
    const items = new ItemColors();
    const model = {};
    const colors = new Map([[1, '#ff0000'], [2, '#ff0000'], [3, '#00ff00']]);
    expect(items.change(model, none, colors, true)).toEqual({
      reset: [], highlight: new Map(), color: new Map([['#ff0000', [1, 2]], ['#00ff00', [3]]]),
    });
    // Hover one element: nothing else is touched.
    expect(items.change(model, new Map([[1, 'hover']]), undefined, false)).toEqual({
      reset: [], highlight: new Map([['hover', [1]]]), color: new Map(),
    });
    expect(items.change(model, none, undefined, false)).toEqual({
      reset: [], highlight: new Map(), color: new Map([['#ff0000', [1]]]),
    });
  });

  it('puts one look in the place of another, and only resets what has none left', () => {
    const items = new ItemColors();
    const model = {};
    items.change(model, new Map([[1, 'hover']]), undefined, false);
    expect(items.change(model, new Map([[1, 'select']]), undefined, false)).toEqual({
      reset: [], highlight: new Map([['select', [1]]]), color: new Map(),
    });
    expect(items.change(model, none, new Map([[2, '#ff0000']]), true)).toEqual({
      reset: [1], highlight: new Map(), color: new Map([['#ff0000', [2]]]),
    });
    expect(items.change(model, none, new Map([[2, '#0000ff']]), true)).toEqual({
      reset: [], highlight: new Map(), color: new Map([['#0000ff', [2]]]),
    });
  });

  it('keeps a highlight when the colour under it changes, and shows the new colour after it', () => {
    const items = new ItemColors();
    const model = {};
    items.change(model, new Map([[1, 'select']]), new Map([[1, '#ff0000']]), true);
    expect(items.change(model, new Map([[1, 'select']]), new Map([[1, '#0000ff']]), true).highlight.size).toBe(0);
    expect(items.change(model, none, undefined, false).color).toEqual(new Map([['#0000ff', [1]]]));
  });

  it('resets everything when the colours are turned off, and starts afresh for another model', () => {
    const items = new ItemColors();
    const model = {};
    items.change(model, none, new Map([[1, '#ff0000']]), true);
    expect(items.change(model, none, undefined, true)).toEqual({ reset: [1], highlight: new Map(), color: new Map() });
    expect(items.change({}, new Map([[7, 'select']]), undefined, false).reset).toEqual([]);
  });
});
