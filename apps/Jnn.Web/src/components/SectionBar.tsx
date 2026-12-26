import { Crop, FlipHorizontal2, Map as MapIcon, Maximize2, ScanEye, Scissors, X } from 'lucide-react';
import { useApp } from '../state/AppContext';
import { openedSection } from '../state/store';
import type { SavedSection } from '../lib/savedSections';
import { sectionCrop, uncropSection, type CropRect } from '../viewer/sectionMath';
import { runCommand } from '../lib/commands';
import { useTranslation } from '../i18n';
import { MmInput } from './MmInput';
import { IconButton } from './ui';

/** Controls of a section drawn on a plan. */
export function SectionBar({ onLookStraight }: { onLookStraight: () => void }) {
  const { state, dispatch, viewer } = useApp();
  const { t } = useTranslation();
  const section = openedSection(state);
  if (!section) return null;
  const { id, name, from, to, depth, flipped, bounds } = section;
  const update = (patch: Partial<SavedSection>) => dispatch({ type: 'updateSection', id, patch });
  const whole = uncropSection(section, bounds);
  const [now, all] = [section, { ...section, ...whole }].map((s) => sectionCrop(s, bounds)) as [CropRect, CropRect];
  const cropped = [0, 1].some((i) => Math.abs(now.min[i]! - all.min[i]!) > 1e-3 || Math.abs(now.max[i]! - all.max[i]!) > 1e-3);
  return (
    <div
      data-testid="section-bar"
      className="absolute top-2 left-1/2 z-20 flex w-max max-w-[calc(100%-16px)] -translate-x-1/2 flex-wrap items-center justify-center gap-1 rounded-lg border border-line bg-surface/95 py-1 pr-1 pl-2.5 text-xs shadow-float backdrop-blur"
    >
      <Scissors size={15} className="shrink-0 text-accent" />
      <span className="max-w-40 truncate pr-1 font-semibold whitespace-nowrap" title={name} data-testid="section-view-name">
        {name}
      </span>
      <span className="hidden pr-1 font-mono text-[11px] whitespace-nowrap text-muted @xl:inline">
        {Math.hypot(to[0] - from[0], to[1] - from[1]).toFixed(2)} m
      </span>
      <label className="flex items-center gap-1 pr-1 whitespace-nowrap text-muted">
        <span className="hidden @lg:inline">{t('sectionView.depth')}</span>
        <MmInput
          testId="section-view-depth"
          label={t('sectionView.depthTitle')}
          placeholder={t('sectionView.depthAll')}
          value={depth}
          onCommit={(v) => {
            if (v !== null && v < 0.05) return false;
            update({ depth: v });
            dispatch({ type: 'setSectionDepth', depth: v });
          }}
        />
        mm
      </label>
      <IconButton
        icon={FlipHorizontal2}
        label={t('sectionView.flip')}
        size="sm"
        onClick={() => update({ flipped: !flipped })}
        data-testid="section-view-flip"
      />
      <IconButton icon={ScanEye} label={t('sectionView.straight')} size="sm" onClick={onLookStraight} data-testid="section-view-straight" />
      <IconButton
        icon={Crop}
        label={t(state.cropShown.section ? 'crop.hide' : 'crop.show')}
        size="sm"
        active={state.cropShown.section}
        onClick={() => dispatch({ type: 'setCropShown', shown: { section: !state.cropShown.section } })}
        data-testid="section-crop-toggle"
      />
      <IconButton icon={Maximize2} label={t('crop.reset')} size="sm" disabled={!cropped} onClick={() => update(whole)} data-testid="section-crop-reset" />
      <button
        type="button"
        data-testid="section-view-plan"
        title={t('sectionView.toPlan')}
        onClick={() => runCommand('togglePlan', state, dispatch, viewer)}
        className="ml-1 flex h-7 items-center gap-1 rounded-md border border-line px-1.5 whitespace-nowrap text-ink transition-colors hover:border-accent hover:text-accent"
      >
        <MapIcon size={13} />
        <span className="hidden @xl:inline">{t('sectionView.toPlan')}</span>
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
