import { createInitialState, reducer, type Action, type AppState } from './store';

/**
 * Two views of the same model side by side.
 *
 * Every component keeps working on one flat `AppState`. What a view has of its own is kept once
 * per view, the rest once for both; `viewOf` puts them together again.
 */

/** What each view has of its own: where it is cut, what is hidden, what is measured in it. */
const OWN = [
  'hovered', 'visibility', 'section', 'sectionFrameVisible', 'sectionPickMode', 'sectionPickKind', 'smallBoxSize', 'plan', 'planCrop',
  'sectionView', 'cropShown', 'initialSectionBox', 'lastSectionBox', 'lastSectionPlane', 'xray', 'colorFilter', 'projection', 'gridVisible',
  'autoRotate', 'measureTool', 'measurements', 'dimensions', 'takeoffs', 'viewerMeasurements', 'measureHover', 'dimension', 'measureScope',
  'measurementsVisible', 'measurePanelOpen', 'selectedStoreyId', 'walkMode', 'followSelection',
] as const satisfies readonly (keyof AppState)[];

const SHARED = [
  'model', 'models', 'byId', 'trees', 'treeMode', 'expanded', 'search', 'selection', 'sections', 'categoryColors', 'theme', 'explorerOpen',
  'propertiesOpen', 'rightTab', 'navigation', 'settingsOpen', 'mobilePane', 'notices', 'measureSettings', 'viewRanges', 'savedViews',
  'viewFolders', 'currentView',
] as const satisfies readonly (keyof AppState)[];

export type OwnState = Pick<AppState, (typeof OWN)[number]>;
export type SharedState = Pick<AppState, (typeof SHARED)[number]>;

/** Does not compile when a field of `AppState` is in neither list, or in both. */
type Unsorted = Exclude<keyof AppState, (typeof OWN)[number] | (typeof SHARED)[number]> | ((typeof OWN)[number] & (typeof SHARED)[number]);
const sorted: [Unsorted] extends [never] ? true : Unsorted = true;
void sorted;

export interface PaneState {
  /** Stays with the view when the one beside it is closed. */
  key: number;
  own: OwnState;
}

export interface PanesState {
  shared: SharedState;
  /** Left to right: one, or two while the screen is split. */
  panes: [PaneState] | [PaneState, PaneState];
  /** Key of the view that shortcuts and side panels work on. */
  active: number;
  /** Key of the view the selection was last changed in. */
  selectedIn: number;
}

export type PanesAction =
  | { type: 'in'; pane: number; action: Action }
  | { type: 'split' }
  | { type: 'close'; pane: number }
  | { type: 'activate'; pane: number };

const pick = <K extends keyof AppState>(state: AppState, keys: readonly K[]) =>
  Object.fromEntries(keys.map((k) => [k, state[k]])) as Pick<AppState, K>;

/** The same object while nothing in it changed, so that what depends on it is left alone. */
const keep = <T extends object>(before: T, after: T): T =>
  (Object.keys(after) as (keyof T)[]).every((k) => Object.is(before[k], after[k])) ? before : after;

export const viewOf = (shared: SharedState, own: OwnState): AppState => ({ ...shared, ...own });

export const createPanes = (state: AppState): PanesState => ({
  shared: pick(state, SHARED),
  panes: [{ key: 0, own: pick(state, OWN) }],
  active: 0,
  selectedIn: 0,
});

/** These change something in both views, whichever they come from. */
const FOR_BOTH = new Set<Action['type']>([
  'setModel', 'appendModel', 'removeModel', 'toggleModelVisibility', 'updateSection', 'deleteSection', 'setMeasureSettings',
]);

export function panesReducer(state: PanesState, action: PanesAction): PanesState {
  const { shared, panes } = state;
  switch (action.type) {
    case 'in': {
      const from = panes.find((p) => p.key === action.pane);
      if (!from) return state;
      const next = reducer(viewOf(shared, from.own), action.action);
      const nextShared = keep(shared, pick(next, SHARED));
      const nextPanes = panes.map((p) => {
        if (p !== from && !FOR_BOTH.has(action.action.type)) return p;
        const own = keep(p.own, pick(p === from ? next : reducer(viewOf(shared, p.own), action.action), OWN));
        return own === p.own ? p : { ...p, own };
      }) as PanesState['panes'];
      if (nextShared === shared && nextPanes.every((p, i) => p === panes[i])) return state;
      return { ...state, shared: nextShared, panes: nextPanes, selectedIn: nextShared.selection === shared.selection ? state.selectedIn : from.key };
    }
    case 'split': {
      const [first, second] = panes;
      if (second) return state;
      // A plain 3D view, whatever the first one is showing.
      let fresh: AppState = { ...createInitialState(shared.model, shared.theme), models: shared.models };
      for (const m of shared.models) if (!m.visible) fresh = reducer(fresh, { type: 'toggleModelVisibility', modelId: m.modelId, visible: false });
      const key = first.key + 1;
      const own = { ...pick(fresh, OWN), autoRotate: false, colorFilter: first.own.colorFilter, gridVisible: first.own.gridVisible };
      return { ...state, panes: [first, { key, own }], active: key };
    }
    case 'close': {
      const left = panes.filter((p) => p.key !== action.pane);
      if (left.length !== 1) return state;
      return { ...state, panes: [left[0]!], active: left[0]!.key, selectedIn: left[0]!.key };
    }
    case 'activate':
      return state.active === action.pane || !panes.some((p) => p.key === action.pane) ? state : { ...state, active: action.pane };
  }
}
