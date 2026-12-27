import { useEffect, useState } from 'react';
import { Compass, Database, HardDrive, Palette, RotateCcw, Trash2, X } from 'lucide-react';
import { clearIfcCache, getIfcCacheStats, isIndexedDBAvailable, type CacheStats } from '../lib/ifcCache';
import { formatBytes } from '../lib/format';
import { SELECTION_SWATCHES } from '../lib/selectionColor';
import { cn } from '../lib/cn';
import { useApp } from '../state/AppContext';
import { useTranslation } from '../i18n';

export interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
}

export function SettingsModal({ open, onClose }: SettingsModalProps) {
  const { state, dispatch } = useApp();
  const { t, locale, setLocale } = useTranslation();
  const [stats, setStats] = useState<CacheStats>({ count: 0, totalBytes: 0, items: [] });
  const [loading, setLoading] = useState(false);
  const isIdbAvailable = isIndexedDBAvailable();

  const loadStats = async () => {
    setLoading(true);
    try {
      const data = await getIfcCacheStats();
      setStats(data);
    } catch (err) {
      console.warn('Failed to load cache stats:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      loadStats();
    }
  }, [open]);

  if (!open) return null;

  const setSelectionColor = (color: string) => dispatch({ type: 'setSelectionColor', color });
  const ownColor = SELECTION_SWATCHES.every((s) => s.color !== state.selectionColor);
  const swatch = (on: boolean) =>
    cn('h-6 w-6 shrink-0 rounded-full border border-black/15', on && 'ring-2 ring-ink ring-offset-2 ring-offset-surface-2');

  const handleClearCache = async () => {
    try {
      const ok = await clearIfcCache();
      if (ok) {
        dispatch({ type: 'notify', tone: 'info', text: t('settings.cacheClearSuccess') });
        await loadStats();
      } else {
        dispatch({ type: 'notify', tone: 'error', text: t('settings.cacheClearError') });
      }
    } catch (err) {
      dispatch({ type: 'notify', tone: 'error', text: t('settings.cacheClearErr', { error: String(err) }) });
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      data-testid="settings-modal"
    >
      <div className="flex w-full max-w-md flex-col rounded-xl border border-line bg-surface p-5 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-line pb-3">
          <div className="flex items-center gap-2">
            <HardDrive size={18} className="text-accent" />
            <h2 id="settings-title" className="text-sm font-semibold text-ink">
              {t('settings.title')}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            data-testid="close-settings-btn"
            className="rounded p-1 text-muted transition hover:bg-surface-2 hover:text-ink"
          >
            <X size={16} />
          </button>
        </div>

        {/* Content */}
        <div className="space-y-4 py-4 text-xs max-h-[70vh] overflow-y-auto pr-1">
          {/* Language Selection */}
          <div className="rounded-lg border border-line bg-surface-2 p-3">
            <div className="flex items-center justify-between">
              <span className="font-medium text-ink">{t('settings.language')}</span>
              <select
                value={locale}
                onChange={(e) => setLocale(e.target.value as 'vi' | 'en')}
                className="rounded-md border border-line bg-surface px-2.5 py-1 text-xs text-ink focus:border-accent focus:outline-none"
                data-testid="settings-language-select"
              >
                <option value="vi">{t('settings.langVi')}</option>
                <option value="en">{t('settings.langEn')}</option>
              </select>
            </div>
          </div>

          {/* Selection colour */}
          <div className="rounded-lg border border-line bg-surface-2 p-3" data-testid="selection-color-section">
            <div className="flex items-center gap-2 font-medium text-ink">
              <Palette size={15} className="text-accent" />
              <span id="selection-color-title">{t('settings.selectionColor')}</span>
            </div>
            <div role="group" aria-labelledby="selection-color-title" className="mt-3 flex flex-wrap items-center gap-2.5">
              {SELECTION_SWATCHES.map(({ color, name }) => (
                <button
                  key={color}
                  type="button"
                  title={t(name)}
                  aria-label={t(name)}
                  aria-pressed={state.selectionColor === color}
                  onClick={() => setSelectionColor(color)}
                  className={swatch(state.selectionColor === color)}
                  style={{ background: color }}
                  data-testid={`selection-color-${color.slice(1)}`}
                />
              ))}
              <label className="ml-1 flex cursor-pointer items-center gap-2 rounded text-[11.5px] text-ink focus-within:ring-2 focus-within:ring-accent">
                <span
                  className={cn('relative', swatch(ownColor))}
                  style={{ background: ownColor ? state.selectionColor : 'conic-gradient(red, yellow, lime, aqua, blue, magenta, red)' }}
                >
                  <input
                    type="color"
                    value={state.selectionColor}
                    onChange={(e) => setSelectionColor(e.target.value)}
                    className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                    data-testid="selection-color-other"
                  />
                </span>
                {t('settings.selectionColorOther')}
              </label>
            </div>
            <p className="mt-2.5 text-[11px] leading-relaxed text-muted">{t('settings.selectionColorHint')}</p>
          </div>

          {/* Navigation Section */}
          <div className="rounded-lg border border-line bg-surface-2 p-3" data-testid="nav-settings-section">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-medium text-ink">
                <Compass size={15} className="text-accent" />
                <span>{t('settings.navTitle')}</span>
              </div>
              <button
                type="button"
                onClick={() => dispatch({ type: 'resetNavigation' })}
                className="flex items-center gap-1 text-[11px] text-muted transition hover:text-ink"
              >
                <RotateCcw size={12} />
                <span>{t('common.reset')}</span>
              </button>
            </div>

            <div className="mt-3 space-y-3">
              {/* Preset selection */}
              <div>
                <label className="mb-1 block text-[11px] font-medium text-muted">{t('settings.navPreset')}</label>
                <select
                  value={state.navigation.preset}
                  onChange={(e) =>
                    dispatch({
                      type: 'setNavigation',
                      settings: { preset: e.target.value as any },
                    })
                  }
                  className="w-full rounded-md border border-line bg-surface px-2.5 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
                  data-testid="nav-preset-select"
                >
                  <option value="autodesk">{t('settings.autodeskOptionDesc')}</option>
                  <option value="standard">{t('settings.standardOptionDesc')}</option>
                  <option value="revit">{t('settings.revitOptionDesc')}</option>
                  <option value="classic">{t('settings.classicOptionDesc')}</option>
                </select>
              </div>

              {/* Rotate Speed Slider */}
              <div>
                <div className="flex justify-between text-[11px]">
                  <span className="font-medium text-muted">{t('settings.rotateSpeed')}</span>
                  <span className="font-mono text-ink">{Math.round(state.navigation.rotateSpeed * 100)}%</span>
                </div>
                <input
                  type="range"
                  min="0.1"
                  max="1.0"
                  step="0.05"
                  value={state.navigation.rotateSpeed}
                  onChange={(e) =>
                    dispatch({
                      type: 'setNavigation',
                      settings: { rotateSpeed: parseFloat(e.target.value) },
                    })
                  }
                  className="mt-1 w-full accent-accent"
                  data-testid="rotate-speed-slider"
                />
              </div>

              {/* Zoom Speed Slider */}
              <div>
                <div className="flex justify-between text-[11px]">
                  <span className="font-medium text-muted">{t('settings.zoomSpeed')}</span>
                  <span className="font-mono text-ink">{state.navigation.zoomSpeed.toFixed(1)}x</span>
                </div>
                <input
                  type="range"
                  min="0.3"
                  max="2.0"
                  step="0.1"
                  value={state.navigation.zoomSpeed}
                  onChange={(e) =>
                    dispatch({
                      type: 'setNavigation',
                      settings: { zoomSpeed: parseFloat(e.target.value) },
                    })
                  }
                  className="mt-1 w-full accent-accent"
                  data-testid="zoom-speed-slider"
                />
              </div>

              {/* Checkboxes: tâm xoay theo con trỏ / vùng chọn chỉ dùng cho Revit / Cổ điển */}
              {state.navigation.preset !== 'standard' ? (
                <div className="space-y-1.5 pt-1">
                  <label className="flex cursor-pointer items-center gap-2 text-[11.5px] text-ink">
                    <input
                      type="checkbox"
                      data-testid="orbit-around-selection-checkbox"
                      checked={state.navigation.orbitAroundSelection}
                      onChange={(e) =>
                        dispatch({
                          type: 'setNavigation',
                          settings: { orbitAroundSelection: e.target.checked },
                        })
                      }
                      className="rounded border-line accent-accent"
                    />
                    <span>{t('settings.orbitAroundSelection')}</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 text-[11.5px] text-ink">
                    <input
                      type="checkbox"
                      checked={state.navigation.orbitAroundCursor}
                      onChange={(e) =>
                        dispatch({
                          type: 'setNavigation',
                          settings: { orbitAroundCursor: e.target.checked },
                        })
                      }
                      className="rounded border-line accent-accent"
                    />
                    <span>{t('settings.orbitAroundCursor')}</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 text-[11.5px] text-ink">
                    <input
                      type="checkbox"
                      checked={state.navigation.showPivot}
                      onChange={(e) =>
                        dispatch({
                          type: 'setNavigation',
                          settings: { showPivot: e.target.checked },
                        })
                      }
                      className="rounded border-line accent-accent"
                    />
                    <span>{t('settings.showPivot')}</span>
                  </label>
                </div>
              ) : (
                <p className="pt-1 text-[10.5px] text-muted" data-testid="nav-standard-note">
                  {t('nav.standardPivotNote')}
                </p>
              )}
            </div>
          </div>

          {/* IndexedDB Cache Section */}
          <div className="rounded-lg border border-line bg-surface-2 p-3">
            <div className="flex items-center gap-2 font-medium text-ink">
              <Database size={15} className="text-accent" />
              <span>{t('settings.cacheTitle')}</span>
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-muted">
              {t('settings.cacheDesc')}
            </p>

            <div className="mt-3 grid grid-cols-2 gap-2 text-center">
              <div className="rounded-md border border-line bg-surface p-2">
                <span className="block text-[10px] text-muted">{t('settings.cacheStatusLabel')}</span>
                <span className="font-semibold text-ink" data-testid="cache-status-text">
                  {isIdbAvailable ? t('settings.cacheStatusActive') : t('settings.cacheStatusUnsupported')}
                </span>
              </div>
              <div className="rounded-md border border-line bg-surface p-2">
                <span className="block text-[10px] text-muted">{t('settings.cacheSizeLabel')}</span>
                <span className="font-semibold text-ink" data-testid="cache-size-text">
                  {formatBytes(stats.totalBytes)} ({stats.count} file)
                </span>
              </div>
            </div>

            {/* Cached models list */}
            {stats.items.length > 0 && (
              <div className="mt-3 max-h-32 overflow-y-auto rounded border border-line bg-surface p-1.5 font-mono text-[10.5px]">
                {stats.items.map((item) => (
                  <div key={item.sha256} className="flex items-center justify-between py-0.5 text-muted">
                    <span className="truncate pr-2 font-sans font-medium text-ink">{item.filename}</span>
                    <span className="shrink-0">{formatBytes(item.cachedSize)}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Clear cache button */}
            <div className="mt-3 flex justify-end">
              <button
                type="button"
                onClick={handleClearCache}
                disabled={loading || stats.count === 0}
                data-testid="clear-cache-btn"
                className="flex items-center gap-1.5 rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-600 transition hover:bg-rose-500/20 disabled:opacity-40"
              >
                <Trash2 size={13} />
                <span>{t('settings.clearCache')}</span>
              </button>
            </div>
          </div>

          {/* Attribution Section */}
          <div className="rounded-lg border border-line bg-surface-2 p-3">
            <span className="font-semibold text-ink">{t('settings.attributionTitle')}</span>
            <p className="mt-1 text-[11px] leading-relaxed text-muted">
              {t('settings.attributionDesc', {
                models: 'Building-Architecture.ifc, Building-Structural.ifc',
                scene: 'Simple-Scene',
                bsi: 'buildingSMART International',
                license: 'CC BY 4.0',
              })}
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="flex justify-end border-t border-line pt-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md bg-surface-2 px-3 py-1.5 text-xs font-medium text-ink hover:bg-accent hover:text-white"
          >
            {t('common.close')}
          </button>
        </div>
      </div>
    </div>
  );
}
