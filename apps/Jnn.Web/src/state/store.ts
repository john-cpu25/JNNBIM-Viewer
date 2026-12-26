import type { FederatedModel, JnnElement, JnnModel } from '../domain/model';
import { createFederatedModel, elementsOfStorey, indexElements, storeyZ } from '../domain/model';
import type { TakeoffResult } from '../domain/takeoff';
import {
  allBranchIds,
  ancestorIds,
  buildTree,
  defaultExpanded,
  type TreeMode,
  type TreeNode,
} from '../domain/tree';
import { EMPTY_VISIBILITY, hide, isolate, show, toggleGroup, type VisibilityState } from '../domain/visibility';
import { boundsOf, isEmpty } from '../domain/bounds';
import { boxForStorey, cubeAround, lineSectionBox, planBox, type CropRect } from '../viewer/sectionMath';
import { loadSections, MAX_SECTIONS, mergeSections, saveSections, type SavedSection } from '../lib/savedSections';
import { turnedBy } from '../viewer/turnedBounds';
import { dimensionValue, type Dimension, type DimensionType, type WorkPlane } from '../viewer/dimension';
import {
  DEFAULT_NAV,
  type Bounds,
  type CameraState,
  type MeasureItem,
  type MeasureSettings,
  type MeasureTool,
  type NavigationSettings,
  type SectionAxis,
  type SectionSpec,
  type Vec3,
} from '../viewer/ViewerAdapter';
import { convertMeasureValue, loadSavedMeasureSettings, saveMeasureSettings } from '../lib/measure';
import { DEFAULT_CUT_HEIGHT, isRange, loadViewRanges, saveViewRanges, type HeightRange, type ViewRanges } from '../lib/viewRange';
import { allFolders, isWithin, loadFolders, movedPath, parentOf, saveFolders, MAX_FOLDERS, type Filed } from '../lib/viewFolders';
import { loadSavedViews, mergeSavedViews, saveSavedViews, MAX_SAVED_VIEWS, type SavedView } from '../lib/savedViews';
import { currentLocale, translate } from '../i18n';
import { loadCategoryColors, saveCategoryColors } from '../lib/categoryColors';
import { loadAutoRotate, saveAutoRotate } from '../lib/autoRotatePref';

export type Theme = 'light' | 'dark';
export type MobilePane = 'explorer' | 'viewer' | 'properties';

export interface Notice {
  id: number;
  tone: 'info' | 'warning' | 'error';
  text: string;
}

/** Remembered section box; `rotation` as in SectionSpec. */
interface SectionBox {
  min: Vec3;
  max: Vec3;
  rotation?: number;
}

export interface AppState {
  model: JnnModel;
  models: FederatedModel[];
  byId: Map<string, JnnElement>;
  trees: Record<'spatial' | 'category', TreeNode>;
  treeMode: TreeMode;
  expanded: Record<'spatial' | 'category', Set<string>>;
  search: string;
  /** Ordered; last item is the "primary" selection shown in Properties. */
  selection: string[];
  hovered: string | null;
  visibility: VisibilityState;
  section: SectionSpec | null;
  sectionFrameVisible: boolean;
  sectionPickMode: boolean;
  /** What a pick places: a plane on the clicked face or a small box around the clicked point. */
  sectionPickKind: 'plane' | 'box';
  /** Side of the small section box, metres. */
  smallBoxSize: number;
  plan: PlanState | null;
  /** Part of the plans shown, along the building's axes. null: the whole footprint. */
  planCrop: CropRect | null;
  sectionView: SectionViewState | null;
  /** Sections drawn on plans, in the order they were drawn. */
  sections: SavedSection[];
  /** Whether the frame to crop with is on the drawing. */
  cropShown: { plan: boolean; section: boolean };
  initialSectionBox: SectionBox | null;
  lastSectionBox: Record<string, SectionBox>;
  lastSectionPlane: Record<string, Extract<SectionSpec, { kind: 'plane' }>>;
  xray: boolean;
  /** Colour filter: while on, categories are painted in `categoryColors`. Off when the app opens. */
  colorFilter: boolean;
  /** Colours the user picked, by category. A category without one keeps its material. */
  categoryColors: Record<string, string>;
  projection: 'perspective' | 'orthographic';
  theme: Theme;
  explorerOpen: boolean;
  propertiesOpen: boolean;
  rightTab: 'properties' | 'clash' | 'rules' | 'views';
  gridVisible: boolean;
  /** Tự xoay chậm quanh trục đứng (lưu localStorage `jnn-auto-rotate`). */
  autoRotate: boolean;
  navigation: NavigationSettings;
  settingsOpen: boolean;
  mobilePane: MobilePane;
  notices: Notice[];
  measureTool: MeasureTool | null;
  measureSettings: MeasureSettings;
  /** Everything measured, as listed: `dimensions`, `takeoffs` and `viewerMeasurements` in the chosen unit. */
  measurements: MeasureItem[];
  dimensions: Dimension[];
  takeoffs: Takeoff[];
  /** Angles and drawn areas, kept by the viewer. */
  viewerMeasurements: MeasureItem[];
  /** Measurement pointed at in the list. */
  measureHover: string | null;
  dimension: DimensionOptions;
  measureScope: MeasureScope;
  viewRanges: ViewRanges;
  measurementsVisible: boolean;
  measurePanelOpen: boolean;
  savedViews: SavedView[];
  /** Folders for views and sections that have to be remembered, as paths. The others follow from what is in them. */
  viewFolders: string[];
  /** Last one saved or opened. */
  currentView: FiledId | null;
  selectedStoreyId: string | null;
  walkMode: boolean;
  /** With the screen split: go to what is selected in the other view. */
  followSelection: boolean;
}

