import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { Box, EyeOff, Map as MapIcon, Plus, Scissors, X } from 'lucide-react';
import { useApp, type TabInfo } from '../state/AppContext';
import { storeyZ } from '../domain/model';
import { useTranslation } from '../i18n';
import { openPlan, openSection, runCommand } from '../lib/commands';
import { cn } from '../lib/cn';
import { formatNumber } from '../lib/format';
import { visibleIds } from '../domain/visibility';

const ICON = { '3d': Box, plan: MapIcon, section: Scissors } as const;

/** Tab being dragged. Kept here: while dragging, a page may not read what it carries. */
let dragged: { pane: number; tab: number } | null = null;

/** Plans, sections and 3D views that are open in this view, as in Revit. */
export function ViewTabs() {
  const { state, dispatch, viewer, tabs, other } = useApp();
  const { t } = useTranslation();
  const [target, setTarget] = useState<number | 'end' | null>(null);
  const front = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // In braces: newer browsers return a promise, which React would take for a clean-up.
    front.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [tabs?.front, tabs?.list.length]);
  if (!tabs) return null;
  const { list } = tabs;

  const of3d = list.filter((x) => x.kind === '3d');
  const nameOf = (tab: TabInfo): string => {
    if (tab.kind === 'section') return state.sections.find((s) => s.id === tab.sectionId)?.name ?? t('sectionView.title');
    if (tab.kind === 'plan') return state.model.storeys.find((s) => s.id === tab.storeyId)?.name ?? t('plan.title');
    const n = of3d.indexOf(tab);
    return n > 0 ? `3D (${n + 1})` : '3D';
  };
  const leaveWalk = () => {
    if (state.walkMode) runCommand('toggleWalk', state, dispatch, viewer);
  };
  const over = (at: number | 'end') => (e: DragEvent) => {
    if (!dragged) return;
    e.preventDefault();
    e.stopPropagation();
    setTarget(at);
  };
  const drop = (at: number | 'end') => (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (dragged) tabs.drop(dragged, at === 'end' ? null : at);
    dragged = null;
    setTarget(null);
  };

  return (
    <div className="flex h-8 shrink-0 items-stretch border-b border-line bg-surface-2 text-xs select-none" data-testid="view-tabs">
      <div
        role="tablist"
        aria-label={t('tabs.title')}
        className="flex min-w-0 items-stretch overflow-x-auto [scrollbar-width:none]"
        onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setTarget(null)}
      >
        {list.map((tab) => {
          const name = nameOf(tab);
          const selected = tab.id === tabs.front;
          const Icon = ICON[tab.kind];
          return (
            <div
              key={tab.id}
              ref={selected ? front : undefined}
              role="tab"
              tabIndex={0}
              aria-selected={selected}
              title={t('tabs.hint', { name })}
              data-testid="view-tab"
              data-kind={tab.kind}
              draggable
              onDragStart={(e) => {
                dragged = { pane: tabs.pane, tab: tab.id };
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', name);
              }}
              onDragEnd={() => {
                dragged = null;
                setTarget(null);
              }}
              onDragOver={over(tab.id)}
              onDrop={drop(tab.id)}
              onClick={() => {
                if (selected) return;
                leaveWalk();
                tabs.show(tab.id);
              }}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' && e.key !== ' ') return;
                e.preventDefault();
                e.currentTarget.click();
              }}
              onMouseDown={(e) => e.button === 1 && e.preventDefault()}
              onAuxClick={(e) => e.button === 1 && tabs.close(tab.id)}
              className={cn(
                'group flex max-w-48 min-w-16 cursor-pointer items-center gap-1.5 border-r border-l-2 border-line pr-1 pl-2 transition-colors',
                target === tab.id ? 'border-l-accent' : 'border-l-transparent',
                selected ? 'bg-surface font-semibold text-ink shadow-[inset_0_2px_0_var(--color-accent)]' : 'text-muted hover:bg-surface hover:text-ink',
              )}
            >
              <Icon size={13} className={cn('shrink-0', selected ? 'text-accent' : 'text-faint')} aria-hidden />
              <span className="min-w-0 truncate">{name}</span>
              {(list.length > 1 || tab.kind !== '3d') && (
                <button
                  type="button"
                  tabIndex={-1}
                  aria-label={t('tabs.close', { name })}
                  title={t('tabs.close', { name })}
                  data-testid="view-tab-close"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (selected) leaveWalk();
                    tabs.close(tab.id);
                  }}
                  className={cn(
                    'grid h-5 w-5 shrink-0 place-items-center rounded text-faint hover:bg-surface-3 hover:text-ink',
                    !selected && '[@media(hover:hover)]:opacity-0 group-hover:opacity-100',
                  )}
                >
                  <X size={12} />
                </button>
              )}
            </div>
          );
        })}
      </div>
      <div
        className={cn('flex min-w-9 flex-1 items-center border-l-2 pl-0.5', target === 'end' ? 'border-accent' : 'border-transparent')}
        onDragOver={over('end')}
        onDragLeave={() => setTarget(null)}
        onDrop={drop('end')}
      >
        <NewTab
          onPlan={(id) => openPlan(id, state, dispatch, viewer)}
          onSection={(id) => openSection(state.sections.find((s) => s.id === id)!, state, dispatch, viewer)}
          on3d={() => {
            leaveWalk();
            tabs.add();
          }}
        />
      </div>
      <HiddenElements narrow={other !== null} />
    </div>
  );
}

