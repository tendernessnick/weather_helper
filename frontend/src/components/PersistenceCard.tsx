import type { PersistenceCard as PersistenceData } from '../types';
import { useLang } from '../i18n';

/**
 * 10-year ERA5 rain persistence & dry-window survival card
 * (Plan A: light-paper, diagram-design):
 * - L1 .paper-card with 2 L2 semantic inset bands (--sem-go-tint / --sem-radar-tint).
 */
export default function PersistenceCard({ data }: { data: PersistenceData }) {
  const { t } = useLang();
  const s = data.dry_survival_1_to_4h ?? {};
  const twoHour = s['2'];
  const stopProb = data.p_still_wet_next_hour === null
    ? null : Math.round((1 - data.p_still_wet_next_hour) * 100);

  return (
    <section className="paper-card mx-4 mt-3 p-4">
      <h2 className="text-[15px] font-bold tracking-normal text-[var(--ink-primary)]">{t('persist.title')}</h2>
      <p className="mt-1 text-[12px] leading-relaxed tabular-nums text-[var(--ink-secondary)]">
        {t('persist.subtitle', { m: data.month })}
      </p>
      <div className="mt-3 space-y-2">
        <div className="rounded-[10px] border border-[var(--sem-go-border)] bg-[var(--sem-go-tint)] p-3">
          <p className="text-[12px] leading-relaxed text-[var(--ink-primary)]">
            <span className="font-semibold">{t('persist.dryLead')}</span>{' '}
            {twoHour !== undefined ? (
              <>{twoHour >= 0.85
                ? <><span className="text-[16px] font-bold tabular-nums text-[var(--sem-go)]">{Math.round(twoHour * 100)}%</span> {t('persist.dryHi', { p: Math.round(twoHour * 100) })}</>
                : twoHour >= 0.7
                  ? <><span className="text-[16px] font-bold tabular-nums text-[var(--sem-go)]">{Math.round(twoHour * 100)}%</span> {t('persist.dryMid', { p: Math.round(twoHour * 100) })}</>
                  : <><span className="text-[16px] font-bold tabular-nums text-[var(--sem-caution)]">{Math.round(twoHour * 100)}%</span> {t('persist.dryLo', { p: Math.round(twoHour * 100) })}</>}
              </>
            ) : t('common.building')}
          </p>
        </div>
        <div className="rounded-[10px] border border-[var(--sem-radar-border)] bg-[var(--sem-radar-tint)] p-3">
          <p className="text-[12px] leading-relaxed text-[var(--ink-primary)]">
            <span className="font-semibold">{t('persist.wetLead')}</span>{' '}
            {stopProb !== null ? (
              <>{stopProb >= 60
                ? <><span className="text-[16px] font-bold tabular-nums text-[var(--sem-radar)]">{stopProb}%</span> {t('persist.wetHi', { p: stopProb })}</>
                : stopProb >= 40
                  ? <><span className="text-[16px] font-bold tabular-nums text-[var(--sem-radar)]">{stopProb}%</span> {t('persist.wetMid', { p: stopProb })}</>
                  : <><span className="text-[16px] font-bold tabular-nums text-[var(--sem-caution)]">{stopProb}%</span> {t('persist.wetLo', { p: stopProb })}</>}{t('persist.wetTail', { m: data.month })}</>
            ) : t('common.building')}
          </p>
        </div>
      </div>
    </section>
  );
}
