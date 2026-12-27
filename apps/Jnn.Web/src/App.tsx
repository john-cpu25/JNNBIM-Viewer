import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type Dispatch } from 'react';
import { createSampleModel } from './domain/sampleModel';
import { createEmptyModel } from './domain/model';
import { AppContext, type AppContextValue, type Pane, type TabInfo, type Tabs } from './state/AppContext';
import { createInitialState, type Action, type AppState } from './state/store';
import { createPanes, NEEDS_CAMERA, panesReducer, viewOf, type Cameras, type PanesState } from './state/panes';
import { kindOf, shownIn, type PaneState } from './state/tabs';
import { applyTheme, initialTheme } from './lib/theme';
import { readLayout, useLayout } from './lib/useLayout';
import { useShortcuts } from './lib/useShortcuts';
import type { ViewerAdapter } from './viewer/ViewerAdapter';
import { TopBar } from './components/TopBar';
import { Explorer } from './components/Explorer';
import { RightPanel } from './components/RightPanel';
import { debugEnabled, isSampleMode, Viewport } from './components/Viewport';
import { PaneFrame, SplitView } from './components/SplitView';
import { StatusBar } from './components/StatusBar';
import { ViewTabs } from './components/ViewTabs';
import { MobileNav } from './components/MobileNav';
import { Notices } from './components/Notices';
import { CollapseHandle, PanelRail } from './components/SidePanels';
import { cn } from './lib/cn';
import { I18nProvider } from './i18n';

declare global {
  interface Window {
    /** Test/debug hook — only installed in dev builds or with `?debug=1`. */
    __jnn?: {
      viewer: ViewerAdapter;
      getState: () => unknown;
      /** Both views while the screen is split. */
      panes: { viewer: ViewerAdapter | null; getState: () => unknown }[];
    };
  }
}

/** A view as the one beside it sees it: up to date in what is cut and opened there. */
function useOther(pane: Pane | undefined): Pane | null {
  const s = pane?.state;
  return useMemo(() => pane ?? null, [pane?.viewer, pane?.dispatch, s?.section, s?.sectionView, s?.sections, s?.plan, s?.walkMode]);
}

/** Context of one view, the same object while nothing it is made of changes. */
function usePaneContext(
  pane: Pane | undefined,
  key: number,
  other: Pane | null,
  tabs: Tabs | null,
  { root, primaryViewer, canSplit, stableSplit, close }: {
    root: PanesState;
    primaryViewer: ViewerAdapter | null;
    canSplit: boolean;
    stableSplit: () => void;
    close: (key: number) => void;
  },
): AppContextValue | null {
  const active = root.active === key;
  const selectedElsewhere = root.selectedIn !== key;
  const isSplit = root.panes.length > 1;
  return useMemo(
    () =>
      pane
        ? {
            ...pane,
            other,
            tabs,
            active,
            primaryViewer,
            selectedElsewhere,
            // The button in the top bar closes the second view, the one in a view that view.
            toggleSplit: isSplit ? () => close(key) : canSplit ? stableSplit : null,
          }
        : null,
    [pane?.state, pane?.dispatch, pane?.viewer, key, other, tabs, active, primaryViewer, selectedElsewhere, isSplit, canSplit, stableSplit, close],
  );
}

/** Tabs of one view, the same object while they stay as they are. */
function useTabs(pane: PaneState | undefined, actions: Pick<Tabs, 'show' | 'close' | 'add' | 'drop'> | null): Tabs | null {
  const list = pane?.tabs.map((t): TabInfo => {
    const own = shownIn(pane, t);
    return { id: t.id, kind: kindOf(own), storeyId: own.plan?.storeyId, sectionId: own.sectionView?.id };
  });
  return useMemo(
    () => (pane && list && actions ? { pane: pane.key, list, front: pane.tab, look: pane.look, ...actions } : null),
    [pane?.key, JSON.stringify(list), pane?.tab, pane?.look, actions],
  );
}

/** What a view needs that must stay the same object, or its viewer would be built again. */
interface PaneLinks {
  dispatch: Dispatch<Action>;
  onViewer: (v: ViewerAdapter | null) => void;
  activate: () => void;
  tabs: Pick<Tabs, 'show' | 'close' | 'add' | 'drop'>;
}

