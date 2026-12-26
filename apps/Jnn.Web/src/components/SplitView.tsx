import { useCallback, useRef, useState, type ReactNode } from 'react';
import { useApp } from '../state/AppContext';
import { useTranslation } from '../i18n';
import { cn } from '../lib/cn';

const KEY = 'jnn-split-ratio';
const clamp = (r: number) => Math.min(0.8, Math.max(0.2, r));

function loadRatio(): number {
  try {
    const saved = Number(localStorage.getItem(KEY));
    return saved ? clamp(saved) : 0.5;
  } catch {
    return 0.5;
  }
}

/** One view, or two side by side with a bar between them to drag. */
export function SplitView({ panes }: { panes: { key: number; content: ReactNode; onActivate: () => void }[] }) {
  const { t } = useTranslation();
  const area = useRef<HTMLDivElement>(null);
  const [ratio, setRatio] = useState(loadRatio);
  const split = panes.length > 1;

  const drag = useCallback((clientX: number) => {
    const r = area.current?.getBoundingClientRect();
    if (r && r.width > 0) setRatio(clamp((clientX - r.left) / r.width));
  }, []);
  const store = (value: number) => {
    setRatio(value);
    try {
      localStorage.setItem(KEY, String(value));
    } catch {}
  };

  return (
    <div ref={area} className="absolute inset-0 flex">
      {panes.map(({ key, content, onActivate }, i) => (
        <div
          key={key}
          data-testid={`pane-${i}`}
          onPointerDownCapture={onActivate}
          className={cn('@container relative h-full min-w-0 overflow-hidden', split && i === 0 ? 'shrink-0' : 'flex-1')}
          style={split && i === 0 ? { width: `${ratio * 100}%` } : undefined}
        >
          {content}
        </div>
      ))}
      {split && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={t('split.drag')}
          title={t('split.drag')}
          aria-valuenow={Math.round(ratio * 100)}
          tabIndex={0}
          data-testid="split-divider"
          style={{ left: `calc(${ratio * 100}% - 4px)` }}
          className="group absolute inset-y-0 z-40 flex w-2 cursor-col-resize touch-none justify-center"
          onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
          onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && drag(e.clientX)}
          onPointerUp={() => store(ratio)}
          onDoubleClick={() => store(0.5)}
          onKeyDown={(e) => {
            const step = e.key === 'ArrowLeft' ? -0.02 : e.key === 'ArrowRight' ? 0.02 : 0;
            if (step) store(clamp(ratio + step));
          }}
        >
          <div className="h-full w-0.5 bg-line-strong transition-colors group-hover:bg-accent" />
        </div>
      )}
    </div>
  );
}

/** Marks the view being worked in. */
export function PaneFrame() {
  const { active } = useApp();
  return (
    <div
      data-testid="pane-frame"
      data-active={active}
      className={cn('pointer-events-none absolute inset-0 z-40 border-2', active ? 'border-accent' : 'border-transparent')}
    />
  );
}
