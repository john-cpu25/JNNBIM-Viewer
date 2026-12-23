import type { Dispatch } from 'react';
import type { Action, AppState, Takeoff } from '../state/store';
import type { JnnElement, Storey } from '../domain/model';
import { elementsOfStorey } from '../domain/model';
import { emptyBounds, isEmpty, center, union } from '../domain/bounds';
import { collectTopFaces, coveredArea, isFloor, measureMesh, type TakeoffResult, type TakeoffRow } from '../domain/takeoff';
import type { ViewerAdapter } from '../viewer/ViewerAdapter';
import { currentLocale, translate } from '../i18n';

const CHUNK = 1000;
/** Selecting a storey to measure it asks for the same elements again in the properties panel. */
const RECENT = 6;
const recent = new Map<string, Promise<TakeoffResult | null>>();

async function measure(ids: readonly string[], byId: ReadonlyMap<string, JnnElement>, viewer: ViewerAdapter): Promise<TakeoffResult | null> {
  if (!viewer.extractElementGeometries) return null;
  const rows = new Map<string, TakeoffRow>();
  const floors: number[] = [];
  let box = emptyBounds();
  for (let i = 0; i < ids.length; i += CHUNK) {
    for (const g of await viewer.extractElementGeometries(ids.slice(i, i + CHUNK))) {
      const category = byId.get(String(g.id))?.category ?? g.ifcClass ?? '—';
      const [positions, indices] = [new Float32Array(g.positions), new Uint32Array(g.indices)];
      const { volume, area } = measureMesh(positions, indices);
      const row = rows.get(category) ?? { category, count: 0, volume: 0, area: 0 };
      rows.set(category, { category, count: row.count + 1, volume: row.volume + volume, area: row.area + area });
      if (isFloor(category)) collectTopFaces(positions, indices, floors);
      box = union(box, g.box);
    }
  }
  const list = [...rows.values()].sort((a, b) => b.volume - a.volume);
  return {
    count: list.reduce((n, r) => n + r.count, 0),
    volume: list.reduce((v, r) => v + r.volume, 0),
    floorArea: coveredArea(floors),
    rows: list,
    center: isEmpty(box) ? null : center(box),
  };
}

/** Volume and area of some elements, from their shapes. Null when the viewer has no shapes to give. */
export function takeOff(ids: readonly string[], byId: ReadonlyMap<string, JnnElement>, viewer: ViewerAdapter): Promise<TakeoffResult | null> {
  const key = ids.join('|');
  let result = recent.get(key);
  if (result) recent.delete(key);
  else {
    result = measure(ids, byId, viewer);
    // A failure is not worth remembering.
    result.catch(() => recent.delete(key));
  }
  recent.set(key, result);
  if (recent.size > RECENT) recent.delete(recent.keys().next().value!);
  return result;
}

/** What a click with the area or volume tool takes in, or what was chosen from the list of storeys. */
export type TakeoffTarget = { element: JnnElement } | { storey: Storey };

/** Measures an element or a storey, selects what was measured and lists the result. */
export async function runTakeoff(
  tool: Takeoff['tool'],
  target: TakeoffTarget,
  state: AppState,
  dispatch: Dispatch<Action>,
  viewer: ViewerAdapter,
): Promise<void> {
  const say = (tone: 'info' | 'warning', key: 'measure.noStorey' | 'measure.noShape' | 'measure.noFloor' | 'takeoff.working') =>
    dispatch({ type: 'notify', tone, text: translate(key, undefined, currentLocale()) });
  const { model, models, byId, measureScope } = state;
  const element = 'element' in target ? target.element : null;
  const storey =
    'storey' in target ? target.storey : model.storeys.find((s) => s.name === target.element.storey || s.id === target.element.storey);
  // Roofs, for one, often belong to no storey: what was clicked is then measured by itself.
  const scope = element && (measureScope[tool] === 'element' || !storey) ? 'element' : 'storey';
  if (scope === 'element' && measureScope[tool] !== 'element') say('info', 'measure.noStorey');

  let ids: string[];
  let label: string;
  let id: string;
  if (scope === 'element') {
    ids = [element!.id];
    label = element!.name;
    id = `${tool}:${element!.id}`;
  } else {
    // Of several open files only the clicked one: the same wall is often in the shop drawings too.
    const shown = new Set(models.filter((m) => m.visible).map((m) => m.modelId));
    const all = elementsOfStorey(model.elements, storey!, element?.modelId).filter((e) => element || shown.has(e.modelId));
    // Only the slabs make floor area, so only they light up.
    const floors = tool === 'area' ? all.filter((e) => isFloor(e.category)) : [];
    if (tool === 'area' && floors.length === 0) return say('info', 'measure.noFloor');
    ids = (tool === 'area' ? floors : all).map((e) => e.id);
    label = storey!.name;
    id = `${tool}:${element?.modelId ?? ''}:${storey!.id}`;
  }

  dispatch({ type: 'select', ids });
  // Several seconds for the ten thousand parts of a shop drawing.
  if (ids.length > 3000) say('info', 'takeoff.working');
  let result: TakeoffResult | null = null;
  try {
    result = await takeOff(ids, byId, viewer);
  } catch (err) {
    console.warn('Takeoff failed:', err);
  }
  if (!result || result.count === 0) return say('warning', 'measure.noShape');
  dispatch({ type: 'addTakeoff', takeoff: { id, tool, scope, label, result } });
}
