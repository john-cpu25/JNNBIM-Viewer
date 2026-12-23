/**
 * ThatOpenViewerAdapter — implementation of ViewerAdapter using That Open Engine
 * (@thatopen/components, @thatopen/fragments, web-ifc) for high-performance IFC rendering.
 *
 * Coordinates:
 * - Model coordinates in JNN/IFC use +Z up.
 * - That Open / Three.js scene uses +Y up.
 * - Transformation:
 *     toThree: (x, y, z) -> (x, z, -y)
 *     toModel: (x, y, z) -> (x, -z, y)
 */
import * as THREE from 'three';
import CameraControls from 'camera-controls';
import * as OBC from '@thatopen/components';
import * as OBCF from '@thatopen/components-front';
import * as WebIFC from 'web-ifc';
import * as FRAGS from '@thatopen/fragments';
import type { FragmentsModel } from '@thatopen/fragments';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { IDENTITY_TRANSFORM, type JnnElement, type JnnModel, type PropertySet } from '../domain/model';
import { center as boundsCenter, size as boundsSize, union as unionBounds } from '../domain/bounds';
import { tightTurnedBounds, turnedBox } from './turnedBounds';
import { ItemColors } from './itemColors';
import { isVisible, type VisibilityState } from '../domain/visibility';
import {
  mapIfcToJnnModel,
  parseItemPropertiesAndQuantities,
  parseSpatialStructure,
  withModelId,
  withStoreyHeights,
  type SpatialNode,
} from '../ifc/mapToJnn';
import { dropRedundantOpenings } from '../ifc/referenceView';
import { readProjectRotation } from '../ifc/projectRotation';
import { extractElementGeometry } from '../clash/geometry';
import type { SerializedElementPayload } from '../clash/clash.worker';
import { computeSha256, getCachedIfcModel, getIfcCacheStats, saveCachedIfcModel } from '../lib/ifcCache';
import {
  Emitter,
  fail,
  ok,
  okVoid,
  type AdapterResult,
  type Bounds,
  type CameraState,
  type PickResult,
  type SectionSpec,
  type Vec3,
  type ViewerAdapter,
  type ViewerCapability,
  type ViewerEvents,
  type ViewPreset,
  type NavigationSettings,
  DEFAULT_NAV,
  DEFAULT_MEASURE_SETTINGS,
  type MeasureItem,
  type MeasureSettings,
  type MeasureTool,
} from './ViewerAdapter';
import {
  baseMapping,
  boxSelectMode,
  choosePivot,
  DRAG_THRESHOLD_PX,
  frameBox,
  orbitPivotFor,
  intentOnDown,
  normalizeRect,
  orbitMapping,
  shouldReanchorOnShift,
  shouldUseHoverCache,
  worldUnitsPerPixel,
  usesPivotAnchoring,
  dollyToCursorFor,
  smoothTimeFor,
  autoRotateStep,
  shouldPauseAutoRotate,
  isPlanPolar,
  AUTO_ROTATE_LOD_INTERVAL_MS,
  type GestureIntent,
  type HoverCache,
} from './navigation';
import { createGroundGrid, groundGridSpec } from './groundGrid';
import { SectionGizmo, type HandleId } from './sectionGizmo';
import { axisDragParam, clampBox, snapValue } from './sectionMath';
import { convertMeasureValue } from '../lib/measure';

// Global patch for WebIFC 0.0.78 StreamMeshes signature mismatch
let webIfcPatched = false;
function patchWebIfcOnce() {
  if (webIfcPatched) return;
  webIfcPatched = true;
  const orig = WebIFC.IfcAPI.prototype.StreamMeshes;
  WebIFC.IfcAPI.prototype.StreamMeshes = function (
    modelID: number,
    expressIDs: number[],
    meshCallback: any,
    ...args: any[]
  ) {
    try {
      return (this as any).wasmModule.StreamMeshes(modelID, expressIDs, meshCallback);
    } catch {
      return orig.call(this, modelID, expressIDs, meshCallback, ...args);
    }
  };
}

const THEME_COLORS = {
  light: 0xeef0f2,
  dark: 0x15181c,
} as const;

const PRESET_DIRS: Record<ViewPreset, Vec3> = {
  iso: [1, -1, 0.8],
  top: [0, -0.0001, 1],
  bottom: [0, 0.0001, -1],
  front: [0, -1, 0],
  back: [0, 1, 0],
  left: [-1, 0, 0],
  right: [1, 0, 0],
  'top-front': [0, -1, 1],
  'top-back': [0, 1, 1],
  'top-left': [-1, 0, 1],
  'top-right': [1, 0, 1],
  'bottom-front': [0, -1, -1],
  'bottom-back': [0, 1, -1],
  'bottom-left': [-1, 0, -1],
  'bottom-right': [1, 0, -1],
  'front-left': [-1, -1, 0],
  'front-right': [1, -1, 0],
  'back-left': [-1, 1, 0],
  'back-right': [1, 1, 0],
  'top-front-left': [-1, -1, 1],
  'top-front-right': [1, -1, 1],
  'top-back-left': [-1, 1, 1],
  'top-back-right': [1, 1, 1],
  'bottom-front-left': [-1, -1, -1],
  'bottom-front-right': [1, -1, -1],
  'bottom-back-left': [-1, 1, -1],
  'bottom-back-right': [1, 1, -1],
};

const toThree = (p: Vec3): THREE.Vector3 => new THREE.Vector3(p[0], p[2], -p[1]);
const toModel = (v: THREE.Vector3): Vec3 => [v.x, -v.z, v.y];
const UP = new THREE.Vector3(0, 1, 0);
/** Scene vector of a model vector given along axes turned by `degrees` about the vertical. */
const turnedToThree = (p: Vec3, degrees = 0): THREE.Vector3 =>
  toThree(p).applyAxisAngle(UP, THREE.MathUtils.degToRad(degrees));
const boundsToBox = (b: Bounds): THREE.Box3 => new THREE.Box3().setFromPoints([toThree(b.min), toThree(b.max)]);
const boxToModelBounds = (b: THREE.Box3): Bounds => ({
  min: [b.min.x, -b.max.z, b.min.y],
  max: [b.max.x, -b.min.z, b.max.y],
});
/** toModel() on a list of vertices: (x, y, z) -> (x, -z, y). */
const sceneToModelInPlace = (p: Float32Array): void => {
  for (let i = 0; i < p.length; i += 3) {
    const y = p[i + 1]!;
    p[i + 1] = -p[i + 2]!;
    p[i + 2] = y;
  }
};

const FACE_PRESETS: ReadonlySet<ViewPreset> = new Set(['top', 'bottom', 'front', 'back', 'left', 'right']);

/** Framed while no model is open. */
const DEFAULT_BOX = new THREE.Box3(new THREE.Vector3(-8, 0, -8), new THREE.Vector3(8, 8, 8));

const PROPERTY_QUERY = {
  attributesDefault: true,
  relations: {
    IsDefinedBy: {
      attributes: true,
      relations: {
        HasProperties: { attributes: true, relations: false },
        Quantities: { attributes: true, relations: false },
      },
    },
  },
};

export class ThatOpenViewerAdapter implements ViewerAdapter {
  readonly id = 'thatopen';
  readonly capabilities: ReadonlySet<ViewerCapability> = new Set<ViewerCapability>([
    'loadModel',
    'loadIfc',
    'fitToView',
    'camera',
    'getProperties',
    'select',
    'visibility',
    'isolate',
    'highlight',
    'xray',
    'sectionPlane',
    'sectionBox',
    'measure',
    'walk',
    'autoRotate',
    'plan',
  ]);

  private readonly events = new Emitter<ViewerEvents>();
  private components: OBC.Components | null = null;
  private world: (OBC.SimpleWorld<OBC.SimpleScene, OBC.OrthoPerspectiveCamera, OBC.SimpleRenderer>) | null = null;
  private fragments: OBC.FragmentsManager | null = null;
  private ifcLoader: OBC.IfcLoader | null = null;
  private activeModel: FragmentsModel | null = null;
  private modelsMap = new Map<
    string,
    { model: FragmentsModel; jnnModel: JnnModel; turned?: { rotation: number; bounds: Bounds } }
  >();
  private modelBounds: Bounds | null = null;
  private parsedModel: JnnModel | null = null;
  private propertiesCache = new Map<string, { element: JnnElement; propertySets: PropertySet[] }>();
  private disposed = false;
  private initializedPromise: Promise<void> | null = null;
  private currentProjection: CameraState['projection'] = 'perspective';

  private currentMeasureTool: MeasureTool | null = null;
  private measureSettings: MeasureSettings = structuredClone(DEFAULT_MEASURE_SETTINGS);
  private lengthMeasurer: OBCF.LengthMeasurement | null = null;
  private angleMeasurer: OBCF.AngleMeasurement | null = null;
  private areaMeasurer: OBCF.AreaMeasurement | null = null;
  private volumeMeasurer: OBCF.VolumeMeasurement | null = null;
  private volumeCache = new Map<string, number>();
  private currentTheme: 'light' | 'dark' = 'dark';
  private walkMode = false;
  private walkSpeed = 3.0;
  private walkActiveKeys = new Set<string>();
  private walkRaf = 0;
  private lastWalkTime = 0;

  private selection = new Set<string>();
  private visibility: VisibilityState = { hidden: new Set(), isolated: new Set() };
  private activeHighlightStyles = new Set<string>();
  /** Colours of setElementColors(), per model id. */
  private elementColors = new Map<string, Map<number, string>>();
  private readonly itemColors = new ItemColors();
  private xray = false;
  private highlighter: OBCF.Highlighter | null = null;
  private pointerDown: { x: number; y: number } | null = null;
  private lastHoverAt = 0;
  private hovered: string | null = null;
  private boundCanvas: HTMLCanvasElement | null = null;
  private boundContainer: HTMLElement | null = null;
  private gesture: {
    intent: GestureIntent;
    x: number;
    y: number;
    currentX: number;
    currentY: number;
    button: number;
    pointerId: number;
  } | null = null;
  private lastMiddleDown = 0;

  private clipPlanes: THREE.Plane[] = [];
  private gridHelper: THREE.GridHelper | null = null;
  private gridVisible = true;
  private isolatedBounds: THREE.Box3 | null = null;
  private isolatedBoundsReq = 0;
  private lastWheelAt = 0;
  private planMode = false;
  private planRotation = 0;
  /** Orthographic only because the camera looks straight at a side; turning away gives perspective back. */
  private faceView = false;
  private projectionSwitch: { target: string; done: Promise<void> } | null = null;
  private nav: NavigationSettings = structuredClone(DEFAULT_NAV);
  private anchorRequestId = 0;
  private userControlling = false;
  /** Setting tự xoay (chỉ nút trên UI đổi được). */
  private autoRotateOn = false;
  private autoRotateRaf: number | null = null;
  private autoRotateLastT = 0;
  /** true khi frame trước thực sự đã xoay (không bị tạm dừng). */
  private autoRotateActive = false;
  private autoRotateLastLod = 0;
  /** Camera đang chạy animation có chủ đích (fit, view preset, ViewCube, góc nhìn đã lưu…). */
  private cameraAnimating = false;
  private cameraAnimTimer: ReturnType<typeof setTimeout> | null = null;
  private selectionCenter: THREE.Vector3 | null = null;
  private selectionCenterReq = 0;
  private raycastInFlight = false;
  private pendingRaycast: { ndc: THREE.Vector2; id: number } | null = null;
  public raycastCount = 0;
  public gestureRaycastCount = 0;
  private lastHover: HoverCache | null = null;
  private pivotMesh: THREE.Mesh | null = null;
  private readonly pivotMaterial = new THREE.MeshBasicMaterial({
    color: 0xf08c2e,
    depthTest: false,
    transparent: true,
    opacity: 0.9,
  });
  private pivotFadeRaf: number | null = null;
  private cameraChangeRaf: number | null = null;
  private fpsDeltas: number[] = [];
  private fpsRafId: number | null = null;
  private fpsLastTime = 0;
  private sectionHelper: THREE.Object3D | null = null;
  private sectionGizmo: SectionGizmo | null = null;
  private sectionFrameVisible = true;
  private currentSection: SectionSpec | null = null;
  private pendingFastSpec: SectionSpec | null = null;
  private sectionFastRafId: number | null = null;
  private lastPlaneClickTime = 0;
  private gizmoDrag: {
    handle: HandleId;
    pointerId: number;
    t0: number | null;
    v0: number;
    p0: THREE.Vector3;
    d: THREE.Vector3;
    axisIdx: 0 | 1 | 2;
    side: 'min' | 'max';
    startSpec: SectionSpec;
  } | null = null;
  private clipStyler: OBCF.ClipStyler | null = null;
  private sectionCaps: OBCF.ClipEdges[] = [];
  private sectionCapsTimer: ReturnType<typeof setTimeout> | null = null;
  private lastCachePromise: Promise<void> | null = null;

  async waitForCache(): Promise<void> {
    if (this.lastCachePromise) {
      await this.lastCachePromise;
    }
  }

  async getCacheStats(): Promise<any> {
    return getIfcCacheStats();
  }

  /**
   * Gọi ngay trước mọi lần di chuyển camera có chủ đích (fit, view preset, setCamera…).
   * Ngoài việc reset focal offset, nó đánh dấu camera đang animation để tự xoay tạm dừng
   * cho đến khi camera `rest` (hoặc tối đa 1,5 giây).
   */
  private resetPivotOffset() {
    this.world?.camera.controls.setFocalOffset(0, 0, 0, false);
    this.markCameraAnimating();
  }

  private markCameraAnimating(ms = 1500) {
    this.cameraAnimating = true;
    if (this.cameraAnimTimer) clearTimeout(this.cameraAnimTimer);
    this.cameraAnimTimer = setTimeout(() => {
      this.cameraAnimating = false;
      this.cameraAnimTimer = null;
    }, ms);
  }

  private clearCameraAnimating() {
    this.cameraAnimating = false;
    if (this.cameraAnimTimer) {
      clearTimeout(this.cameraAnimTimer);
      this.cameraAnimTimer = null;
    }
  }

  /**
   * Đưa tâm xoay về đúng tâm màn hình mà không làm khung nhìn nhảy:
   * bỏ focal offset (do preset Revit/Cổ điển để lại) và đặt target trên trục nhìn.
   */
  private recenterOrbitOnView(depth?: number) {
    if (!this.world) return;
    const c = this.world.camera.controls;
    if (depth === undefined && !this.hasFocalOffset()) return;
    const cam = this.world.camera.three;
    const pos = cam.position.clone();
    const dir = new THREE.Vector3();
    cam.getWorldDirection(dir);
    const target = pos.clone().addScaledVector(dir, Math.max(depth ?? c.distance, c.minDistance));
    c.setFocalOffset(0, 0, 0, false);
    c.setLookAt(pos.x, pos.y, pos.z, target.x, target.y, target.z, false);
    // Let the controls record the new distance now; otherwise the next wheel step counts it as zoom.
    c.update(0);
  }

  private hasFocalOffset(): boolean {
    const offset = this.world?.camera.controls.getFocalOffset?.(new THREE.Vector3());
    return !!offset && offset.lengthSq() >= 1e-12;
  }

  private isOnScreen(point: THREE.Vector3): boolean {
    if (!this.world) return false;
    const v = point.clone().project(this.world.camera.three);
    return v.z > -1 && v.z < 1 && Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1;
  }

  /** Angle of the building to the axes of its file, taken from the first model. */
  private buildingRotation(): number {
    return this.modelsMap.values().next().value?.jnnModel.projectRotation ?? 0;
  }

  /** Bounds of the visible models along axes turned by `rotation` degrees. */
  private visibleModelBounds(rotation: number): Bounds | null {
    const parts: Bounds[] = [];
    for (const { model, turned } of this.modelsMap.values()) {
      if (!model.object.visible || !model.box || model.box.isEmpty()) continue;
      model.object.updateMatrixWorld?.(true);
      parts.push(rotation && turned?.rotation === rotation ? turned.bounds : turnedBox(boxToModelBounds(model.box), rotation));
    }
    return parts.length > 0 ? parts.reduce(unionBounds) : null;
  }

  /** Bounds of the models as a section with this rotation measures them. */
  private boundsIn(rotation = 0): Bounds | null {
    if (!rotation) return this.modelBounds;
    return this.visibleModelBounds(rotation) ?? (this.modelBounds && turnedBox(this.modelBounds, rotation));
  }

  /** Measures models along the building's axes; the box That Open keeps follows the file's axes. */
  private async measureTurnedBounds(): Promise<void> {
    const rotation = this.buildingRotation();
    if (!rotation) return;
    for (const entry of [...this.modelsMap.values()]) {
      if (entry.turned?.rotation === rotation) continue;
      try {
        const bounds = await this.tightBounds(entry.model, await entry.model.getItemsIdsWithGeometry(), rotation);
        if (bounds) entry.turned = { rotation, bounds };
      } catch (err) {
        console.warn('Measuring the model along the building axes failed:', err);
      }
    }
  }

  private async tightBounds(model: FragmentsModel, localIds: number[], rotation: number): Promise<Bounds | null> {
    const boxes = await model.getBoxes(localIds);
    return tightTurnedBounds(
      localIds.map((_, i) => (boxes[i] && !boxes[i].isEmpty() ? boxToModelBounds(boxes[i]) : null)),
      rotation,
      async (indices) => {
        const indexOf = new Map(indices.map((i) => [localIds[i]!, i]));
        const out = new Map<number, ArrayLike<number>>();
        for (const { localId, positions } of await extractElementGeometry(model, [...indexOf.keys()])) {
          sceneToModelInPlace(positions);
          out.set(indexOf.get(localId)!, positions);
        }
        return out;
      },
    );
  }

  /**
   * What the user can see: isolated elements or whole models, cut by the section box.
   * The box lies along axes turned by `rotation` degrees, which keeps it close to the building.
   */
  private visibleFrame(): { box: THREE.Box3; rotation: number } | null {
    const section = this.currentSection?.kind === 'box' ? this.currentSection : null;
    const rotation = section ? (section.rotation ?? 0) : this.isolatedBounds ? 0 : this.buildingRotation();
    const bounds = this.isolatedBounds
      ? turnedBox(boxToModelBounds(this.isolatedBounds), rotation)
      : this.visibleModelBounds(rotation);
    if (!bounds) return null;
    const box = boundsToBox(bounds);
    const cut = section && box.clone().intersect(boundsToBox(section));
    return { box: cut && !cut.isEmpty() ? cut : box, rotation };
  }

