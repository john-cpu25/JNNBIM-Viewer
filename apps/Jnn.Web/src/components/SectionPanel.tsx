import { ArrowLeftRight, ChevronDown, ChevronUp, Crosshair, Eye, EyeOff, X } from 'lucide-react';
import { useApp } from '../state/AppContext';
import { defaultPlane, SMALL_BOX_SIZES } from '../state/store';
import { boundsOf, isEmpty, pad } from '../domain/bounds';
import type { Bounds, SectionAxis, SectionSpec, Vec3 } from '../viewer/ViewerAdapter';
import { IconButton, Segmented } from './ui';
import { useEffect, useMemo, useState } from 'react';
import { storeyZ, type Storey } from '../domain/model';
import { boundsOfIds } from '../lib/commands';
import { rangeAround, storeyRange } from '../viewer/sectionMath';
import { RANGE_STEP, type HeightRange } from '../lib/viewRange';
import { MmInput } from './MmInput';
import { ABOVE, BELOW, BOTH, RangeInputs, sameRange } from './RangeInputs';
import { RangePair } from './RangePair';
import { useTranslation } from '../i18n';

const AXIS_INDEX = { x: 0, y: 1, z: 2 } as const;
const AXIS_COLORS: Record<'x' | 'y' | 'z', string> = {
  x: 'text-red-500 font-bold',
  y: 'text-emerald-500 font-bold',
  z: 'text-sky-500 font-bold',
};

export function SectionPanel({ compact = false }: { compact?: boolean }) {
  const { state, dispatch, viewer } = useApp();
  const { t } = useTranslation();
  const s = state.section!;
  const [collapsed, setCollapsed] = useState(false);

  // Fallback priority: viewer.getModelBounds() -> selection bounds -> storeys -> +/-25m
  const bounds = useMemo(() => {
    const vb = viewer?.getModelBounds?.(undefined, s.rotation);
    if (vb && vb.ok && !isEmpty(vb.value)) {
      return vb.value;
    }
    const b = boundsOf(state.selection.length ? state.selection.map((id) => state.byId.get(id)!).filter(Boolean) : state.model.elements);
    if (!isEmpty(b)) return b;
    if (state.model.storeys.length > 0) {
      const elevs = state.model.storeys.map(storeyZ);
      const minZ = Math.min(...elevs);
      const maxZ = Math.max(...elevs) + 4.0;
      return { min: [-25, -25, minZ] as Vec3, max: [25, 25, maxZ] as Vec3 };
    }
    return { min: [-25, -25, -1] as Vec3, max: [25, 25, 20] as Vec3 };
  }, [viewer, state.selection, state.byId, state.model, s.rotation]);

  const close = () => dispatch({ type: 'setSection', section: null });
  const toggleFrame = () => dispatch({ type: 'setSectionFrameVisible', visible: !state.sectionFrameVisible });

  return (
    <div
      data-testid="section-panel"
      className={`absolute left-2 z-20 w-[min(300px,calc(100%-16px))] ${
        compact ? 'top-[66px]' : 'top-2'
      } rounded-lg border border-line bg-surface/95 px-3 py-2 shadow-float backdrop-blur space-y-2.5`}
    >
      <div className="flex items-center justify-between">
        <div className="text-xs font-semibold">{s.kind === 'plane' ? t('section.planeTitle') : t('section.boxTitle')}</div>
        <div className="flex items-center gap-1">
          <IconButton
            icon={state.sectionFrameVisible ? Eye : EyeOff}
            label={state.sectionFrameVisible ? t('section.hideFrame') : t('section.showFrame')}
            active={state.sectionFrameVisible}
            size="sm"
            onClick={toggleFrame}
            data-testid="section-frame-toggle"
          />
          <IconButton
            icon={collapsed ? ChevronDown : ChevronUp}
            label={collapsed ? t('section.expandPanel') : t('section.collapsePanel')}
            size="sm"
            aria-expanded={!collapsed}
            onClick={() => setCollapsed(!collapsed)}
            data-testid="section-panel-collapse"
          />
          <IconButton icon={X} label={t('section.close')} size="sm" onClick={close} />
        </div>
      </div>

      {collapsed ? null : s.kind === 'plane' ? (
        <PlaneControls spec={s} bounds={bounds} />
      ) : (
        <BoxControls spec={s} bounds={bounds} />
      )}
    </div>
  );
}

