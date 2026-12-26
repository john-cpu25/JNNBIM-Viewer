import { useRef, useState } from 'react';
import { ArrowRightLeft, Pencil, Scissors, Trash2 } from 'lucide-react';
import { useApp } from '../state/AppContext';
import { openSection, runCommand } from '../lib/commands';
import { useTranslation } from '../i18n';
import type { SavedSection } from '../lib/savedSections';
import { cn } from '../lib/cn';
import { IconButton } from './ui';

/** Sections drawn on plans: open, rename, delete. */
export function SectionsList() {
  const { state, dispatch, viewer, other } = useApp();
  const { t } = useTranslation();
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const storey = (s: SavedSection) => state.model.storeys.find((x) => x.id === s.storeyId)?.name;

  /** Leaving the field with Esc is no new name. */
  const dropped = useRef(false);
  const rename = () => {
    const name = editing?.name.trim();
    if (editing && name && !dropped.current) dispatch({ type: 'updateSection', id: editing.id, patch: { name } });
    setEditing(null);
  };
  const remove = (s: SavedSection) => {
    if (state.sectionView?.id === s.id) runCommand('closeSectionView', state, dispatch, viewer);
    dispatch({ type: 'deleteSection', id: s.id });
  };

  return (
    <section className="max-h-[45%] shrink-0 overflow-y-auto border-b border-line px-3 py-2 scroll-thin" data-testid="sections-list">
      <h3 className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-ink">
        <Scissors size={13} className="text-accent" />
        {t('sections.title')}
        <span className="rounded bg-surface-3 px-1.5 text-[10.5px] font-normal text-muted tabular">{state.sections.length}</span>
      </h3>
      {state.sections.length === 0 && <p className="text-[11px] text-muted">{t('sections.empty')}</p>}
      <ul className="space-y-1">
        {state.sections.map((s) => (
          <li
            key={s.id}
            data-testid="section-item"
            className={cn(
              'flex items-center gap-1 rounded border px-2 py-1 transition-colors hover:border-accent/50',
              state.sectionView?.id === s.id ? 'border-accent bg-accent-soft' : 'border-line bg-surface-2',
            )}
          >
            {editing?.id === s.id ? (
              <input
                autoFocus
                data-testid="section-name-input"
                aria-label={t('sections.rename')}
                value={editing.name}
                onChange={(e) => setEditing({ id: s.id, name: e.target.value })}
                onBlur={rename}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur();
                  if (e.key !== 'Escape') return;
                  dropped.current = true;
                  e.currentTarget.blur();
                }}
                className="h-6 min-w-0 flex-1 rounded border border-accent bg-surface px-1.5 text-xs text-ink focus:outline-none"
              />
            ) : (
              <button
                type="button"
                data-testid="section-open"
                title={t('sections.open', { name: s.name })}
                onClick={() => openSection(s, state, dispatch, viewer)}
                className="min-w-0 flex-1 text-left"
              >
                <span className="block truncate text-xs font-medium text-ink">{s.name}</span>
                <span className="block truncate text-[10.5px] text-muted">
                  {[storey(s), `${Math.hypot(s.to[0] - s.from[0], s.to[1] - s.from[1]).toFixed(1)} m`].filter(Boolean).join(' · ')}
                </span>
              </button>
            )}
            {other?.viewer && (
              <IconButton
                icon={ArrowRightLeft}
                label={t('sections.openOther')}
                size="sm"
                onClick={() => openSection(s, other.state, other.dispatch, other.viewer)}
                data-testid="section-open-other"
              />
            )}
            <IconButton icon={Pencil} label={t('sections.rename')} size="sm" onClick={() => {
                dropped.current = false;
                setEditing({ id: s.id, name: s.name });
              }} data-testid="section-rename" />
            <IconButton icon={Trash2} label={t('sections.delete')} size="sm" onClick={() => remove(s)} data-testid="section-delete" />
          </li>
        ))}
      </ul>
    </section>
  );
}
