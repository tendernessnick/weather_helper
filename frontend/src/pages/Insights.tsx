/**
 * Insights — Forecast verification ledger, reliability, lead-time decay, hourly miss profile, and rankings.
 * Plan A ("Court Paper & Swiss Telemetry") provenance:
 * - light-paper / diagram-design: flat `.paper-card` (L1), `--paper-inset` cells (L2), zero shadows/blur.
 * - editorial-type-trio: >= 12px CJK floor, `tabular-nums` on all metrics, CIs, dates, and axis ticks.
 * - hallmark-design: zero emoji UI icons; Swiss semantic palette (`--sem-go/caution/danger/radar`).
 */
import { useEffect, useState } from 'react';
import { api } from '../api';
import type {
  CourtRankRow, DisagreementStats, DryRanking, HourProfileRow, LeadBucket,
  QualityTrend, StatsOverview,
} from '../types';
import Icon from '../components/Icon';
import MyReportCard from '../components/MyReportCard';
import { courtName, useLang, useT } from '../i18n';
import type { TKey, TFn } from '../i18n';

function pct(v: number | null | undefined): string {
  return v === null || v === undefined ? '—' : `${Math.round(v * 100)}%`;
}

/** Plain-language verdict for the Brier Skill Score. */
function bssVerdict(t: TFn, bss: number): { label: string; tone: string } {
  if (bss < 0) {
    return {
      label: t('ins.bss.neg'),
      tone: 'border border-[var(--sem-danger-border)] bg-[var(--sem-danger-tint)] text-[var(--sem-danger)]',
    };
  }
  if (bss < 0.1) {
    return {
      label: t('ins.bss.low'),
      tone: 'border border-[var(--sem-caution-border)] bg-[var(--sem-caution-tint)] text-[var(--sem-caution-ink)]',
    };
  }
  if (bss < 0.25) {
    return {
      label: t('ins.bss.mid'),
      tone: 'border border-[var(--sem-go-border)] bg-[var(--sem-go-tint)] text-[var(--sem-go)]',
    };
  }
  return {
    label: t('ins.bss.high'),
    tone: 'border border-transparent bg-[var(--brand-primary)] text-white',
  };
}

/** One-sentence auto-interpretation of the reliability curve. */
function reliabilityVerdict(
  t: TFn, rows: NonNullable<StatsOverview['open_meteo']['reliability']>,
): string | null {
  const usable = rows.filter((r) => r.n >= 10);
  if (usable.length < 3) return null;
  const n = usable.reduce((a, r) => a + r.n, 0);
  const wMeanF = usable.reduce((a, r) => a + r.mean_forecast * r.n, 0) / n;
  const wMeanO = usable.reduce((a, r) => a + r.observed_freq * r.n, 0) / n;
  const delta = wMeanF - wMeanO;
  if (Math.abs(delta) < 0.05) return t('ins.reliable');
  if (delta > 0) {
    return t('ins.inflated', { d: Math.round(delta * 100), r: Math.max(0, Math.round((0.6 - delta) * 100)) });
  }
  return t('ins.conservative', { d: Math.round(-delta * 100) });
}

function BigStat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-[10px] bg-[var(--paper-inset)] p-3">
      <div className="text-[12px] text-[var(--ink-secondary)]">{label}</div>
      <div className="mt-1 text-[22px] font-bold leading-tight tabular-nums text-[var(--ink-primary)]">
        {value}
      </div>
      {note && (
        <div className="mt-1 text-[12px] leading-snug tabular-nums text-[var(--ink-secondary)]">
          {note}
        </div>
      )}
    </div>
  );
}