  private visibleCenter(): THREE.Vector3 | null {
    const frame = this.visibleFrame();
    return frame && frame.box.getCenter(new THREE.Vector3()).applyAxisAngle(UP, THREE.MathUtils.degToRad(frame.rotation));
  }

  private async refreshIsolatedBounds(): Promise<void> {
    const req = ++this.isolatedBoundsReq;
    this.isolatedBounds = null;
    if (this.visibility.isolated.size === 0) return;
    const box = await this.mergedBoxOf([...this.visibility.isolated]);
    if (req === this.isolatedBoundsReq && !this.disposed) this.isolatedBounds = box;
  }

  /** Last point of the model hovered by the mouse, if it is still under the cursor. */
  private hoverPointAt(clientX: number, clientY: number): THREE.Vector3 | null {
    const dom = this.world?.renderer?.three?.domElement;
    if (!this.lastHover || !this.world || !dom) return null;
    const rect = dom.getBoundingClientRect();
    const v = this.lastHover.point.clone().project(this.world.camera.three);
    if (v.z >= 1) return null;
    const x = rect.left + ((v.x + 1) / 2) * rect.width;
    const y = rect.top + ((1 - v.y) / 2) * rect.height;
    return Math.hypot(x - clientX, y - clientY) <= 6 ? this.lastHover.point : null;
  }

  /**
   * Preset 'autodesk': before a pan or a zoom, put the camera target back on the view
   * axis and at the depth of what is under the cursor. The view does not move, but the
   * pan then follows the cursor and the zoom closes in on that surface.
   */
  private alignTargetToCursor(clientX: number, clientY: number) {
    if (!this.world || this.nav.preset !== 'autodesk') return;
    if (this.currentProjection === 'orthographic') {
      this.recenterOrbitOnView();
      return;
    }
    const cam = this.world.camera.three;
    const dir = cam.getWorldDirection(new THREE.Vector3());
    const point =
      this.hoverPointAt(clientX, clientY)?.clone() ?? this.visibleCenter() ?? null;
    const depth = point ? point.sub(cam.position).dot(dir) : 0;
    this.recenterOrbitOnView(depth > 0 ? depth : undefined);
  }

  private onNavWheel = (ev: WheelEvent) => {
    const now = performance.now();
    const newGesture = now - this.lastWheelAt > 300;
    this.lastWheelAt = now;
    if (newGesture) this.alignTargetToCursor(ev.clientX, ev.clientY);
  };

  private onNavContextMenu = (ev: MouseEvent) => {
    ev.preventDefault();
  };

  private onNavDoubleClick = async (ev: MouseEvent) => {
    if (ev.button !== 0 || this.currentMeasureTool || this.walkMode || !this.world) return;
    if (this.sectionGizmo?.visible && this.sectionGizmo.hitTest(this.toNdc(ev.clientX, ev.clientY), this.world.camera.three)) {
      return;
    }
    const hit = await this.pickAt(ev.clientX, ev.clientY);
    if (hit && !this.disposed) this.fitToView([hit.elementId]);
  };

  private applyMouseMapping(orbiting: boolean) {
    if (!this.world) return;
    const c = this.world.camera.controls;
    const base = baseMapping(this.nav.preset, this.currentProjection === 'orthographic');
    const m = orbiting ? orbitMapping(base) : base;
    c.mouseButtons.left = this.planMode ? CameraControls.ACTION.TRUCK : m.left;
    c.mouseButtons.middle = m.middle;
    c.mouseButtons.right = m.right;
    c.mouseButtons.wheel = m.wheel;
    if (c.touches) c.touches.one = this.planMode ? CameraControls.ACTION.TOUCH_TRUCK : CameraControls.ACTION.TOUCH_ROTATE;
  }

  private configureControls() {
    if (!this.world) return;
    const c = this.world.camera.controls;
    c.azimuthRotateSpeed = this.nav.rotateSpeed;
    c.polarRotateSpeed = this.nav.rotateSpeed;
    c.dollySpeed = this.nav.zoomSpeed;
    c.truckSpeed = 2.0;
    c.smoothTime = smoothTimeFor(this.nav.preset);
    c.draggingSmoothTime = 0.05;
    c.dollyToCursor = dollyToCursorFor(this.nav.preset);
    c.infinityDolly = true;
    c.maxDistance = Infinity;
    // A flat view takes its size from where the camera stood. From right in front of a wall that is
    // half a metre, and the default limit (0.01) then stops the zoom out before the building fits.
    c.minZoom = 1e-6;
    this.applyMouseMapping(false);
  }

  private onAuxClick = (e: MouseEvent) => {
    if (e.button === 1) e.preventDefault();
  };

  private onNavPointerDown = (ev: PointerEvent) => {
    if (ev.pointerType === 'touch') {
      if (!this.planMode) this.anchorPivotAt(ev.clientX, ev.clientY);
      return;
    }

    // Gizmo handle interaction on section box or plane
    if (this.sectionGizmo?.visible && ev.button === 0 && this.world && this.currentSection) {
      const ndc = this.toNdc(ev.clientX, ev.clientY);
      const handle = this.sectionGizmo.hitTest(ndc, this.world.camera.three);
      if (handle) {
        if (handle === 'plane') {
          const now = performance.now();
          if (now - this.lastPlaneClickTime < 300) {
            this.lastPlaneClickTime = 0;
            if (this.currentSection.kind === 'plane') {
              const flippedSpec: SectionSpec = {
                ...this.currentSection,
                flipped: !this.currentSection.flipped,
              };
              this.setSection(flippedSpec);
              this.events.emit('sectionEdit', { spec: flippedSpec, phase: 'end' });
              ev.stopImmediatePropagation();
              ev.preventDefault();
              return;
            }
          }
          this.lastPlaneClickTime = now;
        }

        ev.stopImmediatePropagation();
        ev.preventDefault();
        try {
          this.boundContainer?.setPointerCapture(ev.pointerId);
        } catch {}
        this.world.camera.controls.enabled = false;
        this.pointerDown = null;
        this.sectionGizmo.setActive(handle);

        const cam = this.world.camera.three;
        const raycaster = new THREE.Raycaster();
        raycaster.setFromCamera(ndc, cam);

        if (this.currentSection.kind === 'box' && handle !== 'plane') {
          const [axisName, sideName] = handle.split('-') as ['x' | 'y' | 'z', 'min' | 'max'];
          const axisIdx = axisName === 'x' ? 0 : axisName === 'y' ? 1 : 2;
          const v0 = this.currentSection[sideName][axisIdx];
          const unitModel: Vec3 = axisName === 'x' ? [1, 0, 0] : axisName === 'y' ? [0, 1, 0] : [0, 0, 1];
          const d = turnedToThree(unitModel, this.currentSection.rotation).normalize();
          const min = this.currentSection.min;
          const max = this.currentSection.max;
          const midX = (min[0] + max[0]) / 2;
          const midY = (min[1] + max[1]) / 2;
          const midZ = (min[2] + max[2]) / 2;
          const posModel: Vec3 = [
            axisName === 'x' ? this.currentSection[sideName][0] : midX,
            axisName === 'y' ? this.currentSection[sideName][1] : midY,
            axisName === 'z' ? this.currentSection[sideName][2] : midZ,
          ];
          const p0 = turnedToThree(posModel, this.currentSection.rotation);
          const t0 = axisDragParam(raycaster.ray.origin, raycaster.ray.direction, p0, d);

          this.gizmoDrag = {
            handle,
            pointerId: ev.pointerId,
            t0,
            v0,
            p0,
            d,
            axisIdx,
            side: sideName,
            startSpec: structuredClone(this.currentSection),
          };
        } else if (this.currentSection.kind === 'plane' && handle === 'plane') {
          const axisName = this.currentSection.axis;
          const axisIdx = axisName === 'x' ? 0 : axisName === 'y' ? 1 : 2;
          const v0 = this.currentSection.offset;
          const unitModel: Vec3 = axisName === 'x' ? [1, 0, 0] : axisName === 'y' ? [0, 1, 0] : [0, 0, 1];
          const d = turnedToThree(unitModel, this.currentSection.rotation).normalize();
          const bounds = this.boundsIn(this.currentSection.rotation) ?? { min: [-25, -25, -10], max: [25, 25, 25] };
          const midX = (bounds.min[0] + bounds.max[0]) / 2;
          const midY = (bounds.min[1] + bounds.max[1]) / 2;
          const midZ = (bounds.min[2] + bounds.max[2]) / 2;
          const posModel: Vec3 =
            axisName === 'x' ? [v0, midY, midZ] : axisName === 'y' ? [midX, v0, midZ] : [midX, midY, v0];
          const p0 = turnedToThree(posModel, this.currentSection.rotation);
          const t0 = axisDragParam(raycaster.ray.origin, raycaster.ray.direction, p0, d);

          this.gizmoDrag = {
            handle,
            pointerId: ev.pointerId,
            t0,
            v0,
            p0,
            d,
            axisIdx,
            side: 'max',
            startSpec: structuredClone(this.currentSection),
          };
        }
        return;
      }
    }

    // Double-click middle mouse -> Fit All
    if (ev.button === 1) {
      const now = performance.now();
      if (now - this.lastMiddleDown < 300) {
        this.fitToView();
        this.lastMiddleDown = 0;
        ev.preventDefault();
        return;
      }
      this.lastMiddleDown = now;
      ev.preventDefault();
    }

    if (this.walkMode) {
      this.gesture = null;
      return;
    }

    const intent = this.planMode
      ? ev.button === 0 && (ev.ctrlKey || ev.metaKey)
        ? 'none'
        : 'pan'
      : this.nav.preset === 'classic' && (ev.altKey || ev.ctrlKey) && ev.button === 0
        ? 'none'
        : intentOnDown(this.nav.preset, ev.button, ev.shiftKey, ev.ctrlKey || ev.metaKey);
    this.gesture = {
      intent,
      x: ev.clientX,
      y: ev.clientY,
      currentX: ev.clientX,
      currentY: ev.clientY,
      button: ev.button,
      pointerId: ev.pointerId,
    };
    this.applyMouseMapping(false);
    if ((this.planMode ? intent === 'none' : this.nav.preset === 'standard' && ev.button === 0 && intent !== 'orbit') && this.world) {
      // Ctrl + kéo trái = kéo khung chọn: camera không được xoay theo.
      this.world.camera.controls.mouseButtons.left = CameraControls.ACTION.NONE;
    }
    if (this.nav.preset === 'autodesk') {
      if (intent === 'pan') this.alignTargetToCursor(ev.clientX, ev.clientY);
      else if (intent === 'orbit-pending' && !this.hoverPointAt(ev.clientX, ev.clientY)) {
        void this.pickAt(ev.clientX, ev.clientY).then((hit) => this.rememberHover(hit, ev.clientX, ev.clientY));
      }
    } else if (intent === 'orbit-pending') {
      this.anchorPivotAt(ev.clientX, ev.clientY);
    }
  };

  private onNavPointerMove = (ev: PointerEvent) => {
    if (this.gizmoDrag) {
      if (ev.pointerId !== this.gizmoDrag.pointerId) return;
      ev.stopImmediatePropagation();
      ev.preventDefault();

      if (!this.world) return;
      const ndc = this.toNdc(ev.clientX, ev.clientY);
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(ndc, this.world.camera.three);

      const t1 = axisDragParam(raycaster.ray.origin, raycaster.ray.direction, this.gizmoDrag.p0, this.gizmoDrag.d);
      if (t1 === null) return;
      if (this.gizmoDrag.t0 === null) {
        this.gizmoDrag.t0 = t1;
        return;
      }
      const deltaT = t1 - this.gizmoDrag.t0;
      const step = ev.altKey ? 0 : ev.shiftKey ? 0.01 : 0.1;
      const rawVal = this.gizmoDrag.v0 + deltaT;
      const newVal = snapValue(rawVal, step);

        if (this.gizmoDrag.startSpec.kind === 'box') {
          const min = [...this.gizmoDrag.startSpec.min] as Vec3;
          const max = [...this.gizmoDrag.startSpec.max] as Vec3;
          const limits = this.boundsIn(this.gizmoDrag.startSpec.rotation) ?? {
            min: [-50, -50, -20],
            max: [50, 50, 50],
          };
          const clampedVal = clampBox(
            min,
            max,
            this.gizmoDrag.axisIdx,
            this.gizmoDrag.side,
            newVal,
            limits,
            0.1,
          );
          if (this.gizmoDrag.side === 'min') {
            min[this.gizmoDrag.axisIdx] = clampedVal;
          } else {
            max[this.gizmoDrag.axisIdx] = clampedVal;
          }
          const nextSpec: SectionSpec = {
            ...this.gizmoDrag.startSpec,
            min,
            max,
          };
          this.applySectionPlanesFast(nextSpec);
          this.events.emit('sectionEdit', { spec: nextSpec, phase: 'drag', handle: this.gizmoDrag.handle });
        } else if (this.gizmoDrag.startSpec.kind === 'plane') {
          const nextSpec: SectionSpec = {
            ...this.gizmoDrag.startSpec,
            offset: newVal,
          };
          this.applySectionPlanesFast(nextSpec);
          this.events.emit('sectionEdit', { spec: nextSpec, phase: 'drag', handle: this.gizmoDrag.handle });
        }
      return;
    }

    if (this.sectionGizmo?.visible && ev.buttons === 0 && this.world) {
      const ndc = this.toNdc(ev.clientX, ev.clientY);
      const hoverHandle = this.sectionGizmo.hitTest(ndc, this.world.camera.three);
      this.sectionGizmo.setHover(hoverHandle);
      if (this.boundContainer) {
        this.boundContainer.style.cursor = hoverHandle ? 'pointer' : '';
      }
    }

    const g = this.gesture;
    if (!g || ev.pointerId !== g.pointerId) return;
    g.currentX = ev.clientX;
    g.currentY = ev.clientY;
    const moved = Math.hypot(ev.clientX - g.x, ev.clientY - g.y);
    if (g.intent === 'orbit-pending' && moved > DRAG_THRESHOLD_PX) {
      g.intent = 'orbit';
      if (this.nav.preset === 'autodesk') this.anchorPivotAt(g.x, g.y);
      this.applyMouseMapping(true);
    }
    if (this.currentMeasureTool || this.walkMode) return;
    if (g.button === 0 && (g.intent === 'none' || g.intent === 'box-select') && moved > DRAG_THRESHOLD_PX) {
      g.intent = 'box-select';
      const mode = boxSelectMode({ x: g.x, y: g.y }, { x: ev.clientX, y: ev.clientY });
      this.events.emit('boxSelect', {
        phase: 'drag',
        start: { x: g.x, y: g.y },
        current: { x: ev.clientX, y: ev.clientY },
        mode,
      });
    }
  };

  private onNavPointerUp = (ev: PointerEvent) => {
    if (this.gizmoDrag && ev.pointerId === this.gizmoDrag.pointerId) {
      ev.stopImmediatePropagation();
      ev.preventDefault();
      try {
        this.boundContainer?.releasePointerCapture(ev.pointerId);
      } catch {}
      if (this.world) {
        this.world.camera.controls.enabled = true;
      }
      if (this.sectionFastRafId !== null) {
        cancelAnimationFrame(this.sectionFastRafId);
        this.sectionFastRafId = null;
      }
      this.pendingFastSpec = null;
      this.sectionGizmo?.setActive(null);
      const finalSpec = this.currentSection;
      this.gizmoDrag = null;
      if (finalSpec) {
        this.setSection(finalSpec, true);
        this.events.emit('sectionEdit', { spec: finalSpec, phase: 'end' });
      }
      return;
    }

    if (this.walkMode) {
      return;
    }

    if (this.gesture?.pointerId !== ev.pointerId) return;
    const g = this.gesture;
    this.gesture = null;
    this.applyMouseMapping(false);

    if (g.button === 2 && !this.currentMeasureTool && Math.hypot(ev.clientX - g.x, ev.clientY - g.y) <= 5) {
      const { clientX: x, clientY: y } = ev;
      void this.pickAt(x, y).then((hit) => {
        if (!this.disposed) this.events.emit('contextMenu', { x, y, elementId: hit?.elementId ?? null });
      });
      return;
    }

    if (g.intent === 'box-select') {
      const moved = Math.hypot(ev.clientX - g.x, ev.clientY - g.y);
      if (moved > DRAG_THRESHOLD_PX) {
        void this.handleBoxSelect(g.x, g.y, ev.clientX, ev.clientY, ev.ctrlKey || ev.metaKey);
        return;
      }
    }
  };

  private async handleBoxSelect(
    startX: number,
    startY: number,
    endX: number,
    endY: number,
    additive: boolean,
  ): Promise<void> {
    const { minX, minY, maxX, maxY, mode } = normalizeRect(
      { x: startX, y: startY },
      { x: endX, y: endY },
    );

    const allSelectedIds: string[] = [];
    if (this.world && this.world.camera && this.world.renderer) {
      const dom = this.world.renderer.three.domElement;
      const camera = this.world.camera.three as any;

      for (const entry of this.modelsMap.values()) {
        if (!entry.model || !entry.model.object.visible) continue;
        if (typeof (entry.model as any).rectangleRaycast === 'function') {
          try {
            const res = await (entry.model as any).rectangleRaycast({
              camera,
              dom,
              topLeft: new THREE.Vector2(minX, minY),
              bottomRight: new THREE.Vector2(maxX, maxY),
              fullyIncluded: mode === 'window',
            });
            if (res && res.localIds && Array.isArray(res.localIds)) {
              for (const localId of res.localIds) {
                const elementId = `${entry.jnnModel.modelId}:${localId}`;
                if (!isVisible(elementId, this.visibility)) continue;
                allSelectedIds.push(elementId);
              }
            }
          } catch (err) {
            console.warn('rectangleRaycast failed:', err);
          }
        }
      }
    }

    this.events.emit('boxSelect', {
      phase: 'end',
      ids: allSelectedIds,
      additive,
    });
  }