function BoxControls({ spec, bounds }: { spec: Extract<SectionSpec, { kind: 'box' }>; bounds: Bounds }) {
  const { state, dispatch, viewer } = useApp();
  const { t } = useTranslation();
  const [localMin, setLocalMin] = useState<Vec3>(spec.min);
  const [localMax, setLocalMax] = useState<Vec3>(spec.max);
  const [textMin, setTextMin] = useState<[string, string, string]>([
    spec.min[0].toFixed(2),
    spec.min[1].toFixed(2),
    spec.min[2].toFixed(2),
  ]);
  const [textMax, setTextMax] = useState<[string, string, string]>([
    spec.max[0].toFixed(2),
    spec.max[1].toFixed(2),
    spec.max[2].toFixed(2),
  ]);
  const [inputErrors, setInputErrors] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setLocalMin(spec.min);
    setLocalMax(spec.max);
    setTextMin([spec.min[0].toFixed(2), spec.min[1].toFixed(2), spec.min[2].toFixed(2)]);
    setTextMax([spec.max[0].toFixed(2), spec.max[1].toFixed(2), spec.max[2].toFixed(2)]);
  }, [spec.min, spec.max]);

  useEffect(() => {
    if (!viewer) return;
    return viewer.on('sectionEdit', (ev) => {
      if (ev.spec.kind === 'box') {
        setLocalMin(ev.spec.min);
        setLocalMax(ev.spec.max);
        setTextMin([ev.spec.min[0].toFixed(2), ev.spec.min[1].toFixed(2), ev.spec.min[2].toFixed(2)]);
        setTextMax([ev.spec.max[0].toFixed(2), ev.spec.max[1].toFixed(2), ev.spec.max[2].toFixed(2)]);
      }
    });
  }, [viewer]);

  const commitBox = (newMin: Vec3, newMax: Vec3) => {
    for (let i = 0; i < 3; i++) {
      if (newMin[i]! >= newMax[i]!) return;
    }
    dispatch({
      type: 'setSection',
      section: { ...spec, min: newMin, max: newMax },
    });
  };

  const handleInputChange = (axis: 0 | 1 | 2, side: 'min' | 'max', rawValue: string) => {
    if (side === 'min') {
      setTextMin((prev) => {
        const copy: [string, string, string] = [...prev];
        copy[axis] = rawValue;
        return copy;
      });
    } else {
      setTextMax((prev) => {
        const copy: [string, string, string] = [...prev];
        copy[axis] = rawValue;
        return copy;
      });
    }
  };

  const commitInput = (axis: 0 | 1 | 2, side: 'min' | 'max') => {
    const rawValue = side === 'min' ? textMin[axis] : textMax[axis];
    const val = parseFloat(rawValue);
    const key = `${axis}-${side}`;
    if (isNaN(val)) {
      setInputErrors((prev) => ({ ...prev, [key]: true }));
      if (side === 'min') {
        setTextMin((prev) => {
          const copy: [string, string, string] = [...prev];
          copy[axis] = localMin[axis].toFixed(2);
          return copy;
        });
      } else {
        setTextMax((prev) => {
          const copy: [string, string, string] = [...prev];
          copy[axis] = localMax[axis].toFixed(2);
          return copy;
        });
      }
      return;
    }
    const currentMin = [...localMin] as Vec3;
    const currentMax = [...localMax] as Vec3;
    const rounded = Math.round(val * 100) / 100;
    if (side === 'min') {
      if (rounded >= currentMax[axis]) {
        setInputErrors((prev) => ({ ...prev, [key]: true }));
        setTextMin((prev) => {
          const copy: [string, string, string] = [...prev];
          copy[axis] = localMin[axis].toFixed(2);
          return copy;
        });
        return;
      }
      setInputErrors((prev) => ({ ...prev, [key]: false }));
      currentMin[axis] = rounded;
      setLocalMin(currentMin);
      setTextMin((prev) => {
        const copy: [string, string, string] = [...prev];
        copy[axis] = rounded.toFixed(2);
        return copy;
      });
      commitBox(currentMin, currentMax);
    } else {
      if (rounded <= currentMin[axis]) {
        setInputErrors((prev) => ({ ...prev, [key]: true }));
        setTextMax((prev) => {
          const copy: [string, string, string] = [...prev];
          copy[axis] = localMax[axis].toFixed(2);
          return copy;
        });
        return;
      }
      setInputErrors((prev) => ({ ...prev, [key]: false }));
      currentMax[axis] = rounded;
      setLocalMax(currentMax);
      setTextMax((prev) => {
        const copy: [string, string, string] = [...prev];
        copy[axis] = rounded.toFixed(2);
        return copy;
      });
      commitBox(currentMin, currentMax);
    }
  };

  const handleSliderChange = (axis: 0 | 1 | 2, range: [number, number]) => {
    const [minVal, maxVal] = range;
    const nextMin = [...localMin] as Vec3;
    const nextMax = [...localMax] as Vec3;
    const roundedMin = Math.round(minVal * 100) / 100;
    const roundedMax = Math.round(maxVal * 100) / 100;
    nextMin[axis] = roundedMin;
    nextMax[axis] = roundedMax;
    setLocalMin(nextMin);
    setLocalMax(nextMax);
    setTextMin((prev) => {
      const copy: [string, string, string] = [...prev];
      copy[axis] = roundedMin.toFixed(2);
      return copy;
    });
    setTextMax((prev) => {
      const copy: [string, string, string] = [...prev];
      copy[axis] = roundedMax.toFixed(2);
      return copy;
    });
    commitBox(nextMin, nextMax);
  };

  const fitSelection = async () => {
    const b = await boundsOfIds(state.selection, state, viewer, spec.rotation);
    if (b) {
      const pb = pad(b, 0.6);
      dispatch({ type: 'setSection', section: { ...spec, ...pb } });
    }
  };

  const fitModel = () => {
    const pb = pad(bounds, 0.01);
    dispatch({ type: 'setSection', section: { ...spec, ...pb } });
  };

  const resetBox = () => {
    if (state.initialSectionBox) {
      dispatch({
        type: 'setSection',
        section: { kind: 'box', ...state.initialSectionBox },
      });
    }
  };

  const axes: Array<'x' | 'y' | 'z'> = ['x', 'y', 'z'];
  const isCube = (size: number) => axes.every((a) => Math.abs(spec.max[AXIS_INDEX[a]] - spec.min[AXIS_INDEX[a]] - size) < 0.01);

  return (
    <div className="space-y-3">
      {axes.map((axis) => {
        const idx = AXIS_INDEX[axis];
        const axisMinBound = Math.min(bounds.min[idx], localMin[idx] - 1);
        const axisMaxBound = Math.max(bounds.max[idx], localMax[idx] + 1);

        return (
          <div key={axis} className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className={AXIS_COLORS[axis]}>{axis.toUpperCase()}</span>
              <div className="flex items-center gap-1 font-mono text-[11px]">
                <input
                  type="number"
                  step="0.1"
                  aria-label={`${axis.toUpperCase()} Min`}
                  data-testid={`section-box-min-${axis}`}
                  value={textMin[idx]}
                  onChange={(e) => handleInputChange(idx, 'min', e.target.value)}
                  onBlur={() => commitInput(idx, 'min')}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      commitInput(idx, 'min');
                      (e.target as HTMLInputElement).blur();
                    }
                  }}
                  className={`w-16 rounded border px-1.5 py-0.5 text-right bg-surface ${
                    inputErrors[`${idx}-min`] ? 'border-red-500 text-red-500' : 'border-line text-ink'
                  }`}
                />
                <span className="text-muted">→</span>
                <input
                  type="number"
                  step="0.1"
                  aria-label={`${axis.toUpperCase()} Max`}
                  data-testid={`section-box-max-${axis}`}
                  value={textMax[idx]}
                  onChange={(e) => handleInputChange(idx, 'max', e.target.value)}
                  onBlur={() => commitInput(idx, 'max')}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      commitInput(idx, 'max');
                      (e.target as HTMLInputElement).blur();
                    }
                  }}
                  className={`w-16 rounded border px-1.5 py-0.5 text-right bg-surface ${
                    inputErrors[`${idx}-max`] ? 'border-red-500 text-red-500' : 'border-line text-ink'
                  }`}
                />
                <span className="text-muted text-[10px]">m</span>
              </div>
            </div>
            <RangePair
              min={Math.floor(axisMinBound * 10) / 10}
              max={Math.ceil(axisMaxBound * 10) / 10}
              step={0.1}
              value={[localMin[idx], localMax[idx]]}
              onChange={(range) => handleSliderChange(idx, range)}
            />
          </div>
        );
      })}

      <div className="flex items-center gap-1 text-[11px]">
        <span className="shrink-0 pr-1 text-muted">{t('section.smallBox')}</span>
        {SMALL_BOX_SIZES.map((size) => (
          <button
            key={size}
            type="button"
            data-testid={`small-box-${size}`}
            title={t('section.smallSize', { size })}
            onClick={() => dispatch({ type: 'setSmallBoxSize', size })}
            className={`rounded border px-1.5 py-0.5 ${
              isCube(size) ? 'border-accent bg-accent-soft font-semibold text-accent' : 'border-line text-ink hover:border-line-strong'
            }`}
          >
            {size}
          </button>
        ))}
        <button
          type="button"
          data-testid="small-box-pick"
          aria-pressed={state.sectionPickMode}
          onClick={() => dispatch({ type: 'setSectionPickMode', on: !state.sectionPickMode, kind: 'box' })}
          className={`ml-auto flex items-center gap-1 whitespace-nowrap rounded border px-1.5 py-0.5 ${
            state.sectionPickMode ? 'border-accent bg-accent-soft text-accent' : 'border-line text-ink hover:border-line-strong'
          }`}
        >
          <Crosshair size={12} />
          {t('section.smallPick')}
        </button>
      </div>

      <div className="flex flex-wrap gap-1.5 pt-1 text-xs">
        <button
          type="button"
          data-testid="section-fit-selection"
          disabled={!state.selection.length}
          onClick={fitSelection}
          className="flex-1 rounded border border-line bg-surface px-2 py-1 text-xs font-medium text-ink hover:border-line-strong hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {t('section.fitSelection')}
        </button>
        <button
          type="button"
          data-testid="section-fit-model"
          onClick={fitModel}
          className="flex-1 rounded border border-line bg-surface px-2 py-1 text-xs font-medium text-ink hover:border-line-strong hover:bg-surface-2"
        >
          {t('section.fitModel')}
        </button>
        <button
          type="button"
          data-testid="section-reset"
          disabled={!state.initialSectionBox}
          onClick={resetBox}
          className="rounded border border-line bg-surface px-2 py-1 text-xs font-medium text-ink hover:border-line-strong hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {t('section.reset')}
        </button>
      </div>

      <ViewBox spec={spec} bounds={bounds} />
    </div>
  );
}

