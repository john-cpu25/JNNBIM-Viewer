import type { CameraState } from '../viewer/ViewerAdapter';
import { createInitialState, reducer, type Action, type AppState } from './store';
import {
  addTab, drawingOf, dropTab, freshTab, keep, kindOf, lookOf, mapTabs, OWN, pick, recentTab, SHARED, showTab, shownIn, singleTab, viewOf, withModel,
  withTab, type Look, type OwnState, type PaneState, type SharedState, type Tab, type TabState,
} from './tabs';

export { viewOf, type OwnState, type PaneState, type SharedState } from './tabs';

/**
 * One or two views of the same model, each with its tabs.
 *
 * Every component keeps working on one flat `AppState`. What a view has of its own is kept once
 * per view, the rest once for both; `viewOf` puts them together again.
 */
export interface PanesState {
  shared: SharedState;
  /** Left to right: one, or two while the screen is split. */
  panes: [PaneState] | [PaneState, PaneState];
  /** Key of the view that shortcuts and side panels work on. */
  active: number;
  /** Key of the view the selection was last changed in. */
  selectedIn: number;
  /** For the next tab. */
  nextTab: number;
  /** How drawings looked whose tabs were closed. */
  kept: Record<string, Look>;
}

/** Where the views look from, by key: what a tab that is put away comes back to. */
export type Cameras = Record<number, CameraState | null>;

export type PanesAction =
  | { type: 'in'; pane: number; action: Action; cameras?: Cameras }
  | { type: 'split' }
  /** Its drawings go to the view that stays. */
  | { type: 'close'; pane: number; cameras?: Cameras }
  | { type: 'activate'; pane: number }
  | { type: 'showTab'; pane: number; tab: number; cameras?: Cameras }
  | { type: 'closeTab'; pane: number; tab: number; cameras?: Cameras }
  /** One more 3D view. */
  | { type: 'newTab'; pane: number; cameras?: Cameras }
  /** To a place in the same view or the other one: in front of `before`, or at the end. */
  | { type: 'moveTab'; pane: number; tab: number; to: number; before: number | null; cameras?: Cameras };

/** These put another tab in front, or may: they need to know where the view looks from. */
export const NEEDS_CAMERA = new Set<Action['type']>([
  'enterPlan', 'openSection', 'show3d', 'exitPlan', 'closeSectionView', 'applySavedView', 'setSection', 'selectStorey', 'setSmallBoxSize',
  'deleteSection', 'appendModel', 'removeModel',
]);

export const createPanes = (state: AppState): PanesState => ({
  shared: pick(state, SHARED),
  panes: [singleTab(0, 0, pick(state, OWN))],
  active: 0,
  selectedIn: 0,
  nextTab: 1,
  kept: {},
});

type Views = Pick<PanesState, 'shared' | 'panes'>;

/** These change something in both views, whichever they come from. */
const FOR_BOTH = new Set<Action['type']>(['updateSection', 'setMeasureSettings']);

const replaced = (state: PanesState, pane: PaneState): PanesState =>
  ({ ...state, panes: state.panes.map((p) => (p.key === pane.key ? pane : p)) }) as PanesState;

/** Runs an action on the tab in front, and nothing more. */
function run(state: PanesState, from: PaneState, action: Action): PanesState {
  const { shared, panes } = state;
  const next = reducer(viewOf(shared, from.own), action);
  const nextShared = keep(shared, pick(next, SHARED));
  const nextPanes = panes.map((p) => {
    if (p !== from && !FOR_BOTH.has(action.type)) return p;
    const own = keep(p.own, pick(p === from ? next : reducer(viewOf(shared, p.own), action), OWN));
    return own === p.own ? p : { ...p, own };
  }) as Views['panes'];
  if (nextShared === shared && nextPanes.every((p, i) => p === panes[i])) return state;
  return { ...state, shared: nextShared, panes: nextPanes, selectedIn: nextShared.selection === shared.selection ? state.selectedIn : from.key };
}

