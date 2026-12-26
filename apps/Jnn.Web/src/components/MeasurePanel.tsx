import { useState } from 'react';
import { ChevronDown, ChevronRight, ChevronUp, Crosshair, Download, Eye, EyeOff, Ruler, Trash2, X } from 'lucide-react';
import { useApp } from '../state/AppContext';
import type { MeasureScope } from '../state/store';
import { storeyZ } from '../domain/model';
import { IconButton, Segmented } from './ui';
import { TakeoffTable } from './TakeoffTable';
import { useTranslation, type TranslationKey } from '../i18n';
import { cn } from '../lib/cn';
import { downloadMeasurementsCsv, formatMeasure } from '../lib/measure';
import { runTakeoff } from '../lib/takeoff';
import type { MeasureItem, MeasureSettings, MeasureTool, MeasureUnit } from '../viewer/ViewerAdapter';

type SnapKey = keyof MeasureSettings['snap'];
const SNAPS: [SnapKey, TranslationKey][] = [
  ['vertex', 'measure.snapVertex'],
  ['middle', 'measure.snapMiddle'],
  ['perpendicular', 'measure.snapPerpendicular'],
  ['edge', 'measure.snapEdge'],
  ['face', 'measure.snapFace'],
];
/** The angle and drawn area tools of the engine know only these. */
const ENGINE_SNAPS: readonly SnapKey[] = ['vertex', 'edge', 'face'];

