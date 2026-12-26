import { useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { ArrowRightLeft, BookmarkPlus, Bookmark, ChevronRight, Folder, FolderOpen, FolderPlus, Pencil, Scissors, Trash2 } from 'lucide-react';
import { useApp } from '../state/AppContext';
import type { FiledId } from '../state/store';
import { useTranslation } from '../i18n';
import { cn } from '../lib/cn';
import { openSection, runCommand } from '../lib/commands';
import type { SavedSection } from '../lib/savedSections';
import type { SavedView } from '../lib/savedViews';
import { allFolders, folderName, folderTree, freeFolder, isWithin, nameOf, parentOf, pathIn, type FolderNode } from '../lib/viewFolders';
import { IconButton } from './ui';

const CLOSED_KEY = 'jnn-view-tree-closed';
/** Keys of the two groups at the end. Folders never start with a slash. */
const LOOSE = { view: '/views', section: '/sections' } as const;

type Item = (SavedView & { kind: 'view' }) | (SavedSection & { kind: 'section' });
type Dragged = { folder: string } | FiledId;

const loadClosed = (): string[] => {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(CLOSED_KEY) ?? '[]');
    return Array.isArray(saved) ? saved.filter((k) => typeof k === 'string') : [];
  } catch {
    return [];
  }
};

