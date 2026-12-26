import { createContext, useContext, type Dispatch } from 'react';
import type { Action, AppState } from './store';
import type { ViewerAdapter } from '../viewer/ViewerAdapter';

/** One view of the model, with the tools and drawings it has of its own. */
export interface Pane {
  state: AppState;
  dispatch: Dispatch<Action>;
  /** Null until the viewport has mounted the adapter. */
  viewer: ViewerAdapter | null;
}

export interface AppContextValue extends Pane {
  /** The view on the other side while the screen is split. */
  other?: Pane | null;
  /** Shortcuts and side panels work on the active view. */
  active?: boolean;
  /** Opens files; the second view copies from it. */
  primaryViewer?: ViewerAdapter | null;
  /** The selection was made in the other view. */
  selectedElsewhere?: boolean;
  /** Splits the screen, or closes this view while it is. Null where that is not possible. */
  toggleSplit?: (() => void) | null;
}

export const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): Required<AppContextValue> {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside <AppContext.Provider>');
  return {
    ...ctx,
    other: ctx.other ?? null,
    active: ctx.active ?? true,
    primaryViewer: ctx.primaryViewer ?? ctx.viewer,
    selectedElsewhere: ctx.selectedElsewhere ?? false,
    toggleSplit: ctx.toggleSplit ?? null,
  };
}
