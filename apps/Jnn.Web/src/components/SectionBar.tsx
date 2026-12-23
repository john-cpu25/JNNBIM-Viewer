import { FlipHorizontal2, Map as MapIcon, ScanEye, Scissors, X } from 'lucide-react';
import { useApp } from '../state/AppContext';
import { runCommand } from '../lib/commands';
import { useTranslation } from '../i18n';
import { MmInput } from './MmInput';
import { IconButton } from './ui';

/** Controls of a section drawn on a plan. */
export function SectionBar({ onLookStraight }: { onLookStraight: () => void }) {
  const { state, dispatch, viewer } = useApp();
  const { t } = useTranslation();
  const { from, to, depth } = state.sectionView!;
  return (
    <div
      data-testid="section-bar"
      className="absolute top-2 left-1/2 z-20 flex max-w-[calc(100%-16px)] -translate-x-1/2 items-center gap-1 rounded-lg border border-line bg-surface/95 py-1 pr-1 pl-2.5 text-xs shadow-float backdrop-blur"
    >
      <Scissors size={15} className="shrink-0 text-accent" />
      <span className="pr-1 font-semibold whitespace-nowrap">{t('sectionView.title')}</span>
      <span className="hidden pr-1 font-mono text-[11px] whitespace-nowrap text-muted sm:inline">
        {Math.hypot(to[0] - from[0], to[1] - from[1]).toFixed(2)} m
      </span>
      <label className="flex items-center gap-1 pr-1 whitespace-nowrap text-muted">
        <span className="hidden sm:inline">{t('sectionView.depth')}</span>
        <MmInput
          testId="section-view-depth"
          label={t('sectionView.depthTitle')}
          placeholder={t('sectionView.depthAll')}
          value={depth}
          onCommit={(v) => {
            if (v !== null && v < 0.05) return false;
            dispatch({ type: 'setSectionDepth', depth: v });
          }}
        />
        mm
      </label>
      <IconButton
        icon={FlipHorizontal2}
        label={t('sectionView.flip')}
        size="sm"
        onClick={() => dispatch({ type: 'flipSectionView' })}
        data-testid="section-view-flip"
      />
      <IconButton icon={ScanEye} label={t('sectionView.straight')} size="sm" onClick={onLookStraight} data-testid="section-view-straight" />
      <button
        type="button"
        data-testid="section-view-plan"
        onClick={() => runCommand('togglePlan', state, dispatch, viewer)}
        className="ml-1 flex h-7 items-center gap-1 rounded-md border border-line px-1.5 whitespace-nowrap text-ink transition-colors hover:border-accent hover:text-accent"
      >
        <MapIcon size={13} />
        <span>{t('sectionView.toPlan')}</span>
      </button>
      <IconButton
        icon={X}
        label={t('sectionView.close')}
        size="sm"
        onClick={() => runCommand('closeSectionView', state, dispatch, viewer)}
        data-testid="section-view-close"
      />
    </div>
  );
}
