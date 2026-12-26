import * as THREE from 'three';
import type { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import type { Vec3 } from './ViewerAdapter';
import { clipEdge, joinLines } from './snap';

/** Metres past the plane where the models are cut: exactly on it may lie whole faces, such as the top of a floor. */
const CUT_INSIDE = 0.001;
/** Metres past the plane where the cut is drawn, or the plane that makes it would hide it. */
const DRAWN_INSIDE = 0.01;
/** Selected elements lie over the others. */
const LIT_INSIDE = 0.006;

/** The part of a That Open model that is needed to cut it. */
export interface CuttableModel {
  object: { matrixWorld: THREE.Matrix4 };
  getItemsIdsWithGeometry(): Promise<number[]>;
  getBoxes(localIds: number[]): Promise<THREE.Box3[]>;
  getSection(plane: THREE.Plane, localIds?: number[]): Promise<{ buffer: Float32Array; index: number; fillsIndices: number[] }>;
}

/** Outline (pairs of points) and fill (triangles of those points) in the model's own coordinates. */
export interface CutShape {
  points: Float32Array;
  triangles: number[];
}

/** Range of a box along the plane's normal: negative is cut away. */
function reach(box: THREE.Box3, { normal: n, constant }: THREE.Plane): [number, number] {
  const c = box.min.dot(n) + constant;
  const size = [box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z] as const;
  const steps = [n.x * size[0], n.y * size[1], n.z * size[2]] as const;
  return [c + steps.reduce((s, v) => s + Math.min(v, 0), 0), c + steps.reduce((s, v) => s + Math.max(v, 0), 0)];
}

/** Cuts one model by planes. Remembers where its elements are, so that only those on a plane are looked at. */
export class ModelCutter {
  private items: Promise<{ id: number; box: THREE.Box3 }[]> | null = null;

  constructor(private readonly model: CuttableModel) {}

  private elements(): Promise<{ id: number; box: THREE.Box3 }[]> {
    this.items ??= (async () => {
      const ids = await this.model.getItemsIdsWithGeometry();
      const boxes = await this.model.getBoxes(ids);
      return ids.flatMap((id, i) => (boxes[i] && !boxes[i].isEmpty() ? [{ id, box: boxes[i] }] : []));
    })().catch((err) => {
      this.items = null;
      throw err;
    });
    return this.items;
  }

  private local(plane: THREE.Plane): THREE.Plane {
    const inside = plane.clone();
    inside.constant -= CUT_INSIDE;
    return inside.applyMatrix4(this.model.object.matrixWorld.clone().invert());
  }

  /** Where the plane cuts the elements that are `shown`. */
  async cut(plane: THREE.Plane, shown: (localId: number) => boolean): Promise<CutShape> {
    const ids = (await this.elements()).flatMap(({ id, box }) => {
      const [low, high] = reach(box, plane);
      return low <= CUT_INSIDE && high >= 0 && shown(id) ? [id] : [];
    });
    return this.section(this.local(plane), ids);
  }

  /** The engine has room for a fixed number of lines and drops the rest without a word. */
  private async section(plane: THREE.Plane, ids: number[]): Promise<CutShape> {
    if (ids.length === 0) return { points: new Float32Array(), triangles: [] };
    const { buffer, index, fillsIndices } = await this.model.getSection(plane, ids);
    if (index * 3 < buffer.length || ids.length === 1) {
      return { points: buffer.slice(0, Math.min(index * 3, buffer.length)), triangles: fillsIndices };
    }
    const half = ids.length >> 1;
    const [a, b] = [await this.section(plane, ids.slice(0, half)), await this.section(plane, ids.slice(half))];
    const points = new Float32Array(a.points.length + b.points.length);
    points.set(a.points);
    points.set(b.points, a.points.length);
    const shift = a.points.length / 3;
    return { points, triangles: [...a.triangles, ...b.triangles.map((i) => i + shift)] };
  }

  /** Element whose cut covers a point of the plane. */
  async elementAt(plane: THREE.Plane, point: THREE.Vector3, shown: (localId: number) => boolean): Promise<number | null> {
    const near = (await this.elements())
      .filter(({ id, box }) => box.distanceToPoint(point) < DRAWN_INSIDE && shown(id))
      // Of two that share the place, the smaller one: a column in a slab.
      .map((e) => ({ ...e, size: e.box.getSize(new THREE.Vector3()).length() }))
      .sort((p, q) => p.size - q.size);
    const local = this.local(plane);
    const at = local.projectPoint(point.clone().applyMatrix4(this.model.object.matrixWorld.clone().invert()), new THREE.Vector3());
    for (const { id } of near) if (covers(await this.section(local, [id]), at, local.normal)) return id;
    return null;
  }
}

/** Whether a point of the cut lies on its fill. Looked at along the axis the plane faces most. */
export function covers({ points: p, triangles }: CutShape, at: THREE.Vector3, normal: THREE.Vector3): boolean {
  const [x, y, z] = [Math.abs(normal.x), Math.abs(normal.y), Math.abs(normal.z)];
  const [u, v] = x >= y && x >= z ? [1, 2] : y >= z ? [0, 2] : [0, 1];
  const [pu, pv] = [at.getComponent(u), at.getComponent(v)];
  // Runs over a whole building with every move of the mouse: plain numbers only.
  for (let i = 0; i + 2 < triangles.length; i += 3) {
    const [a, b, c] = [triangles[i]! * 3, triangles[i + 1]! * 3, triangles[i + 2]! * 3];
    const [av, bv, cv] = [p[a + v]!, p[b + v]!, p[c + v]!];
    if ((av < pv && bv < pv && cv < pv) || (av > pv && bv > pv && cv > pv)) continue;
    const [au, bu, cu] = [p[a + u]!, p[b + u]!, p[c + u]!];
    const ab = (bu - au) * (pv - av) - (bv - av) * (pu - au);
    const bc = (cu - bu) * (pv - bv) - (cv - bv) * (pu - bu);
    const ca = (au - cu) * (pv - cv) - (av - cv) * (pu - cu);
    if ((ab >= 0 && bc >= 0 && ca >= 0) || (ab <= 0 && bc <= 0 && ca <= 0)) return true;
  }
  return false;
}

/** Dark fill and outline where one plane cuts through the models, and the lines of it to snap to. */
export class SectionCut {
  readonly object = new THREE.Group();
  private lines: [Vec3, Vec3][] | null = null;

  constructor(
    /** Keeps what lies on the side of its normal. */
    readonly plane: THREE.Plane,
    private readonly parts: { shape: CutShape; matrix: THREE.Matrix4 }[],
    materials: { line: LineMaterial; fill: THREE.Material },
    private readonly inside = DRAWN_INSIDE,
  ) {
    for (const { shape, matrix } of parts) {
      if (shape.points.length === 0) continue;
      const fill = new THREE.Mesh(
        new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(shape.points, 3)).setIndex(shape.triangles),
        materials.fill,
      );
      const outline = new LineSegments2(new LineSegmentsGeometry().setPositions(shape.points), materials.line);
      this.object.add(fill, outline);
      for (const o of [fill, outline]) o.applyMatrix4(matrix);
    }
    this.slideTo(plane);
  }

  /** Moves the picture along with its plane, until there is one of the new place. */
  slideTo(plane: THREE.Plane): void {
    this.object.position.copy(this.plane.normal).multiplyScalar(this.inside - CUT_INSIDE + this.plane.constant - plane.constant);
  }

  /** Whether this is the cut `plane` makes. */
  isOf(plane: THREE.Plane): boolean {
    return Math.abs(plane.constant - this.plane.constant) < 1e-6 && plane.normal.distanceToSquared(this.plane.normal) < 1e-12;
  }

  /** Whether a point of the plane lies on something that is cut. */
  covers(point: THREE.Vector3): boolean {
    return this.parts.some(({ shape, matrix }) => {
      const back = matrix.clone().invert();
      return covers(shape, point.clone().applyMatrix4(back), this.plane.normal.clone().transformDirection(back));
    });
  }

  /** Outline of the elements, in model coordinates (+Z up). The engine gives it in pieces, one per triangle. */
  outline(): [Vec3, Vec3][] {
    this.lines ??= joinLines(
      this.parts.flatMap(({ shape: { points }, matrix }) => {
        const out: [Vec3, Vec3][] = [];
        const p = new THREE.Vector3();
        const at = (i: number): Vec3 => {
          this.plane.projectPoint(p.fromArray(points, i).applyMatrix4(matrix), p);
          return [p.x, -p.z, p.y];
        };
        for (let i = 0; i + 5 < points.length; i += 6) out.push([at(i), at(i + 3)]);
        return out;
      }),
    );
    return this.lines;
  }

  dispose(): void {
    this.object.removeFromParent();
    this.object.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
  }
}

