import { hide, show as unhide, EMPTY_VISIBILITY } from '../domain/visibility';
import type { CameraState } from '../viewer/ViewerAdapter';
import { listed, refreshed, type AppState } from './store';

/**
 * Tabs of a view, as in Revit: 3D views, plans and drawn sections that stay open side by side.
 *
 * `AppState` holds the tab in front. What belongs to a tab is put away with it when another one
 * comes to the front; the tools of the view stay as they are.
 */

/** What each view has of its own: where it is cut, what is hidden, what is measured in it. */
export const OWN = [
  'hovered', 'visibility', 'section', 'sectionFrameVisible', 'sectionPickMode', 'sectionPickKind', 'smallBoxSize', 'plan', 'planCrop',
  'sectionView', 'cropShown', 'initialSectionBox', 'lastSectionBox', 'lastSectionPlane', 'xray', 'colorFilter', 'projection', 'gridVisible',
  'autoRotate', 'measureTool', 'measurements', 'dimensions', 'takeoffs', 'viewerMeasurements', 'measureHover', 'dimension', 'measureScope',
  'measurementsVisible', 'measurePanelOpen', 'selectedStoreyId', 'walkMode', 'followSelection',
] as const satisfies readonly (keyof AppState)[];

export const SHARED = [
  'model', 'models', 'byId', 'trees', 'treeMode', 'expanded', 'search', 'selection', 'sections', 'categoryColors', 'selectionColor', 'theme', 'explorerOpen',
  'propertiesOpen', 'rightTab', 'navigation', 'settingsOpen', 'mobilePane', 'notices', 'measureSettings', 'viewRanges', 'savedViews',
  'viewFolders', 'currentView',
] as const satisfies readonly (keyof AppState)[];

/** The part of a view's own state that goes away with a tab. */
const TAB = [
  'visibility', 'section', 'sectionFrameVisible', 'plan', 'planCrop', 'sectionView', 'initialSectionBox', 'xray', 'projection', 'dimensions',
  'selectedStoreyId',
] as const satisfies readonly (typeof OWN)[number][];

/** How a drawing looks: kept when its tab is closed, and the same wherever the section is open. */
const LOOK = ['visibility', 'xray', 'dimensions', 'selectedStoreyId', 'planCrop'] as const satisfies readonly (typeof TAB)[number][];

export type OwnState = Pick<AppState, (typeof OWN)[number]>;
export type SharedState = Pick<AppState, (typeof SHARED)[number]>;
export type TabState = Pick<AppState, (typeof TAB)[number]>;
export type Look = Pick<AppState, (typeof LOOK)[number]>;

/** Does not compile when a field of `AppState` is in neither list, or in both. */
type Unsorted = Exclude<keyof AppState, (typeof OWN)[number] | (typeof SHARED)[number]> | ((typeof OWN)[number] & (typeof SHARED)[number]);
const sorted: [Unsorted] extends [never] ? true : Unsorted = true;
void sorted;

export interface Tab {
  id: number;
  /** As it was when it was put away. Of the tab in front, the pane has what counts. */
  own: TabState;
  camera: CameraState | null;
}

export interface PaneState {
  /** Stays with the view when the one beside it is closed. */
  key: number;
  own: OwnState;
  tabs: Tab[];
  /** The one in front. */
  tab: number;
  /** Tabs in the order they were last looked at, the one in front first. */
  recent: number[];
  /** Where to look from: a new object whenever another tab comes to the front. */
  look: { camera: CameraState | null; animate?: boolean };
}

export type TabKind = '3d' | 'plan' | 'section';

type Drawn = Pick<AppState, 'plan' | 'sectionView'>;
export const kindOf = ({ plan, sectionView }: Drawn): TabKind => (sectionView ? 'section' : plan ? 'plan' : '3d');

/** Name under which the look of a drawing is remembered. 3D views have none. */
export const drawingOf = ({ plan, sectionView }: Drawn): string | null =>
  sectionView ? `section:${sectionView.id}` : plan ? `plan:${plan.storeyId ?? ''}` : null;

export const pick = <K extends keyof AppState>(state: Pick<AppState, K>, keys: readonly K[]) =>
  Object.fromEntries(keys.map((k) => [k, state[k]])) as Pick<AppState, K>;

/** The same object while nothing in it changed, so that what depends on it is left alone. */
export const keep = <T extends object>(before: T, after: T): T =>
  (Object.keys(after) as (keyof T)[]).every((k) => Object.is(before[k], after[k])) ? before : after;

export const viewOf = (shared: SharedState, own: OwnState): AppState => ({ ...shared, ...own });
export const lookOf = (own: TabState): Look => pick(own, LOOK);

