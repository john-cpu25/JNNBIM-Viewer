/**
 * ViewerAdapter — the single contract the UI talks to, whatever renders the
 * model (Three.js for JNN/IFC caches, Autodesk APS Viewer for RVT/NWC/NWD).
 *
 * Adapters MUST declare what they support via `capabilities`. A call to an
 * unsupported operation must resolve to `{ ok: false, code: 'unsupported' }`
 * rather than silently doing nothing.
 */
import type { JnnElement, JnnModel, PropertySet } from '../domain/model';
import type { SerializedElementPayload } from '../clash/clash.worker';

export type Vec3 = [number, number, number];

export type AdapterErrorCode = 'unsupported' | 'not-loaded' | 'not-found' | 'invalid-argument' | 'failed';

export type AdapterResult<T = void> =
  | { ok: true; value: T }
  | { ok: false; code: AdapterErrorCode; message: string };

export const ok = <T>(value: T): AdapterResult<T> => ({ ok: true, value });
export const okVoid: AdapterResult = { ok: true, value: undefined };
export const fail = (code: AdapterErrorCode, message: string): AdapterResult<never> => ({ ok: false, code, message });

export type ViewerCapability =
  | 'loadModel'
  | 'loadIfc'
  | 'select'
  | 'getProperties'
  | 'visibility'
  | 'isolate'
  | 'fitToView'
  | 'camera'
  | 'sectionPlane'
  | 'sectionBox'
  | 'highlight'
  | 'xray'
  | 'measure'
  | 'walk'
  | 'autoRotate'
  | 'plan';

export type ViewPreset =
  | 'iso'
  | 'top'
  | 'bottom'
  | 'front'
  | 'back'
  | 'left'
  | 'right'
  | 'top-front'
  | 'top-back'
  | 'top-left'
  | 'top-right'
  | 'bottom-front'
  | 'bottom-back'
  | 'bottom-left'
  | 'bottom-right'
  | 'front-left'
  | 'front-right'
  | 'back-left'
  | 'back-right'
  | 'top-front-left'
  | 'top-front-right'
  | 'top-back-left'
  | 'top-back-right'
  | 'bottom-front-left'
  | 'bottom-front-right'
  | 'bottom-back-left'
  | 'bottom-back-right';

/** Camera in model coordinates (+Z up). */
export interface CameraState {
  position: Vec3;
  target: Vec3;
  projection: 'perspective' | 'orthographic';
  /** Orthographic only: height of the view in metres, i.e. the zoom. */
  viewHeight?: number;
}

/**
 * - 'autodesk' (mặc định): như Autodesk Viewer. Kéo trái xoay, kéo giữa/phải pan, cuộn zoom theo
 *   con trỏ; tâm xoay là cấu kiện đang chọn, rồi đến điểm trên mô hình dưới con trỏ.
 * - 'standard': kéo trái xoay quanh tâm màn hình, kéo giữa/phải pan,
 *   cuộn zoom vào giữa màn hình có quán tính nhẹ, Ctrl + kéo trái = kéo khung chọn.
 * - 'revit': Shift + kéo trái/giữa xoay quanh con trỏ/vùng chọn, kéo trái = kéo khung chọn.
 * - 'classic': kéo trái xoay quanh con trỏ/vùng chọn.
 */
export type NavigationPreset = 'autodesk' | 'standard' | 'revit' | 'classic';

export interface NavigationSettings {
  preset: NavigationPreset;        // default 'autodesk'
  rotateSpeed: number;             // 0.1–1.0, default 0.4
  zoomSpeed: number;               // 0.3–2.0, default 1.0
  orbitAroundCursor: boolean;      // default true
  orbitAroundSelection: boolean;   // default true
  showPivot: boolean;              // default true
}

export const DEFAULT_NAV: NavigationSettings = {
  preset: 'autodesk',
  rotateSpeed: 0.4,
  zoomSpeed: 1.0,
  orbitAroundCursor: true,
  orbitAroundSelection: true,
  showPivot: true,
};

