import type { Vec3 } from '../viewer/ViewerAdapter';

/** A section drawn on a plan. Kept for the set of files it was drawn in. */
export interface SavedSection {
  id: string;
  name: string;
  /** Ends of the line: also the left and right side of what the section shows. */
  from: Vec3;
  to: Vec3;
  /** Direction of the line, degrees from the file's X axis. */
  rotation: number;
  flipped: boolean;
  /** How far it looks, metres. null: to the end of the building. */
  depth: number | null;
  /** Lowest and highest point shown. null: the whole height. */
  heights: [number, number] | null;
  /** Storey of the plan it was drawn on. */
  storeyId: string | null;
  /** Folder in the list, as a path. */
  folder?: string;
}

export const MAX_SECTIONS = 100;

const storageKey = (modelsKey: string) => `jnn-sections-${modelsKey.trim().replace(/[^a-zA-Z0-9_-]/g, '_') || 'default'}`;

const isPoint = (p: unknown): p is Vec3 => Array.isArray(p) && p.length === 3 && p.every((v) => Number.isFinite(v));

export function isSavedSection(item: unknown): item is SavedSection {
  const s = item as Partial<SavedSection> | null;
  if (!s || typeof s !== 'object' || typeof s.id !== 'string' || typeof s.name !== 'string') return false;
  if (!isPoint(s.from) || !isPoint(s.to) || !Number.isFinite(s.rotation) || typeof s.flipped !== 'boolean') return false;
  if (s.folder !== undefined && typeof s.folder !== 'string') return false;
  if (s.depth !== null && !(Number.isFinite(s.depth) && s.depth! > 0)) return false;
  return s.heights === null || (Array.isArray(s.heights) && s.heights.length === 2 && s.heights[0] < s.heights[1]);
}

export function loadSections(modelsKey: string): SavedSection[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(storageKey(modelsKey)) ?? '[]');
    return Array.isArray(saved) ? saved.filter(isSavedSection).slice(0, MAX_SECTIONS) : [];
  } catch {
    return [];
  }
}

/** False when the browser has no room left. */
export function saveSections(modelsKey: string, sections: readonly SavedSection[]): boolean {
  try {
    if (sections.length > 0) localStorage.setItem(storageKey(modelsKey), JSON.stringify(sections));
    else localStorage.removeItem(storageKey(modelsKey));
    return true;
  } catch {
    return false;
  }
}

/** Joins two lists without repeating a section, in the order they were drawn. */
export const mergeSections = (a: readonly SavedSection[], b: readonly SavedSection[]): SavedSection[] =>
  [...new Map([...b, ...a].map((s) => [s.id, s])).values()].slice(0, MAX_SECTIONS);

/** "Section 3": the first number not taken. */
export function nextSectionName(base: string, sections: readonly SavedSection[]): string {
  const used = new Set(sections.map((s) => s.name));
  let n = 1;
  while (used.has(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}
