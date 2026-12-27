import * as THREE from 'three';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { describe, expect, it, vi } from 'vitest';
import { ModelCutter, SectionCuts, covers, type CuttableModel } from './sectionCut';

/** Boxes standing in a row, cut the way the engine does it: a rectangle of four lines and two triangles each. */
function boxes(all: THREE.Box3[], { room = 1000, place = new THREE.Matrix4() } = {}) {
  const getSection = vi.fn(async (plane: THREE.Plane, ids?: number[]) => {
    const buffer = new Float32Array(room * 3);
    const fillsIndices: number[] = [];
    let index = 0;
    for (const id of ids ?? all.map((_, i) => i)) {
      const { min, max } = all[id]!;
      const y = -plane.constant / plane.normal.y;
      if (y < min.y || y > max.y) continue;
      const c = [[min.x, min.z], [max.x, min.z], [max.x, max.z], [min.x, max.z]] as const;
      const first = index;
      for (let i = 0; i < 4; i++) for (const [x, z] of [c[i]!, c[(i + 1) % 4]!]) buffer.set([x, y, z].slice(0, Math.max(0, buffer.length - index * 3)), Math.min(index++ * 3, buffer.length));
      fillsIndices.push(first, first + 2, first + 4, first, first + 4, first + 6);
    }
    return { buffer, index, fillsIndices };
  });
  const model: CuttableModel = {
    object: { matrixWorld: place },
    getItemsIdsWithGeometry: async () => all.map((_, i) => i),
    getBoxes: async (ids) => ids.map((i) => all[i]!.clone().applyMatrix4(place)),
    getSection,
  };
  return { model, getSection };
}
const box = (x: number, y = 0) => new THREE.Box3(new THREE.Vector3(x, y, 0), new THREE.Vector3(x + 1, y + 3, 1));
/** Keeps what is below a height, as on a plan. */
const below = (y: number) => new THREE.Plane(new THREE.Vector3(0, -1, 0), y);
const everything = () => true;

describe('ModelCutter', () => {
  it('only asks for the elements on the plane, and leaves out what is hidden', async () => {
    const { model, getSection } = boxes([box(0), box(2), box(4, 10)]);
    const cutter = new ModelCutter(model);
    expect((await cutter.cut(below(1.5), everything)).triangles).toHaveLength(12);
    expect(getSection.mock.calls[0]![1]).toEqual([0, 1]);
    await cutter.cut(below(1.5), (id) => id !== 1);
    expect(getSection.mock.calls[1]![1]).toEqual([0]);
    expect((await cutter.cut(below(50), everything)).points).toHaveLength(0);
    expect(getSection).toHaveBeenCalledTimes(2);
  });

  it('goes on in halves when there are more lines than the engine has room for', async () => {
    const { model } = boxes(Array.from({ length: 12 }, (_, i) => box(i * 2)), { room: 40 });
    const { points, triangles } = await new ModelCutter(model).cut(below(1.5), everything);
    expect(points).toHaveLength(12 * 8 * 3);
    expect(triangles).toHaveLength(12 * 6);
    expect(Math.max(...triangles)).toBeLessThan(points.length / 3);
    for (const x of [0.5, 10.5, 22.5]) expect(covers({ points, triangles }, new THREE.Vector3(x, 1.5, 0.5), new THREE.Vector3(0, -1, 0))).toBe(true);
    expect(covers({ points, triangles }, new THREE.Vector3(1.5, 1.5, 0.5), new THREE.Vector3(0, -1, 0))).toBe(false);
  });

  it('knows which element is cut at a place, also in a model that was moved', async () => {
    const { model } = boxes([box(0), box(2)], { place: new THREE.Matrix4().makeTranslation(100, 5, 0) });
    const cutter = new ModelCutter(model);
    expect(await cutter.elementAt(below(6.5), new THREE.Vector3(102.5, 6.5, 0.5), everything)).toBe(1);
    expect(await cutter.elementAt(below(6.5), new THREE.Vector3(101.5, 6.5, 0.5), everything)).toBeNull();
    expect(await cutter.elementAt(below(6.5), new THREE.Vector3(102.5, 6.5, 0.5), (id) => id !== 1)).toBeNull();
  });
});

