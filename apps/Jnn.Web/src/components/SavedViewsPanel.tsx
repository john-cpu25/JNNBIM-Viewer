import { useRef, useState } from 'react';
import { BookmarkPlus, Camera, Download, Eye, FileText, FolderPlus, Layers, Scissors, Upload, type LucideIcon } from 'lucide-react';
import { useApp } from '../state/AppContext';
import { useTranslation } from '../i18n';
import {
  downloadSavedViewsJson,
  importSavedViewsJson,
  MAX_SAVED_VIEWS,
  type SavedView,
} from '../lib/savedViews';
import { allFolders, freeFolder } from '../lib/viewFolders';
import { captureSavedView } from '../lib/captureSavedView';
import { exportSavedViewsReport } from '../lib/savedViewsReport';
import { downloadFile } from '../clash/clashExport';
import { ViewTree } from './ViewTree';
import { IconButton } from './ui';

export function SavedViewsPanel() {
  const { state, dispatch, viewer } = useApp();
  const { t, locale } = useTranslation();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const saveCurrent = async (folder?: string) => {
    if (saving) return;
    setSaving(true);
    try {
      const newView = { ...(await captureSavedView(state, viewer)), ...(folder && { folder }) };
      dispatch({ type: 'addSavedView', view: newView });
      dispatch({ type: 'notify', tone: 'info', text: t('savedViews.saved', { name: newView.name }) });
    } finally {
      setSaving(false);
    }
  };

  const addFolder = () => {
    const path = freeFolder('', t('viewTree.folder'), allFolders(state.viewFolders, [...state.savedViews, ...state.sections]));
    dispatch({ type: 'addViewFolder', path });
    setEditing(path);
  };

  const handleApply = (v: SavedView) => {
    // First: where a plan or section is looked at now is remembered with its tab.
    dispatch({ type: 'applySavedView', view: v });
    if (viewer) {
      viewer.setCamera(v.camera, true);
      viewer.setSection(v.section);
      if (v.visibility.isolated.length > 0) {
        viewer.isolate(v.visibility.isolated, v.visibility.ghostOthers);
      } else if (v.visibility.hidden.length > 0) {
        viewer.setHidden(v.visibility.hidden);
      } else {
        viewer.isolate([]);
        viewer.setHidden([]);
      }
      viewer.setXray(v.xray);
    }
    dispatch({ type: 'notify', tone: 'info', text: t('savedViews.restored', { name: v.name }) });
  };

  const handleExport = () => {
    const filename = `JNN_views_${state.model.name || 'model'}.json`;
    downloadSavedViewsJson(state.savedViews, filename);
  };

  const handleReport = () => {
    const modelName = state.models.map((m) => m.name).join(' + ') || 'model';
    const day = new Date().toISOString().slice(0, 10);
    downloadFile(
      exportSavedViewsReport(state.savedViews, modelName, locale),
      `JNN_views_${modelName.replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 80)}_${day}.html`,
      'text/html;charset=utf-8',
    );
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (evt) => {
      const text = evt.target?.result as string;
      if (text) {
        const imported = importSavedViewsJson(text);
        if (imported.length > 0) {
          const merged = [...imported, ...state.savedViews.filter((v) => !imported.some((imp) => imp.id === v.id))].slice(
            0,
            MAX_SAVED_VIEWS,
          );
          dispatch({ type: 'setSavedViews', views: merged });
          dispatch({
            type: 'notify',
            tone: 'info',
            text: t('savedViews.imported', { count: imported.length }),
          });
        }
      }
      e.target.value = '';
    };
    reader.readAsText(file);
  };

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col" data-testid="saved-views-panel">
      {/* Top action bar */}
      <div className="flex items-center justify-between border-b border-line px-3 py-2 bg-surface">
        <button
          type="button"
          data-testid="save-view-btn"
          disabled={saving}
          onClick={() => void saveCurrent()}
          className="flex items-center gap-1.5 rounded-md bg-accent px-2.5 py-1 text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          <BookmarkPlus size={13} />
          <span>{saving ? '...' : t('savedViews.saveCurrent')}</span>
        </button>

        <div className="flex items-center gap-1">
          <IconButton icon={FolderPlus} label={t('viewTree.newFolder')} size="sm" onClick={addFolder} data-testid="new-folder-btn" />
          <IconButton
            icon={FileText}
            label={t('savedViews.report')}
            size="sm"
            disabled={state.savedViews.length === 0}
            onClick={handleReport}
            data-testid="export-views-report-btn"
          />
          <input
            ref={fileInputRef}
            type="file"
            accept=".json"
            className="hidden"
            onChange={handleImportFile}
            data-testid="import-views-input"
          />
          <IconButton
            icon={Upload}
            label={t('savedViews.import')}
            size="sm"
            onClick={() => fileInputRef.current?.click()}
            data-testid="import-views-btn"
          />
          <IconButton
            icon={Download}
            label={t('savedViews.export')}
            size="sm"
            disabled={state.savedViews.length === 0}
            onClick={handleExport}
            data-testid="export-views-btn"
          />
        </div>
      </div>

      <ViewTree onOpen={handleApply} onSaveHere={(folder) => void saveCurrent(folder)} editing={editing} onEdit={setEditing} />
      <Details />
    </div>
  );
}

