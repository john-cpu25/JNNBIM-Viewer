import {
  Bookmark,
  Boxes,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  ListTree,
  Shapes,
  SlidersHorizontal,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { useApp } from '../state/AppContext';
import type { AppState } from '../state/store';
import { useTranslation, type TranslationKey } from '../i18n';
import { cn } from '../lib/cn';
import { IconButton } from './ui';

type Side = 'left' | 'right';
const PANEL = { left: 'explorer', right: 'properties' } as const;

/** Small tab on the inner edge of an open side panel that folds it away. */
export function CollapseHandle({ side }: { side: Side }) {
  const { dispatch } = useApp();
  const { t } = useTranslation();
  const label = t(side === 'left' ? 'panel.collapseLeft' : 'panel.collapseRight');
  const Icon = side === 'left' ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      data-testid={`collapse-${side}`}
      onClick={() => dispatch({ type: 'togglePanel', panel: PANEL[side], open: false })}
      className={cn(
        'absolute top-1/2 z-30 grid h-14 w-4 -translate-y-1/2 place-items-center border border-line bg-surface text-muted shadow-sm transition-colors hover:bg-surface-3 hover:text-ink',
        side === 'left' ? '-right-4 rounded-r-md border-l-0' : '-left-4 rounded-l-md border-r-0',
      )}
    >
      <Icon size={13} />
    </button>
  );
}

const TREE_TABS: { mode: AppState['treeMode']; icon: LucideIcon; label: TranslationKey }[] = [
  { mode: 'spatial', icon: ListTree, label: 'explorer.spatial' },
  { mode: 'category', icon: Shapes, label: 'explorer.category' },
  { mode: 'models', icon: Boxes, label: 'explorer.models' },
];

const RIGHT_TABS: { tab: AppState['rightTab']; icon: LucideIcon; label: TranslationKey }[] = [
  { tab: 'properties', icon: SlidersHorizontal, label: 'tab.properties' },
  { tab: 'clash', icon: Zap, label: 'tab.clash' },
  { tab: 'rules', icon: ClipboardCheck, label: 'tab.rules' },
  { tab: 'views', icon: Bookmark, label: 'tab.views' },
];

/** What a folded side panel leaves behind: a strip of icons that reopen it on the chosen tab. */
export function PanelRail({ side }: { side: Side }) {
  const { dispatch } = useApp();
  const { t } = useTranslation();
  const open = () => dispatch({ type: 'togglePanel', panel: PANEL[side], open: true });
  return (
    <div
      data-testid={`rail-${side}`}
      className={cn(
        'relative z-10 flex w-10 shrink-0 flex-col items-center gap-1 border-line bg-surface py-1.5',
        side === 'left' ? 'border-r' : 'border-l',
      )}
    >
      <IconButton
        icon={side === 'left' ? ChevronRight : ChevronLeft}
        label={t(side === 'left' ? 'panel.expandLeft' : 'panel.expandRight')}
        data-testid={`expand-${side}`}
        onClick={open}
      />
      <div className="my-0.5 h-px w-6 bg-line" />
      {side === 'left'
        ? TREE_TABS.map(({ mode, icon, label }) => (
            <IconButton
              key={mode}
              icon={icon}
              label={t(label)}
              data-testid={`rail-${mode}`}
              onClick={() => {
                dispatch({ type: 'setTreeMode', mode });
                open();
              }}
            />
          ))
        : RIGHT_TABS.map(({ tab, icon, label }) => (
            <IconButton
              key={tab}
              icon={icon}
              label={t(label)}
              data-testid={`rail-${tab}`}
              onClick={() => {
                dispatch({ type: 'setRightTab', tab });
                open();
              }}
            />
          ))}
    </div>
  );
}
