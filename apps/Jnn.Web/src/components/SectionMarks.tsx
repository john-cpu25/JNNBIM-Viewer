import { useRef } from 'react';
import { useApp } from '../state/AppContext';
import { openedSection } from '../state/store';
import { openSection } from '../lib/commands';
import { useTranslation } from '../i18n';
import { fromTurned, toTurned, turnedBy } from '../viewer/turnedBounds';
import { lineSectionBox, moveSection, sectionFootprint } from '../viewer/sectionMath';
import type { Vec3 } from '../viewer/ViewerAdapter';
import { cn } from '../lib/cn';
import { CropFrame, useCameraRedraw } from './CropFrame';

interface Point {
  x: number;
  y: number;
}

/** Section line with a head at both ends, pointing at what the section shows. */
export function SectionSymbol({ a, b, flipped = false }: { a: Point; b: Point; flipped?: boolean }) {
  const px = Math.hypot(b.x - a.x, b.y - a.y);
  if (px < 1) return null;
  // Left of the direction the line is drawn in, unless it looks the other way.
  const side = flipped ? -1 : 1;
  const look = { x: ((b.y - a.y) / px) * side, y: (-(b.x - a.x) / px) * side };
  return (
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
  );
}

/** The sections drawn so far, on the plan. A click on a name opens the section. */
export function SectionMarks() {
  const { state, dispatch, viewer, other } = useApp();
  const { t } = useTranslation();
  useCameraRedraw();
  const svg = useRef<SVGSVGElement>(null);
  const width = svg.current?.clientWidth || Infinity;
  const z = state.section?.kind === 'box' ? state.section.max[2] : 0;
  const at = (p: Vec3) => viewer?.modelToScreen?.([p[0], p[1], z]) ?? null;
  // Seen in the other view, the section can be changed from here.
  const opened = other && openedSection(other.state);

  const open = (id: string) => {
    const section = state.sections.find((s) => s.id === id)!;
    if (other?.viewer) openSection(section, other.state, other.dispatch, other.viewer);
    else openSection(section, state, dispatch, viewer);
  };

  const marks = state.sections.flatMap((s) => {
    const [a, b] = [at(s.from), at(s.to)];
    return a && b ? [{ s, a, b }] : [];
  });
  return (
    <>
      <svg ref={svg} data-testid="section-marks" className="pointer-events-none absolute inset-0 z-10 h-full w-full overflow-hidden">
        {marks.map(({ s, a, b }) => (
          <g key={s.id} data-testid="section-mark" className={s.id === opened?.id ? 'text-accent' : 'text-ink'}>
            <SectionSymbol a={a} b={b} flipped={s.flipped} />
          </g>
        ))}
      </svg>
      {opened && (
        <CropFrame
          testId="section-ground"
          rect={sectionFootprint(opened, opened.bounds)}
          normal={[0, 0, 1]}
          toModel={(x, y) => fromTurned([x, y, z], opened.rotation)}
          fromModel={(p) => toTurned(p, opened.rotation).slice(0, 2) as [number, number]}
          onMove={(edge, value) =>
            other.viewer?.previewSection?.({
              kind: 'box',
              ...lineSectionBox({ ...opened, ...moveSection(opened, opened.bounds, edge, value) }, opened.bounds),
              ...turnedBy(opened.rotation),
            })
          }
          onDone={(edge, value) => dispatch({ type: 'updateSection', id: opened.id, patch: moveSection(opened, opened.bounds, edge, value) })}
          onCancel={() => other.viewer?.setSection(other.state.section)}
        />
      )}
      {!state.plan?.drawing &&
        marks.map(({ s, a, b }) => {
          const px = Math.hypot(b.x - a.x, b.y - a.y) || 1;
          const d = { x: (b.x - a.x) / px, y: (b.y - a.y) / px };
          // Past the start of the line, clear of its head: half the label and a little.
          const half = Math.min(80, s.name.length * 3.4 + 8);
          const off = 14 + Math.abs(d.x) * half + Math.abs(d.y) * 10;
          const x = a.x - d.x * off;
          // Kept off the edge of the view, and of the tab that folds the panel beside it.
          const inside = a.x < 0 || a.x > width ? x : Math.min(Math.max(x, half + 22), width - half - 22);
          return (
            <button
              key={s.id}
              type="button"
              data-testid="section-mark-name"
              title={t('sections.open', { name: s.name })}
              onClick={() => open(s.id)}
              style={{ left: inside, top: a.y - d.y * off }}
              className={cn(
                'absolute z-10 max-w-40 -translate-x-1/2 -translate-y-1/2 truncate rounded border bg-surface/95 px-1.5 py-0.5 text-[11px] font-semibold shadow-sm transition-colors hover:border-accent hover:text-accent',
                s.id === opened?.id ? 'border-accent text-accent' : 'border-line text-ink',
              )}
            >
              {s.name}
            </button>
          );
        })}
    </>
  );
}