  private onWindowKeyDown = (ev: KeyboardEvent) => {
    if (this.currentMeasureTool) {
      if (ev.key === 'Enter') {
        if (this.currentMeasureTool === 'area') {
          this.areaMeasurer?.endCreation();
          this.emitMeasureChange();
        } else if (this.currentMeasureTool === 'volume') {
          this.volumeMeasurer?.endCreation();
          this.emitMeasureChange();
        }
        return;
      }
      if (ev.key === 'Delete') {
        const m = this.currentMeasurer;
        if (m) {
          (m as any).delete?.();
          this.emitMeasureChange();
        }
        return;
      }
    }
    if (ev.key !== 'Shift') return;
    if (!usesPivotAnchoring(this.nav.preset)) return;
    if (this.planMode || !shouldReanchorOnShift(ev.repeat, this.gesture)) return;
    const g = this.gesture!;
    g.intent = 'orbit';
    this.applyMouseMapping(true);
    const targetX = g.currentX ?? g.x;
    const targetY = g.currentY ?? g.y;
    this.anchorPivotAt(targetX, targetY);
  };

  private onWindowKeyUp = (ev: KeyboardEvent) => {
    if (ev.key !== 'Shift') return;
    if (this.planMode || !usesPivotAnchoring(this.nav.preset)) return;
    const g = this.gesture;
    if (!g || (g.button !== 0 && g.button !== 1)) return;
    if (this.nav.preset === 'revit') {
      g.intent = g.button === 1 ? 'pan' : 'none';
      this.applyMouseMapping(false);
    } else if (g.button === 1) {
      g.intent = 'pan';
      this.applyMouseMapping(false);
    }
  };

  private onControlsStart = () => {
    this.userControlling = true;
  };

  private onControlsEnd = () => {
    this.userControlling = false;
    // Chờ quán tính sau khi thả chuột lắng xuống (`rest`) rồi tự xoay mới chạy tiếp.
    if (this.autoRotateOn) this.markCameraAnimating(800);
  };

  private onControlsUpdate = () => {
    if (this.userControlling || !this.fragments) return;
    if (this.autoRotateActive) {
      // Tự xoay đổi camera mỗi frame: KHÔNG update fragments mỗi frame (gây khựng, xem v0.4.1).
      const now = performance.now();
      if (now - this.autoRotateLastLod < AUTO_ROTATE_LOD_INTERVAL_MS) return;
      this.autoRotateLastLod = now;
    }
    this.fragments.core.update();
  };

  private onControlsRest = () => {
    this.clearCameraAnimating();
    if (!this.userControlling && !this.autoRotateActive && this.fragments) {
      this.fragments.core.update(true);
    }
  };

  /* ---------------------------------------------------------------- */
  /* Tự xoay                                                           */
  /* ---------------------------------------------------------------- */

  setAutoRotate(on: boolean): AdapterResult {
    this.autoRotateOn = on;
    if (on) {
      if (this.autoRotateRaf === null && !this.disposed) {
        this.autoRotateLastT = performance.now();
        this.autoRotateRaf = requestAnimationFrame(this.autoRotateTick);
      }
    } else {
      this.stopAutoRotateLoop();
    }
    return okVoid;
  }

  isAutoRotating(): boolean {
    return this.autoRotateActive;
  }

  private stopAutoRotateLoop() {
    if (this.autoRotateRaf !== null) {
      cancelAnimationFrame(this.autoRotateRaf);
      this.autoRotateRaf = null;
    }
    this.setAutoRotateActive(false);
  }

  private setAutoRotateActive(active: boolean) {
    if (this.autoRotateActive === active) return;
    this.autoRotateActive = active;
    if (active) {
      if (this.nav.preset === 'autodesk' && this.world) {
        // Turn around what is visible, not around the last orbit pivot.
        const center = this.visibleCenter();
        if (center && this.isOnScreen(center)) OBC.setOrbitPoint(this.world.camera.controls, center);
      }
      this.autoRotateLastLod = performance.now();
    } else if (!this.userControlling && this.fragments && !this.disposed) {
      // Dừng / tạm dừng: cập nhật LOD đầy đủ một lần.
      this.fragments.core.update(true);
    }
  }

  private autoRotatePaused(): boolean {
    const controls = this.world?.camera.controls;
    return shouldPauseAutoRotate({
      userControlling: this.userControlling,
      gestureActive: this.gesture !== null,
      gizmoDrag: this.gizmoDrag !== null,
      walkMode: this.walkMode,
      measureTool: this.currentMeasureTool !== null,
      cameraAnimating: this.cameraAnimating,
      documentHidden: typeof document !== 'undefined' && document.hidden,
      hasModel: this.modelsMap.size > 0,
      orthoPlanView:
        // A flat view of a side would be lost by turning.
        this.faceView || (this.currentProjection === 'orthographic' && !!controls && isPlanPolar(controls.polarAngle)),
    });
  }

  private autoRotateTick = (now: number) => {
    this.autoRotateRaf = null;
    if (this.disposed || !this.autoRotateOn || !this.world) {
      this.setAutoRotateActive(false);
      return;
    }
    const dt = (now - this.autoRotateLastT) / 1000;
    this.autoRotateLastT = now;
    if (this.autoRotatePaused()) {
      this.setAutoRotateActive(false);
    } else {
      this.setAutoRotateActive(true);
      this.world.camera.controls.rotate(autoRotateStep(dt), 0, false);
    }
    this.autoRotateRaf = requestAnimationFrame(this.autoRotateTick);
  };

  private showPivot(point: THREE.Vector3) {
    if (!this.pivotMesh || !this.nav.showPivot) return;
    if (this.pivotFadeRaf) {
      cancelAnimationFrame(this.pivotFadeRaf);
      this.pivotFadeRaf = null;
    }
    this.pivotMesh.position.copy(point);
    this.updatePivotScale();
    this.pivotMaterial.opacity = 0.9;
    this.pivotMesh.visible = true;
  }

  private updatePivotScale() {
    if (!this.pivotMesh || !this.world) return;
    const dom = this.world.renderer?.three?.domElement;
    const h = dom?.clientHeight || window.innerHeight;
    const cam = this.world.camera.three;
    const dist = cam.position.distanceTo(this.pivotMesh.position);
    const wupp = worldUnitsPerPixel(cam, dist, h);
    const s = Math.max(1e-4, wupp * 4); // 8px diameter screen-space
    this.pivotMesh.scale.set(s, s, s);
  }

  private hidePivot() {
    if (this.pivotFadeRaf) {
      cancelAnimationFrame(this.pivotFadeRaf);
      this.pivotFadeRaf = null;
    }
    if (!this.pivotMesh || !this.pivotMesh.visible) return;
    const startTime = performance.now();
    const startOpacity = this.pivotMaterial.opacity;
    const duration = 300;
    const fade = () => {
      const elapsed = performance.now() - startTime;
      const progress = Math.min(1, elapsed / duration);
      this.pivotMaterial.opacity = startOpacity * (1 - progress);
      if (progress < 1) {
        this.pivotFadeRaf = requestAnimationFrame(fade);
      } else {
        if (this.pivotMesh) this.pivotMesh.visible = false;
        this.pivotFadeRaf = null;
      }
    };
    this.pivotFadeRaf = requestAnimationFrame(fade);
  }

  private toNdc(clientX: number, clientY: number): THREE.Vector2 {
    const dom = this.world?.renderer?.three?.domElement;
    if (!dom) return new THREE.Vector2();
    const rect = dom.getBoundingClientRect();
    return new THREE.Vector2(
      ((clientX - rect.left) / (rect.width || 1)) * 2 - 1,
      -((clientY - rect.top) / (rect.height || 1)) * 2 + 1,
    );
  }