/** Metres a plane may jump and take its picture along; further away it shows something else. */
const SLIDE = 1;

/** A model as it is shown now. */
export interface ShownModel {
  id: string;
  model: CuttableModel;
  shown(localId: number): boolean;
  selected(localId: number): boolean;
}

export interface CutHit {
  point: THREE.Vector3;
  plane: THREE.Plane;
  /** Along the line of sight. */
  distance: number;
}

interface Entry {
  cut: SectionCut;
  /** Plane of the section it belongs to; it moves while the section is dragged. */
  plane: THREE.Plane;
  round: number;
  /** The selected elements once more, in their own colour. */
  lit: SectionCut | null;
  litRound: number;
}

const toVec3 = ({ x, y, z }: THREE.Vector3): Vec3 => [x, -z, y];

/** Distance from a point to a line between two others. */
function distanceTo(p: Vec3, [a, b]: [Vec3, Vec3]): number {
  const [ex, ey, ez] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const [px, py, pz] = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
  const t = Math.min(1, Math.max(0, (px * ex + py * ey + pz * ez) / (ex * ex + ey * ey + ez * ez || 1)));
  return Math.hypot(px - ex * t, py - ey * t, pz - ez * t);
}

/** The cuts of everything a section goes through, following it while it is dragged. */
export class SectionCuts {
  readonly object = new THREE.Group();
  private planes: readonly THREE.Plane[] = [];
  private later: (plane: THREE.Plane) => boolean = () => false;
  private entries: Entry[] = [];
  private readonly cutters = new WeakMap<CuttableModel, ModelCutter>();
  /** Raised when the models look different: cuts made before are out of date. */
  private round = 0;
  private litRound = 0;
  private working = false;
  private disposed = false;