function PlaneControls({
  spec,
  bounds: b,
}: {
  spec: Extract<SectionSpec, { kind: 'plane' }>;
  bounds: Bounds;
}) {
  const { state, dispatch } = useApp();
  const { t } = useTranslation();
  const { axis, offset, flipped } = spec;
  const i = AXIS_INDEX[axis];
  const min = Math.floor(Math.min(b.min[i], offset - 1) * 10) / 10;
  const max = Math.ceil(Math.max(b.max[i], offset + 1) * 10) / 10;
  const [textOffset, setTextOffset] = useState<string>(offset.toFixed(2));

  useEffect(() => {
    setTextOffset(offset.toFixed(2));
  }, [offset]);

  const commitOffset = () => {
    const val = parseFloat(textOffset);
    if (!isNaN(val)) {
      const rounded = Math.round(val * 100) / 100;
      set({ offset: rounded });
      setTextOffset(rounded.toFixed(2));
    } else {
      setTextOffset(offset.toFixed(2));
    }
  };

  const set = (patch: Partial<{ axis: SectionAxis; offset: number; flipped: boolean }>) =>
    dispatch({ type: 'setSection', section: { ...spec, ...patch } });

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <Segmented
          label="Section axis"
          value={axis}
          onChange={(a) => dispatch({ type: 'setSection', section: { ...spec, ...defaultPlane(a, b, state.model?.storeys), flipped } })}
          options={[
            { value: 'x', label: 'X', title: t('section.cutAlongX') },
            { value: 'y', label: 'Y', title: t('section.cutAlongY') },
            { value: 'z', label: t('section.planCutZ'), title: t('section.planCutZ') },
          ]}
        />
        <IconButton icon={ArrowLeftRight} label={t('section.flipDirection')} active={flipped} onClick={() => set({ flipped: !flipped })} />
      </div>

      <div className="space-y-1">
        <div className="flex items-center justify-between text-xs text-muted">
          <span>{t('section.offset')}</span>
          <div className="flex items-center gap-1 font-mono text-[11px]">
            <input
              type="number"
              step="0.1"
              value={textOffset}
              onChange={(e) => setTextOffset(e.target.value)}
              onBlur={commitOffset}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  commitOffset();
                  (e.target as HTMLInputElement).blur();
                }
              }}
              className="w-16 rounded border border-line bg-surface px-1.5 py-0.5 text-right text-ink"
            />
            <span className="text-muted text-[10px]">m</span>
          </div>
        </div>
        <input
          type="range"
          className="jnn-range w-full"
          aria-label="Section offset"
          min={min}
          max={max}
          step={0.05}
          value={offset}
          onChange={(e) => {
            const v = Number(e.target.value);
            set({ offset: v });
            setTextOffset(v.toFixed(2));
          }}
        />
        <div className="hidden" data-testid="section-offset">
          {offset.toFixed(2)} m
        </div>
      </div>

      <div className="flex items-center gap-2 pt-1">
        <button
          type="button"
          onClick={() => dispatch({ type: 'setSectionPickMode', on: !state.sectionPickMode })}
          className={`flex-1 flex items-center justify-center gap-1.5 rounded border px-2 py-1 text-xs font-medium transition ${
            state.sectionPickMode
              ? 'border-accent bg-accent-soft text-accent'
              : 'border-line bg-surface text-ink hover:border-line-strong hover:bg-surface-2'
          }`}
          title={t('section.pickFaceTooltip')}
        >
          <Crosshair className="h-3.5 w-3.5" />
          <span>{t('section.pickFace')}</span>
        </button>
      </div>

      <PlaneDepth spec={spec} />

      {axis === 'z' && (
        <StoreySelect
          value={state.model.storeys.find((st) => Math.abs(storeyZ(st) + 1.2 - offset) < 0.01)?.id}
          onSelect={(st) => set({ offset: Math.round((storeyZ(st) + 1.2) * 100) / 100, flipped: false })}
        />
      )}
    </div>
  );
}

