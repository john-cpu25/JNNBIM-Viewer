import { useEffect, useRef, useState, type RefObject } from 'react';
import { useApp } from '../state/AppContext';
import { useTranslation } from '../i18n';
import { sectionLine } from '../viewer/sectionMath';
import type { Vec3 } from '../viewer/ViewerAdapter';

/** Shorter lines are a double click, not a section. */
const MIN_LENGTH = 0.5;
/** A press that moves further than this pans the plan. */
const CLICK_PX = 5;

/** Draws a section line on the plan with two clicks. The plan underneath can still be panned and zoomed. */
export function SectionLineOverlay({ host, onDrawn }: { host: RefObject<HTMLDivElement | null>; onDrawn: () => void }) {
  const { state, dispatch, viewer } = useApp();
  const { t } = useTranslation();
  const [start, setStart] = useState<Vec3 | null>(null);
  const [cursor, setCursor] = useState<{ point: Vec3; free: boolean } | null>(null);
  const [, redraw] = useState(0);
  const height = state.section?.kind === 'box' ? state.section.max[2] : 0;
  const buildingRotation = state.model.projectRotation ?? 0;

  const line = start && cursor ? sectionLine(start, cursor.point, buildingRotation, !cursor.free) : null;

  const place = (point: Vec3, free: boolean) => {
    if (!start) {
      setStart(point);
      return;
    }
    const { to, rotation, length } = sectionLine(start, point, buildingRotation, !free);
    if (length < MIN_LENGTH) return;
    const bounds = viewer?.getModelBounds(undefined, rotation);
    const camera = viewer?.getCamera();
    if (!bounds?.ok) return;
    onDrawn();
    dispatch({ type: 'cutAlongLine', from: start, to, rotation, bounds: bounds.value, camera: camera?.ok ? camera.value : null });
  };
  const ref = useRef({ place, height });
  ref.current = { place, height };

  useEffect(() => {
    const el = host.current;
    if (!el || !viewer) return;
    el.style.cursor = 'crosshair';
    let press: { x: number; y: number } | null = null;
    const at = (e: PointerEvent) => viewer.screenToModel?.(e.clientX, e.clientY, ref.current.height) ?? null;
    const down = (e: PointerEvent) => {
      press = e.button === 0 && el.contains(e.target as Node) ? { x: e.clientX, y: e.clientY } : null;
    };
    const move = (e: PointerEvent) => {
      const point = at(e);
      if (point) setCursor({ point, free: e.altKey });
    };
    const up = (e: PointerEvent) => {
      const from = press;
      press = null;
      if (!from || Math.hypot(e.clientX - from.x, e.clientY - from.y) > CLICK_PX) return;
      const point = at(e);
      if (point) ref.current.place(point, e.altKey);
    };
    // Capture: the viewer stops some of these events on their way down.
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
    const off = viewer.on('cameraChange', () => redraw((n) => n + 1));
    return () => {
      el.style.cursor = '';
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      off();
    };
  }, [host, viewer]);

  const a = start && viewer?.modelToScreen?.(start);
  const b = line && viewer?.modelToScreen?.(line.to);
  const px = a && b ? Math.hypot(b.x - a.x, b.y - a.y) : 0;
  // Unit vector towards what the section will show: left of the direction it is drawn in.
  const look = a && b && px > 0 ? { x: (b.y - a.y) / px, y: -(b.x - a.x) / px } : null;

  return (
    <>
      <svg data-testid="section-line" className="pointer-events-none absolute inset-0 z-10 h-full w-full overflow-hidden text-accent">
        {a && b && look && (
          <>
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="currentColor" strokeWidth={2} strokeDasharray="14 4 3 4" />
            {[a, b].map((p, i) => (
              <polygon
                key={i}
                fill="currentColor"
                points={[
                  [p.x + look.x * 18, p.y + look.y * 18],
                  [p.x + look.y * 8, p.y - look.x * 8],
                  [p.x - look.y * 8, p.y + look.x * 8],
                ].join(' ')}
              />
            ))}
          </>
        )}
        {a && <circle cx={a.x} cy={a.y} r={4} fill="currentColor" />}
      </svg>
      {b && look && line && (
        <div
          className="pointer-events-none absolute z-10 -translate-x-1/2 rounded bg-surface/95 px-1.5 py-0.5 font-mono text-[11px] text-ink shadow-float"
          style={{ left: b.x - look.x * 26, top: b.y - look.y * 26 }}
        >
          {line.length.toFixed(2)} m
        </div>
      )}
      <div
        data-testid="section-line-hint"
        className="pointer-events-none absolute top-14 left-1/2 z-20 max-w-[calc(100%-16px)] -translate-x-1/2 rounded-md bg-surface/95 px-3 py-1 text-center text-xs text-ink shadow-float backdrop-blur"
      >
        {t(start ? 'plan.drawEnd' : 'plan.drawStart')}
      </div>
    </>
  );
}
