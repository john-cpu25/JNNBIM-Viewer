import { ArrowDown, ArrowUp, Crop, Map as MapIcon, Maximize2, Navigation2, Scissors, X } from 'lucide-react';
import { useApp } from '../state/AppContext';
import { storeyZ } from '../domain/model';
import { runCommand } from '../lib/commands';
import { useTranslation } from '../i18n';
import { cn } from '../lib/cn';
import type { HeightRange } from '../lib/viewRange';
import { RangeInputs, RangeMenu } from './RangeInputs';
import { IconButton } from './ui';

/** Controls of the flat plan: storey, heights shown above and below its floor, close. */
export function PlanBar() {
  const { state, dispatch, viewer } = useApp();
  const { t } = useTranslation();
  const plan = state.plan!;

  const rotation = state.model.projectRotation ?? 0;
  const byProject = plan.north === 'project';

  const storeys = [...state.model.storeys].sort((a, b) => storeyZ(a) - storeyZ(b));
  const index = storeys.findIndex((s) => s.id === plan.storeyId);
  const go = (step: number) => dispatch({ type: 'setPlan', storeyId: storeys[index + step]!.id });

  const range = { above: plan.cutHeight, below: plan.depth };
  const setRange = ({ above, below }: HeightRange) => dispatch({ type: 'setPlan', cutHeight: above, depth: below });

  return (
    <div
      data-testid="plan-bar"
      className="absolute top-2 left-1/2 z-20 flex w-max max-w-[calc(100%-16px)] -translate-x-1/2 flex-wrap items-center justify-center gap-1 rounded-lg border border-line bg-surface/95 py-1 pr-1 pl-2.5 text-xs shadow-float backdrop-blur"
    >
      <MapIcon size={15} className="shrink-0 text-accent" />
      <span className="hidden pr-1 font-semibold whitespace-nowrap @3xl:inline">{t('plan.title')}</span>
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
      <span className="w-0.5" />
      <RangeInputs value={range} onChange={setRange} testId="plan" />
      <RangeMenu value={range} onChange={setRange} />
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
          <span className="hidden @xl:inline">{t(byProject ? 'plan.northProject' : 'plan.northTrue')}</span>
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
        <span className="hidden @2xl:inline">{t('plan.drawSection')}</span>
      </button>
      <IconButton
        icon={Crop}
        label={t(state.cropShown.plan ? 'crop.hide' : 'crop.show')}
        size="sm"
        active={state.cropShown.plan}
        onClick={() => dispatch({ type: 'setCropShown', shown: { plan: !state.cropShown.plan } })}
        data-testid="plan-crop-toggle"
      />
      {state.planCrop && (
        <IconButton icon={Maximize2} label={t('crop.reset')} size="sm" onClick={() => dispatch({ type: 'setPlanCrop', crop: null })} data-testid="plan-crop-reset" />
      )}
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
