import type { Dispatch } from 'react';
import type { Action, AppState } from '../state/store';
import { DEFAULT_CUT_HEIGHT, defaultPlane, defaultStorey, openedSection } from '../state/store';
import { storeyZ } from '../domain/model';
import { planBox } from '../viewer/sectionMath';
import { boundsOf, isEmpty, pad } from '../domain/bounds';
import { isVisible } from '../domain/visibility';
import type { Bounds, ViewerAdapter, ViewerCapability } from '../viewer/ViewerAdapter';
import { turnedBy } from '../viewer/turnedBounds';
import { currentLocale, translate } from '../i18n';
import { captureSavedView } from './captureSavedView';
import type { SavedSection } from './savedSections';

export type CommandId =
  | 'fit'
  | 'fitAll'
  | 'hide'
  | 'isolate'
  | 'showAll'
  | 'xray'
  | 'sectionPlane'
  | 'sectionBox'
  | 'sectionX'
  | 'sectionY'
  | 'sectionZ'
  | 'sectionSelection'
  | 'sectionModelBox'
  | 'sectionPick'
  | 'sectionSmallBox'
  | 'sectionViewBox'
  | 'togglePlan'
  | 'toggleColorFilter'
  | 'closeSectionView'
  | 'sectionOff'
  | 'saveView'
  | 'projection'
  | 'toggleGrid'
  | 'selectAll'
  | 'toggleMeasure'
  | 'screenshot'
  | 'toggleWalk'
  | 'clear';

export const COMMAND_CAPABILITY: Partial<Record<CommandId, ViewerCapability>> = {
  fit: 'fitToView',
  fitAll: 'fitToView',
  hide: 'visibility',
  isolate: 'isolate',
  showAll: 'visibility',
  xray: 'xray',
  sectionPlane: 'sectionPlane',
  sectionBox: 'sectionBox',
  sectionX: 'sectionPlane',
  sectionY: 'sectionPlane',
  sectionZ: 'sectionPlane',
  sectionPick: 'sectionPlane',
  sectionSmallBox: 'sectionBox',
  sectionViewBox: 'sectionBox',
  togglePlan: 'plan',
  sectionSelection: 'sectionBox',
  sectionModelBox: 'sectionBox',
  projection: 'camera',
  toggleMeasure: 'measure',
  toggleWalk: 'walk',
};

/** The plan has its own section and a fixed camera; these would break it. */
const NOT_IN_PLAN = new Set<CommandId>([
  'sectionPlane', 'sectionBox', 'sectionX', 'sectionY', 'sectionZ', 'sectionSelection', 'sectionModelBox',
  'sectionPick', 'sectionSmallBox', 'sectionViewBox', 'sectionOff', 'projection', 'toggleWalk',
]);

/** Bounds of the whole model, along the building's axes. IFC elements carry no geometry in the app state, so the viewer is asked. */
export function boundsOfModel(s: AppState, v: ViewerAdapter | null): Bounds {
  const own = boundsOf(s.model.elements);
  if (!isEmpty(own)) return own;
  const shown = v?.getModelBounds(undefined, s.model.projectRotation);
  return shown?.ok && !isEmpty(shown.value) ? shown.value : { min: [-10, -10, 0], max: [10, 10, 10] };
}

/** Bounds of some elements along axes turned by `rotation` degrees, or null when none of them has geometry. */
export async function boundsOfIds(
  ids: readonly string[],
  s: AppState,
  v: ViewerAdapter | null,
  rotation?: number,
): Promise<Bounds | null> {
  const own = boundsOf(ids.flatMap((id) => s.byId.get(id) ?? []));
  if (!isEmpty(own)) return own;
  return (await v?.getBoundsOf?.(ids, rotation)) ?? null;
}

/** Shows a drawn section flat in this view, in place of the plan, section or 3D view it has now. */
export function openSection(section: SavedSection, s: AppState, dispatch: Dispatch<Action>, v: ViewerAdapter | null): void {
  const bounds = v?.getModelBounds(undefined, section.rotation);
  if (!bounds?.ok) return;
  if (s.walkMode) runCommand('toggleWalk', s, dispatch, v);
  const camera = v?.getCamera();
  dispatch({ type: 'openSection', id: section.id, bounds: bounds.value, camera: camera?.ok ? camera.value : null });
}

/**
 * Execute a viewer command. Shared by the toolbar and keyboard shortcuts so
 * both paths behave identically. Unsupported capabilities produce a visible
 * notice instead of failing silently.
 */
