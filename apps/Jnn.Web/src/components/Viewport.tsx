import { memo, useEffect, useRef, useState } from 'react';
import { FolderOpen, Footprints, HelpCircle, Loader2, Pause, RotateCw } from 'lucide-react';
import type { JnnModel } from '../domain/model';
import { ThreeViewerAdapter } from '../viewer/ThreeViewerAdapter';
import { ThatOpenViewerAdapter } from '../viewer/ThatOpenViewerAdapter';
import type { AdapterResult, Vec3, ViewerAdapter } from '../viewer/ViewerAdapter';
import { cubeAround, lineSectionDirection, planeFromHit } from '../viewer/sectionMath';
import { toTurned, turnedBy } from '../viewer/turnedBounds';
import { useApp } from '../state/AppContext';
import { openedSection, type AppState } from '../state/store';
import { Toolbar } from './Toolbar';
import { ViewCube } from './ViewCube';
import { SectionPanel } from './SectionPanel';
import { MeasurePanel } from './MeasurePanel';
import { DimensionLayer } from './DimensionLayer';
import { runTakeoff } from '../lib/takeoff';
import { FpsOverlay } from './FpsOverlay';
import { loadIfcFile } from '../lib/ifcLoaderHelper';
import { ViewerContextMenu } from './ViewerContextMenu';
import { ColorFilterPanel } from './ColorFilterPanel';
import { elementColors } from '../lib/categoryColors';
import { PlanBar } from './PlanBar';
import { SectionBar } from './SectionBar';
import { SectionLineOverlay } from './SectionLineOverlay';
import { PlanCrop, SectionCrop } from './CropFrame';
import { SectionMarks } from './SectionMarks';
import { cn } from '../lib/cn';
import { useTranslation } from '../i18n';

export const debugEnabled = () => import.meta.env.DEV || new URLSearchParams(location.search).has('debug');

const isFpsDebugEnabled = () => {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('debug') === '1';
};

export const isSampleMode = () => {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('sample') === '1' || import.meta.env.MODE === 'test';
};

const lookAtSection = (viewer: ViewerAdapter | null, state: AppState, animate = true) => {
  const section = openedSection(state);
  return section
    ? viewer?.lookFrom?.(lineSectionDirection(section.rotation, section.flipped), animate)
    : undefined;
};

