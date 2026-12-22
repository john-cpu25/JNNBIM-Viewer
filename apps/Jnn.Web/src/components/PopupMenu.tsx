import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check } from 'lucide-react';

export interface PopupMenuItem {
  id: string;
  label: string;
  shortcut?: string;
  disabled?: boolean;
  checked?: boolean;
  onSelect: () => void;
}

/** Menu opened at a mouse position. Closes on a choice, a click elsewhere, a wheel turn or Esc. */
export function PopupMenu({
  at,
  items,
  onClose,
  testId,
}: {
  at: { x: number; y: number };
  items: (PopupMenuItem | 'divider')[];
  onClose: () => void;
  testId: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState(at);

  useLayoutEffect(() => {
    const { width, height } = ref.current!.getBoundingClientRect();
    setPosition({
      x: Math.max(4, Math.min(at.x, window.innerWidth - width - 4)),
      y: Math.max(4, Math.min(at.y, window.innerHeight - height - 4)),
    });
  }, [at]);

  useEffect(() => {
    const onDown = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('wheel', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('wheel', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [onClose]);

  return createPortal(
    <div
      ref={ref}
      role="menu"
      data-testid={testId}
      onContextMenu={(e) => e.preventDefault()}
      style={{ left: position.x, top: position.y }}
      className="fixed z-50 min-w-52 rounded-lg border border-line bg-surface p-1 text-xs text-ink shadow-float"
    >
      {items.map((item, i) =>
        item === 'divider' ? (
          <div key={i} className="my-1 border-t border-line" />
        ) : (
          <button
            key={item.id}
            type="button"
            role="menuitem"
            data-testid={`${testId}-${item.id}`}
            disabled={item.disabled}
            onClick={() => {
              onClose();
              item.onSelect();
            }}
            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-surface-2 disabled:pointer-events-none disabled:opacity-40"
          >
            <span className="grid w-3.5 place-items-center">{item.checked && <Check size={13} />}</span>
            <span className="flex-1">{item.label}</span>
            {item.shortcut && <span className="text-[10.5px] text-faint">{item.shortcut}</span>}
          </button>
        ),
      )}
    </div>,
    document.body,
  );
}