export interface DimensionOptions {
  /** `auto`: the plane of a flat view, else the building plane through the two points. */
  plane: { kind: 'auto' } | { kind: 'face'; plane: WorkPlane } | { kind: 'storey'; storeyId: string };
  /** The next click sets the plane. */
  pickingPlane: boolean;
  type: DimensionType;
  /** Go on from the last point, on the same dimension line. */
  chain: boolean;
}

/** What a click takes in: one element, or everything on its storey. `draw`: corners of an area. */
export interface MeasureScope {
  area: 'draw' | 'element' | 'storey';
  volume: 'element' | 'storey';
}

/** Quantity of an element or a storey. */
export interface Takeoff {
  id: string;
  tool: 'area' | 'volume';
  scope: 'element' | 'storey';
  label: string;
  result: TakeoffResult;
}

/** Flat plan of one storey, and what to go back to when it is closed. */
export interface PlanState {
  /** null when the model has no storeys: the plan is then cut at the default height. */
  storeyId: string | null;
  /** Cut height above the floor, metres. */
  cutHeight: number;
  /** How far below the floor is shown, metres. */
  depth: number;
  /** What points up the sheet: the building's own north (square to its walls) or true north. */
  north: 'project' | 'true';
  /** Whole model, along the building's axes. */
  bounds: Bounds;
  /** A section line is being drawn on the plan. */
  drawing?: boolean;
  /** Where the plan was looked at when a section was drawn on it. */
  camera?: CameraState | null;
  previous: { camera: CameraState | null; section: SectionSpec | null; projection: AppState['projection'] };
}

/** Something in the tree of saved views. */
export interface FiledId {
  kind: 'view' | 'section';
  id: string;
}

/** Flat view of a section drawn on a plan. The section itself is in `sections`. */
export interface SectionViewState {
  id: string;
  /** Whole model, along the line. */
  bounds: Bounds;
  /** Plan it was opened from in this view, to go back to. */
  plan: PlanState | null;
  /** 3D view to go back to. */
  previous: PlanState['previous'];
}

export { DEFAULT_CUT_HEIGHT };
export const SMALL_BOX_SIZES = [2, 4, 6, 10] as const;

export type Action =
  | { type: 'select'; ids: string[]; mode?: 'replace' | 'toggle' | 'add'; reveal?: boolean }
  | { type: 'clearSelection' }
  | { type: 'hover'; id: string | null }
  | { type: 'hide'; ids: string[] }
  | { type: 'show'; ids: string[] }
  | { type: 'toggleGroupVisibility'; ids: string[] }
  | { type: 'isolate'; ids: string[] }
  | { type: 'showAll' }
  | { type: 'setTreeMode'; mode: TreeMode }
  | { type: 'toggleExpanded'; nodeId: string }
  | { type: 'expandAll' }
  | { type: 'collapseAll' }
  | { type: 'setSearch'; query: string }
  | { type: 'setSection'; section: SectionSpec | null; origin?: 'clash' | 'user' }
  | { type: 'setSectionFrameVisible'; visible: boolean }
  | { type: 'setSectionPickMode'; on: boolean; kind?: AppState['sectionPickKind'] }
  | { type: 'setSmallBoxSize'; size: number }
  | { type: 'enterPlan'; bounds: Bounds; camera: CameraState | null; storeyId?: string }
  | { type: 'setPlan'; storeyId?: string; cutHeight?: number; depth?: number; north?: PlanState['north']; drawing?: boolean }
  | { type: 'setPlanCrop'; crop: CropRect | null }
  | { type: 'setCropShown'; shown: Partial<AppState['cropShown']> }
  | { type: 'addSection'; section: SavedSection }
  | { type: 'updateSection'; id: string; patch: Partial<Omit<SavedSection, 'id'>> }
  | { type: 'deleteSection'; id: string }
  /** `bounds`: the model along the section's line. `camera`: of the view it takes the place of. */
  | { type: 'openSection'; id: string; bounds: Bounds; camera: CameraState | null }
  /** New sections look as deep. */
  | { type: 'setSectionDepth'; depth: number | null }
  | { type: 'setBoxRange'; range: HeightRange }
  | { type: 'returnToPlan' }
  | { type: 'closeSectionView' }
  | { type: 'exitPlan' }
  | { type: 'setColorFilter'; on: boolean }
  /** `color` null takes the colour away; without `category`, all of them. */
  | { type: 'setCategoryColor'; category?: string; color: string | null }
  | { type: 'toggleXray' }
  | { type: 'setXray'; enabled: boolean }
  | { type: 'setProjection'; projection: AppState['projection'] }
  | { type: 'setTheme'; theme: Theme }
  | { type: 'togglePanel'; panel: 'explorer' | 'properties'; open?: boolean }
  | { type: 'setRightTab'; tab: 'properties' | 'clash' | 'rules' | 'views' }
  | { type: 'setSavedViews'; views: SavedView[] }
  | { type: 'addSavedView'; view: SavedView }
  | { type: 'deleteSavedView'; id: string }
  | { type: 'renameSavedView'; id: string; name: string }
  | { type: 'noteSavedView'; id: string; note: string }
  | { type: 'applySavedView'; view: SavedView }
  | { type: 'pickSavedView'; item: FiledId }
  | { type: 'addViewFolder'; path: string }
  /** Renames a folder or puts it into another one, with everything in it. */
  | { type: 'moveViewFolder'; from: string; to: string }
  /** What is in it goes to the folder above. */
  | { type: 'deleteViewFolder'; path: string }
  | { type: 'fileSavedView'; item: FiledId; folder: string }
  | { type: 'selectStorey'; storeyId: string | null; ghostOthers?: boolean; applySection?: boolean; section?: SectionSpec }
  | { type: 'setWalkMode'; enabled: boolean }
  | { type: 'toggleWalkMode' }
  | { type: 'setFollowSelection'; on: boolean }
  | { type: 'toggleGrid' }
  | { type: 'setGridVisible'; visible: boolean }
  | { type: 'setNavigation'; settings: Partial<NavigationSettings> }
  | { type: 'resetNavigation' }
  | { type: 'setAutoRotate'; on: boolean }
  | { type: 'setSettingsOpen'; open: boolean }
  | { type: 'setMobilePane'; pane: MobilePane }
  | { type: 'notify'; tone: Notice['tone']; text: string }
  | { type: 'dismissNotice'; id: number }
  | { type: 'setModel'; model: JnnModel }
  | { type: 'appendModel'; model: JnnModel }
  | { type: 'removeModel'; modelId: string }
  | { type: 'toggleModelVisibility'; modelId: string; visible?: boolean }
  | { type: 'setMeasureTool'; tool: MeasureTool | null }
  | { type: 'setMeasureSettings'; settings: Partial<MeasureSettings> }
  /** Angles and drawn areas, as the viewer has them now. */
  | { type: 'setMeasurements'; items: MeasureItem[] }
  | { type: 'addDimension'; dimension: Dimension }
  | { type: 'addTakeoff'; takeoff: Takeoff }
  | { type: 'setDimensionOptions'; options: Partial<DimensionOptions> }
  | { type: 'setMeasureScope'; scope: Partial<MeasureScope> }
  | { type: 'hoverMeasurement'; id: string | null }
  | { type: 'clearMeasurements' }
  | { type: 'deleteMeasurement'; id: string }
  | { type: 'toggleMeasurementsVisible' }
  | { type: 'setMeasurePanelOpen'; open: boolean };

