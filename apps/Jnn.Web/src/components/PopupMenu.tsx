import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Check } from 'lucide-react';
import { cn } from '../lib/cn';

export interface PopupMenuItem {
  id: string;
  label: string;
  shortcut?: string;
  disabled?: boolean;
  checked?: boolean;
  onSelect: () => void;
}

/**
 * Box over the page, kept inside the window. Closes on a click elsewhere, a wheel turn, Esc, or
 * when the window changes size.
 * `anchor` is the button that opens it: its own clicks are left to it. `above` puts the bottom
 * of the box at `at.y`.
 */
export function Popup({
  at,
  above = false,
  anchor,
  onClose,
  testId,
  role,
  className,
  children,
}: {
  at: { x: number; y: number };
  above?: boolean;
  anchor?: RefObject<HTMLElement | null>;
  onClose: () => void;
  testId: string;
  role?: string;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState(at);

  useLayoutEffect(() => {
    const { width, height } = ref.current!.getBoundingClientRect();
    setPosition({
      x: Math.max(4, Math.min(at.x, window.innerWidth - width - 4)),
      y: Math.max(4, Math.min(above ? at.y - height : at.y, window.innerHeight - height - 4)),
    });
  }, [at, above]);

  useEffect(() => {
    const onDown = (e: Event) => {
      const target = e.target as Node;
      if (!ref.current?.contains(target) && !anchor?.current?.contains(target)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('wheel', onDown, true);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onClose);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('wheel', onDown, true);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', onClose);
    };
  }, [onClose, anchor]);

  return createPortal(
    <div
      ref={ref}
      role={role}
      data-testid={testId}
      onContextMenu={(e) => e.preventDefault()}
      style={{ left: position.x, top: position.y }}
      className={cn('fixed z-50 rounded-lg border border-line bg-surface p-1 text-xs text-ink shadow-float', className)}
    >
      {children}
    </div>,
    document.body,
  );
}

/** Menu opened at a mouse position. A choice closes it too. */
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
  return (
    <Popup at={at} onClose={onClose} testId={testId} role="menu" className="min-w-52">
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
    </Popup>
  );
}
