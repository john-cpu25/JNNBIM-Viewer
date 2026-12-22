import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../state/AppContext';
import { runCommand, type CommandId } from '../lib/commands';
import { useTranslation } from '../i18n';
import { PopupMenu } from './PopupMenu';

/** Right-click menu of the 3D view. Right-clicking an unselected element selects it first. */
export function ViewerContextMenu() {
  const { state, dispatch, viewer } = useApp();
  const { t } = useTranslation();
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const selection = useRef(state.selection);
  selection.current = state.selection;

  useEffect(
    () =>
      viewer?.on('contextMenu', ({ x, y, elementId }) => {
        if (elementId && !selection.current.includes(elementId)) {
          dispatch({ type: 'select', ids: [elementId], mode: 'replace', reveal: true });
        }
        setAt({ x, y });
      }),
    [viewer, dispatch],
  );

  const close = useCallback(() => setAt(null), []);
  if (!at) return null;

  const run = (id: CommandId) => () => runCommand(id, state, dispatch, viewer);
  const none = state.selection.length === 0;
  const allShown = state.visibility.hidden.size === 0 && state.visibility.isolated.size === 0;

  return (
    <PopupMenu
      at={at}
      onClose={close}
      testId="viewer-menu"
      items={[
        { id: 'fit', label: none ? t('toolbar.fitAll') : t('toolbar.fitSelection'), shortcut: 'F', onSelect: run('fit') },
        { id: 'isolate', label: t('toolbar.isolate'), shortcut: 'I', disabled: none, onSelect: run('isolate') },
        { id: 'hide', label: t('toolbar.hide'), shortcut: 'H', disabled: none, onSelect: run('hide') },
        { id: 'show-all', label: t('toolbar.showAll'), shortcut: 'A', disabled: allShown, onSelect: run('showAll') },
        'divider',
        { id: 'section-selection', label: t('section.quickSelection'), disabled: none, onSelect: run('sectionSelection') },
        { id: 'section-off', label: t('section.quickOff'), disabled: !state.section, onSelect: run('sectionOff') },
        'divider',
        { id: 'save-view', label: t('savedViews.quickSave'), shortcut: 'V', onSelect: run('saveView') },
        { id: 'clear', label: t('toolbar.clearSelection'), shortcut: 'Esc', disabled: none, onSelect: () => dispatch({ type: 'clearSelection' }) },
      ]}
    />
  );
}