let noticeSeq = 1;

/** Phiên bản dữ liệu `jnn-nav-settings`. v3: preset mặc định đổi từ 'standard' sang 'autodesk'. */
export const NAV_SETTINGS_VERSION = 3;
const NAV_PRESETS: readonly NavigationSettings['preset'][] = ['autodesk', 'standard', 'revit', 'classic'];

/**
 * Đọc cài đặt điều hướng đã lưu. Bản lưu cũ đang dùng preset mặc định của lúc đó (v1: 'revit',
 * v2: 'standard') được chuyển sang 'autodesk', giữ tốc độ xoay / zoom. Preset người dùng tự chọn
 * ở v2 ('revit', 'classic') giữ nguyên.
 */
export function migrateNavSettings(raw: unknown): { settings: NavigationSettings; migrated: boolean } {
  if (!raw || typeof raw !== 'object') return { settings: structuredClone(DEFAULT_NAV), migrated: false };
  const { version, ...rest } = raw as Partial<NavigationSettings> & { version?: number };
  const merged: NavigationSettings = { ...DEFAULT_NAV, ...rest };
  const migrated = typeof version !== 'number' || version < NAV_SETTINGS_VERSION;
  if (migrated && (version !== 2 || merged.preset === 'standard')) merged.preset = DEFAULT_NAV.preset;
  if (!NAV_PRESETS.includes(merged.preset)) merged.preset = DEFAULT_NAV.preset;
  return { settings: merged, migrated };
}

function saveNav(settings: NavigationSettings) {
  try {
    localStorage.setItem('jnn-nav-settings', JSON.stringify({ ...settings, version: NAV_SETTINGS_VERSION }));
  } catch {}
}

function loadSavedNav(): NavigationSettings {
  try {
    const raw = localStorage.getItem('jnn-nav-settings');
    if (raw) {
      const { settings, migrated } = migrateNavSettings(JSON.parse(raw));
      if (migrated) saveNav(settings);
      return settings;
    }
  } catch {}
  return structuredClone(DEFAULT_NAV);
}

const PANELS_KEY = 'jnn-panels';

function loadPanels(): { explorer: boolean; properties: boolean } {
  try {
    const saved = JSON.parse(localStorage.getItem(PANELS_KEY) ?? '{}');
    return { explorer: saved.explorer !== false, properties: saved.properties !== false };
  } catch {
    return { explorer: true, properties: true };
  }
}

function savePanels(state: AppState) {
  try {
    localStorage.setItem(PANELS_KEY, JSON.stringify({ explorer: state.explorerOpen, properties: state.propertiesOpen }));
  } catch {}
}

/** Storage key of the saved views: one list per set of open models, whatever order they were opened in. */
export function savedViewsKey(models: readonly { modelId: string }[]): string {
  return models.map((m) => m.modelId).filter((id) => id !== 'empty').sort().join('+') || 'default';
}

/** New list of saved views, stored right away. A full browser storage must not lose views silently. */
function withSavedViews(state: AppState, views: SavedView[]): AppState {
  const next = { ...state, savedViews: views };
  if (saveSavedViews(savedViewsKey(state.models), views)) return next;
  return reducer(next, { type: 'notify', tone: 'error', text: translate('savedViews.storageFull', undefined, currentLocale()) });
}

/** The same for the sections drawn on plans. */
function withSections(state: AppState, sections: SavedSection[]): AppState {
  const next = { ...state, sections };
  if (saveSections(savedViewsKey(state.models), sections)) return next;
  return reducer(next, { type: 'notify', tone: 'error', text: translate('savedViews.storageFull', undefined, currentLocale()) });
}

const inFolder = <T extends Filed>(item: T, folder: string): T => ({ ...item, folder: folder || undefined });