/** The view or section last saved or opened: its picture, what it keeps, its folder and note. */
function Details() {
  const { state, dispatch } = useApp();
  const { t } = useTranslation();
  const { currentView: item, savedViews, sections } = state;
  const view = item?.kind === 'view' ? savedViews.find((v) => v.id === item.id) : undefined;
  const section = item?.kind === 'section' ? sections.find((s) => s.id === item.id) : undefined;
  const shown = view ?? section;
  if (!item || !shown) return null;
  const length = section && Math.hypot(section.to[0] - section.from[0], section.to[1] - section.from[1]);
  const facts = section
    ? [state.model.storeys.find((s) => s.id === section.storeyId)?.name, `${length!.toFixed(1)} m`]
    : [new Date(view!.createdAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })];
  return (
    <section data-testid="view-details" className="shrink-0 space-y-2 border-t border-line bg-surface p-3 text-xs">
      <div className="flex gap-2.5">
        {view && (
          <div className="grid h-20 w-32 shrink-0 place-items-center overflow-hidden rounded-md border border-line bg-surface-3 text-faint">
            {view.thumbnail ? <img src={view.thumbnail} alt={view.name} className="h-full w-full object-cover" /> : <Camera size={20} />}
          </div>
        )}
        <div className="min-w-0 flex-1 space-y-1">
          <h3 className="truncate font-semibold text-ink" title={shown.name}>
            {shown.name}
          </h3>
          <p className="truncate text-[11px] text-muted">{facts.filter(Boolean).join(' · ')}</p>
          {view && (
            <div className="flex flex-wrap gap-1">
              {view.section && <Badge icon={Scissors} text={t('savedViews.hasSection')} />}
              {(view.visibility.hidden.length > 0 || view.visibility.isolated.length > 0) && <Badge icon={Eye} text={t('savedViews.hasVisibility')} />}
              {view.xray && <Badge icon={Layers} text={t('savedViews.hasXray')} />}
            </div>
          )}
        </div>
      </div>
      <label className="flex items-center gap-2 text-[11px] text-muted">
        <span className="shrink-0">{t('viewTree.folder')}</span>
        <select
          data-testid="view-folder-select"
          value={shown.folder ?? ''}
          onChange={(e) => dispatch({ type: 'fileSavedView', item, folder: e.target.value })}
          className="h-7 min-w-0 flex-1 rounded border border-line bg-surface px-1.5 text-xs text-ink focus:border-accent focus:outline-none"
        >
          <option value="">{t('viewTree.noFolder')}</option>
          {allFolders(state.viewFolders, [...savedViews, ...sections]).map((path) => (
            <option key={path} value={path}>
              {path.replaceAll('/', ' › ')}
            </option>
          ))}
        </select>
      </label>
      {view && (
        <textarea
          key={`${view.id}:${view.note ?? ''}`}
          data-testid="view-note-input"
          defaultValue={view.note ?? ''}
          placeholder={t('savedViews.note')}
          rows={2}
          onBlur={(e) => {
            const note = e.target.value.trim();
            if (note !== (view.note ?? '')) dispatch({ type: 'noteSavedView', id: view.id, note });
          }}
          className="block w-full resize-y rounded border border-line bg-surface px-1.5 py-1 text-[11px] text-ink placeholder:text-faint focus:border-accent focus:outline-none"
        />
      )}
    </section>
  );
}

const Badge = ({ icon: Icon, text }: { icon: LucideIcon; text: string }) => (
  <span className="flex items-center gap-1 rounded bg-surface-3 px-1.5 py-0.5 text-[10px] font-medium text-muted">
    <Icon size={10} aria-hidden />
    {text}
  </span>
);
