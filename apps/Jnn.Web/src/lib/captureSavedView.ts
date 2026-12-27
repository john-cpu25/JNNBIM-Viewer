import type { AppState } from '../state/store';
import type { ViewerAdapter } from '../viewer/ViewerAdapter';
import { currentLocale, translate } from '../i18n';
import type { SavedView } from './savedViews';

/** Large enough to read in the report, small enough for 50 views in the browser storage. */
const THUMBNAIL = { maxWidth: 720, maxHeight: 480, mimeType: 'image/jpeg', quality: 0.7 };

/** Records camera, section, visibility and x-ray of the current view, with a picture. */
export async function captureSavedView(state: AppState, viewer: ViewerAdapter | null): Promise<SavedView> {
  const camera = viewer?.getCamera();
  let thumbnail = '';
  try {
    thumbnail = (await viewer?.captureScreenshot?.(THUMBNAIL)) ?? '';
  } catch (err) {
    console.warn('Could not generate thumbnail for view:', err);
  }

  const base = translate('savedViews.defaultName', undefined, currentLocale());
  const used = new Set(state.savedViews.map((v) => v.name));
  let n = state.savedViews.length + 1;
  while (used.has(`${base} ${n}`)) n++;

  return {
    id: `view-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: `${base} ${n}`,
    camera: camera?.ok
      ? camera.value
      : { position: [20, 20, 20], target: [0, 0, 0], projection: state.projection },
    section: state.section ? structuredClone(state.section) : null,
    visibility: {
      hidden: [...state.visibility.hidden],
      isolated: [...state.visibility.isolated],
      ...(state.visibility.ghostOthers && { ghostOthers: true }),
    },
    xray: state.xray,
    thumbnail,
    createdAt: Date.now(),
  };
}
