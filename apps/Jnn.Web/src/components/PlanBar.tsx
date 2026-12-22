import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Map as MapIcon, Navigation2, Scissors, X } from 'lucide-react';
import { useApp } from '../state/AppContext';
import { storeyZ } from '../domain/model';
import { runCommand } from '../lib/commands';
import { useTranslation } from '../i18n';
import { cn } from '../lib/cn';
import { IconButton } from './ui';

/** Controls of the flat plan: storey, cut height, close. */
export function PlanBar() {
  const { state, dispatch, viewer } = useApp();
  const { t } = useTranslation();
  const plan = state.plan!;
  const [height, setHeight] = useState(String(plan.cutHeight));
  useEffect(() => setHeight(String(plan.cutHeight)), [plan.cutHeight]);

  const rotation = state.model.projectRotation ?? 0;
  const byProject = plan.north === 'project';

  const storeys = [...state.model.storeys].sort((a, b) => storeyZ(a) - storeyZ(b));
  const index = storeys.findIndex((s) => s.id === plan.storeyId);
  const go = (step: number) => dispatch({ type: 'setPlan', storeyId: storeys[index + step]!.id });

  const commitHeight = () => {
    const value = parseFloat(height.replace(',', '.'));
    if (value >= 0.1 && value <= 20) dispatch({ type: 'setPlan', cutHeight: Math.round(value * 100) / 100 });
    else setHeight(String(plan.cutHeight));
  };

  return (
    <div
      data-testid="plan-bar"
      className="absolute top-2 left-1/2 z-20 flex max-w-[calc(100%-16px)] -translate-x-1/2 items-center gap-1 rounded-lg border border-line bg-surface/95 py-1 pr-1 pl-2.5 text-xs shadow-float backdrop-blur"
    >
      <MapIcon size={15} className="shrink-0 text-accent" />
      <span className="hidden pr-1 font-semibold whitespace-nowrap sm:inline">{t('plan.title')}</span>
      {storeys.length > 0 && (
        <>
          <IconButton icon={ArrowDown} label={t('plan.below')} size="sm" disabled={index <= 0} onClick={() => go(-1)} data-testid="plan-below" />
          <select
            data-testid="plan-storey"
            aria-label={t('toolbar.levels')}
            value={plan.storeyId ?? ''}
            onChange={(e) => dispatch({ type: 'setPlan', storeyId: e.target.value })}
            className="h-7 max-w-44 min-w-0 rounded-md border border-line bg-surface px-1.5 text-xs text-ink focus:border-accent focus:outline-none"
          >
            {/* Highest storey first, as the building stands. */}
            {[...storeys].reverse().map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <IconButton icon={ArrowUp} label={t('plan.above')} size="sm" disabled={index < 0 || index === storeys.length - 1} onClick={() => go(1)} data-testid="plan-above" />
        </>
      )}
      <label className="flex items-center gap-1 pl-1 whitespace-nowrap text-muted" title={t('plan.cutHeightTitle')}>
        <span className="hidden md:inline">{t('plan.cutHeight')}</span>
        <input
          type="text"
          inputMode="decimal"
          data-testid="plan-cut-height"
          aria-label={t('plan.cutHeightTitle')}
          value={height}
          onChange={(e) => setHeight(e.target.value)}
          onBlur={commitHeight}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          className="h-7 w-11 rounded-md border border-line bg-surface px-1.5 text-right font-mono text-[11px] text-ink focus:border-accent focus:outline-none"
        />
        m
      </label>
      {rotation !== 0 && (
        <button
          type="button"
          data-testid="plan-north"
          title={t(byProject ? 'plan.northProjectTitle' : 'plan.northTrueTitle', { angle: Math.abs(rotation).toFixed(2) })}
          onClick={() => dispatch({ type: 'setPlan', north: byProject ? 'true' : 'project' })}
          className="ml-1 flex h-7 items-center gap-1 rounded-md border border-line px-1.5 whitespace-nowrap text-ink transition-colors hover:border-accent hover:text-accent"
        >
          {/* The needle always points to true north on the sheet. */}
          <Navigation2 size={13} style={{ transform: `rotate(${byProject ? rotation : 0}deg)` }} />
          <span>{t(byProject ? 'plan.northProject' : 'plan.northTrue')}</span>
        </button>
      )}
      <button
        type="button"
        data-testid="plan-draw-section"
        aria-pressed={!!plan.drawing}
        title={t('plan.drawSectionTitle')}
        onClick={() => runCommand('sectionPlane', state, dispatch, viewer)}
        className={cn(
          'ml-1 flex h-7 items-center gap-1 rounded-md border px-1.5 whitespace-nowrap transition-colors',
          plan.drawing ? 'border-accent bg-accent-soft text-accent' : 'border-line text-ink hover:border-accent hover:text-accent',
        )}
      >
        <Scissors size={13} />
        <span className="hidden sm:inline">{t('plan.drawSection')}</span>
      </button>
      <IconButton
        icon={X}
        label={t('plan.exit')}
        size="sm"
        onClick={() => runCommand('togglePlan', state, dispatch, viewer)}
        data-testid="plan-exit"
      />
    </div>
  );
}
