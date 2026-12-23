import { useRef, useState } from 'react';
import { ChevronDown, ScanLine } from 'lucide-react';
import { useTranslation } from '../i18n';
import { DEFAULT_CUT_HEIGHT, DEFAULT_PLAN_DEPTH, isRange, RANGE_STEP, type HeightRange } from '../lib/viewRange';
import { MmInput } from './MmInput';
import { PopupMenu } from './PopupMenu';

const same = (a: HeightRange, b: HeightRange) => Math.abs(a.above - b.above) < 1e-6 && Math.abs(a.below - b.below) < 1e-6;
export const ABOVE: HeightRange = { above: RANGE_STEP, below: 0 };
export const BELOW: HeightRange = { above: 0, below: RANGE_STEP };
export const BOTH: HeightRange = { above: RANGE_STEP, below: RANGE_STEP };
export const sameRange = same;

/** Heights shown above and below a floor, in millimetres. */
export function RangeInputs({ value, onChange, testId }: { value: HeightRange; onChange: (range: HeightRange) => void; testId: string }) {
  const { t } = useTranslation();
  const commit = (part: Partial<HeightRange>) => {
    const next = { ...value, ...part };
    if (!isRange(next)) return false;
    onChange(next);
  };
  return (
    <>
      <label className="flex items-center gap-1 whitespace-nowrap text-muted">
        <span>{t('range.above')}</span>
        <MmInput testId={`${testId}-range-above`} label={t('range.aboveTitle')} value={value.above} onCommit={(v) => commit({ above: v ?? 0 })} />
      </label>
      <label className="flex items-center gap-1 whitespace-nowrap text-muted">
        <span>{t('range.below')}</span>
        <MmInput testId={`${testId}-range-below`} label={t('range.belowTitle')} value={value.below} onCommit={(v) => commit({ below: v ?? 0 })} />
        mm
      </label>
    </>
  );
}

/** Ready-made ranges of a plan. */
export function RangeMenu({ value, onChange }: { value: HeightRange; onChange: (range: HeightRange) => void }) {
  const { t } = useTranslation();
  const ref = useRef<HTMLButtonElement>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const item = (id: string, label: string, range: HeightRange) => ({
    id,
    label,
    checked: same(value, range),
    onSelect: () => onChange(range),
  });
  return (
    <>
      <button
        ref={ref}
        type="button"
        data-testid="plan-range"
        title={t('range.title')}
        aria-label={t('range.title')}
        aria-expanded={at !== null}
        onClick={() => {
          const r = ref.current!.getBoundingClientRect();
          setAt({ x: r.left, y: r.bottom + 6 });
        }}
        className="flex h-7 items-center gap-0.5 rounded-md border border-line px-1.5 whitespace-nowrap text-ink transition-colors hover:border-accent hover:text-accent"
      >
        <ScanLine size={13} />
        <ChevronDown size={11} />
      </button>
      {at && (
        <PopupMenu
          at={at}
          onClose={() => setAt(null)}
          testId="plan-range-menu"
          items={[
            // Seen from above, the floor itself stays in the picture.
            item('above', t('range.onlyAbove'), { above: RANGE_STEP, below: DEFAULT_PLAN_DEPTH }),
            item('below', t('range.onlyBelow'), BELOW),
            item('both', t('range.both'), BOTH),
            'divider',
            item('default', t('range.default'), { above: DEFAULT_CUT_HEIGHT, below: DEFAULT_PLAN_DEPTH }),
          ]}
        />
      )}
    </>
  );
}