/** Menu with everything that can be opened in a tab. */
function NewTab({ onPlan, onSection, on3d }: { onPlan: (storeyId: string) => void; onSection: (id: string) => void; on3d: () => void }) {
  const { state, viewer } = useApp();
  const { t } = useTranslation();
  const [open, setOpen] = useState<{ x: number; y: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      const at = e.target as Node;
      if (!menu.current?.contains(at) && !button.current?.contains(at)) setOpen(null);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      setOpen(null);
    };
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('keydown', key, true);
    };
  }, [open]);
  const toggle = () => {
    const r = button.current!.getBoundingClientRect();
    setOpen(open ? null : { x: Math.min(r.left, window.innerWidth - 232), y: r.bottom + 2 });
  };
  const pick = (act: () => void) => () => {
    setOpen(null);
    act();
  };
  const item = 'flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-xs text-ink transition-colors hover:bg-surface-2';
  const title = 'px-2 pt-1.5 pb-0.5 text-[11px] font-semibold text-muted';
  // Highest storey first, as the building stands.
  const storeys = [...state.model.storeys].sort((a, b) => storeyZ(b) - storeyZ(a));
  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={t('tabs.add')}
        title={t('tabs.add')}
        aria-expanded={open !== null}
        data-testid="view-tab-add"
        onClick={toggle}
        className="grid h-6 w-6 place-items-center rounded text-muted hover:bg-surface-3 hover:text-ink"
      >
        <Plus size={14} />
      </button>
      {open && (
        <div
          ref={menu}
          role="menu"
          data-testid="view-tab-menu"
          style={{ left: open.x, top: open.y }}
          // Fixed: the strip of tabs cuts off what hangs out of it.
          className="fixed z-50 max-h-[60vh] w-56 overflow-y-auto rounded-lg border border-line bg-surface p-1 shadow-float scroll-thin"
        >
          <button type="button" role="menuitem" className={item} onClick={pick(on3d)} data-testid="new-3d-tab">
            <Box size={13} className="shrink-0 text-faint" /> {t('tabs.new3d')}
          </button>
          {viewer?.capabilities.has('plan') && storeys.length > 0 && <div className={title}>{t('plan.title')}</div>}
          {viewer?.capabilities.has('plan') &&
            storeys.map((s) => (
              <button key={s.id} type="button" role="menuitem" className={item} onClick={pick(() => onPlan(s.id))} data-testid="new-plan-tab">
                <MapIcon size={13} className="shrink-0 text-faint" /> <span className="truncate">{s.name}</span>
              </button>
            ))}
          {state.sections.length > 0 && <div className={title}>{t('sections.title')}</div>}
          {state.sections.map((s) => (
            <button key={s.id} type="button" role="menuitem" className={item} onClick={pick(() => onSection(s.id))} data-testid="new-section-tab">
              <Scissors size={13} className="shrink-0 text-faint" /> <span className="truncate">{s.name}</span>
            </button>
          ))}
        </div>
      )}
    </>
  );
}

/** Says that part of the model is hidden in this view, or it looks as if it were missing. */
function HiddenElements({ narrow }: { narrow: boolean }) {
  const { state, dispatch } = useApp();
  const { t } = useTranslation();
  const { visibility, model } = state;
  const total = model.elements.length;
  const hidden = useMemo(
    () => (visibility.hidden.size + visibility.isolated.size === 0 ? 0 : total - visibleIds(model.elements.map((e) => e.id), visibility).size),
    [model, visibility, total],
  );
  if (hidden === 0) return null;
  const text = t('hidden.count', { count: formatNumber(hidden), total: formatNumber(total) });
  return (
    <div data-testid="hidden-elements" title={text} className="flex shrink-0 items-center gap-1.5 bg-accent-soft px-2 text-accent-ink">
      <EyeOff size={13} aria-hidden />
      <span className={cn('tabular', narrow && 'hidden @3xl:inline')}>{text}</span>
      {narrow && <span className="tabular @3xl:hidden">{formatNumber(hidden)}</span>}
      <button
        type="button"
        data-testid="hidden-show-all"
        onClick={() => dispatch({ type: 'showAll' })}
        className="rounded border border-accent/40 px-1.5 py-px font-semibold hover:bg-surface"
      >
        {t('hidden.showAll')}
      </button>
    </div>
  );
}
