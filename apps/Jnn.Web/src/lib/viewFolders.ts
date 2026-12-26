/**
 * Folders of the saved views and sections, written as paths: "Basement/Ramp". Every view carries the
 * path of its own folder, so it keeps it in exported files too; the list only remembers empty folders.
 */
export interface Filed {
  id: string;
  name: string;
  folder?: string;
}

export interface FolderNode<T extends Filed> {
  path: string;
  name: string;
  folders: FolderNode<T>[];
  items: T[];
  /** Items in it and in the folders below. */
  count: number;
}

export const MAX_FOLDERS = 100;
const MAX_NAME = 60;

const storageKey = (modelsKey: string) => `jnn-view-folders-${modelsKey.trim().replace(/[^a-zA-Z0-9_-]/g, '_') || 'default'}`;

/** What the user typed, as the name of a folder. */
export const folderName = (typed: string): string => typed.replace(/[/\\]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);

export const nameOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1);
export const parentOf = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf('/')));
export const pathIn = (parent: string, name: string): string => (parent ? `${parent}/${name}` : name);
/** Whether a path is the folder or lies below it. */
export const isWithin = (path: string, folder: string): boolean => path === folder || path.startsWith(`${folder}/`);

/** A path after a folder above it, or it itself, has moved. An empty `to` takes the folder away and leaves what was in it. */
export function movedPath(path: string, from: string, to: string): string {
  if (!isWithin(path, from)) return path;
  const rest = path.slice(from.length + 1);
  return to && rest ? `${to}/${rest}` : to || rest;
}

/** Every folder there is: the remembered ones, those of the items, and the folders above them. */
export function allFolders(remembered: readonly string[], items: readonly Filed[]): string[] {
  const out = new Set<string>();
  for (const path of [...remembered, ...items.map((i) => i.folder ?? '')]) {
    for (let p = path; p; p = parentOf(p)) out.add(p);
  }
  return [...out].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

/** Folders with their items, in the order of their names. Items without a folder are left out. */
export function folderTree<T extends Filed>(remembered: readonly string[], items: readonly T[]): FolderNode<T>[] {
  const nodes = new Map<string, FolderNode<T>>();
  for (const path of allFolders(remembered, items)) nodes.set(path, { path, name: nameOf(path), folders: [], items: [], count: 0 });
  for (const item of items) if (item.folder) nodes.get(item.folder)!.items.push(item);
  const top: FolderNode<T>[] = [];
  for (const node of nodes.values()) (nodes.get(parentOf(node.path))?.folders ?? top).push(node);
  const count = (node: FolderNode<T>): number => (node.count = node.items.length + node.folders.reduce((sum, f) => sum + count(f), 0));
  top.forEach(count);
  return top;
}

/** "Folder 2": the first one that is not there yet. */
export function freeFolder(parent: string, base: string, folders: readonly string[]): string {
  let n = 1;
  while (folders.includes(pathIn(parent, `${base} ${n}`))) n++;
  return pathIn(parent, `${base} ${n}`);
}

export function loadFolders(modelsKey: string): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(storageKey(modelsKey)) ?? '[]');
    return Array.isArray(saved) ? saved.filter((p): p is string => typeof p === 'string' && p !== '').slice(0, MAX_FOLDERS) : [];
  } catch {
    return [];
  }
}

/** False when the browser has no room left. */
export function saveFolders(modelsKey: string, folders: readonly string[]): boolean {
  try {
    if (folders.length > 0) localStorage.setItem(storageKey(modelsKey), JSON.stringify(folders));
    else localStorage.removeItem(storageKey(modelsKey));
    return true;
  } catch {
    return false;
  }
}
