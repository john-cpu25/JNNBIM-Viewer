import { useCallback, useRef, useState } from 'react';
import { ChevronDown, Check, Layers } from 'lucide-react';
import { useApp } from '../state/AppContext';
import { useTranslation } from '../i18n';
import { boundsOfModel } from '../lib/commands';
import { boxForStorey } from '../viewer/sectionMath';
import { turnedBy } from '../viewer/turnedBounds';
import { storeyZ, type Storey } from '../domain/model';
import type { SectionSpec } from '../viewer/ViewerAdapter';
import { cn } from '../lib/cn';
import { Popup } from './PopupMenu';

export function LevelsDropdown() {
  const { state, dispatch, viewer } = useApp();
  const { t } = useTranslation();
  /** Where the menu opens: above the button. */
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const open = at !== null;
  const close = useCallback(() => setAt(null), []);
  const [ghostNext, setGhostNext] = useState(false);
  const [applySection, setApplySection] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const storeys = state.model.storeys;
  const activeStorey = storeys.find((s) => s.id === state.selectedStoreyId);
  /** Of the storey being looked at, or of the one chosen next. */
  const ghostOthers = activeStorey ? state.visibility.ghostOthers === true : ghostNext;

  if (storeys.length === 0) return null;

  const handleSelectAll = () => {
    dispatch({ type: 'selectStorey', storeyId: null, applySection });
    close();
  };

  const handleSelectStorey = (s: Storey) => {
    let section: SectionSpec | undefined;
    if (viewer && applySection) {
      const b = boundsOfModel(state, viewer);
      const idx = [...storeys].sort((x, y) => storeyZ(x) - storeyZ(y)).findIndex((st) => st.id === s.id);
      section = { kind: 'box', ...boxForStorey(storeys, idx, b, b), ...turnedBy(state.model.projectRotation) };
    }
    dispatch({ type: 'selectStorey', storeyId: s.id, ghostOthers, applySection, section });
    close();
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        data-testid="levels-dropdown-btn"
        aria-expanded={open}
        onClick={() => {
          if (open) return close();
          const r = buttonRef.current!.getBoundingClientRect();
          setAt({ x: r.left, y: r.top - 6 });
        }}
        className={cn(
          'flex h-8 items-center gap-1.5 rounded-md px-2 text-xs font-medium transition-colors',
          activeStorey
            ? 'bg-accent-soft text-accent-ink hover:bg-accent-soft'
            : 'text-muted hover:bg-surface-3 hover:text-ink',
        )}
        title={t('toolbar.levels')}
        aria-label={`${t('toolbar.levels')}: ${activeStorey ? activeStorey.name : t('levels.all')}`}
      >
        <Layers size={15} />
        {activeStorey && <span className="max-w-[100px] truncate">{activeStorey.name}</span>}
        <ChevronDown size={13} className={cn('transition-transform', open && 'rotate-180')} />
      </button>

      {at && (
        <Popup at={at} above anchor={buttonRef} onClose={close} testId="levels-dropdown-menu" className="w-52">
          <div className="px-2 py-1 text-[11px] font-semibold text-muted tracking-wide">
            {t('toolbar.levels')}
          </div>

          <button
            type="button"
            data-testid="level-item-all"
            onClick={handleSelectAll}
            className={cn(
              'flex w-full items-center justify-between rounded-md px-2 py-1 text-xs transition-colors hover:bg-surface-2',
              !activeStorey && 'font-semibold text-accent',
            )}
          >
            <span>{t('levels.all')}</span>
            {!activeStorey && <Check size={13} />}
          </button>

          <div className="my-1 border-t border-line" />

          <div className="max-h-48 overflow-y-auto space-y-0.5 scroll-thin">
            {storeys.map((s) => {
              const isSelected = s.id === state.selectedStoreyId;
              return (
                <button
                  key={s.id}
                  type="button"
                  data-testid="level-item"
                  onClick={() => handleSelectStorey(s)}
                  className={cn(
                    'flex w-full items-center justify-between rounded-md px-2 py-1 text-xs transition-colors hover:bg-surface-2',
                    isSelected && 'font-semibold text-accent',
                  )}
                >
                  <span className="truncate">{s.name}</span>
                  <div className="flex items-center gap-1">
                    <span className="text-[10px] text-muted tabular">{s.elevation.toFixed(2)} m</span>
                    {isSelected && <Check size={13} />}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="my-1 border-t border-line" />

          <div className="p-1 space-y-1">
            <label className="flex items-center gap-2 rounded px-1.5 py-1 text-[11px] text-ink hover:bg-surface-2 cursor-pointer">
              <input
                type="checkbox"
                data-testid="levels-ghost-checkbox"
                checked={ghostOthers}
                onChange={(e) => {
                  setGhostNext(e.target.checked);
                  if (activeStorey) dispatch({ type: 'ghostOthers', on: e.target.checked });
                }}
                className="rounded border-line"
              />
              <span>{t('levels.ghostOthers')}</span>
            </label>

            <label className="flex items-center gap-2 rounded px-1.5 py-1 text-[11px] text-ink hover:bg-surface-2 cursor-pointer">
              <input
                type="checkbox"
                data-testid="levels-section-checkbox"
                checked={applySection}
                onChange={(e) => setApplySection(e.target.checked)}
                className="rounded border-line"
              />
              <span>Section box</span>
            </label>
          </div>
        </Popup>
      )}
    </>
  );
}
