import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useApp } from '../state/AppContext';
import { openedSection } from '../state/store';
import { storeyZ } from '../domain/model';
import { fromTurned, toTurned } from '../viewer/turnedBounds';
import {
  cropSection, lineSectionBox, lineSectionDirection, moveCropEdge, sectionCrop, wholeFootprint, type CropEdge, type CropRect,
} from '../viewer/sectionMath';
import type { SectionSpec, Vec3 } from '../viewer/ViewerAdapter';

interface Point {
  x: number;
  y: number;
}

/** A side catches a level this close, pixels. */
const SNAP_PX = 9;
const EDGES: readonly CropEdge[] = ['left', 'right', 'bottom', 'top'];

/** Redraws when the camera moves. */
export function useCameraRedraw(): void {
  const { viewer } = useApp();
  const [, redraw] = useState(0);
  useEffect(() => {
    if (!viewer) return;
    const again = () => redraw((n) => n + 1);
    const off = viewer.on('cameraChange', again);
    window.addEventListener('resize', again);
    return () => {
      off();
      window.removeEventListener('resize', again);
    };
  }, [viewer]);
}

/** Middle of the part of a line that is inside the view, so that a side can be grabbed when zoomed in. */
function visibleMiddle(a: Point, b: Point, width: number, height: number): Point | null {
  let [t0, t1] = [0, 1];
  for (const [from, to, size] of [[a.x, b.x, width], [a.y, b.y, height]] as const) {
    const d = to - from;
    if (Math.abs(d) < 1e-9) {
      if (from < 0 || from > size) return null;
      continue;
    }
    const [enter, leave] = [-from / d, (size - from) / d].sort((p, q) => p - q) as [number, number];
    t0 = Math.max(t0, enter);
    t1 = Math.min(t1, leave);
  }
  if (t0 >= t1) return null;
  const t = (t0 + t1) / 2;
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

/** Rectangle on a drawing whose sides can be dragged. */
export function CropFrame({
  rect,
  toModel,
  fromModel,
  normal,
  levels = [],
  onMove,
  onDone,
  onCancel,
  testId,
}: {
  rect: CropRect;
  /** Place of the rectangle's plane in the model, and back. */
  toModel: (x: number, y: number) => Vec3;
  fromModel: (p: Vec3) => [number, number];
  normal: Vec3;
  /** Heights the lower and upper side catch. */
  levels?: { value: number; label: string }[];
  /** While dragging. */
  onMove: (edge: CropEdge, value: number) => void;
  onDone: (edge: CropEdge, value: number) => void;
  onCancel: () => void;
  testId: string;
}) {
  const { viewer } = useApp();
  useCameraRedraw();
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ edge: CropEdge; grabbed: number; start: number; value: number } | null>(null);
  const [moving, setMoving] = useState<{ edge: CropEdge; value: number; label: string } | null>(null);

  const project = (x: number, y: number): Point | null => viewer?.modelToScreen?.(toModel(x, y)) ?? null;
  const shown = moving ? moveCropEdge(rect, moving.edge, moving.value) : rect;
  const [x0, y0, x1, y1] = [...shown.min, ...shown.max] as [number, number, number, number];
  const corners = [project(x0, y0), project(x1, y0), project(x1, y1), project(x0, y1)];
  if (corners.some((c) => c === null)) return null;
  const [a, b, c, d] = corners as [Point, Point, Point, Point];
  const sides: Record<CropEdge, [Point, Point]> = { left: [a, d], right: [b, c], bottom: [a, b], top: [d, c] };
  const { width, height } = svg.current?.getBoundingClientRect() ?? { width: Infinity, height: Infinity };

  const axisOf = (edge: CropEdge) => (edge === 'left' || edge === 'right' ? 0 : 1);
  const at = (e: { clientX: number; clientY: number }, edge: CropEdge): number | null => {
    const p = viewer?.screenToPlane?.(e.clientX, e.clientY, toModel(...rect.min), normal);
    return p ? fromModel(p)[axisOf(edge)] : null;
  };

  const down = (edge: CropEdge) => (e: ReactPointerEvent<SVGElement>) => {
    const grabbed = e.button === 0 ? at(e, edge) : null;
    if (grabbed === null) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const start = (edge === 'left' || edge === 'bottom' ? rect.min : rect.max)[axisOf(edge)];
    drag.current = { edge, grabbed, start, value: start };
  };
  const move = (e: ReactPointerEvent<SVGElement>) => {
    const g = drag.current;
    const now = g && at(e, g.edge);
    if (!g || now === null) return;
    let value = Math.round((g.start + now - g.grabbed) * 100) / 100;
    let label = '';
    if (axisOf(g.edge) === 1 && !e.altKey) {
      const [p, q] = [project(rect.min[0], value), project(rect.min[0], value + 1)];
      const reach = p && q ? SNAP_PX / Math.max(1e-6, Math.hypot(q.x - p.x, q.y - p.y)) : 0;
      const level = [...levels].sort((l, m) => Math.abs(l.value - value) - Math.abs(m.value - value))[0];
      if (level && Math.abs(level.value - value) < reach) ({ value, label } = level);
    }
    g.value = value;
    setMoving({ edge: g.edge, value, label });
    onMove(g.edge, value);
  };
  const end = (keep: boolean) => () => {
    const g = drag.current;
    drag.current = null;
    setMoving(null);
    if (!g || g.value === g.start) return;
    if (keep) onDone(g.edge, g.value);
    else onCancel();
  };

  const size = moving && Math.round((axisOf(moving.edge) === 0 ? x1 - x0 : y1 - y0) * 1000);
  return (
    <svg ref={svg} data-testid={testId} className="pointer-events-none absolute inset-0 z-10 h-full w-full overflow-hidden text-accent select-none">
      <path d={`M${a.x} ${a.y}L${b.x} ${b.y}L${c.x} ${c.y}L${d.x} ${d.y}Z`} fill="none" stroke="currentColor" strokeWidth={1.4} strokeDasharray="7 5" />
      {EDGES.map((edge) => {
        const [p, q] = sides[edge];
        const grip = visibleMiddle(p, q, width, height);
        const upright = Math.abs(p.y - q.y) > Math.abs(p.x - q.x);
        return (
          <g
            key={edge}
            data-testid={`${testId}-${edge}`}
            className={upright ? 'cursor-ew-resize' : 'cursor-ns-resize'}
            onPointerDown={down(edge)}
            onPointerMove={move}
            onPointerUp={end(true)}
            onPointerCancel={end(false)}
          >
            <line x1={p.x} y1={p.y} x2={q.x} y2={q.y} stroke="transparent" strokeWidth={12} className="pointer-events-[stroke]" />
            {grip && (
              <rect
                data-testid={`${testId}-grip`}
                x={grip.x - 6}
                y={grip.y - 6}
                width={12}
                height={12}
                rx={2}
                className="pointer-events-auto fill-surface stroke-accent"
                strokeWidth={2}
              />
            )}
            {moving?.edge === edge && grip && (
              <text
                x={grip.x + 14}
                y={grip.y - 12}
                fill="currentColor"
                className="stroke-surface font-sans text-[12px] font-semibold"
                strokeWidth={4}
                paintOrder="stroke"
              >
                {moving.label ? `${moving.label} · ${size}` : size}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

const cornersOf = (s: Extract<SectionSpec, { kind: 'box' }>, { min, max }: CropRect): SectionSpec => ({
  ...s,
  min: [min[0], min[1], s.min[2]],
  max: [max[0], max[1], s.max[2]],
});

/** Frame around what the plan shows. */
export function PlanCrop() {
  const { state, dispatch, viewer } = useApp();
  const { plan, section, planCrop } = state;
  if (!plan || section?.kind !== 'box') return null;
  const rotation = state.model.projectRotation ?? 0;
  const rect = planCrop ?? wholeFootprint(plan.bounds);
  const z = section.max[2];
  return (
    <CropFrame
      testId="plan-crop"
      rect={rect}
      normal={[0, 0, 1]}
      toModel={(x, y) => fromTurned([x, y, z], rotation)}
      fromModel={(p) => toTurned(p, rotation).slice(0, 2) as [number, number]}
      onMove={(edge, value) => viewer?.previewSection?.(cornersOf(section, moveCropEdge(rect, edge, value)))}
      onDone={(edge, value) => dispatch({ type: 'setPlanCrop', crop: moveCropEdge(rect, edge, value) })}
      onCancel={() => viewer?.setSection(section)}
    />
  );
}

/** Frame around what the section shows. */
export function SectionCrop() {
  const { state, dispatch, viewer } = useApp();
  const section = openedSection(state);
  if (!section || state.section?.kind !== 'box') return null;
  const { rotation, bounds } = section;
  const y = toTurned(section.from, rotation)[1];
  return (
    <CropFrame
      testId="section-crop"
      rect={sectionCrop(section, bounds)}
      normal={lineSectionDirection(rotation, section.flipped)}
      levels={state.model.storeys.map((s) => ({ value: storeyZ(s), label: s.name }))}
      toModel={(x, z) => fromTurned([x, y, z], rotation)}
      fromModel={(p) => {
        const [x, , z] = toTurned(p, rotation);
        return [x, z];
      }}
      onMove={(edge, value) =>
        viewer?.previewSection?.({ ...state.section!, kind: 'box', ...lineSectionBox({ ...section, ...cropSection(section, bounds, edge, value) }, bounds) })
      }
      onDone={(edge, value) => dispatch({ type: 'updateSection', id: section.id, patch: cropSection(section, bounds, edge, value) })}
      onCancel={() => viewer?.setSection(state.section)}
    />
  );
}
