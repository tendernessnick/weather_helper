import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { WeatherResponse } from '../types';
import { useLang } from '../i18n';
import { detailCopy } from '../detail-copy';
import { HOUR_MS, hkDateKey, hkFormat, hkTimestamp } from '../utils/hkTime';
import { evaluatePlayWindow, resolvePlayStart, sourceIsFresh } from '../utils/playWindow';
import type { FreshnessInfo } from '../utils/playWindow';
import Icon from './Icon';

/**
 * Playability decision panel (Plan A: light-paper, diagram-design, editorial-type-trio):
 * - L1 .paper-card -> L2 semantic verdict banner (border-l-[3px], unboxed icon) + flat L2 slot tiles.
 * - Custom-styled native <select> and segmented duration toggle, all numeric telemetry tabular-nums >= 12px.
 */
type WeatherWithStatus = WeatherResponse & {
  data_status?: {
    generated_at: string;
    hourly: FreshnessInfo;
    nowcast: FreshnessInfo;
  };
};

const STYLES = {
  go: {
    panel: 'border-[var(--sem-go-border)] border-l-[var(--sem-go)] bg-[var(--sem-go-tint)] text-[var(--ink-primary)]',
    accent: 'text-[var(--sem-go)]',
    iconAccent: 'text-[var(--sem-go)]',
    icon: 'ball',
    key: 'low',
  },
  edge: {
    panel: 'border-[var(--sem-caution-border)] border-l-[var(--sem-caution)] bg-[var(--sem-caution-tint)] text-[var(--ink-primary)]',
    accent: 'text-[var(--sem-caution-ink)]',
    iconAccent: 'text-[var(--sem-caution)]',
    icon: 'drizzle',
    key: 'edge',
  },
  no: {
    panel: 'border-[var(--sem-danger-border)] border-l-[var(--sem-danger)] bg-[var(--sem-danger-tint)] text-[var(--ink-primary)]',
    accent: 'text-[var(--sem-danger)]',
    iconAccent: 'text-[var(--sem-danger)]',
    icon: 'rain',
    key: 'high',
  },
  unknown: {
    panel: 'border-[var(--hairline-strong)] border-l-[var(--ink-secondary)] bg-[var(--paper-inset)] text-[var(--ink-primary)]',
    accent: 'text-[var(--ink-secondary)]',
    iconAccent: 'text-[var(--ink-secondary)]',
    icon: 'clock',
    key: 'unknown',
  },
  warning: {
    panel: 'border-[var(--sem-caution-border)] border-l-[var(--sem-caution)] bg-[var(--sem-caution-tint)] text-[var(--ink-primary)]',
    accent: 'text-[var(--sem-caution-ink)]',
    iconAccent: 'text-[var(--sem-caution)]',
    icon: 'warn',
    key: 'warning',
  },
} as const;