/** What a tab shows, wherever it is. */
export const shownIn = (pane: PaneState, tab: Tab): TabState => (tab.id === pane.tab ? pane.own : tab.own);

/** A tab with nothing hidden and nothing cut. Files switched off are off in it too. */
export const freshTab = (shared: SharedState): TabState => ({
  visibility: shared.models.reduce((v, m) => (m.visible ? v : hide(v, m.jnnModel.elements.map((e) => e.id))), EMPTY_VISIBILITY),
  section: null,
  sectionFrameVisible: true,
  plan: null,
  planCrop: null,
  sectionView: null,
  initialSectionBox: null,
  xray: false,
  projection: 'perspective',
  dimensions: [],
  selectedStoreyId: null,
});

export const singleTab = (key: number, id: number, own: OwnState): PaneState => ({
  key,
  own,
  tabs: [{ id, own: pick(own, TAB), camera: null }],
  tab: id,
  recent: [id],
  look: { camera: null },
});

/** Puts away the tab in front. */
const stored = (pane: PaneState, camera: CameraState | null): Tab[] =>
  pane.tabs.map((t) => (t.id === pane.tab ? { ...t, own: { ...pick(pane.own, TAB), plan: pane.own.plan && { ...pane.own.plan, drawing: false } }, camera } : t));

/** The view's own state with what belongs to a tab put in. */
export function withTab(shared: SharedState, own: OwnState, tab: Partial<TabState>): OwnState {
  const next = refreshed(viewOf(shared, {
    ...own, ...tab, hovered: null, sectionPickMode: false, measureHover: null, walkMode: false, dimension: { ...own.dimension, pickingPlane: false },
  }));
  return pick(listed(next), OWN);
}

export function showTab(shared: SharedState, pane: PaneState, id: number, camera: CameraState | null): PaneState {
  const target = pane.tabs.find((t) => t.id === id);
  if (!target || id === pane.tab) return pane;
  return {
    ...pane,
    tabs: stored(pane, camera),
    tab: id,
    recent: [id, ...pane.recent.filter((t) => t !== id)],
    look: { camera: target.camera },
    own: withTab(shared, pane.own, target.own),
  };
}

/** Puts a tab in front, right after the one that was there or before another one. */
export function addTab(
  shared: SharedState,
  pane: PaneState,
  tab: Tab,
  camera: CameraState | null,
  before?: number | null,
): PaneState {
  const tabs = stored(pane, camera);
  const at = before === undefined ? tabs.findIndex((t) => t.id === pane.tab) + 1 : before === null ? tabs.length : tabs.findIndex((t) => t.id === before);
  tabs.splice(at, 0, tab);
  return showTab(shared, { ...pane, tabs }, tab.id, camera);
}

/** Takes a tab away. The one looked at before comes to the front; a view is never without one. */
export function dropTab(shared: SharedState, pane: PaneState, id: number, spare: number): PaneState {
  if (!pane.tabs.some((t) => t.id === id)) return pane;
  let next = pane;
  if (id === pane.tab) {
    const back = pane.recent.find((t) => t !== id);
    next = back === undefined ? addTab(shared, pane, { id: spare, own: freshTab(shared), camera: null }, null) : showTab(shared, pane, back, null);
  }
  return { ...next, tabs: next.tabs.filter((t) => t.id !== id), recent: next.recent.filter((t) => t !== id) };
}

/** The tab last looked at that something holds for. */
export const recentTab = (pane: PaneState, holds: (own: TabState) => boolean): Tab | undefined =>
  pane.recent.map((id) => pane.tabs.find((t) => t.id === id)!).find((t) => holds(shownIn(pane, t)));

/** Changes every tab, the one in front as well. */
export function mapTabs(shared: SharedState, pane: PaneState, change: (own: TabState) => Partial<TabState> | null): PaneState {
  const front = change(pane.own);
  const tabs = pane.tabs.map((t) => {
    const patch = t.id === pane.tab ? null : change(t.own);
    return patch ? { ...t, own: { ...t.own, ...patch } } : t;
  });
  const own = front ? pick(listed({ ...viewOf(shared, pane.own), ...front }), OWN) : pane.own;
  return own === pane.own && tabs.every((t, i) => t === pane.tabs[i]) ? pane : { ...pane, own, tabs };
}

/** What switching a file on or off does to a tab. */
export const withModel = (visibility: AppState['visibility'], ids: string[], visible: boolean): AppState['visibility'] =>
  visible ? unhide(visibility, ids) : hide(visibility, ids);