const paneOf = (state: PanesState, key: number): PaneState => state.panes.find((p) => p.key === key)!;

function remember(state: PanesState, own: TabState): PanesState {
  const name = drawingOf(own);
  return name ? { ...state, kept: { ...state.kept, [name]: lookOf(own) } } : state;
}

/** A section looks the same wherever it is open. Otherwise as it was left; the first time everything is there. */
function lookFor(state: PanesState, name: string): Look | null {
  if (name.startsWith('section:')) {
    for (const pane of state.panes) {
      for (const tab of pane.tabs) if (drawingOf(shownIn(pane, tab)) === name) return lookOf(shownIn(pane, tab));
    }
  }
  return state.kept[name] ?? null;
}

/** Opens a plan or section in a tab of its own. */
function openDrawing(state: PanesState, pane: PaneState, action: Action, camera: CameraState | null): PanesState {
  const id = state.nextTab;
  const own = withTab(state.shared, pane.own, freshTab(state.shared));
  const next = reducer(viewOf(state.shared, own), action);
  const name = drawingOf(next);
  if (!name) return state;
  const tab: Tab = { id, own: { ...pick(next, OWN), projection: 'orthographic', ...lookFor(state, name) }, camera: null };
  const shared = keep(state.shared, pick(next, SHARED));
  return replaced({ ...state, shared, nextTab: id + 1 }, addTab(shared, pane, tab, camera));
}

/** The 3D view last looked at, in front. */
function show3d(state: PanesState, key: number, camera: CameraState | null): PanesState {
  const pane = paneOf(state, key);
  if (kindOf(pane.own) === '3d') return state;
  const open = recentTab(pane, (own) => kindOf(own) === '3d');
  if (open) return replaced(state, showTab(state.shared, pane, open.id, camera));
  const tab: Tab = { id: state.nextTab, own: freshTab(state.shared), camera: null };
  return replaced({ ...state, nextTab: tab.id + 1 }, addTab(state.shared, pane, tab, camera, pane.tabs[0]!.id));
}

function closeTab(state: PanesState, key: number, id: number): PanesState {
  const pane = paneOf(state, key);
  const tab = pane.tabs.find((t) => t.id === id);
  // The last one stays, unless it is a drawing: then a 3D view takes its place.
  if (!tab || (pane.tabs.length === 1 && kindOf(pane.own) === '3d')) return state;
  const next = remember(state, shownIn(pane, tab));
  return replaced({ ...next, nextTab: next.nextTab + 1 }, dropTab(next.shared, pane, id, next.nextTab));
}

/** Closes the drawings that something holds for, in both views. */
function closeDrawings(state: PanesState, holds: (own: TabState) => boolean, cameras?: Cameras): PanesState {
  return state.panes.reduce((s, { key }) => {
    const gone = paneOf(s, key).tabs.filter((t) => kindOf(shownIn(paneOf(s, key), t)) !== '3d' && holds(shownIn(paneOf(s, key), t)));
    if (gone.length === 0) return s;
    // To 3D when all of them go, so that nothing is shown for a moment only.
    if (gone.some((t) => t.id === paneOf(s, key).tab) && gone.length > 1) s = show3d(s, key, cameras?.[key] ?? null);
    return gone.reduce((q, t) => closeTab(q, key, t.id), s);
  }, state);
}