function SourceCard({
  title, question, src, windowDays,
}: {
  title: string;
  question: string;
  src: StatsOverview['open_meteo'];
  windowDays: number;
}) {
  const { t } = useLang();
  const dec = src.decomposition ?? null;
  const bss = src.bss ?? null; // deterministic sources omit bss entirely
  const verdict = bss !== null ? bssVerdict(t, bss) : null;
  const decTotal = dec ? dec.reliability + dec.resolution + dec.uncertainty : 0;

  return (
    <section className="paper-card mx-4 mt-4 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[16px] font-bold text-[var(--ink-primary)]">{title}</h2>
        <span className="text-[12px] tabular-nums text-[var(--ink-secondary)]">
          {t('ins.window', { n: windowDays, n2: src.n })}
        </span>
      </div>
      <p className="mt-0.5 text-[13px] text-[var(--ink-secondary)]">{question}</p>

      <div className="mt-3 grid grid-cols-2 gap-2.5">
        <BigStat
          label={t('ins.bss')}
          value={bss === null ? t('ins.bssNa') : bss.toFixed(2)}
          note={bss === null ? t('ins.bssNaNote')
            : bss > 0 ? t('ins.bssPos', { p: Math.round(bss * 100) })
            : t('ins.bssNeg')}
        />
        <BigStat
          label={t('ins.acc')}
          value={pct(src.accuracy)}
          note={src.accuracy === null ? '' : t('ins.accNote', { n: src.n })}
        />
      </div>

      {dec && (
        <p className="mt-2.5 text-[12px] leading-relaxed tabular-nums text-[var(--ink-secondary)]">
          {t('ins.baseNote', { x: Math.round((1 - dec.base_rate) * 100) })}
        </p>
      )}

      {verdict && (
        <span className={`mt-2 inline-block rounded-[6px] px-2.5 py-0.5 text-[12px] font-semibold ${verdict.tone}`}>
          {verdict.label}
        </span>
      )}

      <div className="mt-2.5 flex flex-wrap gap-1.5 text-[12px] tabular-nums">
        <span className="rounded-[6px] bg-[var(--paper-inset)] px-2 py-0.5 text-[var(--ink-primary)]">
          {t('ins.miss', { v: pct(src.pod === null ? null : 1 - src.pod) })}
          {src.pod_ci && ` (${Math.round((1 - src.pod_ci[1]) * 100)}~${Math.round((1 - src.pod_ci[0]) * 100)}%)`}
        </span>
        <span className="rounded-[6px] bg-[var(--paper-inset)] px-2 py-0.5 text-[var(--ink-primary)]">
          {t('ins.far', {
            v: pct(src.far),
            a: src.far_ci ? Math.round(src.far_ci[0] * 100) : '—',
            b: src.far_ci ? Math.round(src.far_ci[1] * 100) : '—',
          })}
        </span>
        <span className="rounded-[6px] bg-[var(--paper-inset)] px-2 py-0.5 text-[var(--ink-primary)]">
          {t('ins.heidke', { v: src.heidke ?? '—' })}
        </span>
        <span className="rounded-[6px] bg-[var(--paper-inset)] px-2 py-0.5 text-[var(--ink-primary)]">
          {t('ins.peirce', { v: src.peirce ?? '—' })}
        </span>
        {src.brier !== null && src.brier !== undefined && (
          <span className="rounded-[6px] bg-[var(--paper-inset)] px-2 py-0.5 text-[var(--ink-primary)]">
            {t('ins.brier', { v: src.brier.toFixed(3) })}
          </span>
        )}
        {src.onset_capture_rate !== undefined && src.onset_capture_rate !== null && (
          <span className="rounded-[6px] border border-[var(--sem-caution-border)] bg-[var(--sem-caution-tint)] px-2 py-0.5 font-medium text-[var(--sem-caution-ink)]">
            {t('ins.onset', { p: pct(src.onset_capture_rate), n: src.onsets ?? 0 })}
          </span>
        )}
      </div>

      {dec && decTotal > 0 && (
        <div className="mt-3 border-t border-[var(--hairline)] pt-3">
          <div className="text-[12px] tabular-nums text-[var(--ink-secondary)]">
            {t('ins.decLine', {
              r: dec.reliability.toFixed(2), res: dec.resolution.toFixed(2),
              u: dec.uncertainty.toFixed(2), b: pct(dec.base_rate),
            })}
          </div>
          <div className="mt-1.5 flex h-2.5 overflow-hidden rounded-full bg-[var(--paper-inset)]">
            <div className="bg-[var(--sem-danger)]" style={{ width: `${(dec.reliability / decTotal) * 100}%` }} />
            <div className="bg-[var(--sem-radar)]" style={{ width: `${(dec.resolution / decTotal) * 100}%` }} />
            <div className="bg-[var(--ink-muted)]" style={{ width: `${(dec.uncertainty / decTotal) * 100}%` }} />
          </div>
          <div className="mt-1 text-[12px] text-[var(--ink-secondary)]">{t('ins.decLegend')}</div>
        </div>
      )}
    </section>
  );
}

