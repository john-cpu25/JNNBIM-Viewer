import type { SectionSpec, Vec3 } from '../viewer/ViewerAdapter';
import type { Locale } from '../i18n';
import { JNN_LOGO_TILE_64_DATA_URI } from './brandLogo';
import { escapeHtml } from './escapeHtml';
import type { SavedView } from './savedViews';

const TEXT = {
  vi: {
    title: 'Báo cáo góc nhìn',
    views: 'góc nhìn',
    print: 'In / Lưu PDF',
    camera: 'Vị trí camera',
    projection: 'Phép chiếu',
    perspective: 'Phối cảnh',
    orthographic: 'Trực giao',
    section: 'Mặt cắt',
    box: 'Hộp',
    depth: 'vùng nhìn',
    turned: 'theo trục nhà, xoay',
    isolated: 'cấu kiện được cô lập',
    ghosted: 'phần còn lại hiện mờ',
    hidden: 'cấu kiện bị ẩn',
    visibility: 'Ẩn / hiện',
    note: 'Ghi chú',
    noImage: 'Không có ảnh',
  },
  en: {
    title: 'Saved views report',
    views: 'views',
    print: 'Print / Save PDF',
    camera: 'Camera position',
    projection: 'Projection',
    perspective: 'Perspective',
    orthographic: 'Orthographic',
    section: 'Section',
    box: 'Box',
    depth: 'view depth',
    turned: 'along the building, turned',
    isolated: 'elements isolated',
    ghosted: 'the rest see-through',
    hidden: 'elements hidden',
    visibility: 'Visibility',
    note: 'Note',
    noImage: 'No picture',
  },
} as const;

const point = (p: Vec3) => p.map((v) => v.toFixed(2)).join(', ');

function describeSection(s: SectionSpec, t: { box: string; turned: string; depth: string }): string {
  const at = s.kind === 'plane'
    ? `${s.axis.toUpperCase()} = ${s.offset.toFixed(2)} m${s.depth ? `, ${t.depth} ${Math.round(s.depth * 1000)} mm` : ''}`
    : `${t.box} (${point(s.min)}) → (${point(s.max)}) m`;
  return s.rotation ? `${at} (${t.turned} ${s.rotation.toFixed(2)}°)` : at;
}

/** Self-contained HTML page, two views per A4 sheet when printed. */
export function exportSavedViewsReport(views: readonly SavedView[], modelName: string, locale: Locale): string {
  const t = TEXT[locale];
  const date = (ms: number) => new Date(ms).toLocaleString(locale === 'en' ? 'en-GB' : 'vi-VN');

  // Views are kept newest first; a report reads in the order they were made.
  const cards = [...views].reverse().map((v, i) => {
    const rows: [string, string][] = [
      [t.projection, v.camera.projection === 'orthographic' ? t.orthographic : t.perspective],
      [t.camera, `${point(v.camera.position)} m`],
    ];
    if (v.section) rows.push([t.section, describeSection(v.section, t)]);
    if (v.visibility.isolated.length) rows.push([t.visibility, `${v.visibility.isolated.length} ${t.isolated}${v.visibility.ghostOthers ? `, ${t.ghosted}` : ''}`]);
    else if (v.visibility.hidden.length) rows.push([t.visibility, `${v.visibility.hidden.length} ${t.hidden}`]);
    if (v.xray) rows.push(['X-ray', '✓']);
    const image = v.thumbnail.startsWith('data:image/')
      ? `<img src="${escapeHtml(v.thumbnail)}" alt="${escapeHtml(v.name)}">`
      : `<div class="empty">${t.noImage}</div>`;
    return `<article>
  <h2>${i + 1}. ${escapeHtml(v.name)}</h2>
  <time>${escapeHtml(date(v.createdAt))}</time>
  <div class="body">
    ${image}
    <div>
      <dl>${rows.map(([k, val]) => `<dt>${escapeHtml(k)}</dt><dd>${escapeHtml(val)}</dd>`).join('')}</dl>
      ${v.note?.trim() ? `<p class="note"><b>${t.note}:</b> ${escapeHtml(v.note.trim())}</p>` : ''}
    </div>
  </div>
</article>`;
  });

  return `<!DOCTYPE html>
<html lang="${locale}">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${t.title} - ${escapeHtml(modelName)}</title>
<style>
  * { box-sizing: border-box; margin: 0; }
  body { font: 14px/1.5 "Segoe UI", system-ui, sans-serif; color: #1a1e23; background: #f1f3f5; padding: 24px; }
  main { max-width: 960px; margin: 0 auto; }
  header { display: flex; align-items: center; gap: 14px; margin-bottom: 18px; }
  header img { width: 44px; height: 44px; border-radius: 8px; }
  h1 { font-size: 20px; }
  header p, time { color: #59626d; font-size: 12.5px; }
  button { margin-left: auto; padding: 8px 14px; border: 0; border-radius: 6px; background: #b5450a; color: #fff; font: inherit; cursor: pointer; }
  article { background: #fff; border: 1px solid #d7dbe0; border-radius: 8px; padding: 16px; margin-bottom: 16px; break-inside: avoid; }
  h2 { font-size: 16px; }
  .body { display: grid; grid-template-columns: 3fr 2fr; gap: 16px; margin-top: 10px; }
  .body img, .empty { width: 100%; border: 1px solid #d7dbe0; border-radius: 4px; }
  .empty { display: grid; place-items: center; min-height: 160px; color: #8a929c; }
  dt { color: #59626d; font-size: 12px; }
  dd { margin: 0 0 8px; overflow-wrap: anywhere; }
  .note { white-space: pre-wrap; background: #f1f3f5; border-radius: 6px; padding: 8px 10px; }
  @media (max-width: 640px) { .body { grid-template-columns: 1fr; } }
  @media print { body { background: #fff; padding: 0; } button { display: none; } @page { size: A4; margin: 14mm; } }
</style>
</head>
<body>
<main>
<header>
  <img src="${JNN_LOGO_TILE_64_DATA_URI}" alt="JNN">
  <div><h1>${t.title}</h1><p>${escapeHtml(modelName)} · ${views.length} ${t.views} · ${escapeHtml(date(Date.now()))}</p></div>
  <button type="button" onclick="window.print()">${t.print}</button>
</header>
${cards.join('\n')}
</main>
</body>
</html>`;
}