/** Saved views and sections in the folders the user made; what is in none of them comes last, by kind. */
export function ViewTree({
  onOpen,
  onSaveHere,
  editing,
  onEdit,
}: {
  onOpen: (view: SavedView) => void;
  onSaveHere: (folder: string) => void;
  /** Key of the row whose name is being typed: the id of a view or section, or the path of a folder. */
  editing: string | null;
  onEdit: (key: string | null) => void;
}) {
  const { state, dispatch, viewer, other } = useApp();
  const { t } = useTranslation();
  const { savedViews, sections, viewFolders, currentView } = state;
  const items = useMemo<Item[]>(
    () => [...savedViews.map((v) => ({ ...v, kind: 'view' as const })), ...sections.map((s) => ({ ...s, kind: 'section' as const }))],
    [savedViews, sections],
  );
  const tree = useMemo(() => folderTree(viewFolders, items), [viewFolders, items]);
  const [closed, setClosed] = useState(loadClosed);
  const dragged = useRef<Dragged | null>(null);
  /** Folder under what is being dragged; '' stands for none. */
  const [target, setTarget] = useState<string | null>(null);

  const setOpen = (key: string, open: boolean) => {
    const next = open ? closed.filter((k) => k !== key) : [...closed, key];
    setClosed(next);
    try {
      localStorage.setItem(CLOSED_KEY, JSON.stringify(next));
    } catch {}
  };

  // ---- dragging
  const mayDrop = (folder: string): boolean => {
    const d = dragged.current;
    if (!d) return false;
    return 'folder' in d ? !isWithin(folder, d.folder) && parentOf(d.folder) !== folder : true;
  };
  const dragOf = (what: Dragged, name: string) => ({
    draggable: editing === null,
    onDragStart: (e: DragEvent) => {
      e.stopPropagation();
      dragged.current = what;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', name);
    },
    onDragEnd: () => {
      dragged.current = null;
      setTarget(null);
    },
  });
  const dropOn = (folder: string) => ({
    onDragOver: (e: DragEvent) => {
      e.stopPropagation();
      if (!mayDrop(folder)) return setTarget(null);
      e.preventDefault();
      setTarget(folder);
    },
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const d = dragged.current;
      setTarget(null);
      if (!d || !mayDrop(folder)) return;
      if ('folder' in d) dispatch({ type: 'moveViewFolder', from: d.folder, to: pathIn(folder, nameOf(d.folder)) });
      else dispatch({ type: 'fileSavedView', item: d, folder });
      if (folder) setOpen(folder, true);
    },
  });

  // ---- what the rows do
  const addFolder = (parent: string) => {
    const path = freeFolder(parent, t('viewTree.folder'), allFolders(viewFolders, items));
    dispatch({ type: 'addViewFolder', path });
    if (parent) setOpen(parent, true);
    onEdit(path);
  };
  const renameFolder = (path: string, typed: string) => {
    const name = folderName(typed);
    const to = pathIn(parentOf(path), name);
    if (name && to !== path) dispatch({ type: 'moveViewFolder', from: path, to });
  };
  const rename = (item: Item, typed: string) => {
    const name = typed.trim();
    if (!name || name === item.name) return;
    dispatch(item.kind === 'view' ? { type: 'renameSavedView', id: item.id, name } : { type: 'updateSection', id: item.id, patch: { name } });
  };
  const remove = (item: Item) => {
    if (item.kind === 'section') {
      if (state.sectionView?.id === item.id) runCommand('closeSectionView', state, dispatch, viewer);
      dispatch({ type: 'deleteSection', id: item.id });
      return;
    }
    dispatch({ type: 'deleteSavedView', id: item.id });
    dispatch({ type: 'notify', tone: 'info', text: t('savedViews.deleted') });
  };

  const itemRow = (item: Item, depth: number): ReactNode => {
    const { kind, id, name } = item;
    const current = currentView?.kind === kind && currentView.id === id;
    const storey = kind === 'section' ? state.model.storeys.find((s) => s.id === item.storeyId)?.name : undefined;
    const Icon = kind === 'view' ? Bookmark : Scissors;
    return (
      <div
        key={`${kind}:${id}`}
        role="treeitem"
        aria-level={depth + 1}
        aria-selected={current}
        aria-label={name}
        data-testid={kind === 'view' ? 'saved-view-card' : 'section-item'}
        className={cn(
          'group relative flex h-8 cursor-pointer items-center gap-1.5 pr-2 text-xs select-none',
          current ? 'bg-accent-soft text-ink' : 'hover:bg-surface-2',
        )}
        style={{ paddingLeft: 26 + depth * 14 }}
        onClick={() => editing !== id && (item.kind === 'view' ? onOpen(savedViews.find((v) => v.id === id)!) : openSection(item, state, dispatch, viewer))}
        {...dragOf({ kind, id }, name)}
        {...dropOn(item.folder ?? '')}
      >
        {item.kind === 'view' && item.thumbnail ? (
          <img src={item.thumbnail} alt="" draggable={false} className="h-6 w-9 shrink-0 rounded-[3px] border border-line object-cover" />
        ) : (
          <span className="grid h-6 w-9 shrink-0 place-items-center">
            <Icon size={14} className={cn(state.sectionView?.id === id ? 'text-accent' : 'text-faint')} aria-hidden />
          </span>
        )}
        {editing === id ? (
          <NameInput
            value={name}
            label={t('savedViews.rename')}
            testId={kind === 'view' ? 'view-name-input' : 'section-name-input'}
            onDone={(typed) => {
              if (typed !== null) rename(item, typed);
              onEdit(null);
            }}
          />
        ) : (
          <>
            <span className="min-w-0 flex-1 truncate font-medium" title={name} data-testid={kind === 'section' ? 'section-open' : undefined}>
              {name}
            </span>
            {storey && <span className="max-w-24 shrink-0 truncate text-[10.5px] text-faint group-hover:invisible">{storey}</span>}
            <Actions>
              {kind === 'section' && other?.viewer && (
                <IconButton
                  icon={ArrowRightLeft}
                  label={t('sections.openOther')}
                  size="sm"
                  onClick={() => openSection(item, other.state, other.dispatch, other.viewer)}
                  data-testid="section-open-other"
                />
              )}
              <IconButton
                icon={Pencil}
                label={t('savedViews.rename')}
                size="sm"
                onClick={() => onEdit(id)}
                data-testid={kind === 'view' ? 'rename-view-btn' : 'section-rename'}
              />
              <IconButton
                icon={Trash2}
                label={kind === 'view' ? t('savedViews.delete') : t('sections.delete')}
                size="sm"
                onClick={() => remove(item)}
                data-testid={kind === 'view' ? 'delete-view-btn' : 'section-delete'}
              />
            </Actions>
          </>
        )}
      </div>
    );
  };

  const folderRow = (node: FolderNode<Item>, depth: number): ReactNode => {
    const { path, name } = node;
    const open = !closed.includes(path);
    const Icon = open ? FolderOpen : Folder;
    return (
      <div key={path} role="none">
        <div
          role="treeitem"
          aria-level={depth + 1}
          aria-expanded={open}
          aria-label={name}
          data-testid="view-folder"
          className={cn(
            'group relative flex h-8 cursor-pointer items-center gap-1 pr-2 text-xs select-none',
            target === path ? 'bg-accent-soft ring-1 ring-accent ring-inset' : 'hover:bg-surface-2',
          )}
          style={{ paddingLeft: 6 + depth * 14 }}
          onClick={() => editing !== path && setOpen(path, !open)}
          {...dragOf({ folder: path }, name)}
          {...dropOn(path)}
        >
          <ChevronRight size={13} className={cn('mx-0.5 shrink-0 text-faint transition-transform', open && 'rotate-90')} aria-hidden />
          <Icon size={14} className="shrink-0 text-accent" aria-hidden />
          {editing === path ? (
            <NameInput
              value={name}
              label={t('viewTree.rename')}
              testId="folder-name-input"
              onDone={(typed) => {
                if (typed !== null) renameFolder(path, typed);
                onEdit(null);
              }}
            />
          ) : (
            <>
              <span className="min-w-0 flex-1 truncate pl-0.5 font-semibold" title={name}>
                {name}
              </span>
              <Count value={node.count} />
              <Actions>
                <IconButton icon={BookmarkPlus} label={t('viewTree.saveHere')} size="sm" onClick={() => onSaveHere(path)} data-testid="folder-save-here" />
                <IconButton icon={FolderPlus} label={t('viewTree.newSubfolder')} size="sm" onClick={() => addFolder(path)} data-testid="folder-add" />
                <IconButton icon={Pencil} label={t('viewTree.rename')} size="sm" onClick={() => onEdit(path)} data-testid="folder-rename" />
                <IconButton icon={Trash2} label={t('viewTree.delete')} size="sm" onClick={() => dispatch({ type: 'deleteViewFolder', path })} data-testid="folder-delete" />
              </Actions>
            </>
          )}
        </div>
        {open && (
          <div role="group">
            {node.folders.map((f) => folderRow(f, depth + 1))}
            {node.items.map((i) => itemRow(i, depth + 1))}
            {node.count === 0 && node.folders.length === 0 && (
              <p className="py-1 pr-2 text-[11px] text-faint" style={{ paddingLeft: 26 + (depth + 1) * 14 }} {...dropOn(path)}>
                {t('viewTree.dropHere')}
              </p>
            )}
          </div>
        )}
      </div>
    );
  };

  /** Views or sections that are in no folder. */
  const looseRows = (kind: Item['kind'], title: string, empty: string): ReactNode => {
    const key = LOOSE[kind];
    const open = !closed.includes(key);
    const loose = items.filter((i) => i.kind === kind && !i.folder);
    const all = kind === 'view' ? savedViews.length : sections.length;
    const Icon = kind === 'view' ? Bookmark : Scissors;
    return (
      <div role="none">
        <div
          role="treeitem"
          aria-level={1}
          aria-expanded={open}
          aria-label={title}
          data-testid={`view-group-${kind}`}
          className={cn(
            'flex h-8 cursor-pointer items-center gap-1 pr-2 text-xs select-none',
            target === '' ? 'bg-accent-soft' : 'hover:bg-surface-2',
          )}
          style={{ paddingLeft: 6 }}
          onClick={() => setOpen(key, !open)}
          {...dropOn('')}
        >
          <ChevronRight size={13} className={cn('mx-0.5 shrink-0 text-faint transition-transform', open && 'rotate-90')} aria-hidden />
          <Icon size={14} className="shrink-0 text-muted" aria-hidden />
          <span className="min-w-0 flex-1 truncate pl-0.5 font-semibold">{title}</span>
          <Count value={loose.length} />
        </div>
        {open && (
          <div role="group">
            {loose.map((i) => itemRow(i, 1))}
            {all === 0 && <p className="py-1 pr-3 pl-10 text-[11px] text-muted">{empty}</p>}
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      role="tree"
      aria-label={t('savedViews.title')}
      data-testid="saved-views-list"
      className="min-h-0 flex-1 overflow-y-auto py-1 scroll-thin"
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setTarget(null)}
      {...dropOn('')}
    >
      {tree.map((f) => folderRow(f, 0))}
      {looseRows('view', t('viewTree.views'), `${t('savedViews.empty')} ${t('savedViews.emptyHint')}`)}
      {looseRows('section', t('sections.title'), t('sections.empty'))}
    </div>
  );
}

const Count = ({ value }: { value: number }) => (
  <span className="shrink-0 rounded bg-surface-3 px-1.5 text-[10.5px] text-muted tabular group-hover:invisible">{value}</span>
);

/** Buttons at the end of a row: over the name while the mouse is there, always shown where there is none. */
const Actions = ({ children }: { children: ReactNode }) => (
  <span
    onClick={(e) => e.stopPropagation()}
    className={cn(
      'flex shrink-0 items-center rounded bg-surface-2',
      '[@media(hover:hover)]:absolute [@media(hover:hover)]:right-1 [@media(hover:hover)]:opacity-0',
      'group-hover:opacity-100 focus-within:opacity-100',
    )}
  >
    {children}
  </span>
);

/** Enter or leaving the field keeps the name, Esc does not. */
function NameInput({ value, label, testId, onDone }: { value: string; label: string; testId: string; onDone: (name: string | null) => void }) {
  const done = useRef(false);
  const finish = (name: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(name);
  };
  return (
    <input
      autoFocus
      data-testid={testId}
      aria-label={label}
      defaultValue={value}
      onFocus={(e) => e.currentTarget.select()}
      onClick={(e) => e.stopPropagation()}
      onBlur={(e) => finish(e.currentTarget.value)}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== 'Escape') return;
        e.stopPropagation();
        finish(e.key === 'Enter' ? e.currentTarget.value : null);
      }}
      className="h-6 min-w-0 flex-1 rounded border border-accent bg-surface px-1.5 text-xs text-ink focus:outline-none"
    />
  );
}
