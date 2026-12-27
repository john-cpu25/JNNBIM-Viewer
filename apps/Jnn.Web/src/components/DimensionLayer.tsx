import { useEffect, useRef, useState, type RefObject } from 'react';
import { useApp } from '../state/AppContext';
import { openedSection } from '../state/store';
import { useTranslation, type TranslationKey } from '../i18n';
import { storeyZ } from '../domain/model';
import { formatMeasure } from '../lib/measure';
import { lineSectionDirection } from '../viewer/sectionMath';
import {
  along, cross, dimensionGraphic, dimensionLine, dimensionText, dimensionValue, distance, dot, flatViewNormal, makeDimension,
  onPlane, planeThrough, sub, unit, workPlane, type Dimension, type DimensionGraphic, type ScreenPoint, type WorkPlane,
} from '../viewer/dimension';
import { findSnap, type Snap, type SnapKind } from '../viewer/snap';
import type { CameraState, SnapScene, Vec3 } from '../viewer/ViewerAdapter';

/** A press that moves further than this turns or pans the view. */
const CLICK_PX = 5;
/** Two points closer than this are the same one. */
const MIN_LENGTH = 0.001;
/** The dimension line catches the line of another dimension this close, pixels. */
const ALIGN_PX = 8;
/** Metres a point may lie outside the section and its dimension still show: points on the cut do. */
const ON_CUT = 0.03;

const SNAP_LABEL: Record<SnapKind, TranslationKey> = {
  endpoint: 'measure.snapVertex',
  midpoint: 'measure.snapMiddle',
  perpendicular: 'measure.snapPerpendicular',
  nearest: 'measure.snapEdge',
  face: 'measure.snapFace',
};

/** What has been clicked so far. */
interface Draft {
  a: Vec3;
  /** Set once both points are there: the next click places the dimension line. */
  b?: Vec3;
  plane?: WorkPlane;
  /** Of a chain: the dimension it goes on from. */
  chain?: Dimension;
}

interface Label {
  id: string;
  at: ScreenPoint;
  text: string;
}

const path = (lines: [ScreenPoint, ScreenPoint][]) => lines.map(([p, q]) => `M${p.x} ${p.y}L${q.x} ${q.y}`).join('');

/** Area and volume of one storey have the same middle: the second goes under the first. */
function stacked(labels: Label[]): Label[] {
  const out: Label[] = [];
  for (const label of labels) {
    let { y } = label.at;
    while (out.some((o) => Math.abs(o.at.x - label.at.x) < 60 && Math.abs(o.at.y - y) < 26)) y += 26;
    out.push({ ...label, at: { x: label.at.x, y } });
  }
  return out;
}

/** Lines of a work plane, to see where it lies. */
function planeGrid(plane: WorkPlane, half: number, center: Vec3): [Vec3, Vec3][] {
  const v = cross(plane.normal, plane.u);
  const at = (x: number, y: number) => along(along(center, plane.u, x), v, y);
  return Array.from({ length: 9 }, (_, i) => -half + (i * half) / 4).flatMap((t): [Vec3, Vec3][] => [
    [at(t, -half), at(t, half)],
    [at(-half, t), at(half, t)],
  ]);
}

