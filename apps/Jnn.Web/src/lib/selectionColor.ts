const KEY = 'jnn-selection-color';
const HEX = /^#[0-9a-f]{6}$/i;

/** Colour of selected elements until the user picks another one. */
export const SELECTION_COLOR = '#f08c2e';

/** Offered next to the picker: far apart, and none of them close to the grey of an unpainted model. */
export const SELECTION_SWATCHES = [
  { color: SELECTION_COLOR, name: 'settings.selectionOrange' },
  { color: '#1c7ed6', name: 'settings.selectionBlue' },
  { color: '#2f9e44', name: 'settings.selectionGreen' },
  { color: '#e03131', name: 'settings.selectionRed' },
  { color: '#ae3ec9', name: 'settings.selectionPurple' },
  { color: '#fcc419', name: 'settings.selectionYellow' },
] as const;

export function loadSelectionColor(): string {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved && HEX.test(saved)) return saved;
  } catch {}
  return SELECTION_COLOR;
}

export function saveSelectionColor(color: string): void {
  try {
    localStorage.setItem(KEY, color);
  } catch {}
}

/** For the element under the cursor: lighter, so that it is not taken for a selected one. */
export function hoverColor(selection: string): string {
  if (selection === SELECTION_COLOR) return '#f59f00';
  return selection.replace(/[0-9a-f]{2}/gi, (c) => Math.round(parseInt(c, 16) * 0.6 + 255 * 0.4).toString(16));
}