  anchorPivotAt(clientX: number, clientY: number) {
    if (!this.world) return;
    // Preset 'standard': luôn xoay quanh tâm đang nhìn (không anchor, không chấm pivot).
    if (!usesPivotAnchoring(this.nav.preset)) return;
    const controls = this.world.camera.controls;
    const id = ++this.anchorRequestId;

    if (this.nav.preset === 'autodesk') {
      const { source } = this.applyOrbitPivot(this.nav.orbitAroundCursor ? this.hoverPointAt(clientX, clientY) : null);
      this.pendingRaycast = null;
      if (this.nav.orbitAroundCursor && (source === 'model' || source === 'view')) {
        // The hover ray may still be on its way (large models): move the pivot when it lands.
        const ndc = this.toNdc(clientX, clientY);
        if (this.raycastInFlight) this.pendingRaycast = { ndc, id };
        else this.executeRaycast(ndc, id);
      }
      return;
    }

    // (1) Selection center priority: if selection exists and orbitAroundSelection is enabled
    if (this.nav.orbitAroundSelection && this.selectionCenter) {
      this.pendingRaycast = null;
      OBC.setOrbitPoint(controls, this.selectionCenter);
      this.showPivot(this.selectionCenter);
      return;
    }

    if (!this.nav.orbitAroundCursor) return;

    // (a) Fast path: reuse recent hover if fresh (< 150ms) and close (< 4px)
    const now = performance.now();
    if (shouldUseHoverCache(this.lastHover, clientX, clientY, now)) {
      this.pendingRaycast = null;
      OBC.setOrbitPoint(controls, this.lastHover!.point);
      this.showPivot(this.lastHover!.point);
      return;
    }

    // (b) Plane anchor synchronous fallback
    const ndc = this.toNdc(clientX, clientY);
    const caster = this.components?.get(OBC.Raycasters)?.get(this.world);
    if (caster) {
      caster.three.setFromCamera(ndc, this.world.camera.three);
      const target = controls.getTarget(new THREE.Vector3());
      const normal = this.world.camera.three.getWorldDirection(new THREE.Vector3());
      const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, target);
      const planePoint = caster.three.ray.intersectPlane(plane, new THREE.Vector3());
      if (planePoint) {
        const bounds = this.getCombinedThreeBounds();
        const pivot = choosePivot(planePoint, bounds);
        OBC.setOrbitPoint(controls, pivot);
        this.showPivot(pivot);
      }

      // (c) Async raycast surface hit (avoid overlapping raycasts)
      if (this.raycastInFlight) {
        this.pendingRaycast = { ndc, id };
      } else {
        this.executeRaycast(ndc, id);
      }
    }
  }

  /** Chooses the pivot of the 'autodesk' preset, sets it and shows its marker. The view does not jump. */
  private applyOrbitPivot(cursor: THREE.Vector3 | null) {
    const { controls, three: cam } = this.world!.camera;
    const viewTarget = cam.position
      .clone()
      .addScaledVector(cam.getWorldDirection(new THREE.Vector3()), controls.distance);
    const pivot = orbitPivotFor({
      selection: this.nav.orbitAroundSelection ? this.selectionCenter : null,
      cursor,
      modelCenter: this.visibleCenter() ?? null,
      viewTarget,
      onScreen: (p) => this.isOnScreen(p),
    });
    OBC.setOrbitPoint(controls, pivot.point);
    this.showPivot(pivot.point);
    return pivot;
  }

  private executeRaycast(ndc: THREE.Vector2, id: number) {
    if (!this.world || this.disposed) return;
    const caster = this.components?.get(OBC.Raycasters)?.get(this.world);
    if (!caster) return;

    this.raycastInFlight = true;
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('debug') === '1') {
      this.raycastCount++;
      this.gestureRaycastCount++;
      (window as any).__jnn_raycast_count = this.gestureRaycastCount;
    }

    caster
      .castRay({ position: ndc })
      .then((hit: any) => {
        if (id !== this.anchorRequestId || this.disposed || !hit?.point) return;
        if (this.clipPlanes.some((p) => p.distanceToPoint(hit.point) < -1e-6)) return;
        if (this.world?.camera?.controls) {
          OBC.setOrbitPoint(this.world.camera.controls, hit.point);
          this.showPivot(hit.point);
        }
      })
      .catch(() => {})
      .finally(() => {
        this.raycastInFlight = false;
        if (this.pendingRaycast && !this.disposed) {
          const next = this.pendingRaycast;
          this.pendingRaycast = null;
          this.executeRaycast(next.ndc, next.id);
        }
      });
  }

  mount(container: HTMLElement): void {
    patchWebIfcOnce();

    const components = new OBC.Components();
    this.components = components;

    const worlds = components.get(OBC.Worlds);
    const world = worlds.create<
      OBC.SimpleScene,
      OBC.OrthoPerspectiveCamera,
      OBC.SimpleRenderer
    >();
    this.world = world;

    world.scene = new OBC.SimpleScene(components);
    world.renderer = new OBC.SimpleRenderer(components, container);
    world.camera = new OBC.OrthoPerspectiveCamera(components);

    components.init();

    world.scene.setup({
      backgroundColor: new THREE.Color(THEME_COLORS[this.currentTheme]),
    });

    world.camera.controls.setLookAt(15, 15, 15, 0, 0, 0);
    this.configureControls();

    // Orthographic → perspective keeps the current zoom
    world.camera.projection.matchOrthoDistanceEnabled = true;

    this.rebuildGrid();

    // Pivot dot indicator
    const pivotGeom = new THREE.SphereGeometry(1, 16, 12);
    const pivotMesh = new THREE.Mesh(pivotGeom, this.pivotMaterial);
    pivotMesh.renderOrder = 999;
    pivotMesh.raycast = () => {};
    pivotMesh.visible = false;
    this.pivotMesh = pivotMesh;
    world.scene.three.add(pivotMesh);

    // Section 3D gizmo
    const sectionGizmo = new SectionGizmo();
    this.sectionGizmo = sectionGizmo;
    world.scene.three.add(sectionGizmo.group);

    // Single consolidated per-frame controls listener: pivot, section gizmo, throttled cameraChange
    world.camera.controls.addEventListener('update', () => {
      if (this.disposed) return;
      if (this.faceView && !this.planMode && !this.looksAtFace()) this.leaveFaceView();
      if (this.pivotMesh?.visible) {
        this.updatePivotScale();
      }
      if (this.sectionGizmo?.visible) {
        this.sectionGizmo.updateScale(world.camera.three, container.clientHeight);
      }
      if (this.cameraChangeRaf === null) {
        this.cameraChangeRaf = requestAnimationFrame(() => {
          this.cameraChangeRaf = null;
          if (this.disposed) return;
          const cam = this.getCamera();
          if (cam.ok) {
            this.events.emit('cameraChange', cam.value);
          }
        });
      }
    });
    world.camera.controls.addEventListener('controlstart', () => {
      const isDebug = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('debug') === '1';
      if (!isDebug) return;
      this.gestureRaycastCount = 0;
      if (typeof window !== 'undefined') {
        (window as any).__jnn_raycast_count = 0;
      }
      this.fpsDeltas = [];
      this.fpsLastTime = performance.now();
      const onRaf = (now: number) => {
        if (!this.userControlling && this.fpsRafId === null) return;
        const delta = now - this.fpsLastTime;
        this.fpsLastTime = now;
        this.fpsDeltas.push(delta);

        const total = this.fpsDeltas.reduce((a, b) => a + b, 0);
        const avgFps = this.fpsDeltas.length > 0 && total > 0 ? this.fpsDeltas.length / (total / 1000) : 0;
        const maxFrameMs = this.fpsDeltas.length > 0 ? Math.max(...this.fpsDeltas) : 0;
        const over100Count = this.fpsDeltas.filter((d) => d > 100).length;

        this.events.emit('fpsStats', {
          avgFps,
          maxFrameMs,
          over100Count,
          active: true,
          raycastCount: this.gestureRaycastCount,
        });
        this.fpsRafId = requestAnimationFrame(onRaf);
      };
      this.fpsRafId = requestAnimationFrame(onRaf);
    });

    world.camera.controls.addEventListener('controlend', () => {
      this.hidePivot();
      if (this.fpsRafId !== null) {
        cancelAnimationFrame(this.fpsRafId);
        this.fpsRafId = null;
      }
      const isDebug = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('debug') === '1';
      if (!isDebug) return;
      const total = this.fpsDeltas.reduce((a, b) => a + b, 0);
      const avgFps = this.fpsDeltas.length > 0 && total > 0 ? this.fpsDeltas.length / (total / 1000) : 0;
      const maxFrameMs = this.fpsDeltas.length > 0 ? Math.max(...this.fpsDeltas) : 0;
      const over100Count = this.fpsDeltas.filter((d) => d > 100).length;

      this.events.emit('fpsStats', {
        avgFps,
        maxFrameMs,
        over100Count,
        active: false,
        raycastCount: this.gestureRaycastCount,
      });
    });

    // Setup local worker & wasm
    this.initializedPromise = this.initEngine();

    // Canvas pointer event listeners (≤ 5px drag threshold separation)
    const canvas = world.renderer.three.domElement;
    this.boundCanvas = canvas;
    canvas.setAttribute('data-testid', 'viewer-canvas');
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerleave', this.onPointerLeave);

    this.boundContainer = container;
    container.addEventListener('pointerdown', this.onNavPointerDown, { capture: true });
    container.addEventListener('pointermove', this.onNavPointerMove, { capture: true });
    window.addEventListener('pointerup', this.onNavPointerUp, { capture: true });
    window.addEventListener('keydown', this.onWindowKeyDown);
    window.addEventListener('keyup', this.onWindowKeyUp);
    container.addEventListener('auxclick', this.onAuxClick);
    container.addEventListener('wheel', this.onNavWheel, { capture: true, passive: true });
    container.addEventListener('contextmenu', this.onNavContextMenu);
    canvas.addEventListener('dblclick', this.onNavDoubleClick);
  }

  private async initEngine(): Promise<void> {
    if (!this.components || !this.world) return;
    const fragments = this.components.get(OBC.FragmentsManager);
    this.fragments = fragments;

    const workerUrl = new URL('./thatopen/worker.mjs', window.location.href).href;
    await fragments.init(workerUrl);

    const controls = this.world.camera.controls;
    controls.addEventListener('controlstart', this.onControlsStart);
    controls.addEventListener('controlend', this.onControlsEnd);
    controls.addEventListener('update', this.onControlsUpdate);
    controls.addEventListener('rest', this.onControlsRest);

    // Each projection has a camera of its own, and the engine leaves out what its camera does not
    // see: kept on the old one, a flat view would lack whatever was out of sight before the switch.
    this.world.camera.projection.onChanged.add(() => {
      if (!this.world || this.disposed) return;
      for (const model of fragments.list.values()) model.useCamera(this.world.camera.three);
      void fragments.core.update(true);
    });

    fragments.list.onItemSet.add(({ value: model }) => {
      if (this.world) {
        model.useCamera(this.world.camera.three);
        this.world.scene.three.add(model.object);
        fragments.core.update(true);
      }
    });

    const ifcLoader = this.components.get(OBC.IfcLoader);
    this.ifcLoader = ifcLoader;

    const wasmDir = new URL('./thatopen/', window.location.href).href;
    await ifcLoader.setup({
      autoSetWasm: false,
      wasm: {
        path: wasmDir,
        absolute: true,
      },
    });

    // Highlighter setup with accent orange selection and lighter hover
    const highlighter = this.components.get(OBCF.Highlighter);
    this.highlighter = highlighter;
    await highlighter.setup({
      world: this.world,
      selectName: 'select',
      selectMaterialDefinition: {
        color: new THREE.Color(0xf08c2e),
        renderedFaces: 0,
        opacity: 1,
        transparent: false,
      },
    });
    (highlighter as any).setupEvents(false);
    // The highlighter repaints everything on each change and knows no colours below its own:
    // passing over an element would clear the element colours.
    highlighter.updateColors = () => this.repaint(false);

    highlighter.styles.set('hover', {
      color: new THREE.Color(0xf59f00),
      renderedFaces: 0,
      opacity: 0.8,
      transparent: true,
    });

    // ClipStyler setup for section edges and filled caps
    try {
      const clipStyler = this.components.get(OBCF.ClipStyler);
      this.clipStyler = clipStyler;
      clipStyler.world = this.world;
      clipStyler.styles.set('default', {
        linesMaterial: new LineMaterial({ color: 0x11161d, linewidth: 2 }),
        fillsMaterial: new THREE.MeshBasicMaterial({
          color: 0x4a5568,
          side: THREE.DoubleSide,
        }),
      });
    } catch (err) {
      console.warn('ClipStyler setup skipped or failed:', err);
    }

    if (this.selection.size > 0) {
      const modelIdMap = this.toModelIdMap([...this.selection]);
      highlighter.highlightByID('select', modelIdMap, true, false).catch(() => {});
    }
    if (this.visibility.hidden.size > 0 || this.visibility.isolated.size > 0) {
      this.applyVisibility();
    }
    if (this.xray) {
      this.applyXray();
    }
  }

  getCombinedThreeBounds(): THREE.Box3 | null {
    if (!this.world) return null;
    const combined = new THREE.Box3();
    for (const entry of this.modelsMap.values()) {
      if (entry.model.object.visible && entry.model.box && !entry.model.box.isEmpty()) {
        entry.model.object.updateMatrixWorld?.(true);
        combined.union(entry.model.box);
      }
    }
    return combined.isEmpty() ? null : combined;
  }

  /** Ground grid at the base (lowest point) of the visible models. */
  private rebuildGrid() {
    this.disposeGrid();
    if (!this.world?.scene?.three) return;
    // Along the building, so the lines run with its walls.
    const rotation = this.buildingRotation();
    const bounds = this.visibleModelBounds(rotation) ?? { min: [-15, -15, 0], max: [15, 15, 0] };
    this.gridHelper = createGroundGrid(groundGridSpec(boundsToBox(bounds)), this.currentTheme, THREE.MathUtils.degToRad(rotation));
    this.gridHelper.visible = this.gridVisible;
    this.world.scene.three.add(this.gridHelper);
  }

  private disposeGrid() {
    if (!this.gridHelper) return;
    this.gridHelper.removeFromParent();
    this.gridHelper.geometry.dispose();
    (this.gridHelper.material as THREE.Material).dispose();
    this.gridHelper = null;
  }

  private updateCombinedBoundsAndFit(fitCamera = false): Bounds | null {
    this.rebuildGrid();
    const combined = this.getCombinedThreeBounds();
    if (combined && !combined.isEmpty()) {
      this.modelBounds = {
        min: [combined.min.x, -combined.max.z, combined.min.y],
        max: [combined.max.x, -combined.min.z, combined.max.y],
      };
      if (fitCamera) {
        const rotation = this.buildingRotation();
        const whole = this.visibleModelBounds(rotation);
        const box = whole ? boundsToBox(whole) : combined;
        this.leaveFaceView(() => this.frameThreeBox(box, turnedToThree(PRESET_DIRS.iso, rotation), false, rotation));
      }
      return this.modelBounds;
    }
    return null;
  }

  dispose(): void {
    if (this.walkMode) {
      this.setWalkMode(false);
    }
    this.disposed = true;
    this.userControlling = false;
    this.autoRotateOn = false;
    if (this.autoRotateRaf !== null) {
      cancelAnimationFrame(this.autoRotateRaf);
      this.autoRotateRaf = null;
    }
    this.autoRotateActive = false;
    this.clearCameraAnimating();
    if (this.cameraChangeRaf !== null) {
      cancelAnimationFrame(this.cameraChangeRaf);
      this.cameraChangeRaf = null;
    }
    if (this.fpsRafId !== null) {
      cancelAnimationFrame(this.fpsRafId);
      this.fpsRafId = null;
    }
    if (this.pivotFadeRaf) {
      cancelAnimationFrame(this.pivotFadeRaf);
      this.pivotFadeRaf = null;
    }
    if (this.pivotMesh) {
      if (this.world?.scene?.three) {
        this.world.scene.three.remove(this.pivotMesh);
      }
      this.pivotMesh.geometry?.dispose();
      this.pivotMaterial.dispose();
      this.pivotMesh = null;
    }
    this.disposeGrid();
    if (this.sectionGizmo) {
      if (this.world?.scene?.three) {
        this.world.scene.three.remove(this.sectionGizmo.group);
      }
      this.sectionGizmo.dispose();
      this.sectionGizmo = null;
    }
    if (this.sectionHelper) {
      if (this.world?.scene?.three) {
        this.world.scene.three.remove(this.sectionHelper);
      }
      this.sectionHelper.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        (m.material as THREE.Material | undefined)?.dispose?.();
      });
      this.sectionHelper = null;
    }
    this.clearSectionCaps();
    this.clipPlanes = [];
    if (this.boundCanvas) {
      this.boundCanvas.removeEventListener('pointerdown', this.onPointerDown);
      this.boundCanvas.removeEventListener('dblclick', this.onNavDoubleClick);
      this.boundCanvas.removeEventListener('pointerup', this.onPointerUp);
      this.boundCanvas.removeEventListener('pointermove', this.onPointerMove);
      this.boundCanvas.removeEventListener('pointerleave', this.onPointerLeave);
      this.boundCanvas = null;
    }
    if (this.boundContainer) {
      this.boundContainer.removeEventListener('pointerdown', this.onNavPointerDown, { capture: true });
      this.boundContainer.removeEventListener('pointermove', this.onNavPointerMove, { capture: true });
      this.boundContainer.removeEventListener('auxclick', this.onAuxClick);
      this.boundContainer.removeEventListener('wheel', this.onNavWheel, { capture: true });
      this.boundContainer.removeEventListener('contextmenu', this.onNavContextMenu);

      this.boundContainer = null;
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointerup', this.onNavPointerUp, { capture: true });
      window.removeEventListener('keydown', this.onWindowKeyDown);
      window.removeEventListener('keyup', this.onWindowKeyUp);
    }
    if (this.highlighter) {
      this.highlighter.dispose();
      this.highlighter = null;
    }
    if (this.world) {
      if (typeof this.world.camera?.controls?.removeEventListener === 'function') {
        this.world.camera.controls.removeEventListener('controlstart', this.onControlsStart);
        this.world.camera.controls.removeEventListener('controlend', this.onControlsEnd);
        this.world.camera.controls.removeEventListener('update', this.onControlsUpdate);
        this.world.camera.controls.removeEventListener('rest', this.onControlsRest);
      }
      for (const [, entry] of this.modelsMap) {
        if (this.world.scene?.three) {
          this.world.scene.three.remove(entry.model.object);
        }
        entry.model.dispose();
      }
      this.modelsMap.clear();
      this.propertiesCache.clear();
    }
    this.lengthMeasurer?.dispose();
    this.angleMeasurer?.dispose();
    this.areaMeasurer?.dispose();
    this.volumeMeasurer?.dispose();
    this.volumeCache.clear();
    this.lengthMeasurer = null;
    this.angleMeasurer = null;
    this.areaMeasurer = null;
    this.volumeMeasurer = null;
    if (this.fragments) {
      this.fragments.core.baseCoordinates = null;
      this.fragments.baseCoordinationModel = '';
      this.fragments.baseCoordinationMatrix = new THREE.Matrix4();
    }
    if (this.components) {
      if (typeof this.components.dispose === 'function') {
        this.components.dispose();
      }
      this.components = null;
    }
    this.world = null;
    this.selectionCenter = null;
    this.raycastInFlight = false;
    this.pendingRaycast = null;
    this.events.clear();
  }

  async loadModel(_model: JnnModel): Promise<AdapterResult<{ elementCount: number; bounds: Bounds }>> {
    if (this.modelBounds) {
      return ok({ elementCount: this.activeModel ? (await this.activeModel.getLocalIds()).length : 0, bounds: this.modelBounds });
    }
    return fail('unsupported', 'ThatOpenViewerAdapter is designed for loading IFC models via loadIfc.');
  }

  async loadIfc(
    file: ArrayBuffer | Uint8Array,
    name: string,
    onProgress?: (percent: number, status?: string) => void,
    options?: { append?: boolean; bypassCache?: boolean },
  ): Promise<AdapterResult<{ elementCount: number; bounds: Bounds; model?: JnnModel; fromCache?: boolean }>> {
    if (this.disposed) return fail('failed', 'Adapter has been disposed.');
    if (this.initializedPromise) {
      await this.initializedPromise;
    }
    if (!this.ifcLoader || !this.fragments || !this.world) {
      return fail('not-loaded', 'Viewer engine is not initialized.');
    }

    try {
      if (typeof performance !== 'undefined' && performance.mark) {
        performance.mark('jnn-load-start');
      }
      const buffer = file instanceof Uint8Array ? file : new Uint8Array(file);
      const sha256 = await computeSha256(buffer).catch(() => '');
      const projectRotation = readProjectRotation(buffer);

      // 1. Check IndexedDB cache if not bypassed
      if (sha256 && !options?.bypassCache) {
        let cached = null;
        try {
          cached = await getCachedIfcModel(sha256);
        } catch (e) {
          console.warn('[ThatOpenViewerAdapter] Error reading cache:', e);
        }

        if (cached && cached.fragBuffer) {
          onProgress?.(25, 'Đang nạp nhanh từ bộ nhớ đệm (IndexedDB)...');
          if (!options?.append) {
            for (const [, entry] of this.modelsMap) {
              this.world.scene.three.remove(entry.model.object);
              entry.model.dispose();
            }
            this.modelsMap.clear();
            this.propertiesCache.clear();
            if (this.fragments) {
              this.fragments.core.baseCoordinates = null;
              this.fragments.baseCoordinationModel = '';
              this.fragments.baseCoordinationMatrix = new THREE.Matrix4();
            }
          }

          if (this.fragments) {
            this.fragments.core.settings.autoCoordinate = true;
          }

          const model = await this.fragments.core.load(new Uint8Array(cached.fragBuffer), {
            modelId: name,
            camera: this.world.camera.three,
          });

          // Model coordination: FragmentsModels with autoCoordinate = true coordinates relative to base model
          const coordMatrix = await model.getCoordinationMatrix().catch(() => new THREE.Matrix4());
          if (this.fragments && !this.fragments.baseCoordinationModel) {
            this.fragments.baseCoordinationModel = name;
            this.fragments.baseCoordinationMatrix = coordMatrix;
          }
          model.object.updateMatrixWorld?.(true);

          this.activeModel = model;
          if (this.clipPlanes.length > 0) {
            model.useClippingPlanes(this.clipPlanes);
          }
          this.world.scene.three.add(model.object);
          this.fragments.core.update(true);

          // The same file may be reopened under another name; ids must follow the current model id.
          const jnnModel = {
            ...withStoreyHeights(withModelId(cached.jnnModel, name), await this.storeyShift(model)),
            projectRotation,
          };
          this.modelsMap.set(name, { model, jnnModel });
          this.parsedModel = jnnModel;
          await this.measureTurnedBounds();
          this.updateCombinedBoundsAndFit(true);

          if (this.selection.size > 0) {
            this.select([...this.selection]);
          }
          if (this.visibility.hidden.size > 0 || this.visibility.isolated.size > 0) {
            this.applyVisibility();
          }
          if (this.xray) {
            this.applyXray();
          }
          onProgress?.(100, 'Đã mở mô hình từ cache.');

          if (typeof performance !== 'undefined' && performance.mark) {
            performance.mark('jnn-load-end');
            try {
              performance.measure('jnn-load-duration', 'jnn-load-start', 'jnn-load-end');
            } catch {
              // ignore
            }
          }

          return ok({
            elementCount: jnnModel.elements.length,
            bounds: this.modelBounds ?? { min: [-10, -10, 0], max: [10, 10, 10] },
            model: jnnModel,
            fromCache: true,
          });
        }
      }

      // 2. Cache miss or bypassed: full parse via That Open IFC loader
      if (!options?.append) {
        // Clear old models if not in append mode
        for (const [, entry] of this.modelsMap) {
          this.world.scene.three.remove(entry.model.object);
          entry.model.dispose();
        }
        this.modelsMap.clear();
        this.propertiesCache.clear();
        if (this.fragments) {
          this.fragments.core.baseCoordinates = null;
          this.fragments.baseCoordinationModel = '';
          this.fragments.baseCoordinationMatrix = new THREE.Matrix4();
        }
      }

      // Yield to event loop before the heavy WASM parse (see docs/DUNG_SOM_B2.md)
      await new Promise((r) => setTimeout(r, 0));

      dropRedundantOpenings(buffer);
      const model = await this.ifcLoader.load(buffer, true, name, {
        processData: {
          progressCallback: (p: any) => {
            if (onProgress && p?.progress !== undefined) {
              onProgress(p.progress * 80, p.currentProcess);
            }
          },
        },
      });

      // Yield after WASM parse completes to let pending rAF / microtasks run
      await new Promise((r) => setTimeout(r, 0));

      // Model coordination: FragmentsModels with autoCoordinate = true coordinates relative to base model
      const coordMatrix = await model.getCoordinationMatrix().catch(() => new THREE.Matrix4());
      if (this.fragments && !this.fragments.baseCoordinationModel) {
        this.fragments.baseCoordinationModel = name;
        this.fragments.baseCoordinationMatrix = coordMatrix;
      }
      model.object.updateMatrixWorld?.(true);

      this.activeModel = model;
      if (this.clipPlanes.length > 0) {
        model.useClippingPlanes(this.clipPlanes);
      }
      this.world.scene.three.add(model.object);
      this.fragments.core.update(true);

      onProgress?.(85, 'Đang phân tích cây không gian...');
      const metadata = await model.getMetadata().catch(() => ({}));
      const spatial = (await model.getSpatialStructure().catch(() => null)) as SpatialNode | null;
      const geomIds = new Set(await model.getItemsIdsWithGeometry().catch(() => []));

      let headerData: any[] = [];
      let elementLocalIds: number[] = [];

      if (spatial) {
        const parsed = parseSpatialStructure(spatial);
        const headerIds = [
          ...(parsed.projectLocalId ? [parsed.projectLocalId] : []),
          ...(parsed.siteLocalId ? [parsed.siteLocalId] : []),
          ...(parsed.buildingLocalId ? [parsed.buildingLocalId] : []),
          ...parsed.storeyLocalIds,
        ];
        if (headerIds.length > 0) {
          headerData = await model.getItemsData(headerIds, { attributesDefault: true }).catch(() => []);
        }
        elementLocalIds = parsed.allElementLocalIds;
      }

      if (elementLocalIds.length === 0) {
        elementLocalIds = await model.getLocalIds();
      }

      onProgress?.(92, 'Đang đọc thuộc tính các cấu kiện...');
      // Chunk getItemsData in batches of 200 with yielding to prevent blocking the main thread (B2)
      const itemsBasicData: any[] = [];
      const CHUNK_SIZE = 200;
      for (let i = 0; i < elementLocalIds.length; i += CHUNK_SIZE) {
        const chunk = elementLocalIds.slice(i, i + CHUNK_SIZE);
        const chunkData = await model.getItemsData(chunk, { attributesDefault: true }).catch(() => []);
        itemsBasicData.push(...chunkData);
        if (i + CHUNK_SIZE < elementLocalIds.length) {
          await new Promise((r) => setTimeout(r, 0));
        }
      }

      // Yield before domain mapping
      await new Promise((r) => setTimeout(r, 0));

      const parsedModel = mapIfcToJnnModel({
        modelId: name,
        filename: name,
        metadata,
        spatialRoot: spatial ?? undefined,
        spatialHeadersData: headerData,
        itemsBasicData,
        geometryLocalIds: geomIds,
        fileSize: buffer.byteLength,
      });
      const jnnModel = { ...withStoreyHeights(parsedModel, await this.storeyShift(model)), projectRotation };

      // Yield after domain mapping
      await new Promise((r) => setTimeout(r, 0));

      this.modelsMap.set(name, { model, jnnModel });
      this.parsedModel = jnnModel;
      await this.measureTurnedBounds();
      this.updateCombinedBoundsAndFit(true);
      this.configureControls();
      if (this.modelBounds && this.world) {
        const sizeX = this.modelBounds.max[0] - this.modelBounds.min[0];
        const sizeY = this.modelBounds.max[1] - this.modelBounds.min[1];
        const sizeZ = this.modelBounds.max[2] - this.modelBounds.min[2];
        const diagonal = Math.hypot(sizeX, sizeY, sizeZ);
        this.world.camera.controls.minDistance = Math.max(0.3, diagonal * 0.001);
      }
      if (this.selection.size > 0) {
        this.select([...this.selection]);
      }
      if (this.visibility.hidden.size > 0 || this.visibility.isolated.size > 0) {
        this.applyVisibility();
      }
      if (this.xray) {
        this.applyXray();
      }

      // 3. Save converted .frag binary & jnnModel into IndexedDB cache asynchronously
      if (sha256) {
        this.lastCachePromise = (async () => {
          try {
            const fragBuffer = await model.getBuffer();
            if (fragBuffer && fragBuffer.byteLength > 0) {
              await saveCachedIfcModel({
                sha256,
                filename: name,
                fileSize: buffer.byteLength,
                fragBuffer,
                jnnModel,
                createdAt: Date.now(),
                lastAccessedAt: Date.now(),
              });
            }
          } catch (err) {
            console.warn('[ThatOpenViewerAdapter] Export/save frag buffer error:', err);
          }
        })();
      }

      onProgress?.(100, 'Hoàn tất nạp mô hình IFC.');

      if (typeof performance !== 'undefined' && performance.mark) {
        performance.mark('jnn-load-end');
        try {
          performance.measure('jnn-load-duration', 'jnn-load-start', 'jnn-load-end');
        } catch {
          // ignore
        }
      }

      return ok({
        elementCount: jnnModel.elements.length,
        bounds: this.modelBounds ?? { min: [-10, -10, 0], max: [10, 10, 10] },
        model: jnnModel,
        fromCache: false,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return fail('failed', `Failed to load IFC file "${name}": ${message}`);
    }
  }

  /** Height of IFC elevation 0 in viewer coordinates: That Open moves models close to the origin. */
  private async storeyShift(model: FragmentsModel): Promise<number> {
    // Not from getCoordinationMatrix(): while one caller waits for that matrix, the engine hands
    // the others an unfinished one, all zeros. Files opened from the cache are quick enough to
    // get it, and every storey then ended up far above the building.
    const [, y] = await model.getCoordinates();
    return y! + model.object.position.y;
  }

  removeModel(modelId: string): AdapterResult {
    const entry = this.modelsMap.get(modelId);
    if (!entry) {
      return fail('not-found', `Model with ID "${modelId}" not found.`);
    }
    if (this.world) {
      this.world.scene.three.remove(entry.model.object);
    }
    entry.model.dispose();
    this.modelsMap.delete(modelId);
    if (this.fragments) {
      this.fragments.core.update(true);
    }
    for (const key of [...this.propertiesCache.keys()]) {
      if (key.startsWith(`${modelId}:`)) {
        this.propertiesCache.delete(key);
      }
    }
    if (this.activeModel === entry.model) {
      this.activeModel = this.modelsMap.values().next().value?.model ?? null;
    }
    if (this.modelsMap.size === 0 && this.fragments) {
      this.fragments.baseCoordinationModel = '';
      this.fragments.baseCoordinationMatrix = new THREE.Matrix4();
    }
    this.updateCombinedBoundsAndFit(false);
    // The model that set the building's angle may be the one that left.
    void this.measureTurnedBounds();
    this.refreshSelectionCenter();
    return okVoid;
  }

  setModelVisibility(modelId: string, visible: boolean): AdapterResult {
    const entry = this.modelsMap.get(modelId);
    if (!entry) {
      return fail('not-found', `Model with ID "${modelId}" not found.`);
    }
    entry.model.object.visible = visible;
    if (this.fragments) {
      this.fragments.core.update(true);
    }
    this.rebuildGrid();
    this.refreshSelectionCenter();
    return okVoid;
  }

  fitToModel(modelId: string): AdapterResult {
    const entry = this.modelsMap.get(modelId);
    if (!entry || !this.world) {
      return fail('not-found', `Model with ID "${modelId}" not found.`);
    }
    const box = entry.model.box;
    if (box && !box.isEmpty()) {
      this.frameThreeBox(box);
      return okVoid;
    }
    return fail('failed', 'Model has empty bounding box.');
  }

  getModelBounds(modelId?: string, rotation = 0): AdapterResult<Bounds> {
    if (rotation && !modelId) {
      const turned = this.boundsIn(rotation);
      return turned ? ok(turned) : fail('not-loaded', 'No IFC model loaded.');
    }
    if (modelId) {
      const entry = this.modelsMap.get(modelId);
      if (!entry || !entry.model.box || entry.model.box.isEmpty()) {
        return fail('not-found', `Model "${modelId}" bounds not found.`);
      }
      entry.model.object.updateMatrixWorld?.(true);
      return ok(turnedBox(boxToModelBounds(entry.model.box), rotation));
    }
    if (this.modelBounds) return ok(this.modelBounds);
    const updated = this.updateCombinedBoundsAndFit(false);
    if (updated) return ok(updated);
    return fail('not-loaded', 'No IFC model loaded.');
  }

  renderNow(): void {
    if (this.world?.renderer && this.world?.scene && this.world?.camera) {
      this.world.renderer.three.render(this.world.scene.three, this.world.camera.three);
    }
  }

  fitToView(ids?: readonly string[]): AdapterResult {
    if (!this.world || this.modelsMap.size === 0) return fail('not-loaded', 'No active model to fit.');

    if (ids && ids.length > 0) {
      const modelIdMap = this.toModelIdMap(ids);
      let hasItems = false;
      for (const set of Object.values(modelIdMap)) {
        if (set.size > 0) {
          hasItems = true;
          break;
        }
      }
      if (hasItems && this.planMode) {
        void this.mergedBoxOf(ids).then((box) => box && this.frameThreeBox(box));
        return okVoid;
      }
      if (hasItems && this.highlighter) {
        this.resetPivotOffset();
        (this.highlighter as any).zoomSelection(modelIdMap).catch(console.error);
        return okVoid;
      }
    }

    return this.frameVisible() ? okVoid : fail('failed', 'Models have empty bounding box.');
  }

  setViewPreset(preset: ViewPreset, options?: { animate?: boolean; trueNorth?: boolean }): AdapterResult {
    if (!this.world) return fail('not-loaded', 'Viewer is not mounted.');
    const dirModel = PRESET_DIRS[preset];
    if (!dirModel) return fail('invalid-argument', `Unknown preset: ${preset}`);

    const dir = turnedToThree(dirModel, options?.trueNorth ? 0 : this.buildingRotation());
    if (FACE_PRESETS.has(preset)) this.viewFlat(dir);
    else this.leaveFaceView(() => this.frameOrDefault(dir));
    return okVoid;
  }

  lookFrom(direction: Vec3, options?: { stayFlat?: boolean }): AdapterResult {
    if (!this.world) return fail('not-loaded', 'Viewer is not mounted.');
    this.viewFlat(toThree(direction), !options?.stayFlat);
    return okVoid;
  }

  private frameOrDefault(dir: THREE.Vector3): void {
    if (!this.frameVisible(dir)) this.frameThreeBox(DEFAULT_BOX.clone(), dir);
  }

  /** Orthographic view from `dir`. `temporary`: perspective comes back when the camera turns away. */
  private viewFlat(dir: THREE.Vector3, temporary = this.currentProjection !== 'orthographic'): void {
    const place = () => {
      this.frameOrDefault(dir);
      // Only now: until the camera is on its way it still looks the old way.
      if (temporary) this.faceView = true;
    };
    if (this.currentProjection === 'orthographic') return place();
    this.setProjection('orthographic', place);
    this.events.emit('projectionChange', { projection: 'orthographic' });
  }

  /** Whether the camera looks, or is flying to look, straight along an axis of the building, the file or the section. */
  private looksAtFace(): boolean {
    if (!this.world) return false;
    const { controls } = this.world.camera;
    return this.isFaceDirection(controls.getPosition(new THREE.Vector3()).sub(controls.getTarget(new THREE.Vector3())));
  }

  private isFaceDirection(dir: THREE.Vector3): boolean {
    return [0, this.buildingRotation(), this.currentSection?.rotation ?? 0].some((rotation) => {
      const d = dir.clone().normalize().applyAxisAngle(UP, -THREE.MathUtils.degToRad(rotation));
      return Math.max(Math.abs(d.x), Math.abs(d.y), Math.abs(d.z)) > 1 - 1e-6;
    });
  }

  /**
   * How far to step back when a flat view becomes perspective. The switch keeps the scale at the
   * pivot; with the pivot at the back of the building the camera would land inside it. Seen whole,
   * the scale is kept at the front of the building instead; close to a detail, at the detail.
   */
  private roomInFront(): number {
    const frame = this.visibleFrame();
    const cam = this.world?.camera.three;
    if (!frame || !(cam instanceof THREE.OrthographicCamera)) return 0;
    const turn = THREE.MathUtils.degToRad(frame.rotation);
    const forward = cam.getWorldDirection(new THREE.Vector3()).applyAxisAngle(UP, -turn);
    const pivot = this.world!.camera.controls.getTarget(new THREE.Vector3()).applyAxisAngle(UP, -turn);
    const { min, max } = frame.box;
    const nearest = new THREE.Vector3(
      forward.x > 0 ? min.x : max.x,
      forward.y > 0 ? min.y : max.y,
      forward.z > 0 ? min.z : max.z,
    );
    const whole = frameBox(frame.box, forward.clone().negate(), 60, (cam.right - cam.left) / (cam.top - cam.bottom)).viewHeight;
    const share = Math.min(1, (cam.top - cam.bottom) / cam.zoom / whole);
    return Math.max(0, pivot.sub(nearest).dot(forward)) * share;
  }

  /** Back to perspective when the flat view came from looking at a side; `then` runs either way. */
  private leaveFaceView(then?: () => void): void {
    if (!this.faceView) return then?.();
    this.faceView = false;
    const room = then ? 0 : this.roomInFront();
    this.setProjection('perspective', () => {
      if (then) return then();
      // The pivot keeps its place on the screen while the camera steps back.
      const { controls } = this.world!.camera;
      const k = (controls.distance + room) / controls.distance;
      const offset = controls.getFocalOffset(new THREE.Vector3());
      void controls.setFocalOffset(offset.x * k, offset.y * k, offset.z, false);
      void controls.dollyTo(controls.distance * k, false);
    });
    this.events.emit('projectionChange', { projection: 'perspective' });
  }

  /** Frames what is visible. False when there is nothing to show. */
  private frameVisible(dir?: THREE.Vector3, animate = true): boolean {
    const frame = this.visibleFrame();
    if (!frame) return false;
    this.frameThreeBox(frame.box, dir, animate, frame.rotation);
    return true;
  }

  /**
   * Moves the camera so the box fills the view, seen from `dir` (default: keep the current direction).
   * `rotation`: the box lies along axes turned by this many degrees.
   */
  private frameThreeBox(box: THREE.Box3, dir?: THREE.Vector3, animate = true, rotation = 0) {
    if (!this.world) return;
    const { controls, three: cam } = this.world.camera;
    const from = dir ?? cam.getWorldDirection(new THREE.Vector3()).negate();
    const dom = this.world.renderer?.three?.domElement;
    const aspect = dom?.clientWidth && dom.clientHeight ? dom.clientWidth / dom.clientHeight : 1;
    const turn = THREE.MathUtils.degToRad(rotation);
    const { center, distance, viewHeight } = frameBox(
      box,
      from.clone().applyAxisAngle(UP, -turn),
      this.world.camera.threePersp?.fov ?? 60,
      aspect,
    );
    center.applyAxisAngle(UP, turn);
    this.resetPivotOffset();
    const pos = center.clone().addScaledVector(from.normalize(), distance);
    void controls.setLookAt(pos.x, pos.y, pos.z, center.x, center.y, center.z, animate);
    if (cam instanceof THREE.OrthographicCamera) void controls.zoomTo((cam.top - cam.bottom) / viewHeight, animate);
  }

  setCamera(state: CameraState, animate = false): AdapterResult {
    if (!this.world) return fail('not-loaded', 'Viewer is not mounted.');
    this.resetPivotOffset();
    const pos = toThree(state.position);
    const target = toThree(state.target);
    // Runs after a projection switch, because switching changes the camera distance.
    const place = () => {
      if (!this.world) return;
      const { controls, three: cam } = this.world.camera;
      void controls.setLookAt(pos.x, pos.y, pos.z, target.x, target.y, target.z, animate);
      if (state.viewHeight && cam instanceof THREE.OrthographicCamera) {
        void controls.zoomTo((cam.top - cam.bottom) / state.viewHeight, animate);
      }
    };
    if (state.projection !== this.currentProjection) return this.setProjection(state.projection, place);
    this.faceView &&= this.isFaceDirection(pos.clone().sub(target));
    place();
    return okVoid;
  }

  setPlanMode(on: boolean, rotation = 0, camera?: CameraState | null): AdapterResult {
    if (!this.world) return fail('not-loaded', 'Viewer is not mounted.');
    // Looking down, tilted by a hair towards the bottom of the sheet: that sets which way is up.
    const rad = THREE.MathUtils.degToRad(rotation);
    const dir = toThree([Math.sin(rad) * 1e-4, -Math.cos(rad) * 1e-4, 1]);
    if (this.planMode === on) {
      if (on && rotation !== this.planRotation) {
        // Turn the sheet about its middle, keeping the zoom.
        this.planRotation = rotation;
        const { controls } = this.world.camera;
        const target = controls.getTarget(new THREE.Vector3());
        const pos = target.clone().addScaledVector(dir.normalize(), controls.distance);
        void controls.setLookAt(pos.x, pos.y, pos.z, target.x, target.y, target.z, false);
      }
      return okVoid;
    }
    this.planRotation = rotation;
    this.planMode = on;
    this.hidePivot();
    this.applyMouseMapping(false);
    if (!on) return okVoid;
    return this.setProjection('orthographic', () => {
      if (!this.planMode) return;
      if (camera) this.setCamera(camera);
      else if (!this.frameVisible(dir, false)) this.frameThreeBox(DEFAULT_BOX.clone(), dir, false);
    });
  }

  setNavigationSettings(s: NavigationSettings): AdapterResult {
    const prev = this.nav.preset;
    this.nav = { ...s };
    if (prev !== s.preset && !usesPivotAnchoring(s.preset)) {
      this.hidePivot();
      this.recenterOrbitOnView();
    }
    this.configureControls();
    return okVoid;
  }

  beginOrbit(): AdapterResult {
    if (!this.world) return fail('not-loaded', 'Viewer is not mounted.');
    const controls = this.world.camera.controls;
    if (this.nav.preset === 'autodesk') {
      ++this.anchorRequestId;
      this.pendingRaycast = null;
      this.applyOrbitPivot(null);
      return okVoid;
    }
    if (usesPivotAnchoring(this.nav.preset) && this.nav.orbitAroundSelection && this.selectionCenter) {
      ++this.anchorRequestId;
      this.pendingRaycast = null;
      OBC.setOrbitPoint(controls, this.selectionCenter);
      this.showPivot(this.selectionCenter);
    }
    return okVoid;
  }

  orbitBy(deltaAzimuth: number, deltaPolar: number, animate = false): AdapterResult {
    if (!this.world) return fail('not-loaded', 'Viewer is not mounted.');
    if (this.planMode) return okVoid;
    // ViewCube drag: tạm dừng tự xoay trong lúc kéo.
    this.markCameraAnimating(400);
    this.world.camera.controls.rotate(deltaAzimuth, deltaPolar, animate);
    return okVoid;
  }

  getCamera(): AdapterResult<CameraState> {
    if (!this.world) return fail('not-loaded', 'Viewer is not mounted.');
    const posThree = this.world.camera.three.position.clone();
    const targetThree = new THREE.Vector3();
    const { controls, three: cam } = this.world.camera;
    if (this.hasFocalOffset()) {
      // After orbiting around a pivot the controls' target is that pivot, off the view axis.
      cam.getWorldDirection(targetThree).multiplyScalar(controls.distance).add(posThree);
    } else {
      controls.getTarget(targetThree);
    }

    return ok({
      position: toModel(posThree),
      target: toModel(targetThree),
      projection: this.currentProjection,
      ...(cam instanceof THREE.OrthographicCamera ? { viewHeight: (cam.top - cam.bottom) / cam.zoom } : {}),
    });
  }

  setProjection(projection: CameraState['projection'], onReady?: () => void): AdapterResult {
    if (!this.world) return fail('not-loaded', 'Viewer is not mounted.');
    if (projection !== this.currentProjection) this.faceView = false;
    this.currentProjection = projection;
    const target = projection === 'orthographic' ? 'Orthographic' : 'Perspective';
    const { projection: manager } = this.world.camera;
    if (this.projectionSwitch?.target !== target) {
      if (manager.current === target) {
        onReady?.();
        return okVoid;
      }
      // One switch at a time: repeating a switch that is under way would change the camera distance twice.
      const done = manager.set(target).then(() => {
        if (this.projectionSwitch?.done === done) this.projectionSwitch = null;
        // The switch can come in the middle of an orbit.
        this.applyMouseMapping(this.gesture?.intent === 'orbit');
      });
      this.projectionSwitch = { target, done };
    }
    this.projectionSwitch.done
      .then(() => {
        if (this.currentProjection === projection && !this.disposed) onReady?.();
      })
      .catch((err) => {
        console.warn('Failed to set projection:', err);
      });
    return okVoid;
  }

  setTheme(theme: 'light' | 'dark'): void {
    this.currentTheme = theme;
    if (this.world?.scene?.three) {
      this.world.scene.three.background = new THREE.Color(THEME_COLORS[theme]);
      this.rebuildGrid();
    }
  }

  screenToModel(clientX: number, clientY: number, z: number): Vec3 | null {
    if (!this.world) return null;
    const ndc = this.toNdc(clientX, clientY);
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(ndc, this.world.camera.three);
    const { origin, direction } = raycaster.ray;
    if (Math.abs(direction.y) < 1e-6) return null;
    return toModel(origin.clone().addScaledVector(direction, (z - origin.y) / direction.y));
  }

  modelToScreen(point: Vec3): { x: number; y: number } | null {
    const dom = this.world?.renderer?.three.domElement;
    if (!this.world || !dom) return null;
    const v = toThree(point).project(this.world.camera.three);
    return { x: ((v.x + 1) / 2) * dom.clientWidth, y: ((1 - v.y) / 2) * dom.clientHeight };
  }

  projectToScreen(id: string): AdapterResult<{ x: number; y: number; onScreen: boolean }> {
    if (!this.world || !this.world.renderer) return fail('not-loaded', 'Viewer is not mounted.');
    const { targetModelId } = this.parseElementId(id);
    const entry = this.modelsMap.get(targetModelId) ?? this.modelsMap.values().next().value;
    const box = entry?.model.box;
    if (!box || box.isEmpty()) return fail('not-found', `Element not found: ${id}`);
    const center = new THREE.Vector3();
    box.getCenter(center);
    const v = center.clone().project(this.world.camera.three);
    const dom = this.world.renderer.three.domElement;
    const w = dom.clientWidth;
    const h = dom.clientHeight;
    return ok({
      x: ((v.x + 1) / 2) * w,
      y: ((1 - v.y) / 2) * h,
      onScreen: v.z > -1 && v.z < 1 && Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1,
    });
  }

  select(ids: readonly string[]): AdapterResult {
    if (ids.length > 0) {
      let anyFound = false;
      for (const id of ids) {
        const { targetModelId, localId } = this.parseElementId(id);
        const entry = this.modelsMap.get(targetModelId);
        if (entry && (entry.jnnModel.elements.some((e) => e.id === id) || localId !== -1)) {
          anyFound = true;
          break;
        }
      }
      if (!anyFound) {
        return fail('not-found', 'None of the requested elements exist in loaded models.');
      }
    }

    this.selection = new Set(ids);
    if (this.highlighter) {
      if (ids.length === 0) {
        this.highlighter.clear('select').catch((err) => console.warn('highlighter.clear failed:', err));
      } else {
        const modelIdMap = this.toModelIdMap(ids);
        this.highlighter.highlightByID('select', modelIdMap, true, false).catch((err) => console.warn('highlightByID failed:', err));
      }
    }
    if (this.xray) {
      this.applyXray();
    }
    this.refreshSelectionCenter();
    return okVoid;
  }

  async getProperties(id: string): Promise<AdapterResult<{ element: JnnElement; propertySets: PropertySet[] }>> {
    if (this.propertiesCache.has(id)) {
      return ok(this.propertiesCache.get(id)!);
    }
    const { targetModelId, localId } = this.parseElementId(id);
    if (localId === -1) {
      return fail('invalid-argument', `Invalid element ID format: ${id}`);
    }

    const entry = this.modelsMap.get(targetModelId) ?? this.modelsMap.values().next().value;
    const targetModel = entry?.model ?? this.activeModel;
    if (!targetModel) return fail('not-loaded', 'No active IFC model.');

    try {
      const items = await (targetModel as any).getItemsData([localId], PROPERTY_QUERY);

      const rawItem = items?.[0] as any;
      const parsed = parseItemPropertiesAndQuantities(rawItem);
      const baseEl: JnnElement | undefined = entry?.jnnModel.elements.find((e) => e.id === id) ?? this.parsedModel?.elements.find((e) => e.id === id);

      const element: JnnElement = baseEl
        ? {
            ...baseEl,
            type: parsed.type || baseEl.type,
            material: parsed.material ?? baseEl.material,
            properties: parsed.properties,
            quantities: parsed.quantities,
          }
        : {
            modelId: this.parsedModel?.modelId || '',
            modelRevisionId: 'rev-001',
            sourceFormat: 'IFC',
            sourceElementId: String(localId),
            globalId: rawItem?._guid?.value ?? null,
            id,
            name: rawItem?.Name?.value || `Element #${localId}`,
            category: baseEl ? (baseEl as JnnElement).category : 'IfcElement',
            type: parsed.type || 'IfcElement',
            material: parsed.material ?? null,
            storey: baseEl ? (baseEl as JnnElement).storey : null,
            transform: IDENTITY_TRANSFORM,
            properties: parsed.properties,
            quantities: parsed.quantities,
            meshRefs: [],
            geometryStatus: 'ok',
            importWarnings: [],
          };

      const result = { element, propertySets: parsed.properties };
      this.propertiesCache.set(id, result);
      return ok(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return fail('failed', `Failed to load properties for "${id}": ${message}`);
    }
  }

  /** Property sets of many elements at once. Native quantities are added as one extra set. */
  async getPropertySets(ids: readonly string[]): Promise<Map<string, PropertySet[]>> {
    const out = new Map<string, PropertySet[]>();
    await this.forEachIdChunk(ids, async (model, modelId, localIds) => {
      const items: any[] = await (model as any).getItemsData(localIds, PROPERTY_QUERY);
      for (const item of items) {
        const localId = item?._localId?.value;
        if (localId === undefined || localId === null) continue;
        const { properties, quantities } = parseItemPropertiesAndQuantities(item);
        if (quantities.length > 0) {
          properties.push({
            name: 'Quantities',
            properties: Object.fromEntries(quantities.map((q) => [q.name, q.value])),
          });
        }
        out.set(`${modelId}:${localId}`, properties);
      }
    });
    return out;
  }

  /** Bounding boxes in model coordinates (+Z up). Elements without geometry are left out. */
  async getElementBoxes(ids: readonly string[]): Promise<Map<string, Bounds>> {
    const out = new Map<string, Bounds>();
    await this.forEachIdChunk(ids, async (model, modelId, localIds) => {
      const boxes = await model.getBoxes(localIds);
      localIds.forEach((localId, i) => {
        const box = boxes[i];
        if (box && !box.isEmpty()) out.set(`${modelId}:${localId}`, boxToModelBounds(box));
      });
    });
    return out;
  }

  async getBoundsOf(ids: readonly string[], rotation = 0): Promise<Bounds | null> {
    const parts: Bounds[] = [];
    for (const [modelId, localIds] of Object.entries(this.toModelIdMap(ids))) {
      const model = this.modelsMap.get(modelId)?.model;
      const bounds = model && (await this.tightBounds(model, [...localIds], rotation));
      if (bounds) parts.push(bounds);
    }
    return parts.length > 0 ? parts.reduce(unionBounds) : null;
  }

  /** Triangle meshes in model coordinates (+Z up) for the clash engine. Elements without geometry are left out. */
  async extractElementGeometries(ids: readonly string[]): Promise<SerializedElementPayload[]> {
    const out: SerializedElementPayload[] = [];
    const elements = new Map<string, JnnElement>();
    for (const { jnnModel } of this.modelsMap.values()) {
      for (const el of jnnModel.elements) elements.set(el.id, el);
    }
    await this.forEachIdChunk(ids, async (model, modelId, localIds) => {
      for (const geo of await extractElementGeometry(model, localIds)) {
        const id = `${modelId}:${geo.localId}`;
        const el = elements.get(id);
        const pos = geo.positions;
        sceneToModelInPlace(pos);
        out.push({
          id,
          modelId,
          guid: el?.globalId ?? undefined,
          ifcClass: el?.category,
          positions: pos.buffer as ArrayBuffer,
          indices: geo.indices.buffer as ArrayBuffer,
          box: boxToModelBounds(geo.box),
        });
      }
    });
    return out;
  }

  /** Splits element ids by model and into chunks small enough to keep the UI responsive. */
  private async forEachIdChunk(
    ids: readonly string[],
    run: (model: FragmentsModel, modelId: string, localIds: number[]) => Promise<void>,
    chunkSize = 200,
  ): Promise<void> {
    if (ids.length === 0) return;
    for (const [modelId, localIdSet] of Object.entries(this.toModelIdMap(ids))) {
      const model = this.modelsMap.get(modelId)?.model;
      if (!model) continue;
      const localIds = [...localIdSet];
      for (let i = 0; i < localIds.length; i += chunkSize) {
        await run(model, modelId, localIds.slice(i, i + chunkSize));
      }
    }
  }

  setHidden(ids: readonly string[]): AdapterResult {
    this.visibility = { hidden: new Set(ids), isolated: this.visibility.isolated };
    this.applyVisibility();
    this.refreshSelectionCenter();
    return okVoid;
  }

  isolate(ids: readonly string[]): AdapterResult {
    this.visibility = { hidden: this.visibility.hidden, isolated: new Set(ids) };
    void this.refreshIsolatedBounds();
    this.applyVisibility();
    this.refreshSelectionCenter();
    return okVoid;
  }

  setSection(spec: SectionSpec | null, force = false): AdapterResult {
    if (!force && this.currentSection === spec) return okVoid;
    const sameAxes = (this.currentSection?.rotation ?? 0) === (spec?.rotation ?? 0);
    if (!force && sameAxes && this.currentSection && spec && this.currentSection.kind === spec.kind) {
      if (spec.kind === 'plane' && this.currentSection.kind === 'plane') {
        if (
          spec.axis === this.currentSection.axis &&
          spec.flipped === this.currentSection.flipped &&
          Math.abs(spec.offset - this.currentSection.offset) < 1e-6
        ) {
          return okVoid;
        }
      } else if (spec.kind === 'box' && this.currentSection.kind === 'box') {
        const cur = this.currentSection;
        if (
          Math.abs(spec.min[0] - cur.min[0]) < 1e-6 &&
          Math.abs(spec.min[1] - cur.min[1]) < 1e-6 &&
          Math.abs(spec.min[2] - cur.min[2]) < 1e-6 &&
          Math.abs(spec.max[0] - cur.max[0]) < 1e-6 &&
          Math.abs(spec.max[1] - cur.max[1]) < 1e-6 &&
          Math.abs(spec.max[2] - cur.max[2]) < 1e-6
        ) {
          return okVoid;
        }
      }
    }
    this.currentSection = spec;
    if (this.sectionHelper) {
      if (this.world?.scene?.three) {
        this.world.scene.three.remove(this.sectionHelper);
      }
      this.sectionHelper.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        (m.material as THREE.Material | undefined)?.dispose?.();
      });
      this.sectionHelper = null;
    }

    this.clearSectionCaps();

    if (!spec) {
      this.clipPlanes = [];
      this.lengthMeasurer?.applyPlanesVisibility([]);
      this.angleMeasurer?.applyPlanesVisibility([]);
      this.areaMeasurer?.applyPlanesVisibility([]);
      this.volumeMeasurer?.applyPlanesVisibility([]);
      if (this.world?.renderer?.three) {
        this.world.renderer.three.clippingPlanes = [];
      }
      for (const entry of this.modelsMap.values()) {
        entry.model.useClippingPlanes([]);
      }
      if (this.fragments) {
        this.fragments.core.update(true);
      }
      if (this.sectionGizmo) {
        this.sectionGizmo.visible = false;
      }
      return okVoid;
    }

    const { rotation = 0 } = spec;
    const bounds = this.boundsIn(rotation);
    if (!bounds) return fail('not-loaded', 'No model loaded.');

    let threePlanes: THREE.Plane[] = [];
    if (spec.kind === 'plane') {
      const modelNormal = spec.axis === 'x'
        ? (spec.flipped ? [1, 0, 0] : [-1, 0, 0])
        : spec.axis === 'y'
          ? (spec.flipped ? [0, 1, 0] : [0, -1, 0])
          : (spec.flipped ? [0, 0, 1] : [0, 0, -1]);
      const modelOffset = spec.flipped ? -spec.offset : spec.offset;
      const normalThree = turnedToThree(modelNormal as Vec3, rotation);
      threePlanes = [new THREE.Plane(normalThree, modelOffset)];
    } else {
      for (let i = 0; i < 3; i++) {
        if (spec.min[i]! >= spec.max[i]!) return fail('invalid-argument', 'Section box min must be < max.');
      }
      // X axis
      threePlanes.push(
        new THREE.Plane(turnedToThree([1, 0, 0], rotation), -spec.min[0]!),
        new THREE.Plane(turnedToThree([-1, 0, 0], rotation), spec.max[0]!),
      );
      // Y axis
      threePlanes.push(
        new THREE.Plane(turnedToThree([0, 1, 0], rotation), -spec.min[1]!),
        new THREE.Plane(turnedToThree([0, -1, 0], rotation), spec.max[1]!),
      );
      // Z axis
      threePlanes.push(
        new THREE.Plane(turnedToThree([0, 0, 1], rotation), -spec.min[2]!),
        new THREE.Plane(turnedToThree([0, 0, -1], rotation), spec.max[2]!),
      );
    }

    this.clipPlanes = threePlanes;
    this.lengthMeasurer?.applyPlanesVisibility(this.clipPlanes);
    this.angleMeasurer?.applyPlanesVisibility(this.clipPlanes);
    this.areaMeasurer?.applyPlanesVisibility(this.clipPlanes);
    this.volumeMeasurer?.applyPlanesVisibility(this.clipPlanes);

    if (this.world?.renderer?.three) {
      this.world.renderer.three.clippingPlanes = this.clipPlanes;
    }
    for (const entry of this.modelsMap.values()) {
      entry.model.useClippingPlanes(this.clipPlanes);
    }
    if (this.fragments) {
      this.fragments.core.update(true);
    }

    this.sectionHelper = this.buildSectionHelper(spec, bounds);
    // Built along the section's own axes, then turned with them.
    this.sectionHelper.rotation.y = THREE.MathUtils.degToRad(rotation);
    this.sectionHelper.visible = this.sectionFrameVisible;
    if (this.world?.scene?.three) {
      this.world.scene.three.add(this.sectionHelper);
    }

    if (this.sectionGizmo) {
      if (spec.kind === 'box') {
        this.sectionGizmo.setBox(spec.min, spec.max);
      } else {
        this.sectionGizmo.setPlane(spec.axis, spec.offset, spec.flipped, bounds);
      }
      this.sectionGizmo.setRotation(rotation);
      this.sectionGizmo.visible = this.sectionFrameVisible;
      if (this.world) {
        const h = this.world.renderer?.three?.domElement?.clientHeight || 600;
        this.sectionGizmo.updateScale(this.world.camera.three, h);
      }
    }

    if (spec.kind === 'plane') {
      this.createSectionCaps(threePlanes);
    } else {
      // Only the faces that pass through the model; the outer ones have nothing to fill.
      const { min, max } = bounds;
      const inside = (v: number, axis: number) => v > min[axis]! && v < max[axis]!;
      const cutting = threePlanes.filter((_, k) => inside(k % 2 === 0 ? spec.min[k >> 1]! : spec.max[k >> 1]!, k >> 1));
      // Wait for the sliders to stop: every face is a cut through the whole model.
      this.sectionCapsTimer = setTimeout(() => this.createSectionCaps(cutting), 80);
    }

    return okVoid;
  }

  /** Dark fill and outline where the section cuts through elements. */
  private createSectionCaps(planes: THREE.Plane[]) {
    if (!this.clipStyler || !this.world || this.disposed) return;
    for (const plane of planes) {
      try {
        const clipEdges = this.clipStyler.create(plane, { world: this.world, link: false });
        clipEdges.items.set('default', { style: 'default' });
        clipEdges.visible = true;
        clipEdges.update().catch((err) => console.warn('ClipEdges update failed:', err));
        this.sectionCaps.push(clipEdges);
      } catch (err) {
        console.warn('ClipStyler create failed:', err);
      }
    }
  }

  private clearSectionCaps() {
    if (this.sectionCapsTimer) clearTimeout(this.sectionCapsTimer);
    this.sectionCapsTimer = null;
    for (const caps of this.sectionCaps.splice(0)) {
      try {
        caps.dispose();
      } catch (err) {
        console.warn('ClipEdges dispose failed:', err);
      }
    }
  }

  setSectionFrameVisible(visible: boolean): AdapterResult {
    this.sectionFrameVisible = visible;
    if (this.sectionHelper) {
      this.sectionHelper.visible = visible;
    }
    if (this.sectionGizmo) {
      this.sectionGizmo.visible = visible && !!this.currentSection;
    }
    return okVoid;
  }

  isPointClipped(p: Vec3): boolean {
    const v = toThree(p);
    return this.clipPlanes.some((pl) => pl.distanceToPoint(v) < -1e-6);
  }

  private buildSectionHelper(spec: SectionSpec, b: Bounds): THREE.Object3D {
    const color = 0xf08c2e;
    const group = new THREE.Group();
    if (spec.kind === 'box') {
      const sizeX = spec.max[0] - spec.min[0];
      const sizeY = spec.max[1] - spec.min[1];
      const sizeZ = spec.max[2] - spec.min[2];
      const box = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)),
        new THREE.LineBasicMaterial({ color }),
      );
      box.scale.set(sizeX, sizeZ, sizeY);
      box.raycast = () => {};
      const centerModel: Vec3 = [
        (spec.min[0] + spec.max[0]) / 2,
        (spec.min[1] + spec.max[1]) / 2,
        (spec.min[2] + spec.max[2]) / 2,
      ];
      box.position.copy(toThree(centerModel));
      group.add(box);
      return group;
    }

    const s = boundsSize(b);
    const c = boundsCenter(b);
    const m = 1.5;
    let w: number, h: number;
    const obj = new THREE.Group();
    if (spec.axis === 'x') {
      [w, h] = [s[1] + m * 2, s[2] + m * 2];
      obj.position.set(spec.offset, c[2], -c[1]);
      obj.rotation.set(0, Math.PI / 2, 0);
    } else if (spec.axis === 'y') {
      [w, h] = [s[0] + m * 2, s[2] + m * 2];
      obj.position.set(c[0], c[2], -spec.offset);
      obj.rotation.set(0, 0, 0);
    } else {
      [w, h] = [s[0] + m * 2, s[1] + m * 2];
      obj.position.set(c[0], spec.offset, -c[1]);
      obj.rotation.set(Math.PI / 2, 0, 0);
    }
    const geom = new THREE.PlaneGeometry(w, h);
    const fill = new THREE.Mesh(
      geom,
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.08, side: THREE.DoubleSide, depthWrite: false }),
    );
    fill.raycast = () => {};
    const outline = new THREE.LineSegments(
      new THREE.EdgesGeometry(geom),
      new THREE.LineBasicMaterial({ color }),
    );
    outline.raycast = () => {};
    obj.add(fill, outline);
    group.add(obj);
    return group;
  }

  private applySectionPlanesFast(spec: SectionSpec): void {
    this.pendingFastSpec = spec;
    this.currentSection = spec;
    // The fill would stay behind at the old position; it is redrawn when the drag ends.
    this.clearSectionCaps();
    if (this.sectionFastRafId !== null) return;

    this.sectionFastRafId = requestAnimationFrame(() => {
      this.sectionFastRafId = null;
      const targetSpec = this.pendingFastSpec;
      if (!targetSpec) return;

      if (targetSpec.kind === 'box' && this.clipPlanes.length === 6) {
        this.clipPlanes[0]!.constant = -targetSpec.min[0];
        this.clipPlanes[1]!.constant = targetSpec.max[0];
        this.clipPlanes[2]!.constant = -targetSpec.min[1];
        this.clipPlanes[3]!.constant = targetSpec.max[1];
        this.clipPlanes[4]!.constant = -targetSpec.min[2];
        this.clipPlanes[5]!.constant = targetSpec.max[2];

        if (this.sectionHelper && this.sectionHelper.children[0]) {
          const sizeX = targetSpec.max[0] - targetSpec.min[0];
          const sizeY = targetSpec.max[1] - targetSpec.min[1];
          const sizeZ = targetSpec.max[2] - targetSpec.min[2];
          const centerModel: Vec3 = [
            (targetSpec.min[0] + targetSpec.max[0]) / 2,
            (targetSpec.min[1] + targetSpec.max[1]) / 2,
            (targetSpec.min[2] + targetSpec.max[2]) / 2,
          ];
          const box = this.sectionHelper.children[0];
          box.scale.set(sizeX, sizeZ, sizeY);
          box.position.copy(toThree(centerModel));
        }

        if (this.sectionGizmo) {
          this.sectionGizmo.setBox(targetSpec.min, targetSpec.max);
          if (this.world) {
            const h = this.world.renderer?.three?.domElement?.clientHeight || 600;
            this.sectionGizmo.updateScale(this.world.camera.three, h);
          }
        }
      } else if (targetSpec.kind === 'plane' && this.clipPlanes.length === 1) {
        this.clipPlanes[0]!.constant = targetSpec.flipped ? -targetSpec.offset : targetSpec.offset;
        const bounds = this.boundsIn(targetSpec.rotation) ?? { min: [-25, -25, -10], max: [25, 25, 25] };
        if (this.sectionHelper && this.sectionHelper.children[0]) {
          const c = boundsCenter(bounds);
          if (targetSpec.axis === 'x') {
            this.sectionHelper.children[0]!.position.set(targetSpec.offset, c[2], -c[1]);
          } else if (targetSpec.axis === 'y') {
            this.sectionHelper.children[0]!.position.set(c[0], c[2], -targetSpec.offset);
          } else {
            this.sectionHelper.children[0]!.position.set(c[0], targetSpec.offset, -c[1]);
          }
        }
        if (this.sectionGizmo) {
          this.sectionGizmo.setPlane(targetSpec.axis, targetSpec.offset, targetSpec.flipped, bounds);
          if (this.world) {
            const h = this.world.renderer?.three?.domElement?.clientHeight || 600;
            this.sectionGizmo.updateScale(this.world.camera.three, h);
          }
        }
      }

      if (this.fragments) {
        this.fragments.core.update();
      }
    });
  }

  highlight(ids: readonly string[] | Map<string, string> | null, color = '#2f9e44'): AdapterResult {
    if (!ids) {
      if (this.highlighter) {
        for (const styleName of this.activeHighlightStyles) {
          this.highlighter.clear(styleName).catch(console.error);
        }
      }
      this.activeHighlightStyles.clear();
      return okVoid;
    }

    if (ids instanceof Map) {
      if (this.highlighter) {
        for (const styleName of this.activeHighlightStyles) {
          this.highlighter.clear(styleName).catch(console.error);
        }
      }
      this.activeHighlightStyles.clear();

      const byColor = new Map<string, string[]>();
      for (const [id, col] of ids) {
        const arr = byColor.get(col) ?? [];
        arr.push(id);
        byColor.set(col, arr);
      }

      for (const [col, groupIds] of byColor) {
        const cleanColor = col.replace('#', '');
        const styleName = `hl_${cleanColor}`;
        if (this.highlighter) {
          if (!this.highlighter.styles.has(styleName)) {
            this.highlighter.styles.set(styleName, {
              color: new THREE.Color(col),
              renderedFaces: 0,
              opacity: 1,
              transparent: false,
            });
          }
          const modelIdMap = this.toModelIdMap(groupIds);
          this.highlighter.highlightByID(styleName, modelIdMap, false, false).catch(console.error);
        }
        this.activeHighlightStyles.add(styleName);
      }
      return okVoid;
    }

    const cleanColor = color.replace('#', '');
    const styleName = `hl_${cleanColor}`;
    if (this.highlighter) {
      if (!this.highlighter.styles.has(styleName)) {
        this.highlighter.styles.set(styleName, {
          color: new THREE.Color(color),
          renderedFaces: 0,
          opacity: 1,
          transparent: false,
        });
      }
      const modelIdMap = this.toModelIdMap(ids);
      this.highlighter.highlightByID(styleName, modelIdMap, true, false).catch(console.error);
    }
    this.activeHighlightStyles.add(styleName);
    return okVoid;
  }

  setElementColors(colors: ReadonlyMap<string, string> | null): AdapterResult {
    this.elementColors.clear();
    for (const [id, color] of colors ?? []) {
      const { targetModelId, localId } = this.parseElementId(id);
      if (localId === -1) continue;
      let items = this.elementColors.get(targetModelId);
      if (!items) this.elementColors.set(targetModelId, (items = new Map()));
      items.set(localId, color);
    }
    void this.repaint(true);
    return okVoid;
  }

  /** Paints highlights over element colours, touching only what changed. */
  private async repaint(colorsChanged: boolean): Promise<void> {
    const { highlighter } = this;
    if (!highlighter || !this.fragments || this.disposed) return;
    const work: Promise<unknown>[] = [];
    for (const [modelId, { model }] of this.modelsMap) {
      const highlights = new Map<number, string>();
      // Highest priority first.
      for (const style of (highlighter as any).getStylesByPriority() as string[]) {
        if (!highlighter.styles.get(style)) continue;
        for (const id of highlighter.selection[style]?.[modelId] ?? []) if (!highlights.has(id)) highlights.set(id, style);
      }
      const { reset, highlight, color } = this.itemColors.change(model, highlights, this.elementColors.get(modelId), colorsChanged);
      if (reset.length > 0) work.push(model.resetHighlight(reset));
      for (const [style, ids] of highlight) {
        const { priority: _, ...definition } = highlighter.styles.get(style) as any;
        work.push(model.highlight(ids, { ...definition, customId: style }));
      }
      for (const [css, ids] of color) work.push(model.setColor(ids, new THREE.Color(css)));
    }
    if (work.length > 0) work.push(this.fragments.core.update(true));
    await Promise.allSettled(work);
  }

  setXray(enabled: boolean): AdapterResult {
    this.xray = enabled;
    this.applyXray();
    return okVoid;
  }

  setGridVisible(visible: boolean): AdapterResult {
    this.gridVisible = visible;
    if (this.gridHelper) {
      this.gridHelper.visible = visible;
    }
    return okVoid;
  }

  private getOrCreateLengthMeasurer(): OBCF.LengthMeasurement | null {
    if (!this.components || !this.world) return null;
    if (!this.lengthMeasurer) {
      this.lengthMeasurer = this.components.get(OBCF.LengthMeasurement);
      this.lengthMeasurer.world = this.world;
      this.lengthMeasurer.enabled = false;
      this.lengthMeasurer.units = this.measureSettings.unit;
      this.lengthMeasurer.rounding = this.measureSettings.precision;
      this.applySnappingsTo(this.lengthMeasurer);
      this.lengthMeasurer.list.onItemAdded.add((line: any) => {
        if (line) {
          line.units = this.measureSettings.unit;
          line.rounding = this.measureSettings.precision;
        }
        if (this.lengthMeasurer?.lines) {
          for (const dimLine of this.lengthMeasurer.lines) {
            dimLine.units = this.measureSettings.unit;
            dimLine.rounding = this.measureSettings.precision;
            (dimLine as any).updateLabel?.();
          }
        }
        this.emitMeasureChange();
      });
      this.lengthMeasurer.list.onItemDeleted.add(() => this.emitMeasureChange());
      this.lengthMeasurer.list.onCleared.add(() => this.emitMeasureChange());
      this.lengthMeasurer.applyPlanesVisibility(this.clipPlanes);
    }
    return this.lengthMeasurer;
  }

  private getOrCreateAngleMeasurer(): OBCF.AngleMeasurement | null {
    if (!this.components || !this.world) return null;
    if (!this.angleMeasurer) {
      this.angleMeasurer = this.components.get(OBCF.AngleMeasurement);
      this.angleMeasurer.world = this.world;
      this.angleMeasurer.enabled = false;
      this.angleMeasurer.rounding = this.measureSettings.precision;
      this.applySnappingsTo(this.angleMeasurer);
      this.angleMeasurer.list.onItemAdded.add(() => this.emitMeasureChange());
      this.angleMeasurer.list.onItemDeleted.add(() => this.emitMeasureChange());
      this.angleMeasurer.list.onCleared.add(() => this.emitMeasureChange());
      this.angleMeasurer.applyPlanesVisibility(this.clipPlanes);
    }
    return this.angleMeasurer;
  }

  private getOrCreateAreaMeasurer(): OBCF.AreaMeasurement | null {
    if (!this.components || !this.world) return null;
    if (!this.areaMeasurer) {
      this.areaMeasurer = this.components.get(OBCF.AreaMeasurement);
      this.areaMeasurer.world = this.world;
      this.areaMeasurer.enabled = false;
      const areaUnit = this.measureSettings.unit === 'mm' ? 'mm2' : this.measureSettings.unit === 'cm' ? 'cm2' : 'm2';
      this.areaMeasurer.units = areaUnit;
      this.areaMeasurer.rounding = this.measureSettings.precision;
      this.applySnappingsTo(this.areaMeasurer);
      this.areaMeasurer.list.onItemAdded.add(() => this.emitMeasureChange());
      this.areaMeasurer.list.onItemDeleted.add(() => this.emitMeasureChange());
      this.areaMeasurer.list.onCleared.add(() => this.emitMeasureChange());
      this.areaMeasurer.applyPlanesVisibility(this.clipPlanes);
    }
    return this.areaMeasurer;
  }

  private getOrCreateVolumeMeasurer(): OBCF.VolumeMeasurement | null {
    if (!this.components || !this.world) return null;
    if (!this.volumeMeasurer) {
      this.volumeMeasurer = this.components.get(OBCF.VolumeMeasurement);
      this.volumeMeasurer.world = this.world;
      this.volumeMeasurer.enabled = false;
      const volUnit = this.measureSettings.unit === 'mm' ? 'mm3' : this.measureSettings.unit === 'cm' ? 'cm3' : 'm3';
      this.volumeMeasurer.units = volUnit;
      this.volumeMeasurer.rounding = this.measureSettings.precision;
      this.volumeMeasurer.list.onItemAdded.add(async (vol: any) => {
        try {
          if (typeof vol?.getRawValue === 'function') {
            const rawM3 = await vol.getRawValue();
            this.volumeCache.set(vol.id, rawM3);
          } else if (typeof vol?.value === 'number') {
            this.volumeCache.set(vol.id, vol.value);
          }
        } catch (err) {
          console.warn('[VolumeMeasurement] Failed to calculate volume:', err);
        }
        this.emitMeasureChange();
      });
      this.volumeMeasurer.list.onItemDeleted.add((vol: any) => {
        if (vol?.id) this.volumeCache.delete(vol.id);
        this.emitMeasureChange();
      });
      this.volumeMeasurer.list.onCleared.add(() => {
        this.volumeCache.clear();
        this.emitMeasureChange();
      });
      this.volumeMeasurer.applyPlanesVisibility(this.clipPlanes);
    }
    return this.volumeMeasurer;
  }

  private applySnappingsTo(measurer: OBCF.Measurement<any, any>): void {
    const snappings: FRAGS.SnappingClass[] = [];
    if (this.measureSettings.snap.vertex) snappings.push(FRAGS.SnappingClass.POINT);
    if (this.measureSettings.snap.edge) snappings.push(FRAGS.SnappingClass.LINE);
    if (this.measureSettings.snap.face) snappings.push(FRAGS.SnappingClass.FACE);
    measurer.snappings = snappings;
  }

  private get currentMeasurer(): (OBCF.LengthMeasurement | OBCF.AngleMeasurement | OBCF.AreaMeasurement | OBCF.VolumeMeasurement) | null {
    switch (this.currentMeasureTool) {
      case 'length':
      case 'edge':
        return this.getOrCreateLengthMeasurer();
      case 'angle':
        return this.getOrCreateAngleMeasurer();
      case 'area':
        return this.getOrCreateAreaMeasurer();
      case 'volume':
        return this.getOrCreateVolumeMeasurer();
      default:
        return null;
    }
  }

  private getMeasureItems(): MeasureItem[] {
    const items: MeasureItem[] = [];
    if (this.lengthMeasurer) {
      for (const line of this.lengthMeasurer.list) {
        const rawDistM = typeof line.distance === 'function' ? line.distance() : Math.hypot(line.end.x - line.start.x, line.end.y - line.start.y, line.end.z - line.start.z);
        const { value, unit } = convertMeasureValue(rawDistM, (line as any)._mode === 'edge' ? 'edge' : 'length', this.measureSettings.unit, this.measureSettings.precision);
        items.push({
          id: line.id,
          tool: (line as any)._mode === 'edge' ? 'edge' : 'length',
          value,
          unit,
          points: [toModel(line.start), toModel(line.end)],
        });
      }
    }
    if (this.angleMeasurer) {
      for (const angle of this.angleMeasurer.list) {
        const rawRad = typeof angle.rawValue === 'number' ? angle.rawValue : ((angle.value ?? 0) * Math.PI) / 180;
        const { value, unit } = convertMeasureValue(rawRad, 'angle', this.measureSettings.unit, this.measureSettings.precision);
        items.push({
          id: angle.id,
          tool: 'angle',
          value,
          unit,
          points: [toModel(angle.start), toModel(angle.vertex), toModel(angle.end)],
        });
      }
    }
    if (this.areaMeasurer) {
      for (const area of this.areaMeasurer.list) {
        const rawAreaM2 = typeof area.rawValue === 'number' ? area.rawValue : (area.value ?? 0);
        const { value, unit } = convertMeasureValue(rawAreaM2, 'area', this.measureSettings.unit, this.measureSettings.precision);
        items.push({
          id: area.id,
          tool: 'area',
          value,
          unit,
          points: [...area.points].map((p) => toModel(p)),
        });
      }
    }
    if (this.volumeMeasurer) {
      for (const vol of this.volumeMeasurer.list) {
        const rawVolM3 = this.volumeCache.get(vol.id) ?? 0;
        const { value, unit } = convertMeasureValue(rawVolM3, 'volume', this.measureSettings.unit, this.measureSettings.precision);
        items.push({
          id: vol.id,
          tool: 'volume',
          value,
          unit,
          points: [],
        });
      }
    }
    return items;
  }

  private emitMeasureChange(): void {
    this.events.emit('measureChange', { items: this.getMeasureItems() });
  }

  setMeasureTool(tool: MeasureTool | null): AdapterResult {
    if (this.lengthMeasurer) this.lengthMeasurer.enabled = false;
    if (this.angleMeasurer) this.angleMeasurer.enabled = false;
    if (this.areaMeasurer) this.areaMeasurer.enabled = false;
    if (this.volumeMeasurer) this.volumeMeasurer.enabled = false;

    this.currentMeasureTool = tool;
    if (!tool) {
      return okVoid;
    }

    if (tool === 'length') {
      const m = this.getOrCreateLengthMeasurer();
      if (m) {
        m.mode = 'free';
        m.enabled = true;
      }
    } else if (tool === 'edge') {
      const m = this.getOrCreateLengthMeasurer();
      if (m) {
        m.mode = 'edge';
        m.enabled = true;
      }
    } else if (tool === 'angle') {
      const m = this.getOrCreateAngleMeasurer();
      if (m) {
        m.mode = 'free';
        m.enabled = true;
      }
    } else if (tool === 'area') {
      const m = this.getOrCreateAreaMeasurer();
      if (m) {
        m.mode = 'free';
        m.enabled = true;
      }
    } else if (tool === 'volume') {
      const m = this.getOrCreateVolumeMeasurer();
      if (m) {
        m.enabled = true;
      }
    }

    return okVoid;
  }

  setMeasureSettings(s: MeasureSettings): AdapterResult {
    this.measureSettings = structuredClone(s);
    if (this.lengthMeasurer) {
      this.lengthMeasurer.units = s.unit;
      this.lengthMeasurer.rounding = s.precision;
      for (const line of this.lengthMeasurer.list) {
        line.units = s.unit;
        line.rounding = s.precision;
      }
      if (this.lengthMeasurer.lines) {
        for (const dimLine of this.lengthMeasurer.lines) {
          dimLine.units = s.unit;
          dimLine.rounding = s.precision;
          (dimLine as any).updateLabel?.();
        }
      }
      this.applySnappingsTo(this.lengthMeasurer);
    }
    if (this.areaMeasurer) {
      const areaUnit = s.unit === 'mm' ? 'mm2' : s.unit === 'cm' ? 'cm2' : 'm2';
      this.areaMeasurer.units = areaUnit;
      this.areaMeasurer.rounding = s.precision;
      for (const a of this.areaMeasurer.list) {
        a.units = areaUnit;
        a.rounding = s.precision;
      }
      this.applySnappingsTo(this.areaMeasurer);
    }
    if (this.angleMeasurer) {
      this.angleMeasurer.rounding = s.precision;
      for (const a of this.angleMeasurer.list) {
        a.rounding = s.precision;
      }
      this.applySnappingsTo(this.angleMeasurer);
    }
    if (this.volumeMeasurer) {
      const volUnit = s.unit === 'mm' ? 'mm3' : s.unit === 'cm' ? 'cm3' : 'm3';
      this.volumeMeasurer.units = volUnit;
      this.volumeMeasurer.rounding = s.precision;
      for (const v of this.volumeMeasurer.list) {
        v.units = volUnit;
        v.rounding = s.precision;
      }
    }
    this.emitMeasureChange();
    return okVoid;
  }

  clearMeasurements(): AdapterResult {
    this.lengthMeasurer?.list.clear();
    this.angleMeasurer?.list.clear();
    this.areaMeasurer?.list.clear();
    this.volumeMeasurer?.list.clear();
    this.volumeCache.clear();
    this.emitMeasureChange();
    return okVoid;
  }

  deleteMeasurement(id: string): AdapterResult {
    if (this.lengthMeasurer) {
      const line = [...this.lengthMeasurer.list].find((l) => l.id === id);
      if (line) {
        this.lengthMeasurer.list.delete(line);
        this.emitMeasureChange();
        return okVoid;
      }
    }
    if (this.angleMeasurer) {
      const a = [...this.angleMeasurer.list].find((m) => m.id === id);
      if (a) {
        this.angleMeasurer.list.delete(a);
        this.emitMeasureChange();
        return okVoid;
      }
    }
    if (this.areaMeasurer) {
      const a = [...this.areaMeasurer.list].find((m) => m.id === id);
      if (a) {
        this.areaMeasurer.list.delete(a);
        this.emitMeasureChange();
        return okVoid;
      }
    }
    if (this.volumeMeasurer) {
      const v = [...this.volumeMeasurer.list].find((m) => m.id === id);
      if (v) {
        this.volumeMeasurer.list.delete(v);
        this.volumeCache.delete(id);
        this.emitMeasureChange();
        return okVoid;
      }
    }
    return fail('not-found', `Measurement with id ${id} not found.`);
  }

  setMeasurementsVisible(visible: boolean): AdapterResult {
    if (this.lengthMeasurer) this.lengthMeasurer.visible = visible;
    if (this.angleMeasurer) this.angleMeasurer.visible = visible;
    if (this.areaMeasurer) this.areaMeasurer.visible = visible;
    if (this.volumeMeasurer) this.volumeMeasurer.visible = visible;
    return okVoid;
  }

  cancelMeasureCreation(): boolean {
    if (!this.currentMeasureTool) return false;

    if (this.currentMeasureTool === 'length' || this.currentMeasureTool === 'edge') {
      const m = this.lengthMeasurer as any;
      if (m && (m.isDragging || m._temp?.dimension)) {
        m.cancelCreation();
        this.emitMeasureChange();
        return true;
      }
    } else if (this.currentMeasureTool === 'area') {
      const m = this.areaMeasurer as any;
      if (m && (m._temp?.isDragging || (m._temp?.area?.points?.size ?? 0) > 0)) {
        m.cancelCreation();
        this.emitMeasureChange();
        return true;
      }
    } else if (this.currentMeasureTool === 'angle') {
      const m = this.angleMeasurer as any;
      if (m && (m._temp?.clickCount > 0 || m._temp?.firstPreview || m._temp?.anglePreview)) {
        m.cancelCreation();
        this.emitMeasureChange();
        return true;
      }
    } else if (this.currentMeasureTool === 'volume') {
      const m = this.volumeMeasurer as any;
      if (m && m._temp?.preview) {
        m.cancelCreation();
        this.emitMeasureChange();
        return true;
      }
    }
    return false;
  }

  debugState() {
    let totalElements = 0;
    for (const entry of this.modelsMap.values()) {
      totalElements += entry.jnnModel.elements.length;
    }
    const isIsolated = this.visibility.isolated.size > 0;
    let visibleCount = totalElements;
    if (isIsolated) {
      let count = 0;
      for (const id of this.visibility.isolated) {
        if (!this.visibility.hidden.has(id)) count++;
      }
      visibleCount = count;
    } else {
      visibleCount = Math.max(0, totalElements - this.visibility.hidden.size);
    }

    return {
      elementCount: totalElements,
      visibleCount,
      selected: [...this.selection],
      clipPlaneCount: this.clipPlanes.length,
      projection: this.currentProjection,
      xray: this.xray,
      models: [...this.modelsMap.entries()].map(([id, entry]) => {
        entry.model.object.updateMatrixWorld?.(true);
        const worldBox = entry.model.box && !entry.model.box.isEmpty() ? entry.model.box : null;
        return {
          id,
          elementCount: entry.jnnModel.elements.length,
          bounds: worldBox
            ? {
                min: [worldBox.min.x, -worldBox.max.z, worldBox.min.y],
                max: [worldBox.max.x, -worldBox.min.z, worldBox.max.y],
              }
            : null,
        };
      }),
    };
  }

  private parseElementId(id: string): { targetModelId: string; localId: number } {
    const lastColon = id.lastIndexOf(':');
    if (lastColon === -1) {
      const num = Number(id);
      const fallbackModelId = this.modelsMap.keys().next().value ?? '';
      return { targetModelId: fallbackModelId, localId: isNaN(num) ? -1 : num };
    }
    const modelId = id.slice(0, lastColon);
    const localId = Number(id.slice(lastColon + 1));
    let targetModelId = modelId;
    if (!this.modelsMap.has(targetModelId) && this.modelsMap.size === 1) {
      targetModelId = this.modelsMap.keys().next().value!;
    }
    return { targetModelId, localId: isNaN(localId) ? -1 : localId };
  }

  private toModelIdMap(ids: readonly string[]): Record<string, Set<number>> {
    const map: Record<string, Set<number>> = {};
    for (const id of ids) {
      const { targetModelId, localId } = this.parseElementId(id);
      if (localId === -1 || !targetModelId) continue;
      if (!map[targetModelId]) {
        map[targetModelId] = new Set<number>();
      }
      map[targetModelId].add(localId);
    }
    return map;
  }

  private applyVisibility(): void {
    if (!this.fragments) return;

    const isIsolated = this.visibility.isolated.size > 0;
    const isHidden = this.visibility.hidden.size > 0;

    for (const [modelId, entry] of this.modelsMap) {
      const model = entry.model;

      if (!isIsolated && !isHidden) {
        model.setVisible(undefined, true).catch((err) => console.warn('setVisible failed:', err));
        continue;
      }

      if (isIsolated) {
        model.setVisible(undefined, false).then(() => {
          const toShow: number[] = [];
          for (const id of this.visibility.isolated) {
            if (this.visibility.hidden.has(id)) continue;
            const { targetModelId, localId } = this.parseElementId(id);
            if (targetModelId === modelId && localId !== -1) {
              toShow.push(localId);
            }
          }
          if (toShow.length > 0) {
            model.setVisible(toShow, true).catch((err) => console.warn('setVisible failed:', err));
          }
          this.fragments?.core.update(true);
        }).catch((err) => console.warn('setVisible failed:', err));
      } else {
        const toHide: number[] = [];
        for (const id of this.visibility.hidden) {
          const { targetModelId, localId } = this.parseElementId(id);
          if (targetModelId === modelId && localId !== -1) {
            toHide.push(localId);
          }
        }
        model.setVisible(undefined, true).then(() => {
          if (toHide.length > 0) {
            model.setVisible(toHide, false).catch((err) => console.warn('setVisible failed:', err));
          }
          this.fragments?.core.update(true);
        }).catch((err) => console.warn('setVisible failed:', err));
      }
    }

    this.fragments.core.update(true);
  }

  private applyXray(): void {
    for (const [modelId, entry] of this.modelsMap) {
      if (this.xray) {
        const selectedLocalIds: number[] = [];
        for (const id of this.selection) {
          const { targetModelId, localId } = this.parseElementId(id);
          if (targetModelId === modelId && localId !== -1) {
            selectedLocalIds.push(localId);
          }
        }
        entry.model.setGhostItems(selectedLocalIds, true).catch(() => {});
      } else {
        entry.model.clearGhost();
      }
    }
    if (this.fragments) {
      this.fragments.core.update(true);
    }
  }

  private async refreshSelectionCenter(): Promise<void> {
    this.selectionCenter = null;
    const req = ++this.selectionCenterReq;
    const ids = [...this.selection].filter((id) => isVisible(id, this.visibility));
    if (!ids.length) {
      return;
    }
    const box = await this.mergedBoxOf(ids);
    if (req !== this.selectionCenterReq || this.disposed) return;
    this.selectionCenter = box?.getCenter(new THREE.Vector3()) ?? null;
  }

  private async mergedBoxOf(ids: readonly string[]): Promise<THREE.Box3 | null> {
    const box = new THREE.Box3();
    const modelMap = this.toModelIdMap(ids);
    for (const [modelKey, localIds] of Object.entries(modelMap)) {
      const entry = this.modelsMap.get(modelKey);
      if (!entry?.model?.object?.visible) continue;
      if (typeof (entry.model as any).getMergedBox === 'function') {
        try {
          const modelBox = await (entry.model as any).getMergedBox([...localIds]);
          if (modelBox && !modelBox.isEmpty()) {
            box.union(modelBox);
          }
        } catch (err) {
          console.warn('getMergedBox failed:', err);
        }
      } else if (entry.model?.box && !entry.model.box.isEmpty()) {
        box.union(entry.model.box);
      }
    }
    return box.isEmpty() ? null : box;
  }

  async pickAt(clientX: number, clientY: number): Promise<PickResult | null> {
    if (!this.world || !this.world.renderer || this.modelsMap.size === 0) return null;
    const dom = this.world.renderer.three.domElement;
    const rect = dom.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;

    const position = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );

    try {
      const raycasters = this.components?.get(OBC.Raycasters);
      const raycaster = raycasters?.get(this.world);
      if (!raycaster) return null;

      const hit = (await raycaster.castRay({ position })) as any;
      if (!hit || hit.localId === undefined || hit.localId === null) return null;

      // Ignore points clipped by active section planes
      if (hit.point && this.clipPlanes.some((p) => p.distanceToPoint(hit.point) < -1e-6)) {
        return null;
      }

      let matchedEntry: { model: FragmentsModel; jnnModel: JnnModel } | undefined;
      for (const entry of this.modelsMap.values()) {
        if (entry.model === hit.fragments || entry.model.modelId === (hit as any).modelId) {
          matchedEntry = entry;
          break;
        }
      }
      if (!matchedEntry) {
        matchedEntry = this.modelsMap.values().next().value;
      }
      if (!matchedEntry) return null;

      const elementId = `${matchedEntry.jnnModel.modelId}:${hit.localId}`;
      if (!isVisible(elementId, this.visibility)) return null;

      const point = hit.point ? toModel(hit.point) : ([0, 0, 0] as Vec3);
      let normal: Vec3 | undefined = undefined;
      const rawNormal = hit.normal ?? hit.face?.normal;
      if (rawNormal) {
        const nThree = new THREE.Vector3(rawNormal.x, rawNormal.y, rawNormal.z);
        if (hit.object) {
          nThree.transformDirection(hit.object.matrixWorld);
        }
        nThree.normalize();
        normal = toModel(nThree);
      }
      return { elementId, point, normal };
    } catch (err) {
      console.warn('pickAt failed:', err);
      return null;
    }
  }

  private onPointerDown = (ev: PointerEvent) => {
    if (ev.button !== 0) return;
    this.pointerDown = { x: ev.clientX, y: ev.clientY };
  };

  private onPointerUp = async (ev: PointerEvent) => {
    const d = this.pointerDown;
    this.pointerDown = null;
    if (!d || ev.button !== 0) return;
    const moved = Math.hypot(ev.clientX - d.x, ev.clientY - d.y);
    if (moved > 5) return;
    if (this.currentMeasureTool) {
      const m = this.currentMeasurer as any;
      if (m) {
        if (typeof m.updatePreviewLine === 'function') {
          m.updatePreviewLine();
        }
        await m.create();
        if (this.currentMeasureTool === 'volume') {
          m.endCreation?.();
        }
        this.emitMeasureChange();
      }
      return;
    }
    const hit = await this.pickAt(ev.clientX, ev.clientY);
    this.events.emit('pick', {
      result: hit,
      additive: ev.ctrlKey || ev.metaKey || ev.shiftKey,
    });
  };

  private onPointerMove = async (ev: PointerEvent) => {
    if (this.currentMeasureTool || this.walkMode) return;
    if (ev.buttons !== 0 || ev.pointerType === 'touch') return;
    const now = performance.now();
    if (now - this.lastHoverAt < 40) return;
    this.lastHoverAt = now;
    const hit = await this.pickAt(ev.clientX, ev.clientY);
    this.rememberHover(hit, ev.clientX, ev.clientY);
    const id = hit?.elementId ?? null;
    if (id !== this.hovered) {
      this.hovered = id;
      if (this.world?.renderer?.three?.domElement) {
        this.world.renderer.three.domElement.style.cursor = id ? 'pointer' : 'default';
      }
      if (this.highlighter) {
        if (id) {
          const modelIdMap = this.toModelIdMap([id]);
          this.highlighter.highlightByID('hover', modelIdMap, true, false).catch(() => {});
        } else {
          this.highlighter.clear('hover').catch(() => {});
        }
      }
      this.events.emit('hover', { elementId: id });
    }
  };

  private rememberHover(hit: PickResult | null, x: number, y: number) {
    this.lastHover = hit ? { x, y, t: performance.now(), point: toThree(hit.point) } : null;
  }

  private onPointerLeave = () => {
    if (this.hovered) {
      this.hovered = null;
      if (this.highlighter) {
        this.highlighter.clear('hover').catch(() => {});
      }
      this.events.emit('hover', { elementId: null });
    }
  };

  private updateWalkMovement = (time: number) => {
    if (!this.walkMode || !this.world) return;
    if (this.lastWalkTime === 0) this.lastWalkTime = time;
    const dt = Math.min((time - this.lastWalkTime) / 1000, 0.1);
    this.lastWalkTime = time;

    const controls = this.world.camera.controls;
    const dist = this.walkSpeed * dt;

    if (this.walkActiveKeys.has('w') || this.walkActiveKeys.has('arrowup')) {
      controls.forward(dist, false);
    }
    if (this.walkActiveKeys.has('s') || this.walkActiveKeys.has('arrowdown')) {
      controls.forward(-dist, false);
    }
    if (this.walkActiveKeys.has('a') || this.walkActiveKeys.has('arrowleft')) {
      controls.truck(-dist, 0, false);
    }
    if (this.walkActiveKeys.has('d') || this.walkActiveKeys.has('arrowright')) {
      controls.truck(dist, 0, false);
    }
    if (this.walkActiveKeys.has('e')) {
      controls.elevate(dist, false);
    }
    if (this.walkActiveKeys.has('q')) {
      controls.elevate(-dist, false);
    }

    this.walkRaf = requestAnimationFrame(this.updateWalkMovement);
  };

  private onWalkKeyDown = (e: KeyboardEvent) => {
    if (!this.walkMode) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    const key = e.key.toLowerCase();
    if (['w', 'a', 's', 'd', 'q', 'e', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) {
      const isNewPress = !this.walkActiveKeys.has(key);
      this.walkActiveKeys.add(key);
      e.preventDefault();
      if (isNewPress && this.world) {
        const controls = this.world.camera.controls;
        const minStep = Math.max(0.05, this.walkSpeed * 0.05);
        if (key === 'w' || key === 'arrowup') controls.forward(minStep, false);
        else if (key === 's' || key === 'arrowdown') controls.forward(-minStep, false);
        else if (key === 'a' || key === 'arrowleft') controls.truck(-minStep, 0, false);
        else if (key === 'd' || key === 'arrowright') controls.truck(minStep, 0, false);
        else if (key === 'e') controls.elevate(minStep, false);
        else if (key === 'q') controls.elevate(-minStep, false);
      }
    } else if (key === 'escape') {
      this.setWalkMode(false);
      e.preventDefault();
    }
  };

  private onWalkKeyUp = (e: KeyboardEvent) => {
    if (!this.walkMode) return;
    const key = e.key.toLowerCase();
    this.walkActiveKeys.delete(key);
  };

  setWalkMode(enabled: boolean): AdapterResult {
    if (!this.world) return fail('not-loaded', 'Viewer is not mounted.');
    if (this.walkMode === enabled) return okVoid;

    if (enabled) {
      if (this.currentMeasureTool) {
        this.setMeasureTool(null);
      }
      const flat = this.currentProjection !== 'perspective';
      this.walkMode = true;
      // That Open refuses to walk with a flat camera, so this waits for the switch.
      this.setProjection('perspective', () => {
        if (!this.walkMode || !this.world) return;
        this.world.camera.set('FirstPerson');
        this.world.camera.controls.mouseButtons.left = CameraControls.ACTION.ROTATE;
      });
      if (flat) this.events.emit('projectionChange', { projection: 'perspective' });
      this.walkActiveKeys.clear();
      this.lastWalkTime = 0;
      window.addEventListener('keydown', this.onWalkKeyDown);
      window.addEventListener('keyup', this.onWalkKeyUp);
      this.walkRaf = requestAnimationFrame(this.updateWalkMovement);
      this.events.emit('walkModeChange', { enabled: true });
    } else {
      this.walkMode = false;
      this.walkActiveKeys.clear();
      window.removeEventListener('keydown', this.onWalkKeyDown);
      window.removeEventListener('keyup', this.onWalkKeyUp);
      if (this.walkRaf) {
        cancelAnimationFrame(this.walkRaf);
        this.walkRaf = 0;
      }
      this.world.camera.set('Orbit');
      this.configureControls();
      this.applyMouseMapping(false);
      this.events.emit('walkModeChange', { enabled: false });
    }
    return okVoid;
  }

  isWalkMode(): boolean {
    return this.walkMode;
  }

  setWalkSpeed(speed: number): void {
    this.walkSpeed = Math.max(0.5, Math.min(speed, 20));
  }

  async captureScreenshot(options?: {
    mimeType?: string;
    quality?: number;
    maxWidth?: number;
    maxHeight?: number;
  }): Promise<string | null> {
    if (!this.world?.renderer?.three || !this.world.scene?.three || !this.world.camera?.three) return null;
    // Section handles are controls, not part of the picture.
    const gizmo = this.sectionGizmo?.group;
    const gizmoShown = gizmo?.visible ?? false;
    if (gizmo) gizmo.visible = false;
    this.world.renderer.three.render(this.world.scene.three, this.world.camera.three);
    if (gizmo) gizmo.visible = gizmoShown;
    const dom = this.world.renderer.three.domElement;
    const mime = options?.mimeType || 'image/png';
    const quality = options?.quality ?? 0.92;
    if (!options?.maxWidth && !options?.maxHeight) {
      return dom.toDataURL(mime, quality);
    }
    const maxW = options.maxWidth || dom.width;
    const maxH = options.maxHeight || dom.height;
    const scale = Math.min(maxW / dom.width, maxH / dom.height, 1);
    const w = Math.max(1, Math.round(dom.width * scale));
    const h = Math.max(1, Math.round(dom.height * scale));
    const thumb = document.createElement('canvas');
    thumb.width = w;
    thumb.height = h;
    const ctx = thumb.getContext('2d');
    if (!ctx) return dom.toDataURL(mime, quality);
    ctx.drawImage(dom, 0, 0, w, h);
    return thumb.toDataURL(mime, quality);
  }

  on<K extends keyof ViewerEvents>(event: K, handler: (payload: ViewerEvents[K]) => void): () => void {
    return this.events.on(event, handler);
  }
}