  constructor(
    private readonly models: () => ShownModel[],
    private readonly materials: { line: LineMaterial; fill: THREE.Material; lit: THREE.Material },
  ) {}

  /** Planes that cut through the models. Those `later` holds for keep the picture they have for now. */
  show(planes: readonly THREE.Plane[], later: (plane: THREE.Plane) => boolean = () => false): void {
    this.planes = planes;
    this.later = later;
    this.entries = this.entries.filter((entry) => {
      const plane =
        planes.find((p) => p === entry.plane) ??
        planes.find((p) => p.normal.distanceToSquared(entry.cut.plane.normal) < 1e-12 && Math.abs(p.constant - entry.cut.plane.constant) < SLIDE);
      if (!plane) drop(entry);
      else {
        entry.plane = plane;
        entry.cut.slideTo(plane);
        entry.lit?.slideTo(plane);
      }
      return plane;
    });
    void this.work();
  }

  /** After a model came, went, or shows other elements. */
  modelsChanged(): void {
    this.round++;
    void this.work();
  }

  selectionChanged(): void {
    this.litRound++;
    void this.work();
  }

  dispose(): void {
    this.disposed = true;
    this.show([]);
    this.object.removeFromParent();
    for (const material of Object.values(this.materials)) material.dispose();
  }

  /** Nearest place where a line of sight meets something that is cut, unless one of the `clip` planes hides it. */
  hit(ray: THREE.Ray, clip: readonly THREE.Plane[], flat: boolean): CutHit | null {
    let best: CutHit | null = null;
    for (const { cut, plane } of this.ready()) {
      const distance = this.along(ray, plane, flat);
      if (distance === null || (best && best.distance <= distance)) continue;
      const point = ray.origin.clone().addScaledVector(ray.direction, distance);
      if (clip.some((p) => p !== plane && p.distanceToPoint(point) < -1e-6) || !cut.covers(point)) continue;
      best = { point, plane, distance };
    }
    return best;
  }