function ReliabilityChart({ rows }: { rows: NonNullable<StatsOverview['open_meteo']['reliability']> }) {
  const { t } = useLang();
  const verdict = reliabilityVerdict(t, rows);
  return (
    <section className="paper-card mx-4 mt-4 p-4">
      <h2 className="text-[16px] font-bold text-[var(--ink-primary)]">{t('ins.relTitle')}</h2>
      <p className="mt-0.5 text-[13px] text-[var(--ink-secondary)]">{t('ins.relQuestion')}</p>
      {verdict && (
        <p className="mt-2.5 rounded-[10px] border-l-[3px] border-l-[var(--brand-primary)] bg-[var(--paper-inset)] px-3 py-2 text-[12px] font-medium leading-relaxed tabular-nums text-[var(--ink-primary)]">
          {verdict}
        </p>
      )}
      <span className="mt-3 mb-1 block text-[12px] text-[var(--ink-secondary)]">{t('ins.axisY')}</span>
      <div className="flex items-stretch">
        <div className="flex w-8 shrink-0 flex-col justify-between pr-1.5 text-right text-[12px] leading-none tabular-nums text-[var(--ink-secondary)]">
          {[100, 75, 50, 25, 0].map((v) => (
            <span key={`y${v}`}>{v}</span>
          ))}
        </div>
        <div className="relative h-40 flex-1 overflow-hidden rounded-[10px] border border-[var(--hairline)] bg-[var(--paper-inset)]">
          {[25, 50, 75].map((p) => (
            <div key={`h${p}`} className="absolute left-0 right-0 h-px bg-[var(--hairline)]" style={{ top: `${p}%` }} />
          ))}
          {[25, 50, 75].map((p) => (
            <div key={`v${p}`} className="absolute bottom-0 top-0 w-px bg-[var(--hairline)]" style={{ left: `${p}%` }} />
          ))}
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="relative h-full w-full">
            <line
              x1="0" y1="100" x2="100" y2="0"
              stroke="var(--ink-muted)" strokeWidth="1" strokeDasharray="3 3"
              vectorEffect="non-scaling-stroke"
            />
            {rows.map((r) => r.n >= 5 && (
              <circle
                key={r.lo}
                cx={r.mean_forecast * 100}
                cy={100 - r.observed_freq * 100}
                r={Math.max(1.8, Math.min(4.2, r.n / 40))}
                fill="var(--sem-radar)"
                fillOpacity="0.8"
              />
            ))}
          </svg>
        </div>
      </div>
      <div className="mt-1 flex justify-between pl-8 text-[12px] tabular-nums text-[var(--ink-secondary)]">
        {[0, 25, 50, 75, 100].map((v) => (
          <span key={`x${v}`}>{v}</span>
        ))}
      </div>
      <span className="mt-1 block text-right text-[12px] text-[var(--ink-secondary)]">{t('ins.axisX')}</span>
      <p className="mt-1.5 text-[12px] leading-relaxed text-[var(--ink-secondary)]">
        {t('ins.relLegend')}
      </p>
    </section>
  );
}

const BUCKET_KEY: Record<string, TKey> = {
  l3: 'ins.bucket.l3', l12: 'ins.bucket.l12', l24: 'ins.bucket.l24', l48: 'ins.bucket.l48',
};

