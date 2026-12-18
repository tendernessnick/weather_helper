import { useEffect, useMemo, useState } from 'react';
import type { HourlyItem } from '../types';
import Icon from './Icon';
import { comfortNote, useLang } from '../i18n';
import type { TKey } from '../i18n';
import { hkDateKey, hkFloorHour, hkFormat, hkTimestamp, HOUR_MS } from '../utils/hkTime';
import { hourIsStale, hourRisk, riskZone } from '../utils/playWindow';
import type { FreshnessInfo } from '../utils/playWindow';
import { useWeatherClock } from '../hooks/useWeatherClock';
import { detailCopy } from '../detail-copy';

/**
 * 48-hour telemetry bar chart & selected-hour breakdown
 * (Plan A: light-paper, diagram-design, editorial-type-trio):
 * - L1 .paper-card -> metric segmented track -> 48h bars (#1D6FA5 rain, #157347-#C2362B temp, #848B85-#555C56 wind).
 * - Selected-hour detail separated by hairline divider (no nested L2 wrapper around the 3 inset metric tiles).
 * - All labels >= 12px and tabular-nums.
 */
type Metric = 'pop' | 'temp' | 'wind';

function popColor(pop: number): string {
  if (pop >= 70) return 'bg-[#1D6FA5]';
  if (pop >= 50) return 'bg-[#1D6FA5]/80';
  if (pop >= 30) return 'bg-[#1D6FA5]/60';
  if (pop >= 15) return 'bg-[#1D6FA5]/40';
  return 'bg-[#1D6FA5]/25';
}

/** Heat colouring matches the comfort thresholds (28/32/35°C). */
function tempColor(temp: number): string {
  if (temp >= 35) return 'bg-[#C2362B]';
  if (temp >= 32) return 'bg-[#B45309]';
  if (temp >= 28) return 'bg-[#B45309]/65';
  return 'bg-[#157347]/80';
}

/** Wind bands: >=25 km/h disturbs the serve (same rule as the comfort note). */
function windColor(wind: number): string {
  if (wind >= 25) return 'bg-[#555C56]';
  if (wind >= 15) return 'bg-[#555C56]/65';
  return 'bg-[#848B85]/60';
}

const THUNDER_CODES = [95, 96, 99];

const ZONE_BG: Record<string, string> = {
  go: 'bg-[var(--sem-go-tint)]',
  edge: 'bg-[var(--sem-caution-tint)]',
  no: 'bg-[var(--sem-danger-tint)]',
};
const ZONE_KEY: Record<string, TKey> = { go: 'hourly.legendGo', edge: 'hourly.legendEdge', no: 'hourly.legendNo' };
const ZONE_CHIP: Record<string, string> = {
  go: 'border border-[var(--sem-go-border)] bg-[var(--sem-go-tint)] text-[var(--sem-go)]',
  edge: 'border border-[var(--sem-caution-border)] bg-[var(--sem-caution-tint)] text-[var(--sem-caution-ink)]',
  no: 'border border-[var(--sem-danger-border)] bg-[var(--sem-danger-tint)] text-[var(--sem-danger)]',
};

function hourLabel(iso: string): string {
  return hkFormat(iso, { hour: '2-digit', hourCycle: 'h23' });
}

const COMFORT_CHIP: Record<string, string> = {
  good: 'border border-[var(--sem-go-border)] bg-[var(--sem-go-tint)] text-[var(--sem-go)]',
  fair: 'border border-[var(--sem-caution-border)] bg-[var(--sem-caution-tint)] text-[var(--sem-caution-ink)]',
  poor: 'border border-[var(--sem-caution-border)] bg-[var(--sem-caution-tint)] text-[var(--sem-caution-ink)]',
  severe: 'border border-[var(--sem-danger-border)] bg-[var(--sem-danger-tint)] text-[var(--sem-danger)]',
};

/** Plain-language conclusion from the three numbers of one hour. */
function verdictFor(t: ReturnType<typeof useLang>['t'], item: HourlyItem): string {
  const fused = item.fused_pop;
  if (fused !== undefined) return '';

  const official = item.pop;
  const corrected = item.corrected_pop ?? item.pop;
  const clim = item.climatology_pop;

  if ((item.zone ?? 'go') === 'go' && corrected < 30) {
    const tail = clim !== null && clim !== undefined && clim > corrected + 15
      ? t('hourly.vGoTail', { c: clim })
      : '';
    return t('hourly.vGo') + tail;
  }
  if (clim !== null && clim !== undefined && clim > corrected + 20
      && official >= 50 && corrected >= 50) {
    return t('hourly.vClimWin', { o: official, c: corrected, cl: clim });
  }
  if (corrected > 60) {
    return t('hourly.vWet', { c: corrected });
  }
  if (corrected > 30) {
    return t('hourly.vEdge', { c: corrected });
  }
  return t('hourly.vLow', { o: official, c: corrected });
}