  /** Outlines around a line of sight, as far as `beside` is from it. */
  linesNear(ray: THREE.Ray, beside: THREE.Ray, clip: readonly THREE.Plane[], flat: boolean): [Vec3, Vec3][] {
    const out: [Vec3, Vec3][] = [];
    for (const { cut, plane } of this.ready()) {
      const [t, u] = [this.along(ray, plane, flat), this.along(beside, plane, flat)];
      if (t === null || u === null) continue;
      const point = ray.origin.clone().addScaledVector(ray.direction, t);
      const reach = point.distanceTo(beside.origin.clone().addScaledVector(beside.direction, u));
      const at = toVec3(point);
      const others = clip.filter((p) => p !== plane).map((p) => ({ n: toVec3(p.normal), d: p.constant }));
      for (const line of cut.outline()) {
        if (distanceTo(at, line) > reach) continue;
        const kept = clipEdge(line, others);
        if (kept) out.push(kept);
      }
    }
    return out;
  }

  /** The element that is cut at a place `hit` gave. */
  async elementAt({ point, plane }: CutHit): Promise<{ modelId: string; localId: number } | null> {
    const at = plane.clone();
    for (const { id, model, shown } of this.models()) {
      const localId = await this.cutter(model).elementAt(at, point, shown);
      if (localId !== null) return { modelId: id, localId };
    }
    return null;
  }

  private ready(): Entry[] {
    return this.entries.filter((e) => this.isCurrent(e));
  }

  private isCurrent({ cut, plane, round }: Entry): boolean {
    return round === this.round && cut.isOf(plane);
  }

  /** How far along a line of sight a plane is, seen from the side it cuts away. */
  private along({ origin, direction }: THREE.Ray, { normal, constant }: THREE.Plane, flat: boolean): number | null {
    const facing = direction.dot(normal);
    if (facing < 1e-3) return null;
    const t = -(origin.dot(normal) + constant) / facing;
    // Behind a perspective camera. A flat view has no behind.
    return t < 0 && !flat ? null : t;
  }

  private cutter(model: CuttableModel): ModelCutter {
    const cutter = this.cutters.get(model) ?? new ModelCutter(model);
    this.cutters.set(model, cutter);
    return cutter;
  }

  /** Cuts what `which` holds for. */
  private async parts(at: THREE.Plane, which: (model: ShownModel, localId: number) => boolean) {
    const out: { shape: CutShape; matrix: THREE.Matrix4 }[] = [];
    for (const m of this.models()) {
      out.push({ shape: await this.cutter(m.model).cut(at, (id) => which(m, id)), matrix: m.model.object.matrixWorld.clone() });
    }
    return out;
  }

  /** Makes the missing cuts one by one, always for where the planes are by then. */
  private async work(): Promise<void> {
    if (this.working) return;
    this.working = true;
    while (!this.disposed) {
      const { round, litRound } = this;
      const plane = this.planes.find((p) => !this.later(p) && !this.entries.some((e) => e.plane === p && this.isCurrent(e)));
      const unlit = plane ? undefined : this.entries.find((e) => e.litRound !== litRound && this.isCurrent(e));
      try {
        if (plane) {
          const at = plane.clone();
          const cut = new SectionCut(at, await this.parts(at, (m, id) => m.shown(id)), this.materials);
          const now = this.planes.includes(plane) ? plane : this.planes.find((p) => cut.isOf(p));
          if (!now || this.disposed) {
            cut.dispose();
            continue;
          }
          const old = this.entries.find((e) => e.plane === now);
          cut.slideTo(now);
          this.object.add(cut.object);
          this.entries = [...this.entries.filter((e) => e !== old), { cut, plane: now, round, lit: old?.lit ?? null, litRound: -1 }];
          old?.cut.dispose();
        } else if (unlit) {
          const at = unlit.cut.plane;
          const materials = { ...this.materials, fill: this.materials.lit };
          const lit = new SectionCut(at, await this.parts(at, (m, id) => m.shown(id) && m.selected(id)), materials, LIT_INSIDE);
          if (!this.entries.includes(unlit)) {
            lit.dispose();
            continue;
          }
          unlit.lit?.dispose();
          unlit.lit = lit;
          unlit.litRound = litRound;
          lit.slideTo(unlit.plane);
          this.object.add(lit.object);
        } else break;
      } catch (err) {
        // A model that was closed meanwhile: go on with the others.
        if (round !== this.round) continue;
        console.warn('Cutting the models failed:', err);
        break;
      }
    }
    this.working = false;
  }
}

function drop({ cut, lit }: Entry): void {
  cut.dispose();
  lit?.dispose();
}