export type SectionAxis = 'x' | 'y' | 'z';

/**
 * `rotation` (degrees) turns the section's X and Y axes about the vertical through the origin, so
 * a cut can run along a building that stands at an angle to its file. `offset`, `min` and `max`
 * are measured along the turned axes. Left out: the axes of the file.
 */
export type SectionSpec =
  | {
      kind: 'plane';
      axis: SectionAxis;
      /** Plane position along the axis, in model units. */
      offset: number;
      /** false: keep the side with coordinates below `offset`. */
      flipped: boolean;
      /** How far past the plane is shown, metres. Left out: to the end of the model. */
      depth?: number;
      rotation?: number;
    }
  | { kind: 'box'; min: Vec3; max: Vec3; rotation?: number };

export interface Bounds {
  min: Vec3;
  max: Vec3;
}

export interface PickResult {
  elementId: string;
  point: Vec3;
  normal?: Vec3;
}

export interface FpsStats {
  avgFps: number;
  maxFrameMs: number;
  over100Count: number;
  active: boolean;
  raycastCount?: number;
}

export type BoxSelectEvent =
  | {
      phase: 'drag';
      start: { x: number; y: number };
      current: { x: number; y: number };
      mode: 'window' | 'crossing';
    }
  | {
      phase: 'end';
      ids: string[];
      additive: boolean;
    };

export type MeasureTool = 'length' | 'edge' | 'angle' | 'area' | 'volume';

export type MeasureUnit = 'mm' | 'cm' | 'm';

export interface MeasureSettings {
  unit: MeasureUnit;
  precision: 0 | 1 | 2 | 3;
  snap: {
    vertex: boolean;
    edge: boolean;
    face: boolean;
    /** Middle of an edge. On unless false. */
    middle?: boolean;
    /** Second point square to the edge under the cursor. On unless false. */
    perpendicular?: boolean;
  };
}

/** What a dimension can catch on under the cursor. */
export interface SnapScene {
  hit: { point: Vec3; normal?: Vec3 } | null;
  /** Edges of the elements there, as the section leaves them, with the outline of the cut. */
  edges: [Vec3, Vec3][];
}

export const DEFAULT_MEASURE_SETTINGS: MeasureSettings = {
  unit: 'mm',
  precision: 1,
  snap: { vertex: true, edge: true, face: true, middle: true, perpendicular: true },
};

export interface MeasureItem {
  id: string;
  tool: MeasureTool;
  value: number;
  unit: string;
  points: Vec3[];
  /** What was measured, for quantities. */
  label?: string;
}

export interface ViewerEvents {
  /** Fired on a click in the viewport (not after an orbit/pan drag). */
  pick: { result: PickResult | null; additive: boolean };
  hover: { elementId: string | null };
  cameraChange: CameraState;
  /** The viewer changed the projection by itself. */
  projectionChange: { projection: CameraState['projection'] };
  navHint: { kind: 'holdShiftToOrbit' };
  sectionEdit: { spec: SectionSpec; phase: 'drag' | 'end'; handle?: string };
  fpsStats: FpsStats;
  boxSelect: BoxSelectEvent;
  measureChange: { items: MeasureItem[] };
  /** Right click without dragging. Coordinates are client pixels. */
  contextMenu: { x: number; y: number; elementId: string | null };
  walkModeChange: { enabled: boolean };
}

export type ViewerEventName = keyof ViewerEvents;
export type Unsubscribe = () => void;

export interface ViewerAdapter {
  readonly id: string;
  readonly capabilities: ReadonlySet<ViewerCapability>;

  mount(container: HTMLElement): void;
  dispose(): void;

