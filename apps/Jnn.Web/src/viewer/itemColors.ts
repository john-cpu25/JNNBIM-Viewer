const groupInto = (groups: Map<string, number[]>, key: string, id: number) => {
  const ids = groups.get(key);
  if (ids) ids.push(id);
  else groups.set(key, [id]);
};

/**
 * Remembers how the items of each model are painted, to tell which ones a change touches.
 * The engine has one slot per item: a highlight takes the place of the item's colour, and
 * the colour has to be painted again when the highlight goes.
 */
export class ItemColors {
  private painted = new WeakMap<object, { highlights: Map<number, string>; colors: ReadonlyMap<number, string> }>();

  /**
   * @param highlights   Style name of each highlighted item.
   * @param next         Colour of each coloured item.
   * @param colorsChanged False when only highlights changed: the colours are then taken as they were.
   * @returns Items to reset first, then to highlight per style and to colour per colour.
   */
  change(
    model: object,
    highlights: Map<number, string>,
    next: ReadonlyMap<number, string> | undefined,
    colorsChanged: boolean,
  ): { reset: number[]; highlight: Map<string, number[]>; color: Map<string, number[]> } {
    const before = this.painted.get(model) ?? { highlights: new Map<number, string>(), colors: new Map<number, string>() };
    const colors = colorsChanged ? new Map(next) : before.colors;
    this.painted.set(model, { highlights, colors });

    const touched = new Set([...before.highlights.keys(), ...highlights.keys()]);
    if (colorsChanged) for (const map of [before.colors, colors]) for (const id of map.keys()) touched.add(id);

    const out = { reset: [] as number[], highlight: new Map<string, number[]>(), color: new Map<string, number[]>() };
    for (const id of touched) {
      const [oldStyle, style] = [before.highlights.get(id), highlights.get(id)];
      const [oldColor, color] = [before.colors.get(id), colors.get(id)];
      // Under a highlight a new colour does not show yet.
      if (oldStyle === style && (style !== undefined || oldColor === color)) continue;
      if (oldStyle !== undefined || oldColor !== undefined) out.reset.push(id);
      if (style !== undefined) groupInto(out.highlight, style, id);
      else if (color !== undefined) groupInto(out.color, color, id);
    }
    return out;
  }
}
