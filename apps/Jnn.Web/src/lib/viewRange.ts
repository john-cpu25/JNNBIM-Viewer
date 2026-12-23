/** Heights around a floor, metres. A negative `above` cuts below the floor. */
export interface HeightRange {
  above: number;
  below: number;
}

export interface ViewRanges {
  /** What a plan shows. */
  plan: HeightRange;
  /** What the view box of a storey shows. */
  box: HeightRange;
  /** How far a section drawn on a plan looks. null: to the end of the building. */
  sectionDepth: number | null;
}

export const DEFAULT_CUT_HEIGHT = 1.2;
/** How far below the floor a plan still shows: slabs of one level often differ by a metre between buildings. */
export const DEFAULT_PLAN_DEPTH = 1.5;
/** The range offered as "above 2000" and "below 2000". */
export const RANGE_STEP = 2;

const KEY = 'jnn-view-range';
const defaults = (): ViewRanges => ({
  plan: { above: DEFAULT_CUT_HEIGHT, below: DEFAULT_PLAN_DEPTH },
  box: { above: RANGE_STEP, below: RANGE_STEP },
  sectionDepth: null,
});

/** Thinner than this shows nothing useful. */
export const isRange = (r: Partial<HeightRange> | undefined): r is HeightRange =>
  Number.isFinite(r?.above) && Number.isFinite(r?.below) && r!.below! >= 0 && r!.above! + r!.below! >= 0.1;

export function loadViewRanges(): ViewRanges {
  const out = defaults();
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<ViewRanges>;
    if (isRange(saved.plan)) out.plan = { above: saved.plan.above, below: saved.plan.below };
    if (isRange(saved.box)) out.box = { above: saved.box.above, below: saved.box.below };
    if (typeof saved.sectionDepth === 'number' && saved.sectionDepth > 0) out.sectionDepth = saved.sectionDepth;
  } catch {}
  return out;
}

export function saveViewRanges(ranges: ViewRanges): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(ranges));
  } catch {}
}
