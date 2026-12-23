import { useEffect, useState } from 'react';
import { cn } from '../lib/cn';

const text = (metres: number | null) => (metres === null ? '' : String(Math.round(metres * 1000)));

/** Length typed in millimetres, kept in metres. Applied on Enter or when left; a wrong entry goes back. */
export function MmInput({
  value,
  onCommit,
  label,
  placeholder,
  testId,
  className,
}: {
  value: number | null;
  /** Returns false when the value is not possible. `null`: the field was emptied (only with a placeholder). */
  onCommit: (metres: number | null) => boolean | void;
  label: string;
  placeholder?: string;
  testId: string;
  className?: string;
}) {
  const [draft, setDraft] = useState(text(value));
  useEffect(() => setDraft(text(value)), [value]);

  const commit = () => {
    // 2 000, 2,000 and 2.000 are all two thousand.
    const digits = /^-?\d{1,3}([\s.,]\d{3})+$/.test(draft.trim()) ? draft.replace(/[\s.,]/g, '') : draft.trim().replace(',', '.');
    if (digits === '' && placeholder) {
      if (value !== null) onCommit(null);
      return;
    }
    const metres = Number(digits) / 1000;
    if (digits === '' || !Number.isFinite(metres) || (metres !== value && onCommit(metres) === false)) setDraft(text(value));
    else setDraft(text(metres));
  };

  return (
    <input
      type="text"
      inputMode="numeric"
      data-testid={testId}
      aria-label={label}
      title={label}
      placeholder={placeholder}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      className={cn(
        'h-7 w-14 rounded-md border border-line bg-surface px-1.5 text-right font-mono text-[11px] text-ink placeholder:text-faint focus:border-accent focus:outline-none',
        className,
      )}
    />
  );
}