function LeadDecay({ data }: { data: Record<string, LeadBucket> }) {
  const { t } = useLang();
  const keys = ['l3', 'l12', 'l24', 'l48'];
  return (
    <section className="paper-card mx-4 mt-4 p-4">
      <h2 className="text-[16px] font-bold text-[var(--ink-primary)]">{t('ins.decayTitle')}</h2>
      <p className="mt-0.5 text-[13px] text-[var(--ink-secondary)]">{t('ins.decayQuestion')}</p>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {keys.map((k) => {
          const b = data[k];
          return (
            <div key={k} className="rounded-[10px] bg-[var(--paper-inset)] p-2.5 text-center">
              <div className="text-[12px] font-semibold text-[var(--ink-primary)]">{t(BUCKET_KEY[k])}</div>
              <div className={`mt-1 text-[20px] font-bold leading-tight tabular-nums ${
                b?.accumulating
                  ? 'text-[var(--ink-secondary)]'
                  : (b?.bss ?? 0) > 0.05
                    ? 'text-[var(--sem-go)]'
                    : 'text-[var(--sem-caution)]'
              }`}>
                {b ? (b.accumulating ? t('common.building') : (b.bss ?? 0).toFixed(2)) : '—'}
              </div>
              <div className="mt-1 text-[12px] leading-snug tabular-nums text-[var(--ink-secondary)]">
                {b ? `n=${b.n}${b.accumulating ? '' : ` · ${t('score.miss', { p: pct(b.pod === null ? null : 1 - b.pod) })} ${t('score.far', { p: pct(b.far) })}`}` : ''}
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full border border-[var(--hairline)] bg-[var(--paper-card)]">
                <div
                  className={`h-full ${(b?.bss ?? 0) > 0 ? 'bg-[var(--sem-go)]' : 'bg-[var(--sem-caution)]'}`}
                  style={{ width: `${Math.min(100, Math.max(0, ((b?.bss ?? 0) / 0.5) * 100))}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

const HOUR_TICKS = ['00', '03', '06', '09', '12', '15', '18', '21'] as const;

function HourProfile({ profile }: { profile: HourProfileRow[] }) {
  const { t } = useLang();
  const max = Math.max(0.5, ...profile.map((p) => p.miss_rate ?? 0));
  return (
    <section className="paper-card mx-4 mt-4 p-4">
      <h2 className="text-[16px] font-bold text-[var(--ink-primary)]">{t('ins.hourTitle')}</h2>
      <p className="mt-0.5 text-[13px] text-[var(--ink-secondary)]">{t('ins.hourQuestion')}</p>
      <div className="mt-3 flex h-[64px] items-end gap-[2px] border-b border-[var(--hairline)] pb-1">
        {profile.map((p) => (
          <div
            key={p.hour}
            className="flex h-full flex-1 items-end"
            title={`${String(p.hour).padStart(2, '0')}:00 · ${t('ins.miss', { v: pct(p.miss_rate) })} · ${t('ins.hourEvents', { n: p.rain_events })}`}
          >
            <div
              className={`w-full rounded-t-[2px] ${
                (p.miss_rate ?? 0) > 0.4
                  ? 'bg-[var(--sem-danger)]'
                  : (p.miss_rate ?? 0) > 0.25
                    ? 'bg-[var(--sem-caution)]'
                    : 'bg-[var(--sem-go)]'
              }`}
              style={{ height: `${((p.miss_rate ?? 0) / max) * 58}px`, minHeight: p.miss_rate === null ? 0 : 2 }}
            />
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex justify-between text-[12px] tabular-nums text-[var(--ink-secondary)]">
        {HOUR_TICKS.map((hr) => (
          <span key={hr}>{hr}</span>
        ))}
      </div>
    </section>
  );
}

function Ranking({ data }: { data: { group_rate: number | null; courts: CourtRankRow[] } }) {
  const { t, lang } = useLang();
  return (
    <section className="paper-card mx-4 mt-4 p-4">
      <h2 className="text-[16px] font-bold text-[var(--ink-primary)]">{t('ins.rankTitle')}</h2>
      <p className="mt-0.5 text-[13px] text-[var(--ink-secondary)]">{t('ins.rankQuestion')}</p>
      <p className="mt-1.5 text-[12px] leading-relaxed tabular-nums text-[var(--ink-secondary)]">
        {t('ins.rankExplain', { p: pct(data.group_rate) })}
      </p>
      <ul className="mt-3 space-y-2">
        {data.courts.slice(0, 12).map((c, i) => (
          <li key={c.court_id} className="flex items-center gap-2 text-[12px]">
            <span className="w-5 shrink-0 text-right tabular-nums text-[var(--ink-secondary)]">{i + 1}</span>
            <a
              href={`/courts/${c.court_id}`}
              className="inline-flex w-24 shrink-0 items-center gap-1 font-medium text-[var(--ink-primary)] transition-colors hover:text-[var(--brand-primary)] sm:w-28"
            >
              <span className="min-w-0 truncate">
                {courtName({ name_sc: c.name_sc, name_tc: c.name_tc ?? '', name_en: c.name_en ?? '' }, lang)}
              </span>
              {c.microclimate && (
                <span
                  title={t('ins.micro')}
                  aria-label={t('ins.micro')}
                  className="inline-flex shrink-0 text-[var(--sem-radar)]"
                >
                  <Icon name="drizzle" className="h-3.5 w-3.5" />
                </span>
              )}
            </a>
            <div className="relative h-3.5 flex-1 rounded-[4px] bg-[var(--paper-inset)]">
              {c.ci && (
                <div
                  className="absolute top-0.5 h-2.5 rounded-[3px] bg-[var(--sem-radar)]/40"
                  style={{ left: `${c.ci[0] * 100}%`, width: `${(c.ci[1] - c.ci[0]) * 100}%` }}
                />
              )}
              <div
                className="absolute top-0 h-3.5 w-0.5 bg-[var(--ink-primary)]"
                style={{ left: `${c.shrunk_accuracy * 100}%` }}
                title={`n=${c.n}`}
              />
            </div>
            <span className="w-10 shrink-0 text-right font-semibold tabular-nums text-[var(--ink-primary)]">
              {pct(c.shrunk_accuracy)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function QualityTrendCard() {
  const t = useT();
  const [days, setDays] = useState(90);
  const [data, setData] = useState<QualityTrend | null>(null);
  const [sel, setSel] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setData(null);
    setSel(null);
    api.qualityTrend(days)
      .then(setData)
      .catch((err) => setError(String(err.message ?? err)));
  }, [days]);

  const series = data?.series ?? [];
  const last = series[series.length - 1] ?? null;
  const delta = data && last ? (last.acc_7d - data.window_accuracy) * 100 : null;
  const x = (i: number) => (series.length <= 1 ? 50 : (i / (series.length - 1)) * 100);
  const y = (v: number) => 100 - v * 100;

  return (
    <section className="paper-card mx-4 mt-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[16px] font-bold text-[var(--ink-primary)]">{t('ins.trendTitle')}</h2>
        <div className="flex shrink-0 rounded-[10px] bg-[var(--paper-inset)] p-[2px] text-[12px] font-semibold">
          {([30, 90, 180] as const).map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setDays(d)}
              className={`rounded-[8px] px-2.5 py-1 tabular-nums transition-colors ${
                days === d
                  ? 'bg-[var(--brand-primary)] text-white'
                  : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
              }`}
            >
              {t(d === 30 ? 'ins.trend30' : d === 90 ? 'ins.trend90' : 'ins.trend180')}
            </button>
          ))}
        </div>
      </div>
      <p className="mt-0.5 text-[13px] text-[var(--ink-secondary)]">{t('ins.trendQuestion')}</p>

      {error && <p className="mt-2 text-[13px] text-[var(--sem-danger)]">{error}</p>}
      {!error && !data && (
        <p className="mt-3 text-center text-[13px] text-[var(--ink-secondary)]">{t('common.loading')}</p>
      )}

      {data && series.length === 0 && (
        <p className="mt-3 text-center text-[13px] text-[var(--ink-secondary)]">{t('ins.trendEmpty')}</p>
      )}

      {data && series.length > 0 && (
        <>
          <span className="mt-3 mb-1 block text-[12px] text-[var(--ink-secondary)]">{t('ins.trendRolling')}</span>
          <div className="flex items-stretch">
            <div className="flex w-8 shrink-0 flex-col justify-between pr-1.5 text-right text-[12px] leading-none tabular-nums text-[var(--ink-secondary)]">
              {[100, 50, 0].map((v) => (
                <span key={`y${v}`}>{v}</span>
              ))}
            </div>
            <div className="relative h-40 flex-1 overflow-hidden rounded-[10px] border border-[var(--hairline)] bg-[var(--paper-inset)]">
              {[25, 50, 75].map((p) => (
                <div key={`g${p}`} className="absolute left-0 right-0 h-px bg-[var(--hairline)]" style={{ top: `${p}%` }} />
              ))}
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="relative h-full w-full">
                <polyline
                  points={series.map((s, i) => `${x(i)},${y(s.acc_7d)}`).join(' ')}
                  fill="none" stroke="var(--sem-radar)" strokeWidth="1.5" vectorEffect="non-scaling-stroke"
                />
                {series.map((s, i) => s.n >= 10 && (
                  <circle
                    key={s.date}
                    cx={x(i)}
                    cy={y(s.accuracy)}
                    r={sel === i ? 2.6 : 1.8}
                    fill={sel === i ? 'var(--brand-primary)' : 'var(--sem-radar)'}
                    fillOpacity={sel === i ? 1 : 0.65}
                    style={{ cursor: 'pointer' }}
                    onClick={() => setSel(sel === i ? null : i)}
                  >
                    <title>{`${s.date}: ${Math.round(s.accuracy * 100)}% (n=${s.n})`}</title>
                  </circle>
                ))}
              </svg>
            </div>
          </div>
          <div className="mt-1 flex justify-between pl-8 text-[12px] tabular-nums text-[var(--ink-secondary)]">
            <span>{series[0].date.slice(5)}</span>
            <span>{series[series.length - 1].date.slice(5)}</span>
          </div>

          {sel !== null && series[sel] && (
            <p className="mt-2 rounded-[10px] bg-[var(--paper-inset)] px-3 py-2 text-[12px] tabular-nums text-[var(--ink-primary)]">
              {t('ins.trendDetail', {
                d: series[sel].date,
                a: Math.round(series[sel].accuracy * 100),
                b: series[sel].brier.toFixed(3),
                n: series[sel].n,
                r: Math.round(series[sel].acc_7d * 100),
              })}
            </p>
          )}
          {last && delta !== null && (
            <p className="mt-2 text-[12px] leading-relaxed tabular-nums text-[var(--ink-secondary)]">
              {Math.abs(delta) < 1.5 ? t('ins.trendFlat')
                : delta > 0 ? t('ins.trendUp', { p: Math.round(delta) })
                  : t('ins.trendDown', { p: Math.round(-delta) })}
            </p>
          )}
        </>
      )}
    </section>
  );
}

function DryRankRowItem({ row, max, i, dry }: {
  row: DryRanking['courts'][number]; max: number; i: number; dry: boolean;
}) {
  const { t, lang } = useLang();
  const diff = row.diff_pct;
  return (
    <li className="flex items-center gap-2 text-[12px]">
      <span className="w-5 shrink-0 text-right tabular-nums text-[var(--ink-secondary)]">{i + 1}</span>
      <a
        href={`/courts/${row.court_id}`}
        className="w-20 shrink-0 truncate font-medium text-[var(--ink-primary)] transition-colors hover:text-[var(--brand-primary)] min-[390px]:w-28"
      >
        {courtName(row, lang)}
      </a>
      <div className="h-3.5 min-w-[24px] flex-1 rounded-[4px] bg-[var(--paper-inset)]">
        <div
          className={`h-full rounded-[4px] ${dry ? 'bg-[var(--sem-go)]' : 'bg-[var(--sem-radar)]'}`}
          style={{ width: `${(row.rain_pct / max) * 100}%` }}
        />
      </div>
      <span className="w-10 shrink-0 text-right font-semibold tabular-nums text-[var(--ink-primary)]">
        {row.rain_pct}%
      </span>
      {diff !== null && (
        <span className="shrink-0 text-right text-[12px] tabular-nums text-[var(--ink-secondary)]">
          {t(dry ? 'ins.dryDiff' : 'ins.wetDiff', { p: Math.abs(diff).toFixed(1) })}
        </span>
      )}
    </li>
  );
}

function DryRankingCard() {
  const t = useT();
  const [scope, setScope] = useState<'year' | 'month'>('year');
  const [data, setData] = useState<DryRanking | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setData(null);
    // month=0 → whole-year aggregate; otherwise the current month
    const now = new Date();
    api.dryRanking(scope === 'year' ? 0 : now.getMonth() + 1)
      .then(setData)
      .catch((err) => setError(String(err.message ?? err)));
  }, [scope]);

  const courts = data?.courts ?? [];
  const driest = courts.slice(0, 10);
  const wettest = courts.slice(-5).reverse();
  const max = courts.length ? courts[courts.length - 1].rain_pct : 1;

  return (
    <section className="paper-card mx-4 mt-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[16px] font-bold text-[var(--ink-primary)]">{t('ins.dryTitle')}</h2>
        <div className="flex shrink-0 rounded-[10px] bg-[var(--paper-inset)] p-[2px] text-[12px] font-semibold">
          {(['year', 'month'] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setScope(s)}
              className={`rounded-[8px] px-2.5 py-1 transition-colors ${
                scope === s
                  ? 'bg-[var(--brand-primary)] text-white'
                  : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
              }`}
            >
              {t(s === 'year' ? 'ins.dryYear' : 'ins.dryMonth')}
            </button>
          ))}
        </div>
      </div>
      <p className="mt-0.5 text-[13px] text-[var(--ink-secondary)]">{t('ins.dryQuestion')}</p>

      {error && <p className="mt-2 text-[13px] text-[var(--sem-danger)]">{error}</p>}
      {!error && !data && (
        <p className="mt-3 text-center text-[13px] text-[var(--ink-secondary)]">{t('common.loading')}</p>
      )}

      {data && courts.length > 0 && (
        <>
          <h3 className="mt-3 text-[13px] font-semibold text-[var(--ink-secondary)]">{t('ins.dryTop')}</h3>
          <ul className="mt-2 space-y-2">
            {driest.map((c, i) => <DryRankRowItem key={c.court_id} row={c} max={max} i={i} dry />)}
          </ul>
          <h3 className="mt-4 text-[13px] font-semibold text-[var(--ink-secondary)]">{t('ins.wetTop')}</h3>
          <ul className="mt-2 space-y-2">
            {wettest.map((c, i) => <DryRankRowItem key={c.court_id} row={c} max={max} i={i} dry={false} />)}
          </ul>
          <p className="mt-3 border-t border-[var(--hairline)] pt-2.5 text-[12px] leading-relaxed tabular-nums text-[var(--ink-secondary)]">
            {t('ins.dryNote', { p: data.city_avg_pct != null ? `${data.city_avg_pct}%` : '—' })}
          </p>
        </>
      )}
    </section>
  );
}

function DisagreementCard() {
  const t = useT();
  const [data, setData] = useState<DisagreementStats | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.disagreement().then(setData).catch((err) => setError(String(err.message ?? err)));
  }, []);

  const disagreeN = data ? data.om_wet_n + data.f3_wet_n : 0;
  // Disagreement wins: a solo rain call that came true, plus the times the
  // other source's solo rain call proved false.
  const omWins = data ? data.om_wet_right + (data.f3_wet_n - data.f3_wet_right) : 0;
  const f3Wins = data ? data.f3_wet_right + (data.om_wet_n - data.om_wet_right) : 0;
  const agreeAcc = (() => {
    if (!data || data.agree_n === 0) return null;
    const { agree_rain_n: rn, agree_rain_acc: ra, agree_dry_n: dn, agree_dry_acc: da } = data;
    const hits = (ra ?? 0) * rn + (da ?? 0) * dn;
    return hits / data.agree_n;
  })();
  const verdict = (() => {
    if (!data || disagreeN < 20) return t('ins.trendEmpty');
    if (omWins === f3Wins) return t('ins.disVerdictTie');
    const omBetter = omWins > f3Wins;
    return t(omBetter ? 'ins.disVerdictOm' : 'ins.disVerdictF3', {
      p: Math.round(((omBetter ? omWins : f3Wins) / disagreeN) * 100),
      n: disagreeN,
    });
  })();

  return (
    <section className="paper-card mx-4 mt-4 p-4">
      <h2 className="text-[16px] font-bold text-[var(--ink-primary)]">{t('ins.disTitle')}</h2>
      <p className="mt-0.5 text-[13px] text-[var(--ink-secondary)]">{t('ins.disQuestion')}</p>

      {error && <p className="mt-2 text-[13px] text-[var(--sem-danger)]">{error}</p>}
      {!error && !data && (
        <p className="mt-3 text-center text-[13px] text-[var(--ink-secondary)]">{t('common.loading')}</p>
      )}

      {data && (
        <>
          <div className="mt-3 grid grid-cols-2 gap-2.5">
            <BigStat
              label={t('ins.disAgree')}
              value={pct(agreeAcc)}
              note={t('ins.accNote', { n: data.agree_n })}
            />
            <BigStat
              label={t('ins.disN')}
              value={String(disagreeN)}
              note={t('ins.window', { n: data.window_days, n2: data.n })}
            />
          </div>
          <div className="mt-3 space-y-3">
            {[
              {
                label: t('ins.disOmWet'),
                n: data.om_wet_n,
                right: data.om_wet_right,
                tone: 'bg-[var(--sem-caution)]',
                rightName: t('ins.disOm'),
                otherName: t('ins.disF3'),
              },
              {
                label: t('ins.disF3Wet'),
                n: data.f3_wet_n,
                right: data.f3_wet_right,
                tone: 'bg-[var(--sem-radar)]',
                rightName: t('ins.disF3'),
                otherName: t('ins.disOm'),
              },
            ].map((row) => {
              const rightPct = row.n > 0 ? Math.round((row.right / row.n) * 100) : null;
              return (
                <div key={row.label}>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-[12px]">
                    <span className="font-medium text-[var(--ink-primary)]">{row.label}</span>
                    <span className="tabular-nums text-[var(--ink-secondary)]">
                      {rightPct === null
                        ? 'n=0'
                        : t('ins.disBothRate', {
                            a: row.rightName, x: rightPct,
                            b: row.otherName, y: 100 - rightPct,
                          })}
                    </span>
                  </div>
                  <div className="mt-1.5 flex h-2.5 overflow-hidden rounded-full bg-[var(--paper-inset)]">
                    {rightPct !== null && (
                      <div className={row.tone} style={{ width: `${rightPct}%` }} />
                    )}
                  </div>
                  <div className="mt-1 text-right text-[12px] tabular-nums text-[var(--ink-secondary)]">
                    n={row.n}
                  </div>
                </div>
              );
            })}
          </div>
          <p className="mt-2.5 border-t border-[var(--hairline)] pt-2.5 text-[12px] leading-relaxed tabular-nums text-[var(--ink-secondary)]">
            {verdict}
          </p>
        </>
      )}
    </section>
  );
}

export default function Insights() {
  const t = useT();
  const [overview, setOverview] = useState<StatsOverview | null>(null);
  const [decay, setDecay] = useState<Record<string, LeadBucket> | null>(null);
  const [profile, setProfile] = useState<HourProfileRow[] | null>(null);
  const [ranking, setRanking] = useState<{ group_rate: number | null; courts: CourtRankRow[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);

  useEffect(() => {
    Promise.all([
      api.statsOverview(), api.leadDecay(), api.hourlyProfile(), api.courtsRanking(),
    ])
      .then(([ov, dc, hp, rk]) => {
        setOverview(ov);
        setDecay(dc);
        setProfile(hp.profile);
        setRanking(rk);
      })
      .catch((err) => setError(String(err.message ?? err)));
  }, []);

  return (
    <div className="pb-4">
      <div className="px-4 pt-5 pb-1">
        <h1 className="display-tight text-[24px] font-bold leading-tight text-[var(--ink-primary)]">
          {t('ins.title')}
        </h1>
      </div>

      {error ? (
        <div role="alert" className="paper-card mx-4 mt-3 border-l-[3px] border-l-[var(--sem-danger)] p-4 text-[14px] text-[var(--sem-danger)]">
          {error}
        </div>
      ) : !overview || !decay || !profile || !ranking ? (
        <div role="status" className="p-8 text-center text-[14px] text-[var(--ink-secondary)]">
          {t('common.loading')}
        </div>
      ) : (
        <>
          <MyReportCard />
          <div className="paper-card mx-4 mt-3 px-4 py-2">
            <button
              type="button"
              onClick={() => setGuideOpen((v) => !v)}
              aria-expanded={guideOpen}
              className="flex min-h-11 w-full items-center justify-between gap-2 text-left text-[13px] font-semibold text-[var(--ink-primary)]"
            >
              <span>{t('ins.guideTitle')}</span>
              <span aria-hidden className="shrink-0 font-mono text-[14px] text-[var(--ink-secondary)]">
                {guideOpen ? '−' : '+'}
              </span>
            </button>
            {guideOpen && (
              <div className="space-y-1.5 border-t border-[var(--hairline)] pt-2.5 pb-2 text-[13px] leading-relaxed text-[var(--ink-secondary)]">
                <p>{t('ins.guide1')}</p>
                <p>{t('ins.guide2')}</p>
                <p>{t('ins.guide3')}</p>
              </div>
            )}
          </div>
          <SourceCard
            title={t('ins.omTitle')} question={t('ins.omQuestion')}
            src={overview.open_meteo} windowDays={overview.window_days}
          />
          {overview.open_meteo.reliability && overview.open_meteo.reliability.length > 0 && (
            <ReliabilityChart rows={overview.open_meteo.reliability} />
          )}
          <SourceCard
            title={t('ins.f3Title')} question={t('ins.f3Question')}
            src={overview.hko_f3} windowDays={overview.window_days}
          />
          <LeadDecay data={decay} />
          <HourProfile profile={profile} />
          <Ranking data={ranking} />
          <QualityTrendCard />
          <DryRankingCard />
          <DisagreementCard />
        </>
      )}
    </div>
  );
}