/** Saves everything the tree of views is made of. */
function withFolders(state: AppState, change: Partial<Pick<AppState, 'savedViews' | 'sections' | 'viewFolders'>>): AppState {
  const next = { ...state, ...change };
  const key = savedViewsKey(state.models);
  const kept = [
    !change.savedViews || saveSavedViews(key, next.savedViews),
    !change.sections || saveSections(key, next.sections),
    !change.viewFolders || saveFolders(key, next.viewFolders),
  ];
  if (kept.every(Boolean)) return next;
  return reducer(next, { type: 'notify', tone: 'error', text: translate('savedViews.storageFull', undefined, currentLocale()) });
}

/** Moves a folder with all that is in it. An empty `to` leaves the contents where the folder was. */
function movedFolder(state: AppState, from: string, to: string): AppState {
  const move = <T extends Filed>(items: T[]): T[] =>
    items.some((i) => i.folder && isWithin(i.folder, from))
      ? items.map((i) => (i.folder && isWithin(i.folder, from) ? inFolder(i, movedPath(i.folder, from, to)) : i))
      : items;
  const folders = state.viewFolders.map((p) => movedPath(p, from, to)).filter(Boolean);
  return withFolders(state, { savedViews: move(state.savedViews), sections: move(state.sections), viewFolders: allFolders(folders, []) });
}

/** Section box of the plan, kept in step with its storey, cut height and crop. */
function withPlan(state: AppState, plan: PlanState): AppState {
  const storey = state.model.storeys.find((s) => s.id === plan.storeyId);
  const floor = storey ? storeyZ(storey) : defaultPlane('z', plan.bounds).offset - DEFAULT_CUT_HEIGHT;
  const box = planBox(floor, { above: plan.cutHeight, below: plan.depth }, plan.bounds, state.planCrop);
  return { ...state, plan, section: { kind: 'box', ...box, ...turnedBy(state.model.projectRotation) } };
}

/** Section looked at, with the model's bounds along its line. */
export function openedSection(state: Pick<AppState, 'sectionView' | 'sections'>): (SavedSection & { bounds: Bounds }) | null {
  const { sectionView, sections } = state;
  const section = sectionView && sections.find((s) => s.id === sectionView.id);
  return section ? { ...section, bounds: sectionView.bounds } : null;
}

/** Section box of the drawn section looked at. It is not remembered as the user's section box. */
function withSectionView(state: AppState): AppState {
  const section = openedSection(state);
  // It has been deleted, maybe from another view.
  if (!section) return reducer(state, { type: 'closeSectionView' });
  return { ...state, plan: null, section: { kind: 'box', ...lineSectionBox(section, section.bounds), ...turnedBy(section.rotation) } };
}

function withRanges(state: AppState, ranges: Partial<ViewRanges>): AppState {
  const viewRanges = { ...state.viewRanges, ...ranges };
  saveViewRanges(viewRanges);
  return { ...state, viewRanges };
}

/** Number shown for a quantity: floor area or volume of the whole, in m² or m³. */
export const takeoffValue = ({ tool, scope, result }: Takeoff): number =>
  tool === 'volume' ? result.volume : scope === 'storey' ? result.floorArea : result.rows.reduce((sum, r) => sum + r.area, 0);

/** Brings the list of measurements up to date with what it is made of. */
function listed(state: AppState): AppState {
  const { unit, precision } = state.measureSettings;
  return {
    ...state,
    measurements: [
      ...state.dimensions.map((d): MeasureItem => ({
        id: d.id,
        tool: d.tool,
        ...convertMeasureValue(dimensionValue(d), d.tool, unit, precision),
        points: [d.a, d.b],
      })),
      ...state.takeoffs.map((q): MeasureItem => ({
        id: q.id,
        tool: q.tool,
        ...convertMeasureValue(takeoffValue(q), q.tool, unit, precision),
        points: q.result.center ? [q.result.center] : [],
        label: q.label,
      })),
      ...state.viewerMeasurements,
    ],
  };
}

/** Measuring takes the clicks: a section line or a picked face would take them too. */
const readyToMeasure = (state: AppState): AppState => ({
  ...state,
  sectionPickMode: false,
  plan: state.plan?.drawing ? { ...state.plan, drawing: false } : state.plan,
});

export function createInitialState(model: JnnModel, theme: Theme): AppState {
  const panels = loadPanels();
  const fed: FederatedModel = {
    modelId: model.modelId,
    name: model.name,
    fileName: model.name,
    schema: model.ifcSchema,
    elementCount: model.elements.length,
    visible: true,
    jnnModel: model,
  };
  const models = [fed];
  const trees = { spatial: buildTree(model, 'spatial', models), category: buildTree(model, 'category', models) };
  return {
    model,
    models,
    byId: indexElements(model),
    trees,
    treeMode: 'spatial',
    expanded: { spatial: defaultExpanded(trees.spatial), category: defaultExpanded(trees.category) },
    search: '',
    selection: [],
    hovered: null,
    visibility: EMPTY_VISIBILITY,
    section: null,
    sectionFrameVisible: true,
    sectionPickMode: false,
    sectionPickKind: 'plane',
    smallBoxSize: 4,
    plan: null,
    planCrop: null,
    sectionView: null,
    sections: loadSections(savedViewsKey(models)),
    cropShown: { plan: false, section: true },
    initialSectionBox: null,
    lastSectionBox: {},
    lastSectionPlane: {},
    xray: false,
    colorFilter: false,
    categoryColors: loadCategoryColors(),
    projection: 'perspective',
    theme,
    explorerOpen: panels.explorer,
    propertiesOpen: panels.properties,
    rightTab: 'properties',
    gridVisible: true,
    navigation: loadSavedNav(),
    autoRotate: loadAutoRotate(),
    settingsOpen: false,
    mobilePane: 'viewer',
    notices: [],
    measureTool: null,
    measureSettings: loadSavedMeasureSettings(),
    measurements: [],
    dimensions: [],
    takeoffs: [],
    viewerMeasurements: [],
    measureHover: null,
    dimension: { plane: { kind: 'auto' }, pickingPlane: false, type: 'aligned', chain: false },
    measureScope: { area: 'storey', volume: 'storey' },
    viewRanges: loadViewRanges(),
    measurementsVisible: true,
    measurePanelOpen: false,
    savedViews: loadSavedViews(savedViewsKey(models)),
    viewFolders: loadFolders(savedViewsKey(models)),
    currentView: null,
    selectedStoreyId: null,
    walkMode: false,
    followSelection: false,
  };
}

