import type { CourtScores, Metrics } from '../types';
import { hintLines, useLang } from '../i18n';

/**
 * Forecast accuracy scorecard (Plan A: light-paper, diagram-design):
 * - Flattened to 2 visual container levels: .paper-card with divide-y hairline rows
 *   separating Open-Meteo and HKO Nowcast (zero nested gray wrapper).
 */
function pct(v: number | null): string {
  return v === null ? '—' : `${Math.round(v * 100)}%`;
}

function VerifyLine({ label, m }: { label: string; m: Metrics }) {
  const { t } = useLang();
  const tone = m.sufficient_samples
    ? (m.accuracy ?? 0) >= 0.75
      ? 'text-[var(--sem-go)]'
      : (m.accuracy ?? 0) >= 0.55
        ? 'text-[var(--sem-caution)]'
        : 'text-[var(--sem-danger)]'
    : 'text-[var(--ink-secondary)]';

  return (
    <div className="flex items-center justify-between gap-2 py-2">
      <span className="shrink-0 rounded-[6px] border border-[var(--hairline)] bg-[var(--paper-inset)] px-2 py-0.5 text-[12px] font-medium text-[var(--ink-primary)]">
        {label}
      </span>
      <div className="flex min-w-0 flex-wrap items-baseline justify-end gap-x-2 gap-y-0.5">
        <span className={`text-[18px] font-bold tabular-nums ${tone}`}>
          {m.sufficient_samples ? pct(m.accuracy) : '—'}
        </span>
        <span className="whitespace-nowrap text-[12px] tabular-nums text-[var(--ink-secondary)]">
          n={m.n}
          {m.sufficient_samples && m.pod !== null && (
            <> · {t('score.miss', { p: pct(m.pod) })} · {t('score.far', { p: pct(m.far) })}</>
          )}
          {m.sufficient_samples && m.brier !== null && <> · Brier {m.brier}</>}
        </span>
      </div>
    </div>
  );
}

function SourceSection({
  title, note, station, user,
}: { title: string; note: string; station: Metrics; user: Metrics }) {
  const { t } = useLang();
  return (
    <div className="py-3 first:pt-0 last:pb-0">
      <div className="text-[13px] font-semibold text-[var(--ink-primary)]">{title}</div>
      <div className="mt-0.5 text-[12px] text-[var(--ink-secondary)]">{note}</div>
      <div className="mt-1.5">
        <VerifyLine label={t('score.gauge')} m={station} />
        <VerifyLine label={t('score.players')} m={user} />
      </div>
    </div>
  );
}

export default function ScoreCard({ scores }: { scores: CourtScores }) {
  const { t } = useLang();
  return (
    <section className="paper-card mx-4 mt-3 p-4">
      <h2 className="text-[15px] font-bold tracking-normal tabular-nums text-[var(--ink-primary)]">
        {t('score.title', { n: scores.window_days })}
      </h2>
      <p className="mt-1 whitespace-pre-line text-[12px] leading-relaxed tabular-nums text-[var(--ink-secondary)]">
        {hintLines(t('score.explain', { m: scores.min_samples }))}
      </p>
      <div className="mt-3 divide-y divide-[var(--hairline)] border-t border-[var(--hairline)] pt-3">
        <SourceSection
          title={t('score.omTitle')}
          note={t('score.omNote')}
          station={scores.open_meteo.station}
          user={scores.open_meteo.user}
        />
        <SourceSection
          title={t('score.f3Title')}
          note={t('score.f3Note')}
          station={scores.hko_f3.station}
          user={scores.hko_f3.user}
        />
      </div>
    </section>
  );
}