const chip = (on: boolean) =>
  `rounded border px-1.5 py-0.5 whitespace-nowrap ${
    on ? 'border-accent bg-accent-soft font-semibold text-accent' : 'border-line text-ink hover:border-line-strong'
  }`;

/** Heights of the box around a storey: the whole storey, or so much above and below its floor. */
function ViewBox({ spec, bounds }: { spec: Extract<SectionSpec, { kind: 'box' }>; bounds: Bounds }) {
  const { state, dispatch } = useApp();
  const { t } = useTranslation();
  const storeys = [...state.model.storeys].sort((a, b) => storeyZ(a) - storeyZ(b));
  const range = state.viewRanges.box;
  const [chosen, setChosen] = useState<string | null>(null);
  if (storeys.length === 0) return null;

  const spans = ([low, high]: [number, number]) => Math.abs(spec.min[2] - low) < 0.02 && Math.abs(spec.max[2] - high) < 0.02;
  const byRange = storeys.filter((st) => spans(rangeAround(storeyZ(st), range)));
  const whole = byRange.length > 0 ? [] : storeys.filter((st) => spans(storeyRange(storeys, st, bounds.max[2])));
  const fits = [...byRange, ...whole];
  const storey = fits.find((st) => st.id === chosen) ?? fits[0];
  // Dragged by hand it belongs to no storey: the heights then go to the one last chosen, or the lowest inside.
  const target = storey ?? storeys.find((st) => st.id === chosen) ?? storeys.find((st) => storeyZ(st) >= spec.min[2] - 0.02) ?? storeys[0]!;

  const cut = (st: Storey, to: HeightRange | null) => {
    setChosen(st.id);
    const [low, high] = to ? rangeAround(storeyZ(st), to) : storeyRange(storeys, st, bounds.max[2]);
    dispatch({ type: 'setSection', section: { ...spec, min: [spec.min[0], spec.min[1], low], max: [spec.max[0], spec.max[1], high] } });
  };
  const setRange = (to: HeightRange) => {
    dispatch({ type: 'setBoxRange', range: to });
    cut(target, to);
  };
  const on = (to: HeightRange) => byRange.length > 0 && sameRange(range, to);

  return (
    <div className="space-y-2 border-t border-line/60 pt-2 text-[11px]" data-testid="view-box">
      <StoreySelect value={storey?.id} onSelect={(st) => cut(st, byRange.length > 0 ? range : null)} />
      <div className="flex flex-wrap gap-1">
        <button type="button" data-testid="view-box-storey" className={chip(whole.length > 0)} onClick={() => cut(target, null)}>
          {t('range.wholeStorey')}
        </button>
        <button type="button" data-testid="view-box-above" className={chip(on(ABOVE))} onClick={() => setRange(ABOVE)}>
          {t('range.onlyAbove')}
        </button>
        <button type="button" data-testid="view-box-below" className={chip(on(BELOW))} onClick={() => setRange(BELOW)}>
          {t('range.onlyBelow')}
        </button>
        <button type="button" data-testid="view-box-both" className={chip(on(BOTH))} onClick={() => setRange(BOTH)}>
          ± {RANGE_STEP * 1000}
        </button>
      </div>
      <div className="flex items-center gap-2">
        <RangeInputs value={range} onChange={setRange} testId="view-box" />
      </div>
    </div>
  );
}

