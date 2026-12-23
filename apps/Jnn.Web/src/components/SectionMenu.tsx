import { useCallback, useRef, useState } from 'react';
import { ChevronUp } from 'lucide-react';
import { useApp } from '../state/AppContext';
import { runCommand, type CommandId } from '../lib/commands';
import { useTranslation } from '../i18n';
import { IconButton } from './ui';
import { PopupMenu } from './PopupMenu';

/** Quick section choices next to the section buttons: X / Y / Z plane, box, box around selection, picked face. */
export function SectionMenu() {
  const { state, dispatch, viewer } = useApp();
  const { t } = useTranslation();
  const buttonRef = useRef<HTMLSpanElement>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const close = useCallback(() => setAt(null), []);
  const run = (id: CommandId) => () => runCommand(id, state, dispatch, viewer);
  const { section } = state;
  const planeOn = (axis: 'x' | 'y' | 'z') => section?.kind === 'plane' && section.axis === axis;

  return (
    <span ref={buttonRef}>
      <IconButton
        icon={ChevronUp}
        label={t('section.quick')}
        size="sm"
        active={at !== null}
        disabled={!viewer?.capabilities.has('sectionPlane') || state.plan !== null}
        data-testid="section-menu-btn"
        onClick={() => {
          const r = buttonRef.current!.getBoundingClientRect();
          setAt({ x: r.left - 90, y: r.top - 306 });
        }}
      />
      {at && (
        <PopupMenu
          at={at}
          onClose={close}
          testId="section-menu"
          items={[
            { id: 'viewbox', label: t('section.quickViewBox'), onSelect: run('sectionViewBox'), disabled: state.model.elements.length === 0 },
            { id: 'small', label: t('section.quickSmall'), shortcut: 'C', onSelect: run('sectionSmallBox') },
            'divider',
            { id: 'x', label: t('section.quickX'), checked: planeOn('x'), onSelect: run('sectionX') },
            { id: 'y', label: t('section.quickY'), checked: planeOn('y'), onSelect: run('sectionY') },
            { id: 'z', label: t('section.quickZ'), checked: planeOn('z'), onSelect: run('sectionZ') },
            { id: 'pick', label: t('section.quickPick'), onSelect: run('sectionPick') },
            'divider',
            { id: 'box', label: t('section.quickBox'), checked: section?.kind === 'box', onSelect: run('sectionModelBox') },
            {
              id: 'selection',
              label: t('section.quickSelection'),
              disabled: state.selection.length === 0,
              onSelect: run('sectionSelection'),
            },
            'divider',
            { id: 'off', label: t('section.quickOff'), disabled: !section, onSelect: run('sectionOff') },
          ]}
        />
      )}
    </span>
  );
}