function inPane(state: PanesState, from: PaneState, action: Action, cameras?: Cameras): PanesState {
  const { key } = from;
  const camera = cameras?.[key] ?? null;
  const kind = kindOf(from.own);
  switch (action.type) {
    case 'enterPlan': {
      const storeyId = action.storeyId ?? from.own.selectedStoreyId ?? undefined;
      const open = recentTab(from, (own) => kindOf(own) === 'plan' && (storeyId === undefined || own.plan!.storeyId === storeyId));
      return open ? replaced(state, showTab(state.shared, from, open.id, camera)) : openDrawing(state, from, { ...action, storeyId }, camera);
    }
    case 'openSection': {
      const open = from.tabs.find((t) => shownIn(from, t).sectionView?.id === action.id);
      if (!open) return openDrawing(state, from, action, camera);
      const shared = { ...state.shared, currentView: { kind: 'section' as const, id: action.id } };
      return replaced({ ...state, shared }, showTab(shared, from, open.id, camera));
    }
    case 'show3d':
      return show3d(state, key, camera);
    case 'exitPlan':
    case 'closeSectionView':
      if (kind !== (action.type === 'exitPlan' ? 'plan' : 'section')) return state;
      return closeTab(show3d(state, key, camera), key, from.tab);
    case 'applySavedView': {
      const there = kind === '3d' ? state : show3d(state, key, camera);
      const done = run(there, paneOf(there, key), action);
      return there === state ? done : replaced(done, { ...paneOf(done, key), look: { camera: action.view.camera, animate: true } });
    }
    case 'deleteSection': {
      const closed = closeDrawings(state, (own) => own.sectionView?.id === action.id, cameras);
      return run(closed, paneOf(closed, key), action);
    }
    case 'setModel': {
      const done = run(state, from, action);
      const { shared } = done;
      return {
        ...done,
        kept: {},
        nextTab: state.nextTab + 2,
        panes: state.panes.map((p, i) => {
          const own = p.key === key ? paneOf(done, key).own : pick(reducer(viewOf(state.shared, p.own), action), OWN);
          // The viewer frames a new file by itself.
          return { ...singleTab(p.key, state.nextTab + i, withTab(shared, own, {})), look: p.look };
        }) as Views['panes'],
      };
    }
    case 'appendModel':
    case 'removeModel': {
      // Plans and sections were measured with the files there were.
      const plain = closeDrawings(state, () => true, cameras);
      const done = run(plain, paneOf(plain, key), action);
      return { ...done, panes: done.panes.map((p) => mapTabs(done.shared, p, (own) => (own.planCrop ? { planCrop: null } : null))) as Views['panes'] };
    }
    case 'toggleModelVisibility': {
      const model = state.shared.models.find((m) => m.modelId === action.modelId);
      const done = run(state, from, action);
      if (!model) return done;
      const ids = model.jnnModel.elements.map((e) => e.id);
      const visible = action.visible ?? !model.visible;
      const front = paneOf(done, key).own;
      const switched = <T extends Look>(own: T): T => ({ ...own, visibility: withModel(own.visibility, ids, visible) });
      return {
        ...done,
        kept: Object.fromEntries(Object.entries(done.kept).map(([name, look]) => [name, switched(look)])),
        panes: done.panes.map((p) => mapTabs(done.shared, p, (own) => (own === front ? null : { visibility: switched(own).visibility }))) as Views['panes'],
      };
    }
    default: {
      const done = run(state, from, action);
      const own = done.panes.find((p) => p.key === key)!.own;
      // A cut or a storey picked while a drawing is open is for the 3D view.
      if (kind !== '3d' && kindOf(own) === '3d') {
        const there = show3d(state, key, camera);
        return run(there, paneOf(there, key), action);
      }
      return sameLook(done, from.own, own);
    }
  }
}

/** Hands on what was hidden or dimensioned in a section to the other places it is open. */
function sameLook(state: PanesState, before: OwnState, after: OwnState): PanesState {
  const id = after.sectionView?.id;
  if (!id || before.sectionView?.id !== id) return state;
  const look = lookOf(after);
  if (keep(lookOf(before), look) !== look) return state;
  const panes = state.panes.map((p) => mapTabs(state.shared, p, (own) => (own !== after && own.sectionView?.id === id ? look : null)));
  return panes.every((p, i) => p === state.panes[i]) ? state : ({ ...state, panes } as PanesState);
}

