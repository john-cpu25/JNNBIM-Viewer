/**
 * Pure visibility rules shared by the viewer adapter and the UI.
 *
 * - `hidden` elements are never shown.
 * - When `isolated` is non-empty, only isolated elements (minus hidden) are shown.
 *   With `ghostOthers` the others stay, see-through, and clicks go past them.
 */
export interface VisibilityState {
  hidden: ReadonlySet<string>;
  isolated: ReadonlySet<string>;
  ghostOthers?: boolean;
}

export const EMPTY_VISIBILITY: VisibilityState = { hidden: new Set(), isolated: new Set() };

export function isVisible(id: string, v: VisibilityState): boolean {
  if (v.hidden.has(id)) return false;
  if (!v.ghostOthers && v.isolated.size > 0 && !v.isolated.has(id)) return false;
  return true;
}

/** See-through, because another part is being looked at. */
export function isGhosted(id: string, v: VisibilityState): boolean {
  return v.ghostOthers === true && v.isolated.size > 0 && !v.isolated.has(id);
}

/** Shown as it is: can be clicked, and has a face where a section cuts it. */
export const isSolid = (id: string, v: VisibilityState): boolean => isVisible(id, v) && !isGhosted(id, v);

export function visibleIds(all: Iterable<string>, v: VisibilityState): Set<string> {
  const out = new Set<string>();
  for (const id of all) if (isVisible(id, v)) out.add(id);
  return out;
}

export type NodeVisibility = 'visible' | 'hidden' | 'partial';

export function groupVisibility(ids: readonly string[], v: VisibilityState): NodeVisibility {
  let shown = 0;
  for (const id of ids) if (isVisible(id, v)) shown++;
  if (shown === 0) return 'hidden';
  if (shown === ids.length) return 'visible';
  return 'partial';
}

export function hide(v: VisibilityState, ids: Iterable<string>): VisibilityState {
  const hidden = new Set(v.hidden);
  for (const id of ids) hidden.add(id);
  return { ...v, hidden };
}

/**
 * Make ids visible again. If an isolation is active and an id is outside it,
 * it is added to the isolation set so the action has a visible effect. See-through ones
 * are on screen already.
 */
export function show(v: VisibilityState, ids: Iterable<string>): VisibilityState {
  const hidden = new Set(v.hidden);
  const isolated = v.isolated.size && !v.ghostOthers ? new Set(v.isolated) : v.isolated;
  for (const id of ids) {
    hidden.delete(id);
    if (isolated !== v.isolated) (isolated as Set<string>).add(id);
  }
  return { ...v, hidden, isolated };
}

export function isolate(ids: Iterable<string>, ghostOthers = false): VisibilityState {
  return { hidden: new Set(), isolated: new Set(ids), ...(ghostOthers && { ghostOthers }) };
}

/** Toggle a group: if fully visible → hide all, otherwise → show all. */
export function toggleGroup(v: VisibilityState, ids: readonly string[]): VisibilityState {
  return groupVisibility(ids, v) === 'visible' ? hide(v, ids) : show(v, ids);
}