export default function HourlyBars({ hourly, freshness, radarFreshness }: { hourly: HourlyItem[]; freshness?: FreshnessInfo; radarFreshness?: FreshnessInfo }) {
  const { t, lang } = useLang();
  const now = useWeatherClock();
  const [metric, setMetric] = useState<Metric>('pop');
  const items = useMemo(() => hourly.slice(0, 48), [hourly]);
  const hasStats = items.some((i) => i.corrected_pop !== undefined);

  const defaultKey = useMemo(() => {
    const pick = items.find((it) => {
      const difference = hkTimestamp(it.hour) - now;
      const risk = hourRisk(it);
      const within6 = difference >= -HOUR_MS && difference <= 6 * HOUR_MS;
      return within6 && !hourIsStale(it, now, freshness, radarFreshness) && risk !== null && risk > 30;
    });
    const fallback = items.find((it) => hkTimestamp(it.hour) === hkFloorHour(now));
    return (pick ?? fallback ?? items[0])?.hour ?? null;
  }, [items, now, freshness, radarFreshness]);

  const [selected, setSelected] = useState<string | null>(defaultKey);
  useEffect(() => {
    if (!selected || !items.some((it) => it.hour === selected)) {
      setSelected(defaultKey);
    }
  }, [items, selected, defaultKey]);

  const sel = items.find((it) => it.hour === selected) ?? null;
  const selDate = sel ? hkTimestamp(sel.hour) : null;
  const selLabel = selDate !== null
    ? `${hkFormat(selDate, { month: '2-digit', day: '2-digit' })} ${hkFormat(selDate)}–${hkFormat(selDate + HOUR_MS)} HKT`
    : '';
  const selStale = sel ? hourIsStale(sel, now, freshness, radarFreshness) : false;
  const selRisk = sel ? hourRisk(sel) : null;
  const selZone = selRisk === null || selStale ? null : riskZone(selRisk);

  const METRIC_KEY: Record<Metric, TKey> = {
    pop: 'hourly.metricPop', temp: 'hourly.metricTemp', wind: 'hourly.metricWind',
  };

  /** (bar height px, bar color class, label) for the active metric. */
  const barOf = (item: HourlyItem): { h: number; color: string; label: string } | null => {
    if (metric === 'pop') {
      return { h: Math.max(4, item.pop * 0.62), color: popColor(item.pop), label: `${item.pop}%` };
    }
    if (metric === 'temp') {
      if (item.apparent_temp == null) return null;
      const v = item.apparent_temp;
      const frac = Math.min(1, Math.max(0, (v - 10) / 28));
      return { h: 4 + frac * 58, color: tempColor(v), label: `${Math.round(v)}°` };
    }
    const w = item.wind_kmh ?? 0;
    const frac = Math.min(1, Math.max(0, w / 40));
    return { h: 4 + frac * 58, color: windColor(w), label: `${Math.round(w)}` };
  };

  return (
    <section className="paper-card mx-4 mt-3 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[15px] font-bold tracking-normal text-[var(--ink-primary)]">{t('hourly.title')}</h2>
        <span className="text-[12px] text-[var(--ink-secondary)]">{t('hourly.source')}</span>
      </div>

      <div className="mt-2.5 flex w-max rounded-[10px] bg-[var(--paper-inset)] p-[2px] text-[12px] font-semibold">
        {(['pop', 'temp', 'wind'] as Metric[]).map((m) => {
          const active = metric === m;
          return (
            <button
              key={m}
              type="button"
              onClick={() => setMetric(m)}
              className={`min-h-9 rounded-[8px] border px-3 transition-colors ${
                active
                  ? 'border-[var(--hairline)] bg-[var(--paper-card)] text-[var(--ink-primary)]'
                  : 'border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
              }`}
            >
              {t(METRIC_KEY[m])}
            </button>
          );
        })}
      </div>

      {items.length === 0 ? (
        <p className="mt-3 text-[12px] text-[var(--ink-secondary)]">{t('hourly.empty')}</p>
      ) : (
        <>
          <div className="mt-3 overflow-x-auto pb-1 pr-1">
            <div className="flex min-w-max items-end gap-1 py-1 pr-2">
              {items.map((item) => {
                const label = hourLabel(item.hour);
                const isNow = hkTimestamp(item.hour) === hkFloorHour(now);
                const isSel = item.hour === selected;
                const bar = barOf(item);
                const stale = hourIsStale(item, now, freshness, radarFreshness);
                const risk = hourRisk(item);
                const zone = risk !== null && !stale ? riskZone(risk) : null;
                const thunder = THUNDER_CODES.includes(item.weather_code);
                return (
                  <button
                    key={item.hour}
                    type="button"
                    onClick={() => setSelected(item.hour)}
                    aria-pressed={isSel}
                    aria-label={`${hkDateKey(item.hour)} ${label}:00 HKT, ${t('hourly.tipOfficial', { p: item.pop })}${stale ? `, ${detailCopy(lang, 'staleLabel')}` : ''}`}
                    className={`relative flex w-[40px] flex-col items-center rounded-[8px] px-1 py-1 transition-colors ${
                      zone ? ZONE_BG[zone] : 'bg-[var(--paper-inset)]'
                    } ${isSel ? 'ring-2 ring-[var(--ink-primary)]' : ''}`}
                    title={[
                      `${hkDateKey(item.hour)} ${label}:00 HKT`,
                      t('hourly.tipOfficial', { p: item.pop }),
                      item.corrected_pop !== undefined ? t('hourly.tipCorrected', { p: item.corrected_pop }) : null,
                      item.fused_pop !== undefined ? `${detailCopy(lang, 'fusedLabel')}: ${item.fused_pop}/100` : null,
                      item.climatology_pop !== null && item.climatology_pop !== undefined
                        ? t('hourly.tipClim', { p: item.climatology_pop }) : null,
                      stale ? detailCopy(lang, 'staleLabel') : zone ? t('hourly.tipZone', { z: t(ZONE_KEY[zone]) }) : null,
                    ].filter(Boolean).join('\n')}
                  >
                    <span className="text-[12px] leading-tight tabular-nums text-[var(--ink-secondary)]">
                      {bar ? bar.label : '—'}
                    </span>
                    <div className="relative mt-1 w-full" style={{ height: 62 }}>
                      {bar && (
                        <div
                          className={`absolute bottom-0 left-0 right-0 rounded-t-[4px] ${bar.color} ${
                            isNow ? 'ring-2 ring-[#14533C]' : ''
                          }`}
                          style={{ height: bar.h }}
                        />
                      )}
                      {metric === 'pop' && item.corrected_pop !== undefined && (
                        <div
                          className="absolute left-1/2 h-1.5 w-1.5 -translate-x-1/2 rounded-full bg-[var(--ink-primary)]"
                          style={{ bottom: Math.max(0, item.corrected_pop * 0.62 - 3) }}
                        />
                      )}
                      {metric === 'pop' && item.fused_pop !== undefined && (
                        <div
                          className="absolute left-1/2 ml-[3px] h-1.5 w-1.5 rounded-full bg-[var(--sem-caution)]"
                          style={{ bottom: Math.max(0, item.fused_pop * 0.62 - 3) }}
                        />
                      )}
                      {thunder && (
                        <span className="absolute -top-0.5 right-0 text-[var(--sem-caution)]">
                          <Icon name="bolt" className="h-3 w-3" strokeWidth={2.2} />
                        </span>
                      )}
                    </div>
                    <span className={`mt-1 text-[12px] leading-tight tabular-nums ${
                      isNow ? 'font-bold text-[var(--brand-primary)]' : 'text-[var(--ink-secondary)]'
                    }`}>
                      {label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Flattened selected-hour detail: hairline separator directly inside .paper-card */}
          {sel && (
            <div className="mt-3 border-t border-[var(--hairline)] pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[12px] font-bold tabular-nums text-[var(--ink-primary)]">{selLabel}</span>
                <span className={`rounded-[6px] px-2 py-0.5 text-[12px] font-semibold ${
                  selZone ? ZONE_CHIP[selZone] : 'border border-[var(--hairline)] bg-[var(--paper-inset)] text-[var(--ink-secondary)]'
                }`}>
                  {selZone ? t('hourly.suggest', { z: t(ZONE_KEY[selZone]) }) : detailCopy(lang, 'staleLabel')}
                </span>
              </div>

              <div className="mt-2.5 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-[10px] border border-[var(--hairline)] bg-[var(--paper-inset)] p-2">
                  <div className="text-[12px] text-[var(--ink-secondary)]">{t('hourly.official')}</div>
                  <div className="mt-0.5 text-[16px] font-bold tabular-nums text-[var(--sem-radar)]">
                    {sel.pop}%
                  </div>
                </div>
                <div className="rounded-[10px] border border-[var(--hairline)] bg-[var(--paper-inset)] p-2">
                  <div className="text-[12px] text-[var(--ink-secondary)]">{t('hourly.corrected')}</div>
                  <div className="mt-0.5 text-[16px] font-bold tabular-nums text-[var(--ink-primary)]">
                    {(sel.corrected_pop ?? sel.pop)}%
                  </div>
                </div>
                <div className="rounded-[10px] border border-[var(--hairline)] bg-[var(--paper-inset)] p-2">
                  <div className="text-[12px] text-[var(--ink-secondary)]">{t('hourly.clim')}</div>
                  <div className="mt-0.5 text-[16px] font-bold tabular-nums text-[var(--ink-secondary)]">
                    {sel.climatology_pop ?? '—'}%
                  </div>
                </div>
              </div>

              <p className="mt-2.5 text-[12px] leading-relaxed text-[var(--ink-primary)]">
                {selStale ? detailCopy(lang, 'staleHourly') : sel.fused_pop !== undefined
                  ? detailCopy(lang, selZone === 'no' ? 'highBody' : selZone === 'edge' ? 'edgeBody' : 'lowBody')
                  : verdictFor(t, sel)}
              </p>

              {sel.fused_pop !== undefined && (
                <p className="mt-1.5 flex items-center gap-1.5 text-[12px] tabular-nums text-[var(--ink-secondary)]">
                  <span className="inline-block h-2 w-2 shrink-0 rounded-full bg-[var(--sem-caution)]" />
                  <span>{detailCopy(lang, 'fusedLabel')}: {sel.fused_pop}/100</span>
                </p>
              )}

              {sel.comfort && sel.comfort.level && (
                <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[12px]">
                  <span className={`rounded-[6px] px-2 py-0.5 font-semibold ${COMFORT_CHIP[sel.comfort.level]}`}>
                    {t('hourly.comfort')}
                  </span>
                  <span className="tabular-nums text-[var(--ink-secondary)]">
                    {comfortNote(t, sel.comfort.level, sel.apparent_temp, sel.wind_kmh)}
                  </span>
                </p>
              )}

              <p className="mt-1.5 text-[12px] tabular-nums text-[var(--ink-secondary)]">
                {t('hourly.footer', { mm: sel.mm.toFixed(1), w: sel.wind_kmh.toFixed(0) })}
                {sel.apparent_temp != null && t('hourly.atemp', { t: sel.apparent_temp.toFixed(0) })}
                {sel.humidity != null && t('hourly.hum', { h: sel.humidity.toFixed(0) })}
                {hasStats ? '' : t('hourly.noStats')}
              </p>
            </div>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-[var(--hairline)] pt-2.5 text-[12px] text-[var(--ink-secondary)]">
            {metric === 'pop' && (
              <>
                <span className="flex items-center gap-1.5">
                  <span className="inline-block h-2.5 w-2.5 rounded-[2px] bg-[#1D6FA5]" />
                  {t('hourly.official')}
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="inline-block h-1.5 w-1.5 rounded-full bg-[var(--ink-primary)]" />
                  {t('hourly.corrected')}
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="inline-block h-1.5 w-1.5 rounded-full bg-[var(--sem-caution)]" />
                  {detailCopy(lang, 'fusedLabel')}
                </span>
              </>
            )}
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-[2px] border border-[var(--sem-go-border)] bg-[var(--sem-go-tint)]" />
              {t('hourly.legendGo')}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-[2px] border border-[var(--sem-caution-border)] bg-[var(--sem-caution-tint)]" />
              {t('hourly.legendEdge')}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-[2px] border border-[var(--sem-danger-border)] bg-[var(--sem-danger-tint)]" />
              {t('hourly.legendNo')}
            </span>
          </div>
          <p className="mt-1.5 text-[12px] leading-relaxed text-[var(--ink-secondary)]">
            {detailCopy(lang, 'chartNote')}
          </p>
        </>
      )}
    </section>
  );
}