/** Narrower than this the tools of a view no longer fit, pixels. */
const MIN_PANE = 480;

export default function App() {
  const sample = isSampleMode();
  const initialModel = useMemo(() => (sample ? createSampleModel() : createEmptyModel()), [sample]);
  const layout = useLayout();
  const [root, send] = useReducer(panesReducer, undefined, () => {
    const s = createInitialState(initialModel, initialTheme());
    // Side panels start closed on tablets so the model is visible first.
    return createPanes(readLayout() === 'wide' ? s : { ...s, explorerOpen: false, propertiesOpen: false });
  });
  const [viewers, setViewers] = useState<Record<number, ViewerAdapter | null>>({});
  const { shared, panes } = root;

  const looking = useRef(viewers);
  looking.current = viewers;
  /** Where the views look from now, for a tab that is put away. */
  const cameras = (): Cameras =>
    Object.fromEntries(
      Object.entries(looking.current).map(([key, viewer]) => {
        const c = viewer?.getCamera();
        return [key, c?.ok ? c.value : null];
      }),
    );

  const links = useRef(new Map<number, PaneLinks>());
  const linksOf = (key: number): PaneLinks => {
    let l = links.current.get(key);
    if (!l) {
      l = {
        dispatch: (action) => send({ type: 'in', pane: key, action, ...(NEEDS_CAMERA.has(action.type) && { cameras: cameras() }) }),
        onViewer: (v) => setViewers((all) => ({ ...all, [key]: v })),
        activate: () => send({ type: 'activate', pane: key }),
        tabs: {
          show: (tab) => send({ type: 'showTab', pane: key, tab, cameras: cameras() }),
          close: (tab) => send({ type: 'closeTab', pane: key, tab, cameras: cameras() }),
          add: () => send({ type: 'newTab', pane: key, cameras: cameras() }),
          drop: ({ pane, tab }, before) => send({ type: 'moveTab', pane, tab, to: key, before, cameras: cameras() }),
        },
      };
      links.current.set(key, l);
    }
    return l;
  };

  const [first, second] = panes;
  const firstState = useMemo(() => viewOf(shared, first.own), [shared, first.own]);
  const secondState = useMemo(() => (second ? viewOf(shared, second.own) : null), [shared, second]);
  const toPane = (key: number, state: AppState): Pane => ({ state, dispatch: linksOf(key).dispatch, viewer: viewers[key] ?? null });
  const views = [toPane(first.key, firstState), ...(second && secondState ? [toPane(second.key, secondState)] : [])];
  const primaryViewer = views[0]!.viewer;

  // Side panels folded to make room for the second view come back when it is closed.
  const folded = useRef<('explorer' | 'properties')[]>([]);
  const canSplit = layout !== 'narrow' && shared.model.elements.length > 0 && !!primaryViewer?.copyModelsFrom;
  const split = () => {
    folded.current = [];
    let room = window.innerWidth - (shared.explorerOpen ? 300 : 40) - (shared.propertiesOpen ? 340 : 40);
    for (const [panel, open, width] of [['explorer', shared.explorerOpen, 260], ['properties', shared.propertiesOpen, 300]] as const) {
      if (!open || room >= 2 * MIN_PANE) continue;
      room += width;
      folded.current.push(panel);
      send({ type: 'in', pane: first.key, action: { type: 'togglePanel', panel, open: false } });
    }
    send({ type: 'split' });
  };
  const close = (key: number) => {
    const stays = panes.find((p) => p.key !== key)!.key;
    send({ type: 'close', pane: key, cameras: cameras() });
    for (const panel of folded.current.splice(0)) send({ type: 'in', pane: stays, action: { type: 'togglePanel', panel, open: true } });
  };

  const latest = useRef({ split, close });
  latest.current = { split, close };
  const stableSplit = useCallback(() => latest.current.split(), []);

  const common = { root, primaryViewer, canSplit, stableSplit, close: useCallback((key: number) => latest.current.close(key), []) };
  // Only what the other view is asked about: it would draw everything again at each move of the mouse here.
  const [mine, across] = [useOther(views[0]), useOther(views[1])];
  const tabs = [useTabs(first, linksOf(first.key).tabs), useTabs(second, second ? linksOf(second.key).tabs : null)] as const;
  const contexts = [
    usePaneContext(views[0]!, first.key, second ? across : null, tabs[0], common),
    usePaneContext(views[1], second?.key ?? -1, mine, tabs[1], common),
  ];
  const activeContext = second && root.active === second.key ? contexts[1]! : contexts[0]!;
  const { state, dispatch } = activeContext;
  const toggleSplit = second ? () => close(second.key) : canSplit ? split : null;

  useEffect(() => applyTheme(state.theme), [state.theme]);
  useShortcuts(state, dispatch, activeContext.viewer, toggleSplit);
  // A window made too small for two views.
  useEffect(() => {
    if (layout === 'narrow' && second) close(second.key);
  }, [layout]);

  const debug = useRef(views);
  debug.current = views;
  useEffect(() => {
    if (!debugEnabled() || !primaryViewer) return;
    window.__jnn = {
      viewer: primaryViewer,
      getState: () => debug.current[0]!.state,
      panes: views.map((_, i) => ({ viewer: debug.current[i]!.viewer, getState: () => debug.current[i]!.state })),
    };
    return () => {
      delete window.__jnn;
    };
  }, [primaryViewer, views[1]?.viewer, views.length]);

  const isWide = layout === 'wide';
  const isNarrow = layout === 'narrow';
  const showExplorer = isNarrow ? state.mobilePane === 'explorer' : state.explorerOpen;
  const showProperties = isNarrow ? state.mobilePane === 'properties' : state.propertiesOpen;

  // Wide: docked columns. Medium: floating drawers over the viewport.
  // Narrow: full-height sheets switched by the bottom navigation.
  const panelClass = (side: 'left' | 'right') =>
    cn(
      'flex min-h-0 flex-col bg-surface',
      isWide && 'relative z-10 shrink-0 border-line',
      isWide && (side === 'left' ? 'w-[300px] border-r' : 'w-[340px] border-l'),
      layout === 'medium' &&
        cn(
          'absolute top-2 bottom-2 z-30 w-[320px] rounded-lg border border-line shadow-float',
          side === 'left' ? 'left-2' : 'right-2',
        ),
      isNarrow && 'absolute inset-0 z-30',
    );

  return (
    <I18nProvider>
      <AppContext.Provider value={{ ...activeContext, toggleSplit }}>
        <div className="flex h-full flex-col" data-layout={layout}>
          <TopBar layout={layout} />
          <main className="relative flex min-h-0 flex-1">
            {showExplorer && (
              <aside className={panelClass('left')} aria-label="Model explorer" data-testid="explorer-panel">
                <Explorer />
                {!isNarrow && <CollapseHandle side="left" />}
              </aside>
            )}
            {!isNarrow && !showExplorer && <PanelRail side="left" />}
            <section className="relative min-w-0 flex-1" aria-label="3D viewer">
              <SplitView
                panes={panes.map(({ key }, i) => ({
                  key,
                  onActivate: linksOf(key).activate,
                  content: (
                    <AppContext.Provider value={contexts[i]!}>
                      <div className="flex h-full flex-col">
                        {!isNarrow && shared.model.elements.length > 0 && <ViewTabs />}
                        <div className="relative min-h-0 flex-1">
                          <Viewport model={state.model} onViewer={linksOf(key).onViewer} compact={isNarrow} source={i > 0 ? primaryViewer : null} />
                        </div>
                      </div>
                      {second && <PaneFrame />}
                    </AppContext.Provider>
                  ),
                }))}
              />
            </section>
            {!isNarrow && !showProperties && <PanelRail side="right" />}
            {showProperties && (
              <aside className={panelClass('right')} aria-label="Properties and Clash" data-testid="properties-panel">
                <RightPanel />
                {!isNarrow && <CollapseHandle side="right" />}
              </aside>
            )}
            <Notices />
          </main>
          {isNarrow ? <MobileNav /> : <StatusBar />}
        </div>
      </AppContext.Provider>
    </I18nProvider>
  );
}
