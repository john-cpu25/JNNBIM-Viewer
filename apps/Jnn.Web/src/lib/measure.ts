import {
  DEFAULT_MEASURE_SETTINGS,
  type MeasureItem,
  type MeasureSettings,
  type MeasureTool,
  type MeasureUnit,
} from '../viewer/ViewerAdapter';

export const MEASURE_SETTINGS_STORAGE_KEY = 'jnn-measure-settings';

export function loadSavedMeasureSettings(): MeasureSettings {
  const fallback = structuredClone(DEFAULT_MEASURE_SETTINGS);
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(MEASURE_SETTINGS_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    const flag = (key: keyof MeasureSettings['snap']) => (typeof parsed.snap?.[key] === 'boolean' ? parsed.snap[key] : true);
    return {
      unit: ['mm', 'cm', 'm'].includes(parsed.unit) ? (parsed.unit as MeasureUnit) : 'mm',
      precision: [0, 1, 2, 3].includes(parsed.precision) ? parsed.precision : 1,
      snap: {
        vertex: flag('vertex'),
        edge: flag('edge'),
        // Off used to be the default and did nothing: a click on a face was taken all the same.
        face: typeof parsed.snap?.middle === 'boolean' ? flag('face') : true,
        middle: flag('middle'),
        perpendicular: flag('perpendicular'),
      },
    };
  } catch {
    return fallback;
  }
}

export function saveMeasureSettings(settings: MeasureSettings): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(MEASURE_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch (err) {
    console.warn('Failed to save measure settings to localStorage:', err);
  }
}

/** Areas and volumes are read in m² and m³ whatever the unit of length, with two decimals or more. */
export const quantityPrecision = (precision: number): number => Math.max(2, precision);

export function convertMeasureValue(
  rawValueInBase: number,
  tool: MeasureTool,
  unit: MeasureUnit,
  precision: number,
): { value: number; unit: string } {
  let value = rawValueInBase;
  let targetUnit: string = unit;

  if (tool === 'length' || tool === 'edge') {
    if (unit === 'mm') value = rawValueInBase * 1000;
    else if (unit === 'cm') value = rawValueInBase * 100;
    else value = rawValueInBase;
    targetUnit = unit;
  } else if (tool === 'area') {
    targetUnit = 'm2';
  } else if (tool === 'volume') {
    targetUnit = 'm3';
  } else if (tool === 'angle') {
    value = (rawValueInBase * 180) / Math.PI;
    targetUnit = 'deg';
  }

  const factor = Math.pow(10, targetUnit === 'm2' || targetUnit === 'm3' ? quantityPrecision(precision) : precision);
  const roundedValue = Math.round(value * factor) / factor;
  return { value: roundedValue, unit: targetUnit };
}

export function formatMeasure(value: number, unit: string, precision = 1): string {
  if (unit === 'm2' || unit === 'm3') {
    const digits = quantityPrecision(precision);
    const grouped = value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
    return `${grouped} ${unit === 'm2' ? 'm²' : 'm³'}`;
  }
  const rounded = value.toFixed(precision);
  if (unit === 'deg') {
    return `${rounded}°`;
  }
  if (unit === 'rad') {
    return `${rounded} rad`;
  }
  return `${rounded} ${unit}`;
}

export function exportMeasurementsCsv(items: MeasureItem[]): string {
  const header = ['Type', 'Value', 'Unit', 'Points', 'Label'];
  const rows = items.map((item) => {
    const pts = item.points.map((p) => `(${p[0].toFixed(3)}, ${p[1].toFixed(3)}, ${p[2].toFixed(3)})`).join(' | ');
    return [
      item.tool,
      item.value.toString(),
      item.unit,
      `"${pts.replace(/"/g, '""')}"`,
      `"${(item.label ?? '').replace(/"/g, '""')}"`,
    ].join(',');
  });

  return '\uFEFF' + [header.join(','), ...rows].join('\r\n');
}

export function downloadMeasurementsCsv(items: MeasureItem[], filename = 'measurements.csv'): void {
  const csv = exportMeasurementsCsv(items);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', filename);
  link.style.visibility = 'hidden';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

