import type { JnnElement } from '../domain/model';

const KEY = 'jnn-category-colors';
const HEX = /^#[0-9a-f]{6}$/i;

/** Containers without a shape of their own. */
const NO_SHAPE = new Set(['IfcProject', 'IfcBuilding', 'IfcBuildingStorey']);

export function loadCategoryColors(): Record<string, string> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return Object.fromEntries(Object.entries(saved ?? {}).filter(([, c]) => typeof c === 'string' && HEX.test(c)));
  } catch {
    return {};
  }
}

export function saveCategoryColors(colors: Record<string, string>): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(colors));
  } catch {}
}

/** Categories that can be painted, largest first. */
export function paintableCategories(elements: readonly JnnElement[]): { category: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const { category } of elements) if (!NO_SHAPE.has(category)) counts.set(category, (counts.get(category) ?? 0) + 1);
  return [...counts].map(([category, count]) => ({ category, count })).sort((a, b) => b.count - a.count);
}

/** Colour of each element whose category has one. */
export function elementColors(elements: readonly JnnElement[], colors: Record<string, string>): Map<string, string> {
  return new Map(elements.flatMap((e) => (colors[e.category] ? [[e.id, colors[e.category]!] as const] : [])));
}