function revealInTrees(state: AppState, id: string): AppState['expanded'] {
  const next = { ...state.expanded };
  for (const mode of ['spatial', 'category'] as const) {
    const anc = ancestorIds(state.trees[mode], id);
    if (anc.every((a) => state.expanded[mode].has(a))) continue;
    const s = new Set(state.expanded[mode]);
    anc.forEach((a) => s.add(a));
    next[mode] = s;
  }
  return next;
}

export function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case 'select': {
      const ids = action.ids.filter((id) => state.byId.has(id));
      let selection: string[];
      const mode = action.mode ?? 'replace';
      if (mode === 'replace') selection = ids;
      else if (mode === 'add') selection = [...state.selection.filter((s) => !ids.includes(s)), ...ids];
      else {
        const cur = new Set(state.selection);
        const allIn = ids.every((id) => cur.has(id));
        selection = allIn ? state.selection.filter((s) => !ids.includes(s)) : [...state.selection.filter((s) => !ids.includes(s)), ...ids];
      }
      const last = selection[selection.length - 1];
      const expanded = action.reveal && last && ids.length === 1 ? revealInTrees(state, last) : state.expanded;
      return { ...state, selection, expanded };
    }
    case 'clearSelection':
      return state.selection.length ? { ...state, selection: [] } : state;
    case 'hover':
      return state.hovered === action.id ? state : { ...state, hovered: action.id };
    case 'hide':
      return { ...state, visibility: hide(state.visibility, action.ids), selection: state.selection.filter((s) => !action.ids.includes(s)) };
    case 'show':
      return { ...state, visibility: show(state.visibility, action.ids) };
    case 'toggleGroupVisibility':
      return { ...state, visibility: toggleGroup(state.visibility, action.ids) };
    case 'isolate':
      return action.ids.length ? { ...state, visibility: isolate(action.ids) } : state;
    case 'showAll':
      return { ...state, visibility: EMPTY_VISIBILITY };
    case 'setTreeMode':
      return { ...state, treeMode: action.mode };
    case 'toggleExpanded': {
      if (state.treeMode === 'models') return state;
      const s = new Set(state.expanded[state.treeMode]);
      if (s.has(action.nodeId)) s.delete(action.nodeId);
      else s.add(action.nodeId);
      return { ...state, expanded: { ...state.expanded, [state.treeMode]: s } };
    }
    case 'expandAll': {
      if (state.treeMode === 'models') return state;
      return { ...state, expanded: { ...state.expanded, [state.treeMode]: new Set(allBranchIds(state.trees[state.treeMode])) } };
    }
    case 'collapseAll': {
      if (state.treeMode === 'models') return state;
      return { ...state, expanded: { ...state.expanded, [state.treeMode]: defaultExpanded(state.trees[state.treeMode]) } };
    }
    case 'setSearch':
      return { ...state, search: action.query };
    case 'setSection': {
      const section = action.section;
      let initialSectionBox = state.initialSectionBox;
      const lastSectionBox = { ...state.lastSectionBox };
      const lastSectionPlane = { ...state.lastSectionPlane };
      const modelKey = state.model.modelId || 'default';

      if (!section) {
        initialSectionBox = null;
      } else if (section.kind === 'box') {
        const remembered = { min: section.min, max: section.max, ...turnedBy(section.rotation) };
        if (!initialSectionBox || state.section?.kind !== 'box') {
          initialSectionBox = remembered;
        }
        if (action.origin !== 'clash') {
          lastSectionBox[modelKey] = remembered;
        }
      } else if (section.kind === 'plane') {
        lastSectionPlane[modelKey] = section;
      }

      return {
        ...state,
        section,
        // A plan is a section of its own: any other section ends it.
        plan: null,
        sectionView: null,
        initialSectionBox,
        lastSectionBox,
        lastSectionPlane,
      };
    }
    case 'setSectionFrameVisible':
      return { ...state, sectionFrameVisible: action.visible };
    case 'setSectionPickMode':
      return { ...state, sectionPickMode: action.on, sectionPickKind: action.kind ?? 'plane' };
    case 'setSmallBoxSize': {
      const next = { ...state, smallBoxSize: action.size };
      if (state.section?.kind !== 'box') return next;
      const { min, max } = state.section;
      const center: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
      return reducer(next, { type: 'setSection', section: { ...state.section, ...cubeAround(center, action.size) } });
    }
    case 'enterPlan':
      return withPlan(
        { ...state, projection: 'orthographic', sectionPickMode: false, sectionView: null },
        {
          storeyId: action.storeyId ?? state.selectedStoreyId ?? defaultStorey(state.model.storeys)?.id ?? null,
          cutHeight: state.viewRanges.plan.above,
          depth: state.viewRanges.plan.below,
          north: 'project',
          bounds: action.bounds,
          previous: state.sectionView?.previous ?? { camera: action.camera, section: state.section, projection: state.projection },
        },
      );
    case 'setPlan': {
      if (!state.plan) return state;
      const range = { above: action.cutHeight ?? state.plan.cutHeight, below: action.depth ?? state.plan.depth };
      if (!isRange(range)) return state;
      const changed = range.above !== state.plan.cutHeight || range.below !== state.plan.depth;
      return withPlan(changed ? withRanges(state, { plan: range }) : state, {
        ...state.plan,
        storeyId: action.storeyId ?? state.plan.storeyId,
        cutHeight: range.above,
        depth: range.below,
        north: action.north ?? state.plan.north,
        drawing: action.drawing ?? state.plan.drawing,
      });
    }
    case 'setPlanCrop': {
      const next = { ...state, planCrop: action.crop };
      return next.plan ? withPlan(next, next.plan) : next;
    }
    case 'setCropShown':
      return { ...state, cropShown: { ...state.cropShown, ...action.shown } };
    case 'addSection':
      return withSections(
        { ...state, currentView: { kind: 'section', id: action.section.id } },
        [...state.sections.filter((s) => s.id !== action.section.id), action.section].slice(-MAX_SECTIONS),
      );
    case 'updateSection': {
      const next = withSections(state, state.sections.map((s) => (s.id === action.id ? { ...s, ...action.patch } : s)));
      return next.sectionView?.id === action.id ? withSectionView(next) : next;
    }
    case 'deleteSection': {
      const next = withSections(state, state.sections.filter((s) => s.id !== action.id));
      return next.sectionView?.id === action.id ? withSectionView(next) : next;
    }
    case 'openSection': {
      if (!state.sections.some((s) => s.id === action.id)) return state;
      const { plan, sectionView } = state;
      return withSectionView({
        ...state,
        currentView: { kind: 'section', id: action.id },
        sectionPickMode: false,
        sectionView: {
          id: action.id,
          bounds: action.bounds,
          plan: plan ? { ...plan, drawing: false, camera: action.camera } : (sectionView?.plan ?? null),
          previous: plan?.previous ??
            sectionView?.previous ?? { camera: action.camera, section: state.section, projection: state.projection },
        },
      });
    }
    case 'setSectionDepth':
      return withRanges(state, { sectionDepth: action.depth });
    case 'setBoxRange':
      return isRange(action.range) ? withRanges(state, { box: action.range }) : state;
    case 'returnToPlan':
      return state.sectionView?.plan
        ? withPlan({ ...state, sectionView: null, projection: 'orthographic' }, state.sectionView.plan)
        : state;
    case 'closeSectionView': {
      if (!state.sectionView) return state;
      const { section, projection } = state.sectionView.previous;
      return { ...state, sectionView: null, section, projection };
    }
    case 'exitPlan':
      return state.plan
        ? { ...state, plan: null, section: state.plan.previous.section, projection: state.plan.previous.projection }
        : state;
    case 'setColorFilter':
      return { ...state, colorFilter: action.on };
    case 'setCategoryColor': {
      const categoryColors = action.category ? { ...state.categoryColors } : {};
      if (action.category && action.color) categoryColors[action.category] = action.color;
      else if (action.category) delete categoryColors[action.category];
      saveCategoryColors(categoryColors);
      return { ...state, categoryColors };
    }
    case 'toggleXray':
      return { ...state, xray: !state.xray };
    case 'setXray':
      return { ...state, xray: action.enabled };
    case 'setProjection':
      return state.plan ? state : { ...state, projection: action.projection };
    case 'toggleGrid':
      return { ...state, gridVisible: !state.gridVisible };
    case 'setGridVisible':
      return { ...state, gridVisible: action.visible };
    case 'setNavigation': {
      const next = { ...state.navigation, ...action.settings };
      saveNav(next);
      return { ...state, navigation: next };
    }
    case 'resetNavigation': {
      const next = structuredClone(DEFAULT_NAV);
      try {
        localStorage.removeItem('jnn-nav-settings');
      } catch {}
      return { ...state, navigation: next };
    }
    case 'setAutoRotate':
      saveAutoRotate(action.on);
      return { ...state, autoRotate: action.on };
    case 'setSettingsOpen':
      return { ...state, settingsOpen: action.open };
    case 'setTheme':
      return { ...state, theme: action.theme };
    case 'togglePanel': {
      const key = action.panel === 'explorer' ? 'explorerOpen' : 'propertiesOpen';
      const next = { ...state, [key]: action.open ?? !state[key] };
      savePanels(next);
      return next;
    }
    case 'setRightTab':
      return { ...state, rightTab: action.tab, propertiesOpen: true };
    case 'setMobilePane':
      return { ...state, mobilePane: action.pane };
    case 'notify':
      return { ...state, notices: [...state.notices.slice(-3), { id: noticeSeq++, tone: action.tone, text: action.text }] };
    case 'dismissNotice':
      return { ...state, notices: state.notices.filter((n) => n.id !== action.id) };
    case 'setModel': {
      const initial = createInitialState(action.model, state.theme);
      return {
        ...initial,
        theme: state.theme,
        explorerOpen: state.explorerOpen,
        propertiesOpen: state.propertiesOpen,
        rightTab: state.rightTab,
        mobilePane: state.mobilePane,
        gridVisible: state.gridVisible,
        colorFilter: state.colorFilter,
        categoryColors: state.categoryColors,
        navigation: state.navigation,
        autoRotate: state.autoRotate,
        settingsOpen: state.settingsOpen,
        sectionFrameVisible: state.sectionFrameVisible,
      };
    }
    case 'appendModel': {
      const fed: FederatedModel = {
        modelId: action.model.modelId,
        name: action.model.name,
        fileName: action.model.name,
        schema: action.model.ifcSchema,
        elementCount: action.model.elements.length,
        visible: true,
        jnnModel: action.model,
      };
      const existing = state.models.findIndex((m) => m.modelId === action.model.modelId);
      const nextModels = existing >= 0
        ? state.models.map((m, i) => (i === existing ? fed : m))
        : [...state.models.filter((m) => m.modelId !== 'empty'), fed];
      const combined = createFederatedModel(nextModels);
      const byId = indexElements(combined);
      const trees = {
        spatial: buildTree(combined, 'spatial', nextModels),
        category: buildTree(combined, 'category', nextModels),
      };
      return {
        ...state,
        // The new model may reach outside the plan's cut.
        ...(state.plan ? { plan: null, section: state.plan.previous.section } : {}),
        ...(state.sectionView ? { sectionView: null, section: state.sectionView.previous.section } : {}),
        planCrop: null,
        model: combined,
        models: nextModels,
        // Views saved for this set of models earlier, plus the ones made since opening the first model.
        savedViews: mergeSavedViews(state.savedViews, loadSavedViews(savedViewsKey(nextModels))),
        sections: mergeSections(state.sections, loadSections(savedViewsKey(nextModels))),
        viewFolders: allFolders([...state.viewFolders, ...loadFolders(savedViewsKey(nextModels))], []),
        byId,
        trees,
        expanded: { spatial: defaultExpanded(trees.spatial), category: defaultExpanded(trees.category) },
      };
    }
    case 'removeModel': {
      const nextModels = state.models.filter((m) => m.modelId !== action.modelId);
      const combined = createFederatedModel(nextModels);
      const byId = indexElements(combined);
      const trees = {
        spatial: buildTree(combined, 'spatial', nextModels),
        category: buildTree(combined, 'category', nextModels),
      };
      return {
        ...state,
        model: combined,
        models: nextModels,
        savedViews: loadSavedViews(savedViewsKey(nextModels)),
        sections: loadSections(savedViewsKey(nextModels)),
        viewFolders: loadFolders(savedViewsKey(nextModels)),
        // Its place along the line was measured with the model that leaves.
        ...(state.sectionView ? { sectionView: null, section: state.sectionView.previous.section, projection: state.sectionView.previous.projection } : {}),
        byId,
        trees,
        selection: state.selection.filter((id) => byId.has(id)),
        expanded: { spatial: defaultExpanded(trees.spatial), category: defaultExpanded(trees.category) },
      };
    }
    case 'toggleModelVisibility': {
      const target = state.models.find((m) => m.modelId === action.modelId);
      if (!target) return state;
      const isNowVisible = action.visible !== undefined ? action.visible : !target.visible;
      const nextModels = state.models.map((m) => (m.modelId === action.modelId ? { ...m, visible: isNowVisible } : m));
      const targetIds = target.jnnModel.elements.map((e) => e.id);
      const visibility = isNowVisible ? show(state.visibility, targetIds) : hide(state.visibility, targetIds);
      return {
        ...state,
        models: nextModels,
        visibility,
        selection: isNowVisible ? state.selection : state.selection.filter((id) => !targetIds.includes(id)),
      };
    }
    case 'setMeasureTool':
      return {
        ...(action.tool ? readyToMeasure(state) : state),
        measureTool: action.tool,
        measurePanelOpen: action.tool !== null ? true : state.measurePanelOpen,
        dimension: { ...state.dimension, pickingPlane: false },
      };
    case 'setMeasureSettings': {
      const nextSettings = { ...state.measureSettings, ...action.settings };
      saveMeasureSettings(nextSettings);
      return listed({ ...state, measureSettings: nextSettings });
    }
    case 'setMeasurements':
      return listed({ ...state, viewerMeasurements: action.items });
    case 'addDimension':
      return listed({ ...state, dimensions: [...state.dimensions, action.dimension] });
    case 'addTakeoff':
      return listed({ ...state, takeoffs: [...state.takeoffs.filter((q) => q.id !== action.takeoff.id), action.takeoff] });
    case 'setDimensionOptions':
      return { ...state, dimension: { ...state.dimension, ...action.options } };
    case 'setMeasureScope':
      return { ...state, measureScope: { ...state.measureScope, ...action.scope } };
    case 'hoverMeasurement':
      return state.measureHover === action.id ? state : { ...state, measureHover: action.id };
    case 'clearMeasurements':
      return { ...state, measurements: [], dimensions: [], takeoffs: [], viewerMeasurements: [], measureHover: null };
    case 'deleteMeasurement': {
      const kept = <T extends { id: string }>(list: T[]) => list.filter((m) => m.id !== action.id);
      return {
        ...state,
        measurements: kept(state.measurements),
        dimensions: kept(state.dimensions),
        takeoffs: kept(state.takeoffs),
        viewerMeasurements: kept(state.viewerMeasurements),
        measureHover: null,
      };
    }
    case 'toggleMeasurementsVisible':
      return { ...state, measurementsVisible: !state.measurementsVisible };
    case 'setMeasurePanelOpen':
      return {
        ...(action.open ? readyToMeasure(state) : state),
        measurePanelOpen: action.open,
        measureTool: !action.open ? null : (state.measureTool ?? 'length'),
        dimension: { ...state.dimension, pickingPlane: false },
      };
    case 'setSavedViews': {
      return withSavedViews(state, action.views);
    }
    case 'addSavedView': {
      const nextViews = [action.view, ...state.savedViews.filter((v) => v.id !== action.view.id)].slice(0, MAX_SAVED_VIEWS);
      return withSavedViews({ ...state, currentView: { kind: 'view', id: action.view.id } }, nextViews);
    }
    case 'deleteSavedView': {
      return withSavedViews(state, state.savedViews.filter((v) => v.id !== action.id));
    }
    case 'renameSavedView': {
      return withSavedViews(state, state.savedViews.map((v) => (v.id === action.id ? { ...v, name: action.name } : v)));
    }
    case 'noteSavedView':
      return withSavedViews(state, state.savedViews.map((v) => (v.id === action.id ? { ...v, note: action.note } : v)));
    case 'pickSavedView':
      return { ...state, currentView: action.item };
    case 'addViewFolder':
      return !action.path || state.viewFolders.includes(action.path) || state.viewFolders.length >= MAX_FOLDERS
        ? state
        : withFolders(state, { viewFolders: allFolders([...state.viewFolders, action.path], []) });
    case 'moveViewFolder':
      // Not into itself.
      return !action.to || isWithin(action.to, action.from) ? state : movedFolder(state, action.from, action.to);
    case 'deleteViewFolder':
      return movedFolder(state, action.path, parentOf(action.path));
    case 'fileSavedView': {
      const { item, folder } = action;
      const file = <T extends Filed>(items: T[]) => items.map((i) => (i.id === item.id ? inFolder(i, folder) : i));
      // The folder it leaves stays, even when it was the last one in it.
      const viewFolders = allFolders(state.viewFolders, [...state.savedViews, ...state.sections]).slice(0, MAX_FOLDERS);
      return withFolders(state, { ...(item.kind === 'view' ? { savedViews: file(state.savedViews) } : { sections: file(state.sections) }), viewFolders });
    }
    case 'applySavedView': {
      return {
        ...state,
        currentView: { kind: 'view', id: action.view.id },
        plan: null,
        sectionView: null,
        section: action.view.section,
        visibility: {
          hidden: new Set(action.view.visibility.hidden),
          isolated: new Set(action.view.visibility.isolated),
        },
        xray: action.view.xray,
        projection: action.view.camera.projection,
      };
    }
    case 'selectStorey': {
      if (!action.storeyId) {
        return {
          ...state,
          selectedStoreyId: null,
          visibility: EMPTY_VISIBILITY,
          xray: false,
          section: action.applySection ? null : state.section,
        };
      }
      const s = state.model.storeys.find((st) => st.id === action.storeyId);
      const ids = elementsOfStorey(state.model.elements, s ?? { id: action.storeyId, name: '' }).map((e) => e.id);
      const nextVis = isolate(ids);
      let nextSection = action.section ?? state.section;
      if (action.applySection && s && !action.section) {
        const idx = state.model.storeys.findIndex((st) => st.id === action.storeyId);
        const b = boundsOf(state.model.elements);
        if (!isEmpty(b)) {
          const box = boxForStorey(state.model.storeys, idx, b, b);
          nextSection = { kind: 'box', min: box.min, max: box.max };
        }
      }
      return {
        ...state,
        plan: null,
        sectionView: null,
        selectedStoreyId: action.storeyId,
        visibility: nextVis,
        xray: Boolean(action.ghostOthers),
        section: nextSection,
      };
    }
    case 'setWalkMode':
      return {
        ...state,
        walkMode: action.enabled,
        measureTool: action.enabled ? null : state.measureTool,
        measurePanelOpen: action.enabled ? false : state.measurePanelOpen,
      };
    case 'setFollowSelection':
      return { ...state, followSelection: action.on };
    case 'toggleWalkMode':
      return {
        ...state,
        walkMode: !state.walkMode,
        measureTool: !state.walkMode ? null : state.measureTool,
        measurePanelOpen: !state.walkMode ? false : state.measurePanelOpen,
      };
  }
}