  loadModel(model: JnnModel): Promise<AdapterResult<{ elementCount: number; bounds: Bounds }>>;
  loadIfc?(
    file: ArrayBuffer | Uint8Array,
    name: string,
    onProgress?: (percent: number, status?: string) => void,
    options?: { append?: boolean; bypassCache?: boolean },
  ): Promise<AdapterResult<{ elementCount: number; bounds: Bounds; model?: JnnModel; fromCache?: boolean }>>;
  removeModel?(modelId: string): AdapterResult;
  /**
   * Shows the same models as another viewer, in the same place, without reading the files again.
   * Models that are here already stay; ones the other does not have are removed.
   */
  copyModelsFrom?(source: ViewerAdapter): Promise<AdapterResult>;
  /** While another view is being worked in, keys are not for this one. */
  setActive?(active: boolean): void;
  setModelVisibility?(modelId: string, visible: boolean): AdapterResult;
  fitToModel?(modelId: string): AdapterResult;
  /** `rotation`: measure along axes turned by this many degrees, as a section does. */
  getModelBounds(modelId?: string, rotation?: number): AdapterResult<Bounds>;

  select(ids: readonly string[]): AdapterResult;
  getProperties(
    id: string,
  ): AdapterResult<{ element: JnnElement; propertySets: PropertySet[] }> | Promise<AdapterResult<{ element: JnnElement; propertySets: PropertySet[] }>>;

  /** Property sets of many elements at once, for model-wide checks. */
  getPropertySets?(ids: readonly string[]): Promise<Map<string, PropertySet[]>>;
  /** Bounding boxes in model coordinates. Elements without geometry are left out. */
  getElementBoxes?(ids: readonly string[]): Promise<Map<string, Bounds>>;
  /** Bounds of some elements together, along axes turned by `rotation` degrees. Null without geometry. */
  getBoundsOf?(ids: readonly string[], rotation?: number): Promise<Bounds | null>;
  /** Triangle meshes in model coordinates. Elements without geometry are left out. */
  extractElementGeometries?(ids: readonly string[]): Promise<SerializedElementPayload[]>;

  setHidden(ids: readonly string[]): AdapterResult;
  /** Empty array clears isolation. */
  isolate(ids: readonly string[]): AdapterResult;

  fitToView(ids?: readonly string[]): AdapterResult;
  /**
   * Views face the building's own sides; `trueNorth` takes the axes of the file instead.
   * A view straight at a side is flat (orthographic) until the camera is turned away from it.
   */
  setViewPreset(preset: ViewPreset, options?: { animate?: boolean; trueNorth?: boolean }): AdapterResult;
  setCamera(camera: CameraState, animate?: boolean): AdapterResult;
  getCamera(): AdapterResult<CameraState>;
  setProjection(projection: CameraState['projection']): AdapterResult;
  setNavigationSettings?(s: NavigationSettings): AdapterResult;
  /** Tự xoay chậm quanh trục đứng. Tương tác của người dùng chỉ tạm dừng, không tắt. */
  setAutoRotate?(on: boolean): AdapterResult;
  /** Rotate camera around current pivot in radians. Used for ViewCube drag. */
  orbitBy?(deltaAzimuth: number, deltaPolar: number, animate?: boolean): AdapterResult;
  /**
   * Flat plan: orthographic, straight from above, rotation locked, left drag pans.
   * Leaving only unlocks the camera; the caller puts back the view it wants.
   * `rotation` (degrees) is the direction of the model that runs to the right on screen.
   * `camera`: a view of the plan to come back to; left out, the plan is framed whole.
   */
  setPlanMode?(on: boolean, rotation?: number, camera?: CameraState | null): AdapterResult;
  /**
   * Flat view from `direction` (from the target to the camera) of what the section leaves.
   */
  lookFrom?(direction: Vec3, animate?: boolean): AdapterResult;
  /** Locks the camera to the direction it has while a drawn section is open: dragging only moves the drawing. */
  setFlatSection?(on: boolean): AdapterResult;
  /** Point at height `z` under a client pixel. */
  screenToModel?(clientX: number, clientY: number, z: number): Vec3 | null;
  /** Point of a plane under a client pixel. */
  screenToPlane?(clientX: number, clientY: number, origin: Vec3, normal: Vec3): Vec3 | null;
  /**
   * Pixel of a point, relative to the container, and how far in front of the camera it is.
   * Null behind the camera.
   */
  modelToScreen?(point: Vec3): { x: number; y: number; depth: number; w: number } | null;
  /** Edges to snap to under a client pixel; `around` also of the elements next to it, which takes longer. */
  snapSceneAt?(clientX: number, clientY: number, around?: boolean): Promise<SnapScene>;
  /** True when a section takes a point away. */
  isPointClipped?(point: Vec3, tolerance?: number): boolean;
  /** Prepare camera controls for an orbit gesture (e.g. ViewCube drag). Sets orbit point to selection center if active. */
  beginOrbit?(): AdapterResult | void;