/** Takes a tab out of its view and puts it into the other one, in front there. */
function moveAcross(state: PanesState, from: PaneState, to: PaneState, id: number, before: number | null, cameras?: Cameras): PanesState {
  const tab = from.tabs.find((t) => t.id === id)!;
  const own = shownIn(from, tab);
  const name = drawingOf(own);
  const there = name ? to.tabs.find((t) => drawingOf(shownIn(to, t)) === name) : undefined;
  const moved: Tab = { id, own: pick(own, Object.keys(freshTab(state.shared)) as (keyof TabState)[]), camera: id === from.tab ? (cameras?.[from.key] ?? null) : tab.camera };
  const camera = cameras?.[to.key] ?? null;
  const next = replaced({ ...state, nextTab: state.nextTab + 1 }, dropTab(state.shared, from, id, state.nextTab));
  return replaced(next, there ? showTab(state.shared, to, there.id, camera) : addTab(state.shared, to, moved, camera, before));
}

export function panesReducer(state: PanesState, action: PanesAction): PanesState {
  const { shared, panes } = state;
  const pane = 'pane' in action ? panes.find((p) => p.key === action.pane) : undefined;
  if ('pane' in action && !pane) return state;
  switch (action.type) {
    case 'in':
      return inPane(state, pane!, action.action, action.cameras);
    case 'split': {
      const [first, second] = panes;
      if (second) return state;
      // A plain 3D view, whatever the first one is showing.
      const fresh = pick(createInitialState(shared.model, shared.theme), OWN);
      const key = first.key + 1;
      const own = withTab(shared, { ...fresh, autoRotate: false, colorFilter: first.own.colorFilter, gridVisible: first.own.gridVisible }, freshTab(shared));
      return { ...state, panes: [first, singleTab(key, state.nextTab, own)], active: key, nextTab: state.nextTab + 1 };
    }
    case 'close': {
      let [stays] = panes.filter((p) => p !== pane);
      if (!stays) return state;
      const open = new Set(stays.tabs.map((t) => drawingOf(shownIn(stays!, t))));
      const drawings = pane!.tabs.flatMap((t): Tab[] => {
        const own = shownIn(pane!, t);
        const name = drawingOf(own);
        if (!name || open.has(name)) return [];
        const kept = pick(own, Object.keys(freshTab(shared)) as (keyof TabState)[]);
        return [{ id: t.id, own: kept, camera: t.id === pane!.tab ? (action.cameras?.[pane!.key] ?? null) : t.camera }];
      });
      if (drawings.length > 0) stays = { ...stays, tabs: [...stays.tabs, ...drawings], recent: [...stays.recent, ...drawings.map((t) => t.id)] };
      return { ...state, panes: [stays], active: stays.key, selectedIn: stays.key };
    }
    case 'activate':
      return state.active === action.pane ? state : { ...state, active: action.pane };
    case 'showTab': {
      const next = showTab(shared, pane!, action.tab, action.cameras?.[action.pane] ?? null);
      return next === pane ? state : replaced(state, next);
    }
    case 'closeTab':
      return closeTab(state, action.pane, action.tab);
    case 'newTab': {
      const tab: Tab = { id: state.nextTab, own: freshTab(shared), camera: null };
      return replaced({ ...state, nextTab: tab.id + 1 }, addTab(shared, pane!, tab, action.cameras?.[action.pane] ?? null, null));
    }
    case 'moveTab': {
      const to = panes.find((p) => p.key === action.to);
      if (!to || !pane!.tabs.some((t) => t.id === action.tab) || action.tab === action.before) return state;
      if (to !== pane) return { ...moveAcross(state, pane!, to, action.tab, action.before, action.cameras), active: to.key };
      const moved = pane.tabs.find((t) => t.id === action.tab)!;
      const rest = pane.tabs.filter((t) => t !== moved);
      const at = action.before === null ? rest.length : rest.findIndex((t) => t.id === action.before);
      return replaced(state, { ...pane, tabs: [...rest.slice(0, at), moved, ...rest.slice(at)] });
    }
  }
}
