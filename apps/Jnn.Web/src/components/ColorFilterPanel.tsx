import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Palette, X } from 'lucide-react';
import { useApp } from '../state/AppContext';
import { useTranslation } from '../i18n';
import { paintableCategories } from '../lib/categoryColors';
import { formatNumber } from '../lib/format';
import { cn } from '../lib/cn';
import { IconButton } from './ui';

/** Where the colour picker opens for a category that has no colour yet. */
const PICKER_START = '#9aa3ad';

/** Lets the user give each category a colour. Shown while the colour filter is on. */
export function ColorFilterPanel({ belowCube }: { belowCube: boolean }) {
  const { state, dispatch } = useApp();
  const { t } = useTranslation();
  const [collapsed, setCollapsed] = useState(false);
  const categories = useMemo(() => paintableCategories(state.model.elements), [state.model]);
  const colors = state.categoryColors;

  return (
    <div
      data-testid="color-filter-panel"
      className={cn(
        'absolute right-3 z-20 flex w-60 max-w-[calc(100%-24px)] flex-col rounded-lg border border-line bg-surface/95 text-xs shadow-float backdrop-blur',
        belowCube ? 'top-[200px] max-h-[calc(100%-290px)]' : 'top-14 max-h-[calc(100%-150px)]',
      )}
    >
      <div className="flex items-center gap-1 py-1.5 pr-1.5 pl-3">
        <Palette size={14} className="shrink-0 text-accent" />
        <span className="min-w-0 flex-1 truncate font-semibold">{t('colorFilter.title')}</span>
        <IconButton
          icon={collapsed ? ChevronDown : ChevronUp}
          label={collapsed ? t('section.expandPanel') : t('section.collapsePanel')}
          size="sm"
          aria-expanded={!collapsed}
          onClick={() => setCollapsed(!collapsed)}
          data-testid="color-filter-collapse"
        />
        <IconButton icon={X} label={t('colorFilter.close')} size="sm" onClick={() => dispatch({ type: 'setColorFilter', on: false })} data-testid="color-filter-close" />
      </div>
      {!collapsed && (
        <>
          <p className="px-3 pb-1.5 text-[11px] leading-snug text-muted">{t('colorFilter.hint')}</p>
          <ul className="min-h-12 flex-1 overflow-y-auto border-t border-line/60 py-1">
            {categories.map(({ category, count }) => {
              const color = colors[category];
              return (
                <li key={category} className="flex items-center gap-2 py-0.5 pr-1.5 pl-3">
                  <label
                    title={t('colorFilter.pick', { name: category })}
                    className={cn(
                      'relative h-5 w-7 shrink-0 cursor-pointer rounded border focus-within:ring-2 focus-within:ring-accent',
                      color ? 'border-line-strong' : 'border-dashed border-line-strong bg-surface-2',
                    )}
                    style={color ? { background: color } : undefined}
                  >
                    <input
                      type="color"
                      data-testid={`category-color-${category}`}
                      aria-label={t('colorFilter.pick', { name: category })}
                      value={color ?? PICKER_START}
                      onChange={(e) => dispatch({ type: 'setCategoryColor', category, color: e.target.value })}
                      className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                    />
                  </label>
                  <span className="min-w-0 flex-1 truncate" title={category}>
                    {category}
                  </span>
                  <span className="text-[11px] text-muted tabular">{formatNumber(count)}</span>
                  <IconButton
                    icon={X}
                    label={t('colorFilter.remove', { name: category })}
                    size="sm"
                    className={cn(!color && 'invisible')}
                    onClick={() => dispatch({ type: 'setCategoryColor', category, color: null })}
                  />
                </li>
              );
            })}
          </ul>
          <div className="border-t border-line/60 p-1.5">
            <button
              type="button"
              data-testid="color-filter-clear"
              disabled={Object.keys(colors).length === 0}
              onClick={() => dispatch({ type: 'setCategoryColor', color: null })}
              className="w-full rounded border border-line px-2 py-1 font-medium text-ink hover:border-line-strong hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {t('colorFilter.clear')}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