/** Dimensions and quantities drawn over the model, and the tool that makes dimensions. */
export function DimensionLayer({ host }: { host: RefObject<HTMLDivElement | null> }) {
  const { state, dispatch, viewer, active: paneActive, tabs } = useApp();
  const { t } = useTranslation();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [cursor, setCursor] = useState<{ client: ScreenPoint; scene: SnapScene; around: boolean } | null>(null);
  const [, redraw] = useState(0);

  const { dimension: options, measureSettings: settings } = state;
  const tool = state.measureTool === 'length' || state.measureTool === 'edge' ? state.measureTool : null;
  const active = tool !== null && !state.walkMode && !!viewer?.snapSceneAt;
  const rotation = state.model.projectRotation ?? 0;
  const drawn = openedSection(state);

  const camera = (): CameraState | null => {
    const c = viewer?.getCamera();
    return c?.ok ? c.value : null;
  };

  /** Plane of the drawing being looked at, or the one the user chose. Null: it follows from the points. */
  const givenPlane = (through?: Vec3): WorkPlane | null => {
    const { plan, section } = state;
    if (plan && section?.kind === 'box') {
      const storey = state.model.storeys.find((s) => s.id === plan.storeyId);
      const [low, high] = [section.min[2], section.max[2]];
      const z = Math.min(high, Math.max(low, storey ? storeyZ(storey) : low));
      return workPlane([0, 0, z], [0, 0, 1], rotation);
    }
    const view = camera();
    const back = view ? unit(sub(view.position, view.target)) : null;
    if (drawn) {
      const normal = lineSectionDirection(drawn.rotation, drawn.flipped);
      if (back && Math.abs(dot(back, normal)) > 0.2) return workPlane(drawn.from, normal, rotation);
    }
    const chosen = options.plane;
    const storey = chosen.kind === 'storey' ? state.model.storeys.find((s) => s.id === chosen.storeyId) : undefined;
    const plane = chosen.kind === 'face' ? chosen.plane : storey ? workPlane([0, 0, storeyZ(storey)], [0, 0, 1], rotation) : null;
    // Seen edge-on there is nothing to draw on.
    if (plane && back && Math.abs(dot(back, plane.normal)) > 0.1) return plane;
    const flat = view && flatViewNormal(view, rotation);
    return flat ? workPlane(through ?? [0, 0, 0], flat, rotation) : null;
  };

  const planeFor = (a: Vec3, b: Vec3): WorkPlane => {
    const view = camera() ?? { position: [1, -1, 1], target: [0, 0, 0], projection: 'perspective' };
    return givenPlane(a) ?? planeThrough(a, b, view, rotation);
  };

  const project = (p: Vec3) => viewer?.modelToScreen?.(p) ?? null;
  const local = (client: ScreenPoint): ScreenPoint => {
    const r = host.current?.getBoundingClientRect();
    return { x: client.x - (r?.left ?? 0), y: client.y - (r?.top ?? 0) };
  };

  const snapAt = (scene: SnapScene, client: ScreenPoint): Snap | null =>
    findSnap(scene, local(client), project, settings.snap, draft && !draft.b ? draft.a : null, givenPlane(draft?.a));

  /** Where the dimension line goes: under the cursor, or in line with another dimension near it. */
  const lineAt = (d: Draft, client: ScreenPoint): Vec3 => {
    const plane = d.plane!;
    const free = viewer?.screenToPlane?.(client.x, client.y, plane.origin, plane.normal);
    if (!free) return d.b!;
    const mouse = local(client);
    const dir = makeDimension('', 'length', plane, d.a, d.b!, free, options.type).dir;
    for (const other of state.dimensions) {
      if (Math.abs(dot(other.dir, dir)) < 0.9999 || Math.abs(dot(other.plane.normal, plane.normal)) < 0.9999) continue;
      const [p, q] = dimensionLine(other).map(project);
      if (!p || !q) continue;
      const l = Math.hypot(q.x - p.x, q.y - p.y);
      if (l > 1 && Math.abs((mouse.x - p.x) * (q.y - p.y) - (mouse.y - p.y) * (q.x - p.x)) / l < ALIGN_PX) return onPlane(other.at, plane);
    }
    return free;
  };

  /** Dimension of a chain: along the same line as the one before. */
  const chained = (id: string, d: Dimension, b: Vec3): Dimension => ({ ...d, id, a: d.b, b: onPlane(b, d.plane) });

  const newId = () => `dim-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const add = (dimension: Dimension) => {
    if (dimensionValue(dimension) < MIN_LENGTH) return false;
    dispatch({ type: 'addDimension', dimension });
    setDraft(options.chain ? { a: dimension.b, chain: dimension } : null);
    return true;
  };

  const click = async (client: ScreenPoint, dropped: () => boolean) => {
    if (!viewer || !tool) return;
    if (draft?.b) {
      add(makeDimension(newId(), tool, draft.plane!, draft.a, draft.b, lineAt(draft, client), options.type));
      return;
    }
    // What was marked there is what is meant; looking again can take a while on a slow graphics card.
    const marked = cursor?.around && distance([cursor.client.x, cursor.client.y, 0], [client.x, client.y, 0]) < 1;
    const scene = marked ? cursor.scene : await viewer.snapSceneAt!(client.x, client.y);
    if (dropped()) return;
    if (options.pickingPlane) {
      const { hit } = scene;
      if (!hit?.normal) return;
      dispatch({
        type: 'setDimensionOptions',
        options: { plane: { kind: 'face', plane: workPlane(hit.point, hit.normal, rotation) }, pickingPlane: false },
      });
      setDraft(null);
      return;
    }
    const snap = snapAt(scene, client);
    // Touch has no hover. With a mouse the cursor may be elsewhere by now.
    setCursor((c) => c ?? { client, scene, around: true });
    if (!snap) return;
    if (tool === 'edge') {
      const [a, b] = snap.edge ?? [];
      if (a && b) setDraft({ a, b, plane: planeFor(a, b) });
    } else if (!draft) setDraft({ a: snap.point });
    else if (draft.chain) add(chained(newId(), draft.chain, snap.point));
    else {
      const plane = planeFor(draft.a, snap.point);
      if (distance(onPlane(draft.a, plane), onPlane(snap.point, plane)) > MIN_LENGTH) setDraft({ a: draft.a, b: snap.point, plane });
    }
  };

  // ---- pointer and keyboard
  const live = useRef({ click, draft, options, paneActive });
  live.current = { click, draft, options, paneActive };
  // On another drawing or plane the points so far mean something else.
  useEffect(() => {
    setDraft(null);
    setCursor(null);
  }, [active, tool, tabs?.look, state.plan?.storeyId, drawn?.flipped, options.plane]);
  // A chain ends when its box is unticked, and when the dimension it goes on from is deleted.
  const chainGone = !!draft?.chain && (!options.chain || !state.dimensions.some((d) => d.id === draft.chain!.id));
  useEffect(() => {
    if (chainGone) setDraft(null);
  }, [chainGone]);

  useEffect(() => {
    const el = host.current;
    if (!active || !el || !viewer) return;
    el.style.cursor = 'crosshair';
    let press: ScreenPoint | null = null;
    let wanted: ScreenPoint | null = null;
    let looking = false;
    let gone = false;
    let clicks = Promise.resolve();
    let waiting = 0;
    /** Raised by Esc: clicks from before it no longer count. */
    let round = 0;
    const over = (e: PointerEvent) => el.contains(e.target as Node);

    /** One look at a time, always at the latest place. */
    const look = async () => {
      if (looking) return;
      looking = true;
      while (wanted && !gone) {
        const client = wanted;
        wanted = null;
        if (live.current.draft?.b) {
          setCursor({ client, scene: { hit: null, edges: [] }, around: false });
          continue;
        }
        // While the mouse moves only what is right under it, to keep up in large models; around it once it rests.
        for (const around of [false, true]) {
          const scene = await viewer.snapSceneAt!(client.x, client.y, around);
          if (gone) return;
          setCursor({ client, scene, around });
          if (wanted) break;
        }
      }
      looking = false;
    };
    const down = (e: PointerEvent) => {
      press = e.button === 0 && over(e) ? { x: e.clientX, y: e.clientY } : null;
    };
    const move = (e: PointerEvent) => {
      if (!over(e)) return setCursor(null);
      if (e.buttons !== 0) return;
      wanted = { x: e.clientX, y: e.clientY };
      void look();
    };
    const up = (e: PointerEvent) => {
      const from = press;
      press = null;
      if (!from || Math.hypot(e.clientX - from.x, e.clientY - from.y) > CLICK_PX) return;
      const client = { x: e.clientX, y: e.clientY };
      const mine = round;
      const dropped = () => gone || mine !== round;
      waiting++;
      // In turn, each on what the one before left.
      clicks = clicks
        .then(() => new Promise<void>((done) => setTimeout(done)))
        .then(() => (dropped() ? undefined : live.current.click(client, dropped)))
        .catch((err) => console.warn('Dimension click failed:', err))
        .finally(() => waiting--);
    };
    const key = (e: KeyboardEvent) => {
      const { draft: d, options: o } = live.current;
      if (!live.current.paneActive) return;
      if (e.key !== 'Escape' && !(e.key === 'Enter' && d?.chain)) return;
      if (!d && !o.pickingPlane && waiting === 0) return;
      round++;
      // Ends what is being drawn; the next Esc closes the panel.
      e.stopImmediatePropagation();
      e.preventDefault();
      setDraft(null);
      if (o.pickingPlane) dispatch({ type: 'setDimensionOptions', options: { pickingPlane: false } });
    };
    // Capture: the viewer stops some of these events on their way down.
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('keydown', key, true);
    return () => {
      gone = true;
      el.style.cursor = '';
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('keydown', key, true);
    };
  }, [active, host, viewer, dispatch]);

  // ---- drawing
  const shown = state.measurementsVisible && (state.dimensions.length > 0 || state.takeoffs.length > 0);
  useEffect(() => {
    if (!viewer || (!shown && !active)) return;
    const again = () => redraw((n) => n + 1);
    const off = viewer.on('cameraChange', again);
    window.addEventListener('resize', again);
    return () => {
      off();
      window.removeEventListener('resize', again);
    };
  }, [viewer, shown, active]);
  // The section reaches the viewer after this has been drawn.
  useEffect(() => redraw((n) => n + 1), [state.section]);

  const textOf = (d: Dimension) => dimensionText(dimensionValue(d), settings.unit, settings.precision);
  const cutAway = (points: Vec3[]) => points.every((p) => viewer?.isPointClipped?.(p, ON_CUT));
  const graphics = (): { dimensions: { id: string; graphic: DimensionGraphic }[]; labels: Label[] } => {
    if (!shown) return { dimensions: [], labels: [] };
    return {
      dimensions: state.dimensions.flatMap((d) => {
        const graphic = cutAway([d.a, d.b]) ? null : dimensionGraphic(d, textOf(d), project);
        return graphic ? [{ id: d.id, graphic }] : [];
      }),
      labels: stacked(state.measurements.flatMap((m) => {
        const at = m.label !== undefined && m.points[0] && !cutAway(m.points) ? project(m.points[0]) : null;
        return at ? [{ id: m.id, at, text: `${m.label} · ${formatMeasure(m.value, m.unit, settings.precision)}` }] : [];
      })),
    };
  };
  const { dimensions, labels } = graphics();

  const latest = useRef(graphics);
  latest.current = graphics;
  useEffect(() => {
    if (!shown || !viewer?.setScreenshotOverlay) return;
    viewer.setScreenshotOverlay((ctx) => paint(ctx, latest.current()));
    return () => viewer.setScreenshotOverlay?.(null);
  }, [viewer, shown]);

  const snap = active && cursor && !draft?.b && !options.pickingPlane ? snapAt(cursor.scene, cursor.client) : null;
  let preview: Dimension | null = null;
  if (active && cursor && draft && tool) {
    if (draft.b) preview = makeDimension('', tool, draft.plane!, draft.a, draft.b, lineAt(draft, cursor.client), options.type);
    else if (snap && draft.chain) preview = chained('', draft.chain, snap.point);
    else if (snap && distance(draft.a, snap.point) > MIN_LENGTH) {
      preview = makeDimension('', tool, planeFor(draft.a, snap.point), draft.a, snap.point, snap.point, 'aligned');
    }
  }
  const previewGraphic = preview && dimensionGraphic(preview, textOf(preview), project);
  const mark = snap && project(snap.point);
  const start = active && draft && !draft.b ? project(draft.a) : null;
  const edge = snap?.edge?.map(project);
  const chosenPlane = active && options.plane.kind !== 'auto' && !state.plan && !state.sectionView ? givenPlane() : null;
  const facePick = active && options.pickingPlane ? cursor?.scene.hit : null;
  const grid: [ScreenPoint, ScreenPoint][] = [];
  const drawGrid = (plane: WorkPlane, half: number, center: Vec3) => {
    for (const [p, q] of planeGrid(plane, half, center)) {
      const [a, b] = [project(p), project(q)];
      if (a && b) grid.push([a, b]);
    }
  };
  if (facePick?.normal) drawGrid(workPlane(facePick.point, facePick.normal, rotation), 1.5, facePick.point);
  else if (chosenPlane && !options.pickingPlane) {
    const bounds = options.plane.kind === 'storey' ? viewer?.getModelBounds() : null;
    const box = bounds?.ok ? bounds.value : null;
    const center: Vec3 = box ? [(box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2, chosenPlane.origin[2]] : chosenPlane.origin;
    drawGrid(chosenPlane, box ? Math.max(box.max[0] - box.min[0], box.max[1] - box.min[1]) / 2 : 3, center);
  }

  const hint: TranslationKey | null = !active
    ? null
    : options.pickingPlane
      ? 'measure.hintPlane'
      : draft?.b
        ? 'measure.hintPlace'
        : draft?.chain
          ? 'measure.hintChain'
          : draft
            ? 'measure.hintSecond'
            : tool === 'edge'
              ? 'measure.hintEdge'
              : 'measure.hintFirst';

  if (!shown && !active) return null;
  return (
    <>
      <svg data-testid="dimension-layer" className="pointer-events-none absolute inset-0 z-10 h-full w-full overflow-hidden select-none">
        {grid.length > 0 && <path data-testid="work-plane" d={path(grid)} className="stroke-accent" strokeWidth={1} opacity={0.45} fill="none" />}
        {dimensions.map(({ id, graphic }) => (
          <DimensionShape key={id} graphic={graphic} tone={state.measureHover === id ? 'text-accent' : 'text-ink'} />
        ))}
        {edge?.[0] && edge[1] && (
          <path d={path([[edge[0], edge[1]]])} className="stroke-accent" strokeWidth={3} opacity={0.45} strokeLinecap="round" />
        )}
        {previewGraphic && <DimensionShape graphic={previewGraphic} tone="text-accent" preview />}
        {start && <circle cx={start.x} cy={start.y} r={4} className="fill-accent" />}
        {mark && snap && <SnapMark kind={snap.kind} at={mark} label={t(SNAP_LABEL[snap.kind])} />}
      </svg>
      {labels.map(({ id, at, text }) => (
        <div
          key={id}
          data-testid="takeoff-label"
          style={{ left: at.x, top: at.y }}
          className={`pointer-events-none absolute z-10 max-w-64 -translate-x-1/2 -translate-y-1/2 truncate rounded-md border bg-surface/95 px-2 py-0.5 text-xs font-semibold text-ink shadow-float ${
            state.measureHover === id ? 'border-accent' : 'border-line'
          }`}
        >
          {text}
        </div>
      ))}
      {hint && (
        <div
          data-testid="dimension-hint"
          // Above the toolbar: the top belongs to the panel and the bar of a plan.
          className="pointer-events-none absolute bottom-[68px] left-1/2 z-20 max-w-[calc(100%-16px)] -translate-x-1/2 rounded-md bg-surface/95 px-3 py-1 text-center text-xs text-ink shadow-float backdrop-blur"
        >
          {t(hint)}
        </div>
      )}
    </>
  );
}

function DimensionShape({ graphic, tone, preview }: { graphic: DimensionGraphic; tone: string; preview?: boolean }) {
  const { text } = graphic;
  const [lines, ticks] = [path(graphic.lines), path(graphic.ticks)];
  return (
    <g data-testid={preview ? 'dimension-preview' : 'dimension'} className={tone}>
      <path d={lines + ticks} className="stroke-surface" strokeWidth={4} opacity={0.75} fill="none" />
      <path d={lines} stroke="currentColor" strokeWidth={1.2} fill="none" />
      <path d={ticks} stroke="currentColor" strokeWidth={2.4} fill="none" />
      <text
        x={text.x}
        y={text.y}
        transform={`rotate(${text.angle} ${text.x} ${text.y})`}
        textAnchor="middle"
        dominantBaseline="central"
        fill="currentColor"
        className="stroke-surface font-sans text-[12.5px] font-semibold"
        strokeWidth={4}
        paintOrder="stroke"
      >
        {text.value}
      </text>
    </g>
  );
}

function SnapMark({ kind, at: { x, y }, label }: { kind: SnapKind; at: ScreenPoint; label: string }) {
  const shape: Record<SnapKind, string> = {
    endpoint: 'M-6 -6H6V6H-6Z',
    midpoint: 'M0 -7L7 6H-7Z',
    perpendicular: 'M-7 -8V7H8M-7 0H0V7',
    nearest: 'M-6 -7H6L-6 7H6Z',
    face: 'M-6 0H6M0 -6V6',
  };
  return (
    <g data-testid="snap-mark" data-kind={kind} transform={`translate(${x} ${y})`} className="text-accent">
      <path d={shape[kind]} stroke="currentColor" strokeWidth={2} fill="none" />
      <text x={12} y={-10} fill="currentColor" className="stroke-surface font-sans text-[11px] font-medium" strokeWidth={3} paintOrder="stroke">
        {label}
      </text>
    </g>
  );
}

/** The same drawing on a screenshot. */
function paint(ctx: CanvasRenderingContext2D, { dimensions, labels }: { dimensions: { graphic: DimensionGraphic }[]; labels: Label[] }) {
  const style = getComputedStyle(document.documentElement);
  const color = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
  const [ink, surface] = [color('--jnn-text', '#1a1e23'), color('--jnn-surface', '#ffffff')];
  const stroke = (lines: [ScreenPoint, ScreenPoint][], width: number, css: string) => {
    ctx.beginPath();
    for (const [p, q] of lines) {
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(q.x, q.y);
    }
    ctx.lineWidth = width;
    ctx.strokeStyle = css;
    ctx.stroke();
  };
  const write = (value: string, x: number, y: number, angle: number) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate((angle * Math.PI) / 180);
    ctx.lineJoin = 'round';
    ctx.lineWidth = 4;
    ctx.strokeStyle = surface;
    ctx.strokeText(value, 0, 0);
    ctx.fillStyle = ink;
    ctx.fillText(value, 0, 0);
    ctx.restore();
  };
  ctx.font = '600 12.5px "IBM Plex Sans", "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const { graphic } of dimensions) {
    stroke([...graphic.lines, ...graphic.ticks], 4, surface);
    stroke(graphic.lines, 1.2, ink);
    stroke(graphic.ticks, 2.4, ink);
    write(graphic.text.value, graphic.text.x, graphic.text.y, graphic.text.angle);
  }
  for (const { at, text } of labels) write(text, at.x, at.y, 0);
}