/** Remembered: what happens in one view does not draw the other one again. */
export const Viewport = memo(function Viewport({
  model,
  onViewer,
  compact,
  source = null,
}: {
  model: JnnModel;
  onViewer: (v: ViewerAdapter | null) => void;
  compact: boolean;
  /** Viewer to take the models from: this is the second view of the same ones. */
  source?: ViewerAdapter | null;
}) {
  const { state, dispatch, viewer, primaryViewer, active, selectedElsewhere, tabs } = useApp();
  const { t } = useTranslation();
  const hostRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const sourceRef = useRef(source);
  /** The viewer reports a click a moment after it: by then the drawing may be over. */
  const lineDrawnAt = useRef(-Infinity);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isConverting, setIsConverting] = useState(false);
  const [copying, setCopying] = useState(false);
  const [convertStatus, setConvertStatus] = useState<string>('');
  const [showNavHelp, setShowNavHelp] = useState(false);
  const [dragValueLabel, setDragValueLabel] = useState<string | null>(null);
  const [isNarrow, setIsNarrow] = useState(false);
  const [boxOverlay, setBoxOverlay] = useState<{
    start: { x: number; y: number };
    current: { x: number; y: number };
    mode: 'window' | 'crossing';
  } | null>(null);

  const sample = isSampleMode();

  useEffect(() => {
    const host = hostRef.current;
    if (!host || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setIsNarrow(entry.contentRect.width < 400);
      }
    });
    observer.observe(host);
    return () => observer.disconnect();
  }, []);

  // Create / dispose the adapter with the component.
  useEffect(() => {
    const host = hostRef.current!;
    let adapter: ViewerAdapter;
    let cancelled = false;

    try {
      if (sample) {
        adapter = new ThreeViewerAdapter();
      } else {
        adapter = new ThatOpenViewerAdapter();
      }
      adapter.mount(host);
    } catch (e) {
      setStatus('error');
      setError(e instanceof Error ? e.message : String(e));
      return;
    }

    const offPick = adapter.on('pick', ({ result, additive }) => {
      // The click placed an end of a section line.
      if (stateRef.current.plan?.drawing || performance.now() - lineDrawnAt.current < 1000) return;
      if (stateRef.current.sectionPickMode) {
        const rotation = stateRef.current.model.projectRotation ?? 0;
        if (result && stateRef.current.sectionPickKind === 'box') {
          const at = toTurned(result.point, rotation);
          const section = { kind: 'box' as const, ...cubeAround(at, stateRef.current.smallBoxSize), ...turnedBy(rotation) };
          dispatch({ type: 'setSection', section });
          // Go to the box: in a large building it would be a speck otherwise.
          adapter.setSection(section);
          adapter.fitToView();
        } else if (result) {
          const camRes = adapter.getCamera();
          const cam = camRes.ok ? camRes.value : null;
          const viewDir: Vec3 = cam
            ? [cam.target[0] - cam.position[0], cam.target[1] - cam.position[1], cam.target[2] - cam.position[2]]
            : [0, 0, -1];
          const planeSpec = planeFromHit(
            toTurned(result.point, rotation),
            result.normal ? toTurned(result.normal, rotation) : null,
            toTurned(viewDir, rotation),
          );
          dispatch({
            type: 'setSection',
            section: { kind: 'plane', ...planeSpec, ...turnedBy(rotation) },
          });
        }
        dispatch({ type: 'setSectionPickMode', on: false });
        return;
      }
      if (!result) {
        if (!additive) dispatch({ type: 'clearSelection' });
        return;
      }
      const { measureTool, byId } = stateRef.current;
      const element = byId.get(result.elementId);
      // Drawn areas are the viewer's; it reports no clicks for those.
      if ((measureTool === 'area' || measureTool === 'volume') && element) {
        void runTakeoff(measureTool, { element }, stateRef.current, dispatch, adapter);
        return;
      }
      dispatch({ type: 'select', ids: [result.elementId], mode: additive ? 'toggle' : 'replace', reveal: true });
    });
    const offHover = adapter.on('hover', ({ elementId }) => dispatch({ type: 'hover', id: elementId }));
    const offBoxSelect = adapter.on('boxSelect', (ev) => {
      if (ev.phase === 'drag') {
        setBoxOverlay(ev);
      } else {
        setBoxOverlay(null);
        if (ev.ids.length > 0) {
          dispatch({ type: 'select', ids: ev.ids, mode: ev.additive ? 'add' : 'replace' });
        } else if (!ev.additive) {
          dispatch({ type: 'clearSelection' });
        }
      }
    });
    const offProjection = adapter.on('projectionChange', ({ projection }) => dispatch({ type: 'setProjection', projection }));
    const offMeasure = adapter.on('measureChange', ({ items }) => {
      dispatch({ type: 'setMeasurements', items });
    });

    if (sample) {
      adapter.loadModel(model).then((r) => {
        if (cancelled) return;
        if (r.ok) {
          setStatus('ready');
          onViewer(adapter);
        } else {
          setStatus('error');
          setError(r.message);
        }
      });
    } else if (sourceRef.current?.copyModelsFrom && adapter.copyModelsFrom) {
      const from = sourceRef.current;
      void adapter.copyModelsFrom(from).then((r) => {
        if (cancelled) return;
        if (!r.ok) {
          setStatus('error');
          setError(r.message);
          return;
        }
        // Starts from where the other view looks, unless that is a drawing.
        const camera = from.getCamera();
        if (camera.ok && camera.value.projection === 'perspective') adapter.setCamera(camera.value);
        setStatus('ready');
        onViewer(adapter);
      });
    } else {
      setStatus('ready');
      onViewer(adapter);
    }

    return () => {
      cancelled = true;
      offPick();
      offHover();
      offBoxSelect();
      offMeasure();
      offProjection();
      onViewer(null);
      adapter.dispose();
    };
  }, [sample, dispatch, onViewer]);

  // In sample mode, reload if model changes without remounting the adapter
  useEffect(() => {
    if (sample && viewer && model.modelId !== 'empty') {
      viewer.loadModel(model);
    }
  }, [sample, viewer, model]);

  // The second view follows the files that are opened and closed.
  useEffect(() => {
    if (!viewer?.copyModelsFrom || !primaryViewer || viewer === primaryViewer) return;
    // Mostly there is nothing to copy.
    const timer = setTimeout(() => setCopying(true), 250);
    void viewer.copyModelsFrom(primaryViewer).then((r) => {
      clearTimeout(timer);
      setCopying(false);
      if (!r.ok) dispatch({ type: 'notify', tone: 'warning', text: r.message });
    });
  }, [viewer, primaryViewer, state.models, dispatch]);

  // State → viewer synchronisation. Each effect reports adapter failures.
  const report = (r: AdapterResult | undefined) => {
    if (r && !r.ok && r.code !== 'unsupported') {
      dispatch({ type: 'notify', tone: 'warning', text: r.message ?? 'Viewer operation failed.' });
    }
  };
  useEffect(() => report(viewer?.select(state.selection)), [viewer, state.selection]);
  useEffect(() => {
    if (selectedElsewhere && state.followSelection && state.selection.length > 0) viewer?.fitToView(state.selection);
  }, [viewer, selectedElsewhere, state.followSelection, state.selection]);
  useEffect(() => viewer?.setActive?.(active), [viewer, active]);
  useEffect(() => {
    if (!viewer) return;
    report(viewer.setHidden([...state.visibility.hidden]));
    report(viewer.isolate([...state.visibility.isolated]));
  }, [viewer, state.visibility]);
  useEffect(() => report(viewer?.setSection(state.section)), [viewer, state.section]);
  const inPlan = state.plan !== null;
  const flatSection = state.sectionView !== null;
  /** Flat, and nothing turns it. */
  const onDrawing = inPlan || flatSection;
  useEffect(
    () => report(viewer?.setSectionFrameVisible?.(state.sectionFrameVisible && !inPlan && !flatSection)),
    [viewer, state.sectionFrameVisible, inPlan, flatSection],
  );
  useEffect(() => {
    if (!viewer) return;
    return viewer.on('sectionEdit', (ev) => {
      if (ev.phase === 'drag') {
        if (ev.spec.kind === 'box' && ev.handle && ev.handle.includes('-')) {
          const [axis, side] = ev.handle.split('-') as ['x' | 'y' | 'z', 'min' | 'max'];
          const idx = axis === 'x' ? 0 : axis === 'y' ? 1 : 2;
          const val = ev.spec[side][idx];
          setDragValueLabel(`${axis.toUpperCase()} ${side}: ${val.toFixed(2)} m`);
        } else if (ev.spec.kind === 'plane') {
          setDragValueLabel(`${ev.spec.axis.toUpperCase()}: ${ev.spec.offset.toFixed(2)} m`);
        }
      } else if (ev.phase === 'end') {
        setDragValueLabel(null);
        dispatch({ type: 'setSection', section: ev.spec });
      }
    });
  }, [viewer, dispatch]);
  useEffect(() => report(viewer?.setXray(state.xray)), [viewer, state.xray]);
  useEffect(() => {
    if (!viewer?.setElementColors) return;
    if (!state.colorFilter) {
      report(viewer.setElementColors(null));
      return;
    }
    // The colour picker reports every shade it is dragged over.
    const timer = setTimeout(() => report(viewer.setElementColors?.(elementColors(state.model.elements, state.categoryColors))), 60);
    return () => clearTimeout(timer);
  }, [viewer, state.colorFilter, state.categoryColors, state.model]);
  useEffect(() => report(viewer?.setSelectionColor?.(state.selectionColor)), [viewer, state.selectionColor]);
  useEffect(() => report(viewer?.setGridVisible?.(state.gridVisible)), [viewer, state.gridVisible]);
  useEffect(() => report(viewer?.setProjection(state.projection)), [viewer, state.projection]);
  // After the section effect: the plan is framed to what the section leaves visible.
  const planRotation = state.plan?.north === 'project' ? (state.model.projectRotation ?? 0) : 0;
  const look = tabs?.look;
  useEffect(() => report(viewer?.setPlanMode?.(inPlan, planRotation, look?.camera)), [viewer, inPlan, planRotation]);
  useEffect(() => report(viewer?.setFlatSection?.(flatSection)), [viewer, flatSection]);
  // Also after the section effect, for the same reason. Cropping leaves the view where it is.
  const sectionId = state.sectionView?.id;
  const sectionFlipped = openedSection(state)?.flipped;
  const before = useRef({ look, inPlan });
  useEffect(() => {
    const last = before.current;
    before.current = { look, inPlan };
    if (look === last.look) {
      if (sectionId) report(lookAtSection(viewer, stateRef.current));
      return;
    }
    // Another tab: back to where it was looked at, or all of what it shows.
    if (look?.camera) report(viewer?.setCamera(look.camera, look.animate));
    else if (sectionId) report(lookAtSection(viewer, stateRef.current, false));
    else if (!inPlan) report(viewer?.setViewPreset('iso'));
    // A plan opened from elsewhere frames itself.
    else if (last.inPlan) report(viewer?.fitToView());
  }, [viewer, sectionId, sectionFlipped, look]);
  useEffect(() => {
    viewer?.setNavigationSettings?.(state.navigation);
  }, [viewer, state.navigation]);
  useEffect(() => {
    // A model that turns away is hard to click on.
    viewer?.setAutoRotate?.(state.autoRotate && !state.measurePanelOpen);
  }, [viewer, state.autoRotate, state.measurePanelOpen]);
  // Quantities of whole elements are ordinary clicks for the viewer.
  const viewerTool =
    state.measureTool === 'volume' || (state.measureTool === 'area' && state.measureScope.area !== 'draw') ? null : state.measureTool;
  useEffect(() => {
    if (!viewer) return;
    report(viewer.setMeasureTool?.(viewerTool));
  }, [viewer, viewerTool]);
  useEffect(() => {
    if (!viewer) return;
    report(viewer.setMeasureSettings?.(state.measureSettings));
  }, [viewer, state.measureSettings]);
  useEffect(() => {
    if (!viewer) return;
    report(viewer.setMeasurementsVisible?.(state.measurementsVisible));
  }, [viewer, state.measurementsVisible]);
  useEffect(() => {
    if (!viewer) return;
    return viewer.on('navHint', (hint) => {
      if (hint.kind === 'holdShiftToOrbit') {
        dispatch({
          type: 'notify',
          tone: 'info',
          text: t('viewport.navHint'),
        });
      }
    });
  }, [viewer, dispatch, t]);
  useEffect(() => viewer?.setTheme(state.theme), [viewer, state.theme]);
  useEffect(() => {
    if (state.sectionPickMode) {
      dispatch({
        type: 'notify',
        tone: 'info',
        text: t(state.sectionPickKind === 'box' ? 'section.smallHint' : 'viewport.pickFaceHint'),
      });
      if (hostRef.current) {
        hostRef.current.style.cursor = 'crosshair';
      }
    } else if (hostRef.current) {
      hostRef.current.style.cursor = '';
    }
  }, [state.sectionPickMode, state.sectionPickKind, dispatch, t]);

  // Drag and drop handler
  const handleDragOver = (e: React.DragEvent) => {
    // A saved view on its way to a folder is no file.
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    setIsDragging(true);
  };
  const handleDragLeave = () => setIsDragging(false);
  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      setIsConverting(true);
      setConvertStatus(t('viewport.loadingDropFile'));
      await loadIfcFile(file, primaryViewer, dispatch, {
        onProgress: (pct, msg) => setConvertStatus(`${msg || t('viewport.processing')} (${pct.toFixed(0)}%)`),
      });
      setIsConverting(false);
    }
  };

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setIsConverting(true);
      setConvertStatus(t('viewport.readingIfc'));
      await loadIfcFile(file, primaryViewer, dispatch, {
        onProgress: (pct, msg) => setConvertStatus(`${msg || t('viewport.processing')} (${pct.toFixed(0)}%)`),
      });
      setIsConverting(false);
      e.target.value = '';
    }
  };

  const handleLoadSample = async (samplePath: string) => {
    setIsConverting(true);
    setConvertStatus(t('viewport.converting'));
    const url = new URL(samplePath, window.location.href).href;
    await loadIfcFile(url, primaryViewer, dispatch, {
      onProgress: (pct, msg) => setConvertStatus(`${msg || t('viewport.converting')} (${pct.toFixed(0)}%)`),
    });
    setIsConverting(false);
  };

  const hovered = state.hovered ? state.byId.get(state.hovered) : null;
  const showEmptyState = !sample && state.model.modelId === 'empty' && !isConverting;

  return (
    <div
      className={cn('absolute inset-0 overflow-hidden', isDragging && 'ring-2 ring-inset ring-accent')}
      onDragOver={handleDragOver}
      onDragEnter={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".ifc"
        className="hidden"
        onChange={handleFileInputChange}
      />

      <div ref={hostRef} className="absolute inset-0" data-testid="viewer-host" data-status={status} />

      {status === 'loading' && (
        <div className="absolute inset-0 grid place-items-center text-muted">
          <div className="flex items-center gap-2 text-sm">
            <Loader2 className="animate-spin" size={16} /> {t(source ? 'split.copying' : 'common.loading')}
          </div>
        </div>
      )}

      {copying && status === 'ready' && (
        <div className="pointer-events-none absolute inset-x-0 top-1/2 z-30 flex justify-center">
          <div className="flex items-center gap-2 rounded-md bg-surface/95 px-3 py-1.5 text-xs text-ink shadow-float">
            <Loader2 className="animate-spin" size={14} /> {t('split.copying')}
          </div>
        </div>
      )}

      {isConverting && (
        <div className="absolute inset-0 z-40 grid place-items-center bg-surface/70 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-3 rounded-xl border border-line bg-surface p-6 shadow-float">
            <Loader2 className="animate-spin text-accent" size={28} />
            <div className="text-sm font-medium text-ink">{convertStatus || t('viewport.converting')}</div>
            <div className="text-xs text-muted">{t('viewport.offlineNotice')}</div>
          </div>
        </div>
      )}

      {status === 'error' && (
        <div role="alert" className="absolute inset-0 grid place-items-center p-6 text-center">
          <div className="max-w-sm rounded-lg border border-line bg-surface p-4 shadow-float">
            <div className="mb-1 font-semibold">{t('viewport.webglError')}</div>
            <div className="text-muted">{error}</div>
            <div className="mt-2 text-xs text-faint">{t('viewport.webglDriverHelp')}</div>
          </div>
        </div>
      )}

      {status === 'ready' && (
        <>
          {!compact && !isNarrow && !onDrawing && <ViewCube />}
          {inPlan && <PlanBar />}
          {state.plan?.drawing && <SectionLineOverlay host={hostRef} onDrawn={() => (lineDrawnAt.current = performance.now())} />}
          {inPlan && <SectionMarks />}
          {inPlan && state.cropShown.plan && !state.plan?.drawing && <PlanCrop />}
          {flatSection && state.cropShown.section && <SectionCrop />}
          {flatSection && <SectionBar onLookStraight={() => report(lookAtSection(viewer, state))} />}
          {!showEmptyState && !onDrawing && viewer?.capabilities.has('autoRotate') && (
            <button
              type="button"
              data-testid="auto-rotate-btn"
              aria-pressed={state.autoRotate}
              title={state.autoRotate ? t('viewport.autoRotateTitleOn') : t('viewport.autoRotateTitleOff')}
              onClick={() => dispatch({ type: 'setAutoRotate', on: !state.autoRotate })}
              className={cn(
                'absolute right-3 z-20 flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11.5px] font-medium shadow-float backdrop-blur transition-colors',
                !compact && !isNarrow ? 'top-[162px]' : 'top-3',
                state.autoRotate
                  ? 'border-accent/40 bg-accent/15 text-accent hover:bg-accent/25'
                  : 'border-line bg-surface/95 text-ink hover:bg-surface-2',
              )}
            >
              {state.autoRotate ? <Pause size={13} /> : <RotateCw size={13} />}
              <span>{state.autoRotate ? t('viewport.autoRotateStop') : t('viewport.autoRotateStart')}</span>
            </button>
          )}
          {state.section && !inPlan && !flatSection && <SectionPanel compact={compact} />}
          {state.colorFilter && !showEmptyState && <ColorFilterPanel belowCube={!compact && !isNarrow && !onDrawing} />}
          <DimensionLayer host={hostRef} />
          {state.measurePanelOpen && <MeasurePanel compact={compact} />}
          {state.walkMode && (
            <div
              data-testid="walk-mode-hud"
              className="absolute top-4 left-1/2 -translate-x-1/2 z-30 flex items-center gap-3 rounded-full border border-line bg-surface/95 px-4 py-1.5 shadow-float backdrop-blur text-xs text-ink"
            >
              <div className="flex items-center gap-1.5 font-medium text-accent">
                <Footprints size={15} />
                <span>Đi bộ (First-person)</span>
              </div>
              <div className="text-muted hidden sm:inline">
                <span className="font-semibold text-ink">W A S D</span> di chuyển • <span className="font-semibold text-ink">Q E</span> lên xuống • <span className="font-semibold text-ink">Chuột</span> nhìn
              </div>
              <div className="flex items-center gap-1 border-l border-line pl-2">
                <span className="text-[10.5px] text-muted">Tốc độ:</span>
                {[1, 3, 6].map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    onClick={() => viewer?.setWalkSpeed?.(spd)}
                    className="rounded px-1.5 py-0.5 text-[10px] font-semibold hover:bg-surface-3 transition-colors text-muted hover:text-ink"
                  >
                    {spd}x
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => {
                  viewer?.setWalkMode?.(false);
                  dispatch({ type: 'setWalkMode', enabled: false });
                }}
                className="rounded-full bg-accent px-2 py-0.5 text-[10.5px] font-semibold text-white hover:opacity-90"
              >
                Thoát (Esc)
              </button>
            </div>
          )}
          {dragValueLabel && (
            <div
              data-testid="section-drag-tooltip"
              className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 rounded-md bg-accent px-3 py-1 font-mono text-xs font-semibold text-accent-contrast shadow-float backdrop-blur z-30"
            >
              {dragValueLabel}
            </div>
          )}
          <Toolbar compact={compact} />
          <ViewerContextMenu />

          {/* Mouse navigation help popover */}
          <div className="absolute right-3 bottom-3 z-20">
            {showNavHelp && (
              <div
                className="mb-2 w-72 rounded-lg border border-line bg-surface/95 p-3 text-xs shadow-float backdrop-blur"
                data-testid="nav-help-popover"
              >
                <div className="mb-2 flex items-center justify-between border-b border-line pb-1.5 font-semibold text-ink">
                  <span>{t('nav.helpTitle')}</span>
                  <span className="rounded bg-accent/15 px-1.5 py-0.5 text-[10px] text-accent font-medium">
                    {state.navigation.preset === 'autodesk'
                      ? t('nav.presetAutodesk')
                      : state.navigation.preset === 'standard'
                      ? t('nav.presetStandard')
                      : state.navigation.preset === 'revit'
                        ? t('nav.presetRevit')
                        : t('nav.presetClassic')}
                  </span>
                </div>
                <div className="space-y-1.5 text-muted text-[11px]">
                  <div className="flex justify-between">
                    <span className="text-ink font-medium">{t('nav.orbit')}</span>
                    <span>
                      {state.navigation.preset === 'standard' || state.navigation.preset === 'autodesk'
                        ? t('nav.standardOrbitDesc')
                        : state.navigation.preset === 'revit'
                          ? t('nav.revitOrbitDesc')
                          : t('nav.classicOrbitDesc')}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-ink font-medium">{t('nav.pan')}</span>
                    <span>{t('nav.panDesc')}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-ink font-medium">{t('nav.zoom')}</span>
                    <span>
                      {state.navigation.preset === 'standard'
                        ? t('nav.standardZoomDesc')
                        : state.navigation.preset === 'autodesk'
                          ? t('nav.autodeskZoomDesc')
                          : t('nav.zoomDesc')}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-ink font-medium">{t('nav.boxSelect')}</span>
                    <span>
                      {state.navigation.preset === 'revit'
                        ? t('nav.legacyBoxSelectDesc')
                        : t('nav.standardBoxSelectDesc')}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-ink font-medium">{t('nav.fitAll')}</span>
                    <span>{t('nav.fitAllDesc')}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-ink font-medium">{t('nav.fitSelection')}</span>
                    <span>{t('nav.fitSelectionDesc')}</span>
                  </div>
                </div>
                <div className="mt-2 pt-1.5 border-t border-line/60 text-[10px] text-muted leading-tight">
                  {state.navigation.preset === 'standard'
                    ? t('nav.standardPivotNote')
                    : state.navigation.preset === 'autodesk'
                      ? t('nav.autodeskPivotNote')
                      : t('nav.pivotNote')}
                </div>
                <div className="mt-2 pt-1.5 border-t border-line flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setShowNavHelp(false);
                      dispatch({ type: 'setSettingsOpen', open: true });
                    }}
                    className="rounded bg-surface-2 px-2 py-1 text-[11px] font-medium text-ink transition hover:bg-line"
                  >
                    {t('nav.changeSettings')}
                  </button>
                </div>
              </div>
            )}
            <button
              type="button"
              onClick={() => setShowNavHelp(!showNavHelp)}
              aria-label={t('nav.helpTitle')}
              className={cn(
                'grid h-7 w-7 place-items-center rounded-full border border-line bg-surface/90 text-muted shadow-sm transition hover:bg-surface hover:text-ink',
                showNavHelp && 'bg-accent text-accent-contrast border-transparent',
              )}
            >
              <HelpCircle size={15} />
            </button>
          </div>

          {isFpsDebugEnabled() && <FpsOverlay viewer={viewer} />}
          {boxOverlay && (
            <div
              className="selection-box pointer-events-none fixed z-30"
              data-testid="selection-box"
              style={{
                left: Math.min(boxOverlay.start.x, boxOverlay.current.x),
                top: Math.min(boxOverlay.start.y, boxOverlay.current.y),
                width: Math.abs(boxOverlay.current.x - boxOverlay.start.x),
                height: Math.abs(boxOverlay.current.y - boxOverlay.start.y),
                backgroundColor:
                  boxOverlay.mode === 'window' ? 'rgba(37, 99, 235, 0.15)' : 'rgba(22, 163, 74, 0.15)',
                border:
                  boxOverlay.mode === 'window' ? '1px solid #2563eb' : '1px dashed #16a34a',
              }}
            />
          )}
          {hovered && !compact && !state.plan?.drawing && (
            <div className={cn(
                'pointer-events-none absolute left-1/2 -translate-x-1/2 rounded-md bg-surface/90 px-2.5 py-1 text-xs text-muted shadow-float backdrop-blur',
                inPlan ? 'top-14 @max-2xl:top-[88px]' : flatSection ? 'top-14' : 'top-3',
              )}>
              <span className="text-ink">{hovered.category}</span> · {hovered.name}
            </div>
          )}

          {showEmptyState && (
            <div className="pointer-events-auto absolute inset-0 z-10 flex flex-col items-center justify-center p-4">
              <div className="flex max-w-md flex-col items-center rounded-2xl border border-line bg-surface/90 p-8 text-center shadow-float backdrop-blur-md">
                <img
                  src="./brand/logo-tile-128.png"
                  width={56}
                  height={56}
                  alt="JNN"
                  className="mb-4 rounded-xl shadow-sm"
                  draggable={false}
                />
                <h2 className="mb-1.5 text-base font-semibold text-ink">{t('viewport.title')}</h2>
                <p className="mb-6 text-xs leading-relaxed text-muted">
                  {t('viewport.subtitle')}
                </p>

                <div className="flex w-full flex-col gap-2.5">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="flex w-full items-center justify-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-xs font-semibold text-accent-contrast shadow-sm transition hover:bg-accent-hover active:scale-[0.99]"
                  >
                    <FolderOpen size={15} />
                    <span>{t('viewport.openButton')}</span>
                  </button>

                  {debugEnabled() && (
                    <div className="grid grid-cols-2 gap-2 mt-1 pt-2 border-t border-line" data-testid="debug-sample-buttons">
                      <button
                        type="button"
                        onClick={() => handleLoadSample('./samples/building-arch-2x3.ifc')}
                        className="flex items-center justify-center gap-1.5 rounded-lg border border-line bg-surface-2 px-3 py-2 text-xs font-medium text-ink transition hover:border-accent hover:text-accent"
                      >
                        <span>{t('viewport.sampleArch')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleLoadSample('./samples/building-struct-2x3.ifc')}
                        className="flex items-center justify-center gap-1.5 rounded-lg border border-line bg-surface-2 px-3 py-2 text-xs font-medium text-ink transition hover:border-accent hover:text-accent"
                      >
                        <span>{t('viewport.sampleStruct')}</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
});