export function MeasurePanel({ compact = false }: { compact?: boolean }) {
  const { state, dispatch, viewer } = useApp();
  const { t } = useTranslation();

  const [collapsed, setCollapsed] = useState(false);
  const currentTool = state.measureTool ?? 'length';
  const settings = state.measureSettings;

  const handleToolChange = (tool: string) => {
    dispatch({ type: 'setMeasureTool', tool: tool as MeasureTool });
  };

  const handleUnitChange = (unit: string) => {
    dispatch({
      type: 'setMeasureSettings',
      settings: { unit: unit as MeasureUnit },
    });
  };

  const handlePrecisionChange = (precStr: string) => {
    dispatch({
      type: 'setMeasureSettings',
      settings: { precision: Number(precStr) as 0 | 1 | 2 | 3 },
    });
  };

  const handleSnapToggle = (key: SnapKey) => {
    dispatch({
      type: 'setMeasureSettings',
      settings: {
        snap: {
          ...settings.snap,
          [key]: settings.snap[key] === false,
        },
      },
    });
  };

  const handleClearAll = () => {
    dispatch({ type: 'clearMeasurements' });
    viewer?.clearMeasurements?.();
  };

  const handleDelete = (id: string) => {
    dispatch({ type: 'deleteMeasurement', id });
    viewer?.deleteMeasurement?.(id);
  };

  const handleExportCsv = () => {
    if (state.measurements.length === 0) return;
    downloadMeasurementsCsv(state.measurements);
  };

  const handleToggleVisible = () => {
    dispatch({ type: 'toggleMeasurementsVisible' });
    viewer?.setMeasurementsVisible?.(!state.measurementsVisible);
  };

  const handleClose = () => {
    dispatch({ type: 'setMeasurePanelOpen', open: false });
  };

  const toolLabels: Record<MeasureTool, string> = {
    length: t('measure.toolDistance'),
    edge: t('measure.toolEdge'),
    angle: t('measure.toolAngle'),
    area: t('measure.toolArea'),
    volume: t('measure.toolVolume'),
  };

  const dimensioning = currentTool === 'length' || currentTool === 'edge';
  const quantity = currentTool === 'area' || currentTool === 'volume' ? currentTool : null;
  const drawing = dimensioning || currentTool === 'angle' || (quantity === 'area' && state.measureScope.area === 'draw');

  return (
    <div
      data-testid="measure-panel"
      className={`absolute left-2 z-20 w-[min(340px,calc(100%-16px))] ${
        // Below the bar of a plan or a section, which is as wide as the view.
        compact ? 'top-[66px]' : state.plan ? 'top-14 @max-2xl:top-[88px]' : state.sectionView ? 'top-14' : 'top-2'
      } rounded-lg border border-line bg-surface/95 p-3 shadow-float backdrop-blur space-y-3`}
    >
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
          <Ruler size={15} className="text-accent" />
          <span>{t('measure.title')}</span>
        </div>
        <div className="flex items-center gap-1">
          <IconButton
            icon={state.measurementsVisible ? Eye : EyeOff}
            label={state.measurementsVisible ? t('measure.hideAll') : t('measure.showAll')}
            active={state.measurementsVisible}
            size="sm"
            onClick={handleToggleVisible}
            data-testid="measure-toggle-visible"
          />
          <IconButton
            icon={Download}
            label={t('measure.exportCsv')}
            disabled={state.measurements.length === 0}
            size="sm"
            onClick={handleExportCsv}
            data-testid="measure-export-csv-btn"
          />
          <IconButton
            icon={Trash2}
            label={t('measure.clearAll')}
            disabled={state.measurements.length === 0}
            size="sm"
            onClick={handleClearAll}
            data-testid="measure-clear-btn"
          />
          <IconButton
            icon={collapsed ? ChevronDown : ChevronUp}
            label={t(collapsed ? 'section.expandPanel' : 'section.collapsePanel')}
            size="sm"
            aria-expanded={!collapsed}
            onClick={() => setCollapsed(!collapsed)}
            data-testid="measure-collapse-btn"
          />
          <IconButton icon={X} label="Close" size="sm" onClick={handleClose} data-testid="measure-close-btn" />
        </div>
      </div>

      {/* Tools segmented control */}
      <div className="space-y-1">
        <Segmented<MeasureTool>
          label="Measurement Tool"
          options={[
            { value: 'length', label: t('measure.toolDistance') },
            { value: 'edge', label: t('measure.toolEdge') },
            { value: 'angle', label: t('measure.toolAngle') },
            { value: 'area', label: t('measure.toolArea') },
            { value: 'volume', label: t('measure.toolVolume') },
          ]}
          value={currentTool}
          onChange={handleToolChange}
        />
      </div>

      {!collapsed && (
        <>
          {dimensioning && <DimensionControls />}
          {quantity && <QuantityControls tool={quantity} />}

          {/* Unit & Precision */}
          <div className="grid grid-cols-2 gap-2 text-xs">
            {!quantity && (
              <div>
                <label className="mb-1 block text-[11px] font-medium text-muted">{t('measure.unit')}</label>
                <Segmented<MeasureUnit>
                  label="Measurement Unit"
                  options={[
                    { value: 'mm', label: 'mm' },
                    { value: 'cm', label: 'cm' },
                    { value: 'm', label: 'm' },
                  ]}
                  value={settings.unit}
                  onChange={handleUnitChange}
                />
              </div>
            )}
            <div>
              <label className="mb-1 block text-[11px] font-medium text-muted">{t('measure.precision')}</label>
              <Segmented
                label="Measurement Precision"
                // Areas and volumes never show fewer than two decimals.
                options={(quantity ? ['2', '3'] : ['0', '1', '2', '3']).map((value) => ({ value, label: value }))}
                value={String(quantity ? Math.max(2, settings.precision) : settings.precision)}
                onChange={handlePrecisionChange}
              />
            </div>
          </div>

          {/* Snapping checkboxes */}
          {drawing && (
            <div className="space-y-1.5 border-t border-line/60 pt-2 text-xs">
              <span className="text-[11px] font-medium text-muted">{t('measure.snapping')}</span>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {SNAPS.filter(([key]) => dimensioning || ENGINE_SNAPS.includes(key)).map(([key, label]) => (
                  <label key={key} className="flex cursor-pointer items-center gap-1.5 text-[11px] text-ink">
                    <input
                      type="checkbox"
                      checked={settings.snap[key] !== false}
                      onChange={() => handleSnapToggle(key)}
                      className="rounded border-line text-accent focus:ring-accent"
                      data-testid={`snap-${key}`}
                    />
                    <span>{t(label)}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {/* Measurements list */}
          <div className="space-y-1.5 border-t border-line/60 pt-2 text-xs" data-testid="measure-list">
            <div className="flex items-center justify-between text-[11px] font-medium text-muted">
              <span>{t('measure.list', { count: state.measurements.length })}</span>
            </div>
            {state.measurements.length === 0 ? (
              <div className="py-3 text-center text-[11px] text-muted italic">
                {t(quantity && !drawing ? 'measure.noQuantities' : 'measure.noMeasurements')}
              </div>
            ) : (
              <div className="max-h-56 overflow-y-auto space-y-1 pr-0.5 scroll-thin">
                {state.measurements.map((item, idx) => (
                  <MeasureRow key={item.id} item={item} index={idx} title={toolLabels[item.tool] || item.tool} onDelete={() => handleDelete(item.id)} />
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function MeasureRow({ item, index, title, onDelete }: { item: MeasureItem; index: number; title: string; onDelete: () => void }) {
  const { state, dispatch } = useApp();
  const { t } = useTranslation();
  const takeoff = state.takeoffs.find((q) => q.id === item.id);
  const [open, setOpen] = useState(false);
  return (
    <div
      data-testid="measure-item"
      onPointerEnter={() => dispatch({ type: 'hoverMeasurement', id: item.id })}
      onPointerLeave={() => dispatch({ type: 'hoverMeasurement', id: null })}
      className="rounded border border-line bg-surface-2 px-2 py-1.5 transition hover:border-accent/40"
    >
      <div className="flex items-center justify-between">
        <div className="flex min-w-0 flex-col pr-2">
          <div className="flex items-center gap-1.5">
            <span className="text-[10px] uppercase font-semibold text-accent whitespace-nowrap">
              #{index + 1} {title}
            </span>
            <span className="text-xs font-bold text-ink tabular whitespace-nowrap">
              {formatMeasure(item.value, item.unit, state.measureSettings.precision)}
            </span>
          </div>
          {item.label !== undefined ? (
            <span className="truncate text-[11px] text-muted" title={item.label}>
              {item.label}
            </span>
          ) : (
            item.points.length > 2 && (
              <span className="text-[10px] text-muted truncate">
                {item.points.length} {t('measure.pointsCount')}
              </span>
            )
          )}
        </div>
        <div className="flex shrink-0 items-center">
          {takeoff && (
            <button
              type="button"
              aria-expanded={open}
              aria-label={t('measure.details')}
              title={t('measure.details')}
              onClick={() => setOpen(!open)}
              className="rounded p-1 text-faint transition hover:bg-surface-3 hover:text-ink"
              data-testid="measure-details"
            >
              <ChevronRight size={13} className={cn('transition-transform', open && 'rotate-90')} />
            </button>
          )}
          <button
            type="button"
            onClick={onDelete}
            aria-label={t('measure.delete')}
            className="rounded p-1 text-faint transition hover:bg-surface-3 hover:text-red-500"
            data-testid={`delete-measure-${item.id}`}
          >
            <Trash2 size={13} />
          </button>
        </div>
      </div>
      {takeoff && open && (
        <div className="mt-1.5 border-t border-line/60 pt-1.5">
          <TakeoffTable result={takeoff.result} />
        </div>
      )}
    </div>
  );
}

/** Plane, kind and chain of new dimensions. */
function DimensionControls() {
  const { state, dispatch } = useApp();
  const { t } = useTranslation();
  const { plane, pickingPlane, type, chain } = state.dimension;
  const set = (options: Partial<typeof state.dimension>) => dispatch({ type: 'setDimensionOptions', options });
  const storeys = [...state.model.storeys].sort((a, b) => storeyZ(b) - storeyZ(a));
  // A drawing has its own plane.
  const sheet = state.plan ? 'measure.planePlan' : state.sectionView ? 'measure.planeSection' : null;
  const chip = (on: boolean) =>
    cn(
      'flex h-7 items-center gap-1 rounded-md border px-2 whitespace-nowrap transition-colors',
      on ? 'border-accent bg-accent-soft font-medium text-accent' : 'border-line text-ink hover:border-line-strong',
    );
  return (
    <div className="space-y-2 text-[11px]">
      <div>
        <div className="mb-1 font-medium text-muted">{t('measure.plane')}</div>
        {sheet ? (
          <div data-testid="dim-plane-sheet" className="text-xs text-ink">
            {t(sheet)}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              data-testid="dim-plane-auto"
              title={t('measure.planeAutoTitle')}
              aria-pressed={plane.kind === 'auto' && !pickingPlane}
              onClick={() => set({ plane: { kind: 'auto' }, pickingPlane: false })}
              className={chip(plane.kind === 'auto' && !pickingPlane)}
            >
              {t('measure.planeAuto')}
            </button>
            <button
              type="button"
              data-testid="dim-plane-pick"
              title={t('measure.planePickTitle')}
              aria-pressed={pickingPlane || plane.kind === 'face'}
              onClick={() => set({ pickingPlane: !pickingPlane })}
              className={chip(pickingPlane || plane.kind === 'face')}
            >
              <Crosshair size={12} />
              {t('measure.planePick')}
            </button>
            {storeys.length > 0 && (
              <select
                data-testid="dim-plane-storey"
                aria-label={t('measure.planeStorey')}
                value={plane.kind === 'storey' && !pickingPlane ? plane.storeyId : ''}
                onChange={(e) => set({ plane: { kind: 'storey', storeyId: e.target.value }, pickingPlane: false })}
                className={cn(
                  'h-7 min-w-0 flex-1 rounded-md border bg-surface px-1.5 text-ink focus:border-accent focus:outline-none',
                  plane.kind === 'storey' && !pickingPlane ? 'border-accent' : 'border-line',
                )}
              >
                <option value="" disabled>
                  {t('measure.planeStorey')}
                </option>
                {storeys.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}
      </div>
      <div className="flex items-center justify-between gap-2">
        <Segmented
          label="Dimension type"
          value={type}
          onChange={(value) => set({ type: value })}
          options={[
            { value: 'aligned', label: t('measure.typeAligned'), title: t('measure.typeAlignedTitle') },
            { value: 'linear', label: t('measure.typeLinear'), title: t('measure.typeLinearTitle') },
          ]}
        />
        <label className="flex cursor-pointer items-center gap-1.5 whitespace-nowrap text-ink" title={t('measure.chainTitle')}>
          <input type="checkbox" data-testid="dim-chain" checked={chain} onChange={() => set({ chain: !chain })} className="rounded border-line" />
          {t('measure.chain')}
        </label>
      </div>
    </div>
  );
}

/** What the area or volume tool takes in, and storeys to measure without clicking the model. */
function QuantityControls({ tool }: { tool: 'area' | 'volume' }) {
  const { state, dispatch, viewer } = useApp();
  const { t } = useTranslation();
  const scope = state.measureScope[tool];
  const storeys = [...state.model.storeys].sort((a, b) => storeyZ(b) - storeyZ(a));
  const hint = { draw: 'measure.scopeDrawHint', element: 'measure.scopeElementHint', storey: 'measure.scopeStoreyHint' } as const;
  return (
    <div className="space-y-2 text-[11px]">
      <Segmented
        label="Measurement scope"
        value={scope as MeasureScope['area']}
        onChange={(value) => dispatch({ type: 'setMeasureScope', scope: { [tool]: value } })}
        options={[
          { value: 'storey' as const, label: t('measure.scopeStorey') },
          { value: 'element' as const, label: t('measure.scopeElement') },
          ...(tool === 'area' ? [{ value: 'draw' as const, label: t('measure.scopeDraw') }] : []),
        ]}
      />
      <p className="text-muted">{t(hint[scope])}</p>
      {scope === 'storey' && storeys.length > 0 && viewer && (
        <select
          data-testid="takeoff-storey"
          aria-label={t('measure.chooseStorey')}
          value=""
          onChange={(e) => void runTakeoff(tool, { storey: storeys.find((s) => s.id === e.target.value)! }, state, dispatch, viewer)}
          className="h-7 w-full rounded-md border border-line bg-surface px-1.5 text-xs text-ink focus:border-accent focus:outline-none"
        >
          <option value="" disabled>
            {t('measure.chooseStorey')}
          </option>
          {storeys.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}