export default function PlayPlanner({ weather }: { weather: WeatherWithStatus }) {
  const { lang } = useLang();
  const c = (key: Parameters<typeof detailCopy>[1], values?: Record<string, string | number>) => detailCopy(lang, key, values);
  const [params, setParams] = useSearchParams();
  const [duration, setDuration] = useState(2);
  const [now, setNow] = useState(Date.now);
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const updateConnection = () => { setOnline(navigator.onLine); tick(); };
    const timer = window.setInterval(tick, 30000);
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('online', updateConnection);
    window.addEventListener('offline', updateConnection);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
      window.removeEventListener('online', updateConnection);
      window.removeEventListener('offline', updateConnection);
    };
  }, []);

  const starts = useMemo(() => [...new Set(weather.hourly
    .map((item) => hkTimestamp(item.hour))
    .filter((time) => Number.isFinite(time) && time >= now && time < now + 48 * HOUR_MS))]
    .sort((a, b) => a - b), [weather.hourly, now]);
  const start = resolvePlayStart(starts, params.get('start'));
  const options = start !== undefined && !starts.includes(start) ? [...starts, start].sort((a, b) => a - b) : starts;
  const result = evaluatePlayWindow(weather.hourly, start ?? Number.NaN, duration, now, weather.data_status?.hourly, weather.data_status?.nowcast, online);
  const warningPresent = weather.warnings.length > 0 || (weather.lightning?.cg_count ?? 0) > 0;
  const state = result.reason ? 'unknown' : warningPresent ? 'warning' : result.zone ?? 'unknown';
  const style = STYLES[state];
  const body = result.reason ? c(result.reason) : c(state === 'warning' ? 'warningBody' : state === 'go' ? 'lowBody' : state === 'no' ? 'highBody' : 'edgeBody');
  const dateLabel = (time: number) => {
    const day = hkDateKey(time);
    const prefix = day === hkDateKey(now) ? c('today') : day === hkDateKey(now + 24 * HOUR_MS) ? c('tomorrow')
      : hkFormat(time, { month: '2-digit', day: '2-digit' });
    return `${prefix} ${hkFormat(time)}`;
  };
  const issued = result.slots.filter((slot) => slot.item?.fetched_at)
    .map((slot) => hkTimestamp(slot.item!.fetched_at!)).filter(Number.isFinite);
  const oldestIssue = issued.length ? Math.min(...issued) : weather.data_status?.hourly.fetched_at;
  const radarState = sourceIsFresh(weather.data_status?.nowcast, now) ? 'fresh' : weather.data_status?.nowcast.fetched_at ? 'stale' : 'missing';

  return (
    <section aria-labelledby="play-plan-title" className="paper-card mx-4 mt-3 overflow-hidden p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="play-plan-title" className="text-[17px] font-bold tracking-normal text-[var(--ink-primary)]">
            {c('planTitle')}
          </h2>
          <p className="mt-1 text-[12px] leading-relaxed text-[var(--ink-secondary)]">{c('planHint')}</p>
        </div>
        <Icon name="ball" className="mt-0.5 h-5 w-5 shrink-0 text-[var(--brand-primary)]" />
      </div>

      <div className="mt-3.5 grid gap-3 sm:grid-cols-2">
        <label className="block min-w-0 text-[12px] font-semibold text-[var(--ink-secondary)]">
          {c('start')}
          <div className="relative mt-1">
            <select
              aria-label={c('start')}
              value={start ?? ''}
              disabled={options.length === 0}
              onChange={(event) => {
                const next = new URLSearchParams(params);
                next.set('start', new Date(Number(event.target.value)).toISOString());
                setParams(next, { replace: true, preventScrollReset: true });
              }}
              className="block min-h-11 w-full min-w-0 appearance-none rounded-[10px] border border-[var(--hairline-strong)] bg-[var(--paper-card)] pl-3 pr-9 text-[14px] font-semibold tabular-nums text-[var(--ink-primary)] transition-colors focus:border-[var(--brand-primary)] focus:outline-none disabled:bg-[var(--paper-inset)] disabled:text-[var(--ink-secondary)]"
            >
              {options.length === 0 && <option value="">{c('noSlots')}</option>}
              {options.map((time) => (
                <option key={time} value={time}>
                  {dateLabel(time)}{!starts.includes(time) ? ` · ${time < now ? c('pastLabel') : c('missingLabel')}` : ''}
                </option>
              ))}
            </select>
            <Icon
              name="chevron"
              className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 rotate-90 text-[var(--ink-secondary)]"
            />
          </div>
        </label>

        <fieldset className="min-w-0">
          <legend className="text-[12px] font-semibold text-[var(--ink-secondary)]">{c('duration')}</legend>
          <div className="mt-1 flex gap-[2px] rounded-[10px] bg-[var(--paper-inset)] p-[2px]">
            {[1, 2, 3].map((hours) => {
              const active = duration === hours;
              return (
                <button
                  key={hours}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setDuration(hours)}
                  className={`min-h-10 min-w-0 flex-1 rounded-[8px] border px-1 text-[12px] font-semibold tabular-nums transition-colors ${
                    active
                      ? 'border-[var(--hairline)] bg-[var(--paper-card)] text-[var(--ink-primary)]'
                      : 'border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  {c('hours', { n: hours })}
                </button>
              );
            })}
          </div>
        </fieldset>
      </div>

      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className={`mt-3 rounded-[10px] border border-l-[3px] p-3.5 ${style.panel}`}
      >
        <div className="flex items-start gap-2.5">
          <Icon name={style.icon} className={`mt-0.5 h-5 w-5 shrink-0 ${style.iconAccent}`} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
              <p className={`text-[15px] font-bold ${style.accent}`}>{c(style.key)}</p>
              {result.peak !== null && !result.reason && (
                <span className={`shrink-0 text-[12px] font-bold tabular-nums ${style.accent}`}>
                  {c('peak', { n: result.peak })}
                </span>
              )}
            </div>
            {start !== undefined && (
              <p className="mt-0.5 text-[12px] font-medium tabular-nums text-[var(--ink-secondary)]">
                {dateLabel(start)}–{hkDateKey(start) === hkDateKey(result.end) ? hkFormat(result.end) : dateLabel(result.end)}
              </p>
            )}
          </div>
        </div>
        <p className="mt-2 text-[13px] leading-relaxed text-[var(--ink-primary)]">{body}</p>
        <p className="mt-1.5 text-[12px] leading-relaxed tabular-nums text-[var(--ink-secondary)]">
          {c('coverage', { n: result.covered, total: result.slots.length || duration })} · {c('peakHint')}
        </p>
      </div>

      {result.slots.length > 0 && (
        <ol
          aria-label={c('duration')}
          className="mt-3 grid gap-2"
          style={{ gridTemplateColumns: `repeat(${result.slots.length}, minmax(0, 1fr))` }}
        >
          {result.slots.map((slot) => {
            const unavailable = !online || slot.stale || slot.risk === null;
            const riskTone = unavailable
              ? 'text-[var(--ink-secondary)]'
              : slot.risk! > 60
                ? 'text-[var(--sem-danger)]'
                : slot.risk! > 30
                  ? 'text-[var(--sem-caution-ink)]'
                  : 'text-[var(--sem-go)]';
            return (
              <li
                key={slot.hour}
                className="rounded-[10px] border border-[var(--hairline)] bg-[var(--paper-inset)] px-2 py-2.5 text-center"
              >
                <div className="text-[12px] font-semibold tabular-nums text-[var(--ink-primary)]">
                  {hkFormat(slot.hour)}
                </div>
                <div className={`mt-1 text-[16px] font-bold tabular-nums ${riskTone}`}>
                  {slot.risk === null ? '—' : `${slot.risk}/100`}
                </div>
                <div className="mt-0.5 text-[12px] text-[var(--ink-secondary)]">
                  {!slot.item || slot.risk === null
                    ? c('missingLabel')
                    : slot.stale
                      ? c('staleLabel')
                      : slot.item.fused_pop !== undefined
                        ? c('fusedLabel')
                        : lang === 'en' ? 'Calibrated' : lang === 'hant' ? '校正預報' : '校正预报'}
                </div>
              </li>
            );
          })}
        </ol>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] tabular-nums text-[var(--ink-secondary)]">
        <span>
          {oldestIssue
            ? c('sourceTime', { time: hkFormat(oldestIssue, { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) })
            : c('timeUnknown')}
        </span>
        <span className={radarState === 'fresh' ? 'text-[var(--ink-secondary)]' : 'font-semibold text-[var(--sem-caution-ink)]'}>
          {c(radarState === 'fresh' ? 'radarFresh' : radarState === 'stale' ? 'radarStale' : 'radarMissing')}
        </span>
      </div>

      <details className="mt-3 border-t border-[var(--hairline)] pt-3 text-[12px] text-[var(--ink-secondary)]">
        <summary className="cursor-pointer font-semibold text-[var(--ink-primary)]">{c('methodTitle')}</summary>
        <p className="mt-2 leading-relaxed">{c('method')}</p>
      </details>
    </section>
  );
}