  setSection(spec: SectionSpec | null): AdapterResult;
  /** Moves the sides of the section box there is, while one is dragged. `setSection` follows to finish it. */
  previewSection?(spec: SectionSpec): void;
  setSectionFrameVisible?(visible: boolean): AdapterResult;

  /** Colour override; `null` clears highlights. Accepts array of IDs or Map of id->color. Colour is CSS hex. */
  highlight(ids: readonly string[] | Map<string, string> | null, color?: string): AdapterResult;
  /**
   * Colour of elements (id -> CSS hex) under selection, hover and highlights; the rest keep their
   * own material. `null`: none. Transparent materials stay transparent.
   */
  setElementColors?(colors: ReadonlyMap<string, string> | null): AdapterResult;
  /** Colour of selected elements, CSS hex. Elements under the cursor get a lighter one. */
  setSelectionColor?(color: string): AdapterResult;
  setXray(enabled: boolean): AdapterResult;
  setGridVisible?(visible: boolean): AdapterResult;
  setTheme(theme: 'light' | 'dark'): void;

  setMeasureTool?(tool: MeasureTool | null): AdapterResult;
  setMeasureSettings?(s: MeasureSettings): AdapterResult;
  clearMeasurements?(): AdapterResult;
  deleteMeasurement?(id: string): AdapterResult;
  setMeasurementsVisible?(visible: boolean): AdapterResult;
  cancelMeasureCreation?(): boolean;

  setWalkMode?(enabled: boolean): AdapterResult;
  isWalkMode?(): boolean;
  setWalkSpeed?(speed: number): void;

  captureScreenshot?(options?: {
    mimeType?: string;
    quality?: number;
    maxWidth?: number;
    maxHeight?: number;
  }): Promise<string | null>;

  /** Draws notes over screenshots; they are not part of the 3D scene. Coordinates in CSS pixels. */
  setScreenshotOverlay?(paint: ((ctx: CanvasRenderingContext2D) => void) | null): void;

  /** Screen-space position (CSS px, relative to the container) of an element's centre. */
  projectToScreen(id: string): AdapterResult<{ x: number; y: number; onScreen: boolean }>;

  on<K extends ViewerEventName>(event: K, handler: (payload: ViewerEvents[K]) => void): Unsubscribe;
}

/** Small typed event emitter adapters can reuse. */
export class Emitter<E> {
  private handlers = new Map<keyof E, Set<(p: never) => void>>();
  on<K extends keyof E>(event: K, handler: (payload: E[K]) => void): Unsubscribe {
    let set = this.handlers.get(event);
    if (!set) this.handlers.set(event, (set = new Set()));
    set.add(handler as (p: never) => void);
    return () => set!.delete(handler as (p: never) => void);
  }
  emit<K extends keyof E>(event: K, payload: E[K]): void {
    this.handlers.get(event)?.forEach((h) => (h as (p: E[K]) => void)(payload));
  }
  clear() {
    this.handlers.clear();
  }
}