/** Storey shown first: the ground floor by name, else the one closest above elevation 0. */
export function defaultStorey<T extends { elevation: number; z?: number; name?: string }>(storeys: readonly T[]): T | undefined {
  const sorted = storeys
    .filter((s) => typeof s.elevation === 'number' && !isNaN(s.elevation))
    .sort((a, b) => storeyZ(a) - storeyZ(b));
  return (
    sorted.find((s) => /first|ground|tầng 1|level 1/i.test(s.name ?? '')) ??
    sorted.find((s) => s.elevation >= -0.5 && s.elevation <= 1.5) ??
    sorted.find((s) => s.elevation >= -0.5) ??
    sorted[0]
  );
}

/** Default section plane for an axis: through the middle of the model, or 1.2m above ground storey for Z. */
export function defaultPlane(
  axis: SectionAxis,
  bounds: { min: Vec3; max: Vec3 },
  storeys: readonly { elevation: number; z?: number; name?: string }[] = [],
): Extract<SectionSpec, { kind: 'plane' }> {
  const i = axis === 'x' ? 0 : axis === 'y' ? 1 : 2;
  let offset = (bounds.min[i] + bounds.max[i]) / 2;
  if (axis === 'z') {
    const ground = defaultStorey(storeys);
    if (ground) offset = storeyZ(ground) + DEFAULT_CUT_HEIGHT;
    // No storey data: with footings or piles below ground, cut above 0, else above the lowest point.
    else if (storeys.length === 0) offset = bounds.min[2] < -0.5 ? DEFAULT_CUT_HEIGHT : bounds.min[2] + DEFAULT_CUT_HEIGHT;
  }
  return { kind: 'plane', axis, offset: Math.round(offset * 100) / 100, flipped: false };
}
