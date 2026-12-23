import { useEffect, useState } from 'react';
import type { TakeoffResult } from '../domain/takeoff';
import { useApp } from '../state/AppContext';
import { categoryStyle } from '../viewer/categoryStyle';
import { formatNumber } from '../lib/format';
import { takeOff } from '../lib/takeoff';
import { useTranslation } from '../i18n';

const m2 = (v: number) => `${formatNumber(v, 2)} m²`;
const m3 = (v: number) => `${formatNumber(v, 2)} m³`;

/** Volume and area per category. */
export function TakeoffTable({ result }: { result: TakeoffResult }) {
  const { t } = useTranslation();
  return (
    <table className="w-full text-[11px] tabular" data-testid="takeoff-table">
      <thead className="text-faint">
        <tr>
          <th className="text-left font-medium">{t('takeoff.category')}</th>
          <th className="text-right font-medium">{t('takeoff.count')}</th>
          <th className="text-right font-medium">m³</th>
          <th className="text-right font-medium" title={t('takeoff.areaTitle')}>
            m²
          </th>
        </tr>
      </thead>
      <tbody>
        {result.rows.map((r) => (
          <tr key={r.category}>
            <td className="max-w-28 truncate py-px pr-1 text-ink" title={r.category}>
              <span className="mr-1.5 inline-block h-2 w-2 rounded-[2px]" style={{ background: categoryStyle(r.category).swatch }} />
              {r.category.replace(/^Ifc/, '')}
            </td>
            <td className="text-right text-muted">{r.count}</td>
            <td className="text-right text-ink">{formatNumber(r.volume, 2)}</td>
            <td className="text-right text-ink">{formatNumber(r.area, 2)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Past this many elements it is measured on request. */
const AUTO_LIMIT = 6000;

/** Volume and area of the selection, from its shapes. */
export function SelectionTakeoff({ ids }: { ids: string[] }) {
  const { state, viewer } = useApp();
  const { t } = useTranslation();
  const [result, setResult] = useState<TakeoffResult | null>(null);
  const [status, setStatus] = useState<'asking' | 'working' | 'done'>('working');
  const [wanted, setWanted] = useState<string[] | null>(null);
  const run = ids.length <= AUTO_LIMIT || wanted === ids;
  const { byId } = state;

  useEffect(() => {
    setResult(null);
    if (!viewer?.extractElementGeometries) return setStatus('done');
    if (!run) return setStatus('asking');
    let stale = false;
    setStatus('working');
    // Selections change quickly while several elements are picked.
    const timer = setTimeout(() => {
      takeOff(ids, byId, viewer)
        .catch(() => null)
        .then((r) => {
          if (stale) return;
          setResult(r);
          setStatus('done');
        });
    }, 120);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [ids, byId, viewer, run]);

  if (status === 'asking') {
    return (
      <button type="button" onClick={() => setWanted(ids)} className="rounded border border-line px-2 py-1 text-xs text-ink hover:border-line-strong">
        {t('takeoff.measure', { count: ids.length })}
      </button>
    );
  }
  if (status === 'working') return <p className="text-xs text-faint">{t('takeoff.working')}</p>;
  if (!result || result.count === 0) return <p className="text-xs text-faint">{t('takeoff.none')}</p>;
  const total = (label: string, value: string, testId: string, title?: string) => (
    <div className="flex items-baseline justify-between gap-2 py-[3px] text-xs" title={title}>
      <span className="text-muted">{label}</span>
      <span className="font-semibold text-ink tabular" data-testid={testId}>
        {value}
      </span>
    </div>
  );
  return (
    <div data-testid="selection-takeoff">
      {total(t('takeoff.volume'), m3(result.volume), 'takeoff-volume')}
      {result.floorArea > 0 && total(t('takeoff.floorArea'), m2(result.floorArea), 'takeoff-floor-area', t('takeoff.floorAreaTitle'))}
      {ids.length === 1 && result.rows[0] && result.floorArea === 0 && total(t('takeoff.area'), m2(result.rows[0].area), 'takeoff-area', t('takeoff.areaTitle'))}
      {ids.length > 1 && (
        <div className="mt-1.5 border-t border-line/60 pt-1.5">
          <TakeoffTable result={result} />
        </div>
      )}
      <p className="pt-1 text-[11px] text-faint">{t('takeoff.note')}</p>
    </div>
  );
}
