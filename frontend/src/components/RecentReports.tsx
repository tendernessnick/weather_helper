import { hkTimestamp } from '../utils/hkTime';
import { useEffect, useState } from 'react';
import { api } from '../api';
import type { RecentReport } from '../types';
import Icon from './Icon';
import { useLang } from '../i18n';
import type { TKey } from '../i18n';

const INTENSITY_ICON: Record<string, string> = {
  none: 'sun', light: 'drizzle', moderate: 'rain', heavy: 'storm',
};
const INTENSITY_KEY: Record<string, TKey> = {
  none: 'intensity.none', light: 'intensity.light', moderate: 'intensity.moderate', heavy: 'intensity.heavy',
};

/**
 * Recent player ground-truth reports (Plan A: light-paper, diagram-design):
 * - Hairline-divided inline list with 12px semantic chips and tabular-nums timestamps.
 */
export default function RecentReports({ courtId }: { courtId: string }) {
  const { t } = useLang();
  const [reports, setReports] = useState<RecentReport[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = () => api.recentReports(courtId)
      .then((r) => { if (!cancelled) setReports(r.reports); })
      .catch(() => { if (!cancelled) setReports([]); });
    load();
    const id = setInterval(load, 120_000);
    return () => { cancelled = true; clearInterval(id); };
  }, [courtId]);

  if (reports === null) return null;
  if (reports.length === 0) {
    return (
      <p className="mt-3 border-t border-[var(--hairline)] pt-2.5 text-[12px] leading-relaxed text-[var(--ink-secondary)]">
        <Icon name="people" className="mr-1.5 inline h-3.5 w-3.5 align-[-2px]" />
        {t('recent.empty')}
      </p>
    );
  }

  const timeAgo = (iso: string): string => {
    const min = Math.max(1, Math.round((Date.now() - hkTimestamp(iso)) / 60000));
    return min < 60 ? t('recent.ago', { m: min }) : t('recent.agoH', { h: Math.floor(min / 60) });
  };

  return (
    <div className="mt-3 border-t border-[var(--hairline)] pt-2.5">
      <p className="text-[12px] font-semibold text-[var(--ink-primary)]">
        <Icon name="people" className="mr-1.5 inline h-3.5 w-3.5 align-[-2px] text-[var(--ink-secondary)]" />
        {t('recent.title')}
      </p>
      <ul className="mt-2 flex flex-wrap gap-1.5">
        {reports.slice(0, 4).map((r) => (
          <li
            key={r.reported_at}
            className={`inline-flex items-center gap-1 rounded-[6px] border px-2 py-1 text-[12px] font-medium tabular-nums ${
              r.was_raining
                ? 'border-[var(--sem-radar-border)] bg-[var(--sem-radar-tint)] text-[var(--sem-radar)]'
                : 'border-[var(--sem-go-border)] bg-[var(--sem-go-tint)] text-[var(--sem-go)]'
            }`}
          >
            <Icon name={INTENSITY_ICON[r.intensity] ?? 'sun'} className="h-3.5 w-3.5" />
            <span>{timeAgo(r.reported_at)} · {t(INTENSITY_KEY[r.intensity] ?? 'intensity.none')}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
