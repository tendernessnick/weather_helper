import type { NowcastStep } from '../types';
import Icon from './Icon';
import { useLang } from '../i18n';
import { hkFormat, hkTimestamp } from '../utils/hkTime';
import { useWeatherClock } from '../hooks/useWeatherClock';
import { detailCopy } from '../detail-copy';
import type { FreshnessInfo } from '../utils/playWindow';
import { sourceIsFresh } from '../utils/playWindow';

/**
 * 2-hour SWIRLS radar nowcast strip (Plan A: light-paper, diagram-design):
 * - Placed immediately after PlayPlanner so decision + 2h radar share the first screen.
 * - Uses var(--sem-radar*) for rain steps, var(--paper-inset) for dry steps, >= 12px tabular-nums.
 */
export default function NowcastStrip({
  steps, fetchedAt, freshness,
}: { steps: NowcastStep[]; fetchedAt: string | null; freshness?: FreshnessInfo }) {
  const { t, lang } = useLang();
  const now = useWeatherClock();
  const age = fetchedAt ? now - hkTimestamp(fetchedAt) : Number.NaN;
  const fresh = sourceIsFresh(freshness, now) && Number.isFinite(age) && age >= 0 && age <= (freshness?.max_age_minutes ?? 25) * 60000;
  const validSteps = steps.filter((step) => Number.isFinite(step.mm) && step.mm >= 0 && Number.isFinite(hkTimestamp(step.ending)));
  return (
    <section className="paper-card mx-4 mt-3 p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-[15px] font-bold tracking-normal text-[var(--ink-primary)]">{t('now.title')}</h2>
        <span className="text-[12px] tabular-nums text-[var(--ink-secondary)]">
          {fetchedAt ? t('now.updated', { t: `${hkFormat(fetchedAt)} HKT` }) : ''}
        </span>
      </div>
      {!fresh && fetchedAt && (
        <p
          role="status"
          className="mt-3 rounded-[10px] border border-[var(--sem-caution-border)] border-l-[3px] border-l-[var(--sem-caution)] bg-[var(--sem-caution-tint)] p-3 text-[12px] leading-relaxed text-[var(--ink-primary)]"
        >
          {detailCopy(lang, 'nowcastStale')}
        </p>
      )}
      {validSteps.length === 0 ? (
        <p className="mt-3 text-[12px] text-[var(--ink-secondary)]">{t('now.empty')}</p>
      ) : (
        <ol className="mt-3 grid grid-cols-4 gap-2">
          {validSteps.map((step) => {
            const raining = step.mm >= 0.05;
            const activeRain = fresh && raining;
            return (
              <li
                key={step.ending}
                className={`flex flex-col items-center rounded-[10px] border px-2 py-2.5 ${
                  activeRain
                    ? 'border-[var(--sem-radar-border)] bg-[var(--sem-radar-tint)] text-[var(--sem-radar)]'
                    : 'border-[var(--hairline)] bg-[var(--paper-inset)] text-[var(--ink-secondary)]'
                }`}
              >
                <span className="text-[12px] font-medium tabular-nums">{hkFormat(step.ending)}</span>
                <span className="my-1 flex h-4 items-center justify-center" aria-hidden="true">
                  {raining ? <Icon name="rain" className="h-4 w-4" /> : <span className="text-[14px] leading-none">·</span>}
                </span>
                <span className={`text-[12px] font-semibold tabular-nums ${activeRain ? 'text-[var(--sem-radar)]' : 'text-[var(--ink-primary)]'}`}>
                  {step.mm.toFixed(1)}mm
                </span>
              </li>
            );
          })}
        </ol>
      )}
      <p className="mt-2.5 text-[12px] leading-relaxed text-[var(--ink-secondary)]">
        {t('now.footnote')}
      </p>
    </section>
  );
}