const DEPTHS = [1, 2, 5] as const;

/** How far past the plane is shown. Heights are said as above and below, as with a storey. */
function PlaneDepth({ spec }: { spec: Extract<SectionSpec, { kind: 'plane' }> }) {
  const { dispatch } = useApp();
  const { t } = useTranslation();
  const set = (depth: number | null, flipped = spec.flipped) => {
    const { depth: _, ...rest } = spec;
    dispatch({ type: 'setSection', section: { ...rest, flipped, ...(depth ? { depth } : {}) } });
  };
  const level = spec.axis === 'z';
  return (
    <div className="space-y-1.5 border-t border-line/60 pt-2 text-[11px]" data-testid="plane-depth">
      <div className="flex items-center gap-2 text-muted">
        <span className="shrink-0">{t('range.depth')}</span>
        <MmInput
          testId="plane-depth-input"
          className="ml-auto w-20"
          label={t('range.depthTitle')}
          placeholder={t('sectionView.depthAll')}
          value={spec.depth ?? null}
          onCommit={(v) => {
            if (v !== null && v < 0.05) return false;
            set(v);
          }}
        />
        mm
      </div>
      <div className="flex flex-wrap gap-1">
        <button type="button" data-testid="plane-depth-all" className={chip(!spec.depth)} onClick={() => set(null)}>
          {t('range.depthAll')}
        </button>
        {level ? (
          <>
            <button type="button" data-testid="plane-above" className={chip(spec.flipped && spec.depth === RANGE_STEP)} onClick={() => set(RANGE_STEP, true)}>
              {t('range.onlyAbove')}
            </button>
            <button type="button" data-testid="plane-below" className={chip(!spec.flipped && spec.depth === RANGE_STEP)} onClick={() => set(RANGE_STEP, false)}>
              {t('range.onlyBelow')}
            </button>
          </>
        ) : (
          DEPTHS.map((d) => (
            <button key={d} type="button" data-testid={`plane-depth-${d}`} className={chip(spec.depth === d)} onClick={() => set(d)}>
              {d * 1000}
            </button>
          ))
        )}
      </div>
    </div>
  );
}

/** One line whatever the number of storeys. */
function StoreySelect({ value, onSelect }: { value: string | undefined; onSelect: (storey: Storey) => void }) {
  const { state } = useApp();
  const { t } = useTranslation();
  const { storeys } = state.model;
  if (storeys.length === 0) return null;
  return (
    <label className="flex items-center gap-2 text-[11px] text-muted">
      <span className="shrink-0">{t('section.byStorey')}</span>
      <select
        data-testid="section-storey"
        value={value ?? ''}
        onChange={(e) => onSelect(storeys.find((s) => s.id === e.target.value)!)}
        className="min-w-0 flex-1 rounded border border-line bg-surface px-1.5 py-1 text-xs text-ink focus:border-accent focus:outline-none"
      >
        <option value="" disabled>
          —
        </option>
        {storeys.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
    </label>
  );
}
