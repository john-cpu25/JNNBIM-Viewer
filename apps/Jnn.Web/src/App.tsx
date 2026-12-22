import { useEffect, useMemo, useReducer, useState } from 'react';
import { createSampleModel } from './domain/sampleModel';
import { createEmptyModel } from './domain/model';
import { AppContext } from './state/AppContext';
import { createInitialState, reducer } from './state/store';
import { applyTheme, initialTheme } from './lib/theme';
import { readLayout, useLayout } from './lib/useLayout';
import { useShortcuts } from './lib/useShortcuts';
import type { ViewerAdapter } from './viewer/ViewerAdapter';
import { TopBar } from './components/TopBar';
import { Explorer } from './components/Explorer';
import { RightPanel } from './components/RightPanel';
import { isSampleMode, Viewport } from './components/Viewport';
import { StatusBar } from './components/StatusBar';
import { MobileNav } from './components/MobileNav';
import { Notices } from './components/Notices';
import { CollapseHandle, PanelRail } from './components/SidePanels';
import { cn } from './lib/cn';
import { I18nProvider } from './i18n';

export default function App() {
  const sample = isSampleMode();
  const initialModel = useMemo(() => (sample ? createSampleModel() : createEmptyModel()), [sample]);
  const layout = useLayout();
  const [state, dispatch] = useReducer(reducer, undefined, () => {
    const s = createInitialState(initialModel, initialTheme());
    // Side panels start closed on tablets so the model is visible first.
    return readLayout() === 'wide' ? s : { ...s, explorerOpen: false, propertiesOpen: false };
  });
  const [viewer, setViewer] = useState<ViewerAdapter | null>(null);

  useEffect(() => applyTheme(state.theme), [state.theme]);
  useShortcuts(state, dispatch, viewer);

  const ctx = useMemo(() => ({ state, dispatch, viewer }), [state, viewer]);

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
      <AppContext.Provider value={ctx}>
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
              <Viewport model={state.model} onViewer={setViewer} compact={isNarrow} />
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