export function runCommand(id: CommandId, s: AppState, dispatch: Dispatch<Action>, v: ViewerAdapter | null): void {
  const cap = COMMAND_CAPABILITY[id];
  if (cap && v && !v.capabilities.has(cap)) {
    dispatch({ type: 'notify', tone: 'warning', text: `“${cap}” is not supported by the ${v.id} viewer.` });
    return;
  }
  if (s.plan && id === 'sectionPlane') {
    // On a plan, a section is drawn as a line.
    if (!s.plan.drawing && (s.measurePanelOpen || s.measureTool)) dispatch({ type: 'setMeasurePanelOpen', open: false });
    dispatch({ type: 'setPlan', drawing: !s.plan.drawing });
    return;
  }
  if (s.plan && NOT_IN_PLAN.has(id)) return;
  // A drawn section stays flat as well.
  if (s.sectionView && (id === 'projection' || (id === 'toggleWalk' && !s.walkMode))) return;
  const sel = s.selection;
  // Sections run along the building, not along the axes of its file.
  const turned = turnedBy(s.model.projectRotation);
  const needSelection = (verb: string) =>
    dispatch({ type: 'notify', tone: 'info', text: `Select one or more elements to ${verb}.` });

  switch (id) {
    case 'fit': {
      const r = v?.fitToView(sel.length ? sel : undefined);
      if (r && !r.ok) dispatch({ type: 'notify', tone: 'warning', text: r.message });
      return;
    }
    case 'fitAll': {
      const r = v?.fitToView();
      if (r && !r.ok) dispatch({ type: 'notify', tone: 'warning', text: r.message });
      return;
    }
    case 'hide':
      if (!sel.length) return needSelection('hide');
      dispatch({ type: 'hide', ids: sel });
      return;
    case 'isolate':
      if (!sel.length) return needSelection('isolate');
      dispatch({ type: 'isolate', ids: sel });
      return;
    case 'showAll':
      dispatch({ type: 'showAll' });
      return;
    case 'xray':
      dispatch({ type: 'toggleXray' });
      return;
    case 'sectionPlane': {
      if (s.section?.kind === 'plane') return dispatch({ type: 'setSection', section: null });
      const modelKey = s.model.modelId || 'default';
      const lastPlane = s.lastSectionPlane?.[modelKey];
      if (lastPlane) {
        dispatch({ type: 'setSection', section: lastPlane });
        return;
      }
      const b = boundsOfModel(s, v);
      dispatch({ type: 'setSection', section: { ...defaultPlane('z', b, s.model?.storeys), ...turned } });
      return;
    }
    case 'sectionBox': {
      if (s.section?.kind === 'box') return dispatch({ type: 'setSection', section: null });
      if (sel.length) return runCommand('sectionSelection', s, dispatch, v);
      const modelKey = s.model.modelId || 'default';
      const lastBox = s.lastSectionBox?.[modelKey];
      if (lastBox) {
        dispatch({ type: 'setSection', section: { kind: 'box', ...lastBox } });
        return;
      }
      const b = boundsOfModel(s, v);
      const pb = pad(b, 0.01);
      dispatch({ type: 'setSection', section: { kind: 'box', ...pb, ...turned } });
      return;
    }
    case 'sectionX':
    case 'sectionY':
    case 'sectionZ': {
      const axis = id === 'sectionX' ? 'x' : id === 'sectionY' ? 'y' : 'z';
      dispatch({ type: 'setSection', section: { ...defaultPlane(axis, boundsOfModel(s, v), s.model.storeys), ...turned } });
      return;
    }
    case 'sectionSelection':
      if (!sel.length) return needSelection('section');
      void boundsOfIds(sel, s, v, turned.rotation).then((b) => {
        if (b) dispatch({ type: 'setSection', section: { kind: 'box', ...pad(b, 0.6), ...turned } });
      });
      return;
    case 'sectionModelBox':
      dispatch({ type: 'setSection', section: { kind: 'box', ...pad(boundsOfModel(s, v), 0.01), ...turned } });
      return;
    case 'sectionViewBox': {
      const b = boundsOfModel(s, v);
      const storey = s.model.storeys.find((st) => st.id === s.selectedStoreyId) ?? defaultStorey(s.model.storeys);
      const floor = storey ? storeyZ(storey) : defaultPlane('z', b).offset - DEFAULT_CUT_HEIGHT;
      dispatch({ type: 'setSection', section: { kind: 'box', ...planBox(floor, s.viewRanges.box, b), ...turned } });
      return;
    }
    case 'sectionPick':
      dispatch({ type: 'setSectionPickMode', on: true });
      return;
    case 'sectionSmallBox':
      dispatch({ type: 'setSectionPickMode', on: !(s.sectionPickMode && s.sectionPickKind === 'box'), kind: 'box' });
      return;
    case 'togglePlan': {
      if (s.sectionView?.plan) return dispatch({ type: 'returnToPlan' });
      if (!s.plan) {
        const camera = v?.getCamera();
        if (s.walkMode) runCommand('toggleWalk', s, dispatch, v);
        // From a section opened elsewhere: the plan it was drawn on.
        const storeyId = openedSection(s)?.storeyId ?? undefined;
        dispatch({ type: 'enterPlan', bounds: boundsOfModel(s, v), camera: camera?.ok ? camera.value : null, storeyId });
        return;
      }
      const { camera } = s.plan.previous;
      dispatch({ type: 'exitPlan' });
      v?.setPlanMode?.(false);
      if (camera) v?.setCamera(camera);
      return;
    }
    case 'closeSectionView': {
      const camera = s.sectionView?.previous.camera;
      dispatch({ type: 'closeSectionView' });
      if (camera) v?.setCamera(camera);
      return;
    }
    case 'toggleColorFilter':
      if (v?.setElementColors) dispatch({ type: 'setColorFilter', on: !s.colorFilter });
      return;
    case 'sectionOff':
      dispatch({ type: 'setSection', section: null });
      return;
    case 'saveView':
      void captureSavedView(s, v).then((view) => {
        dispatch({ type: 'addSavedView', view });
        dispatch({ type: 'notify', tone: 'info', text: translate('savedViews.saved', { name: view.name }, currentLocale()) });
      });
      return;
    case 'projection':
      dispatch({ type: 'setProjection', projection: s.projection === 'perspective' ? 'orthographic' : 'perspective' });
      return;
    case 'toggleGrid':
      dispatch({ type: 'toggleGrid' });
      return;
    case 'selectAll': {
      const visibleIds: string[] = [];
      const section = s.section;
      for (const el of s.model.elements) {
        if (!isVisible(el.id, s.visibility)) continue;
        if (section) {
          const elBounds = boundsOf([el]);
          if (!isEmpty(elBounds)) {
            if (section.kind === 'box') {
              if (
                elBounds.max[0] < section.min[0] || elBounds.min[0] > section.max[0] ||
                elBounds.max[1] < section.min[1] || elBounds.min[1] > section.max[1] ||
                elBounds.max[2] < section.min[2] || elBounds.min[2] > section.max[2]
              ) {
                continue;
              }
            } else if (section.kind === 'plane') {
              const axisIdx = section.axis === 'x' ? 0 : section.axis === 'y' ? 1 : 2;
              const { offset, flipped, depth = Infinity } = section;
              const [low, high] = flipped ? [offset, offset + depth] : [offset - depth, offset];
              if (elBounds.max[axisIdx] < low || elBounds.min[axisIdx] > high) continue;
            }
          }
        }
        visibleIds.push(el.id);
      }
      if (visibleIds.length > 0) {
        dispatch({ type: 'select', ids: visibleIds, mode: 'replace' });
      }
      return;
    }
    case 'toggleMeasure':
      dispatch({ type: 'setMeasurePanelOpen', open: !s.measurePanelOpen });
      return;
    case 'screenshot':
      if (v?.captureScreenshot) {
        v.captureScreenshot({ mimeType: 'image/png' })
          .then((dataUrl) => {
            if (!dataUrl) return;
            const now = new Date();
            const padNum = (n: number) => String(n).padStart(2, '0');
            const timestamp = `${now.getFullYear()}${padNum(now.getMonth() + 1)}${padNum(now.getDate())}_${padNum(now.getHours())}${padNum(now.getMinutes())}`;
            const modelName = s.model.name || 'model';
            const filename = `JNN_${modelName.replace(/[^a-zA-Z0-9_-]/g, '_')}_${timestamp}.png`;
            const a = document.createElement('a');
            a.href = dataUrl;
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            dispatch({ type: 'notify', tone: 'info', text: `Đã lưu ảnh màn hình: ${filename}` });
          })
          .catch((err) => {
            console.warn('Screenshot capture failed:', err);
          });
      }
      return;
    case 'toggleWalk': {
      const next = !s.walkMode;
      v?.setWalkMode?.(next);
      dispatch({ type: 'setWalkMode', enabled: next });
      return;
    }
    case 'clear':
      if (s.walkMode) {
        v?.setWalkMode?.(false);
        dispatch({ type: 'setWalkMode', enabled: false });
        return;
      }
      if (s.measureTool !== null || s.measurePanelOpen) {
        const cancelled = v?.cancelMeasureCreation?.() ?? false;
        if (cancelled) {
          return;
        }
        dispatch({ type: 'setMeasurePanelOpen', open: false });
        return;
      }
      if (s.plan?.drawing) {
        dispatch({ type: 'setPlan', drawing: false });
        return;
      }
      if (s.sectionPickMode) {
        dispatch({ type: 'setSectionPickMode', on: false });
        return;
      }
      dispatch({ type: 'clearSelection' });
      return;
  }
}
