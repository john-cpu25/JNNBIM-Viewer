import { useApp } from '../state/AppContext';
import { Properties } from './Properties';
import { ClashPanel } from './ClashPanel';
import { RulePanel } from './RulePanel';
import { SavedViewsPanel } from './SavedViewsPanel';
import { cn } from '../lib/cn';
import { useTranslation } from '../i18n';

export function RightPanel() {
  const { state, dispatch } = useApp();
  const { t } = useTranslation();
  const activeTab = state.rightTab;

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col" data-testid="right-panel">
      {/* Tab Switcher Header */}
      <div className="flex h-[41px] shrink-0 items-center justify-between border-b border-line px-2 bg-surface">
        <div className="flex items-center gap-1">
          <button
            type="button"
            data-testid="tab-properties-btn"
            onClick={() => dispatch({ type: 'setRightTab', tab: 'properties' })}
            className={cn(
              'flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-semibold whitespace-nowrap transition-colors',
              activeTab === 'properties'
                ? 'bg-surface-2 text-ink shadow-sm'
                : 'text-muted hover:text-ink',
            )}
          >
            <span>{t('tab.properties')}</span>
            {state.selection.length > 1 && (
              <span className="rounded bg-surface-3 px-1.5 text-[10.5px] text-muted tabular">
                {state.selection.length}
              </span>
            )}
          </button>
          <button
            type="button"
            data-testid="tab-clash-btn"
            onClick={() => dispatch({ type: 'setRightTab', tab: 'clash' })}
            className={cn(
              'flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-semibold whitespace-nowrap transition-colors',
              activeTab === 'clash'
                ? 'bg-surface-2 text-accent shadow-sm'
                : 'text-muted hover:text-ink',
            )}
          >
            <span>{t('tab.clash')}</span>
          </button>
          <button
            type="button"
            data-testid="tab-rules-btn"
            onClick={() => dispatch({ type: 'setRightTab', tab: 'rules' })}
            className={cn(
              'flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-semibold whitespace-nowrap transition-colors',
              activeTab === 'rules'
                ? 'bg-surface-2 text-accent shadow-sm'
                : 'text-muted hover:text-ink',
            )}
          >
            <span>{t('tab.rules')}</span>
          </button>
          <button
            type="button"
            data-testid="tab-views-btn"
            onClick={() => dispatch({ type: 'setRightTab', tab: 'views' })}
            className={cn(
              'flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-semibold whitespace-nowrap transition-colors',
              activeTab === 'views'
                ? 'bg-surface-2 text-accent shadow-sm'
                : 'text-muted hover:text-ink',
            )}
          >
            <span>{t('tab.views')}</span>
            {state.savedViews.length + state.sections.length > 0 && (
              <span className="rounded bg-surface-3 px-1.5 text-[10.5px] text-muted tabular">
                {state.savedViews.length + state.sections.length}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Tab Content */}
      <div className="min-h-0 flex-1 flex flex-col">
        {activeTab === 'clash' ? (
          <ClashPanel />
        ) : activeTab === 'rules' ? (
          <RulePanel />
        ) : activeTab === 'views' ? (
          <SavedViewsPanel />
        ) : (
          <Properties hideHeader />
        )}
      </div>
    </div>
  );
}