describe('SectionCuts', () => {
  const settle = () => new Promise((done) => setTimeout(done, 5));
  const start = (hidden = new Set<number>(), selected = new Set<number>(), colors = new Map<number, string>(), all = [box(0), box(2)]) => {
    const { model, getSection } = boxes(all);
    const cuts = new SectionCuts(
      () => [{ id: 'm', model, shown: (id) => !hidden.has(id), selected: (id) => selected.has(id), color: (id) => colors.get(id) }],
      { line: new LineMaterial(), fill: new THREE.MeshBasicMaterial({ color: '#4a5568' }) },
      '#ff8800',
    );
    return { cuts, getSection };
  };
  /** Straight down on a place of the plan. */
  const down = (x: number) => new THREE.Ray(new THREE.Vector3(x, 50, 0.5), new THREE.Vector3(0, -1, 0));

  it('stays on the screen while the other sides of the section are dragged', async () => {
    const { cuts, getSection } = start();
    const top = below(1.5);
    const side = new THREE.Plane(new THREE.Vector3(1, 0, 0), 1);
    cuts.show([top], undefined);
    await settle();
    const [picture] = cuts.object.children;
    expect(picture).toBeDefined();
    const calls = getSection.mock.calls.length;
    side.constant = -2.2;
    cuts.show([top]);
    // The same picture, and a new section with the same cut keeps it as well.
    cuts.show([below(1.5)]);
    await settle();
    expect(cuts.object.children[0]).toBe(picture);
    expect(getSection).toHaveBeenCalledTimes(calls);
    // The dragged side hides part of it.
    expect(cuts.hit(down(2.1), [top, side], true)).toBeNull();
    expect(cuts.hit(down(2.5), [top, side], true)?.point.y).toBeCloseTo(1.5);
  });

  it('goes along with its own plane and is replaced by the cut of the new place', async () => {
    const { cuts } = start();
    const top = below(1.5);
    cuts.show([top]);
    await settle();
    const [picture] = cuts.object.children;
    top.constant = 2;
    cuts.show([top]);
    expect(cuts.object.children[0]).toBe(picture);
    expect(picture!.position.y).toBeCloseTo(0.5, 1);
    // Out of date: nothing can be measured on it.
    expect(cuts.hit(down(0.5), [top], true)).toBeNull();
    await settle();
    expect(cuts.object.children[0]).not.toBe(picture);
    expect(cuts.hit(down(0.5), [top], true)?.point.y).toBeCloseTo(2);
    cuts.show([]);
    expect(cuts.object.children).toHaveLength(0);
  });

  it('gives the outline near the cursor and the element under it', async () => {
    const { cuts } = start();
    const top = below(1.5);
    cuts.show([top]);
    await settle();
    const lines = cuts.linesNear(down(2.05), down(2.15), [top], true);
    expect(lines).toHaveLength(1);
    expect(lines[0]!.map((p) => p[0])).toEqual([2, 2]);
    expect(lines[0]![0]![2]).toBeCloseTo(1.5, 6);
    expect(await cuts.elementAt(cuts.hit(down(2.5), [top], true)!)).toEqual({ modelId: 'm', localId: 1 });
    // From below there is no cut to see.
    expect(cuts.hit(new THREE.Ray(new THREE.Vector3(0.5, -5, 0.5), new THREE.Vector3(0, 1, 0)), [top], true)).toBeNull();
  });

  /** The fills as they are drawn, by how far each is brought to the front. */
  const fills = (cuts: SectionCuts) =>
    cuts.object.children
      .flatMap((cut) => cut.children)
      .flatMap((o) => (o instanceof THREE.Mesh && o.material instanceof THREE.MeshBasicMaterial ? [o.material] : []))
      .sort((a, b) => b.polygonOffsetUnits - a.polygonOffsetUnits)
      .map((m) => `#${m.color.getHexString()}`);

  it('fills what is painted in its colour, and goes back to grey', async () => {
    const colors = new Map([[1, '#ff0000']]);
    const { cuts, getSection } = start(undefined, undefined, colors);
    const top = below(1.5);
    cuts.show([top]);
    await settle();
    expect(fills(cuts).sort()).toEqual(['#4a5568', '#ff0000']);
    // Both can still be measured and picked.
    expect(cuts.hit(down(0.5), [top], true)).not.toBeNull();
    expect(cuts.hit(down(2.5), [top], true)).not.toBeNull();
    expect(cuts.linesNear(down(2.05), down(2.15), [top], true)).toHaveLength(1);

    colors.set(0, '#ff0000');
    cuts.modelsChanged();
    await settle();
    expect(fills(cuts)).toEqual(['#ff0000']);

    colors.clear();
    getSection.mockClear();
    cuts.modelsChanged();
    await settle();
    expect(fills(cuts)).toEqual(['#4a5568']);
    expect(getSection).toHaveBeenCalledTimes(1);
  });

  it('shows the smaller of two that overlap, and the selection over both', async () => {
    const slab = new THREE.Box3(new THREE.Vector3(0, 1, 0), new THREE.Vector3(30, 2, 30));
    const selected = new Set<number>();
    const { cuts } = start(undefined, selected, new Map([[0, '#ff0000'], [1, '#0000ff']]), [box(3), slab]);
    cuts.show([below(1.5)]);
    await settle();
    expect(fills(cuts)).toEqual(['#0000ff', '#ff0000']);
    cuts.litColor = '#00ff00';
    selected.add(1);
    cuts.selectionChanged();
    await settle();
    expect(fills(cuts)).toEqual(['#0000ff', '#ff0000', '#00ff00']);
  });

  it('follows what is hidden and what is selected', async () => {
    const [hidden, selected] = [new Set<number>(), new Set<number>()];
    const { cuts } = start(hidden, selected);
    const top = below(1.5);
    cuts.show([top]);
    await settle();
    hidden.add(0);
    cuts.modelsChanged();
    await settle();
    expect(cuts.hit(down(0.5), [top], true)).toBeNull();
    expect(cuts.hit(down(2.5), [top], true)).not.toBeNull();
    const parts = () => cuts.object.children.reduce((n, c) => n + c.children.length, 0);
    const before = parts();
    selected.add(1);
    cuts.selectionChanged();
    await settle();
    expect(parts()).toBe(before + 2);
    selected.clear();
    cuts.selectionChanged();
    await settle();
    expect(parts()).toBe(before);
  });
});
