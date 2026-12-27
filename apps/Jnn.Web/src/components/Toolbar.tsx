import {
  BookmarkPlus,
  Crop,
  Map as MapIcon,
  Box,
  Camera,
  Columns2,
  Crosshair,
  Eye,
  EyeOff,
  Focus,
  Footprints,
  Ghost,
  Grid3x3,
  Maximize,
  Palette,
  Ruler,
  ScanSearch,
  Scissors,
  SquareDashed,
  View,
  XCircle,
} from 'lucide-react';
import { useApp } from '../state/AppContext';
import { runCommand, type CommandId } from '../lib/commands';
import { Divider, IconButton } from './ui';
import { LevelsDropdown } from './LevelsDropdown';
import { SectionMenu } from './SectionMenu';
import { cn } from '../lib/cn';
import { useTranslation } from '../i18n';

export function Toolbar({ compact }: { compact: boolean }) {
  const { state, dispatch, viewer, other, toggleSplit } = useApp();
  const { t } = useTranslation();
  const run = (id: CommandId) => runCommand(id, state, dispatch, viewer);
  const inPlan = state.plan !== null;
  const hasSel = state.selection.length > 0;
  const anyHidden = state.visibility.hidden.size > 0 || state.visibility.isolated.size > 0;

  return (
    <div
      role="toolbar"
      aria-label="Viewer tools"
      data-testid="viewer-toolbar"
      className={cn(
        'absolute left-1/2 z-30 flex w-max max-w-[calc(100%-16px)] -translate-x-1/2 flex-wrap items-center justify-center overflow-visible rounded-lg border border-line bg-surface/95 p-1 shadow-float backdrop-blur',
        compact ? 'bottom-2' : 'bottom-4',
      )}
    >
      <IconButton icon={Maximize} label={t('toolbar.fitAll')} shortcut="F" onClick={() => run('fitAll')} />
      <IconButton icon={Crosshair} label={t('toolbar.fitSelection')} shortcut="F" disabled={!hasSel} onClick={() => run('fit')} />
      <Divider vertical />
      <IconButton
        icon={EyeOff}
        label={t('toolbar.hide')}
        shortcut="H"
        disabled={!hasSel || !viewer?.capabilities.has('visibility')}
        onClick={() => run('hide')}
      />
      <IconButton
        icon={Focus}
        label={t('toolbar.isolate')}
        shortcut="I"
        disabled={!hasSel || !viewer?.capabilities.has('isolate')}
        onClick={() => run('isolate')}
      />
      <IconButton
        icon={Eye}
        label={t('toolbar.showAll')}
        shortcut="A"
        disabled={!anyHidden || !viewer?.capabilities.has('visibility')}
        onClick={() => run('showAll')}
      />
      <Divider vertical />
      <IconButton
        icon={Scissors}
        label={t(inPlan ? 'plan.drawSection' : 'toolbar.sectionPlane')}
        shortcut="S"
        disabled={!viewer?.capabilities.has('sectionPlane')}
        active={inPlan ? !!state.plan?.drawing : state.section?.kind === 'plane'}
        onClick={() => run('sectionPlane')}
      />
      <IconButton
        icon={SquareDashed}
        label={t('toolbar.sectionBox')}
        shortcut="B"
        disabled={!viewer?.capabilities.has('sectionBox') || inPlan}
        active={!inPlan && state.section?.kind === 'box'}
        onClick={() => run('sectionBox')}
      />
      <IconButton
        icon={Crop}
        label={t('section.quickSmall')}
        shortcut="C"
        disabled={!viewer?.capabilities.has('sectionBox') || inPlan}
        active={state.sectionPickMode && state.sectionPickKind === 'box'}
        onClick={() => run('sectionSmallBox')}
        data-testid="small-box-btn"
      />
      <SectionMenu />
      <IconButton
        icon={Ghost}
        label={t('toolbar.xray')}
        shortcut="X"
        disabled={!viewer?.capabilities.has('xray')}
        active={state.xray}
        onClick={() => run('xray')}
      />
      <IconButton
        icon={Palette}
        label={t('colorFilter.title')}
        shortcut="K"
        disabled={!viewer?.setElementColors || state.model.elements.length === 0}
        active={state.colorFilter}
        onClick={() => run('toggleColorFilter')}
        data-testid="color-filter-btn"
      />
      <IconButton
        icon={state.projection === 'perspective' ? View : Box}
        label={t('toolbar.projection')}
        shortcut="P"
        disabled={inPlan || state.sectionView !== null}
        active={state.projection === 'orthographic'}
        onClick={() => run('projection')}
      />
      <IconButton
        icon={Grid3x3}
        label={t('toolbar.grid')}
        shortcut="G"
        active={state.gridVisible}
        onClick={() => run('toggleGrid')}
        data-testid="toggle-grid-btn"
      />
      <IconButton
        icon={Ruler}
        label={t('toolbar.measure')}
        shortcut="M"
        disabled={!viewer?.capabilities.has('measure')}
        active={state.measurePanelOpen || state.measureTool !== null}
        onClick={() => run('toggleMeasure')}
        data-testid="toggle-measure-btn"
      />
      <IconButton
        icon={Footprints}
        label={state.walkMode ? t('toolbar.walkExit') : t('toolbar.walk')}
        disabled={!viewer?.capabilities.has('walk') || inPlan || state.sectionView !== null}
        active={state.walkMode}
        onClick={() => run('toggleWalk')}
        data-testid="toggle-walk-btn"
      />
      <IconButton
        icon={BookmarkPlus}
        label={t('savedViews.quickSave')}
        shortcut="V"
        disabled={!viewer || state.model.elements.length === 0}
        onClick={() => run('saveView')}
        data-testid="quick-save-view-btn"
      />
      <IconButton
        icon={Camera}
        label={t('toolbar.screenshot')}
        onClick={() => run('screenshot')}
        data-testid="screenshot-btn"
      />
      <Divider vertical />
      <IconButton
        icon={MapIcon}
        label={inPlan ? t('plan.exit') : t('plan.title')}
        shortcut="T"
        disabled={!viewer?.capabilities.has('plan') || state.model.elements.length === 0}
        active={inPlan}
        onClick={() => run('togglePlan')}
        data-testid="toggle-plan-btn"
      />
      {state.model.storeys.length > 0 && !inPlan && (
        <>
          <LevelsDropdown />
        </>
      )}
      <Divider vertical />
      {other && (
        <>
          <IconButton
            icon={ScanSearch}
            label={t(state.followSelection ? 'split.followOn' : 'split.followOff')}
            active={state.followSelection}
            onClick={() => dispatch({ type: 'setFollowSelection', on: !state.followSelection })}
            data-testid="pane-follow"
          />
        </>
      )}
      {!compact && (
        <IconButton
          icon={Columns2}
          label={t(other ? 'split.closePane' : 'split.open')}
          shortcut="D"
          active={other !== null}
          disabled={!toggleSplit}
          onClick={() => toggleSplit?.()}
          data-testid={other ? 'pane-close' : 'pane-split'}
        />
      )}
      {hasSel && (
        <>
          <Divider vertical />
          <div className="flex items-center gap-1 pl-1" data-testid="selection-badge">
            <span className="rounded bg-accent/20 px-1.5 py-0.5 text-[11px] font-semibold text-accent tabular">
              {state.selection.length}
            </span>
            <IconButton icon={XCircle} label={t('toolbar.clearSelection')} shortcut="Esc" onClick={() => run('clear')} />
          </div>
        </>
      )}
    </div>
  );
}
