/**
 * Admin — Token-gated operations dashboard aligned to Plan A tokens.
 * Plan A ("Court Paper & Swiss Telemetry") provenance:
 * - light-paper / diagram-design: flat `.paper-card` (L1), `--paper-inset` tiles (L2), hairline dividers.
 * - editorial-type-trio: >= 12px CJK floor, `tabular-nums` on counts, timestamps, dates, and distances.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '../api';
import { courtName, useLang } from '../i18n';
import type { TKey } from '../i18n';
import type {
  AdminActivity, AdminOverview as AdminData, AdminSource, FeedbackRow,
  FeedbackStatus,
} from '../types';

const TOKEN_KEY = 'wh_admin_token';

const DOT: Record<string, string> = {
  ok: 'bg-[var(--sem-go)]',
  warn: 'bg-[var(--sem-caution)]',
  stale: 'bg-[var(--sem-danger)]',
  missing: 'bg-[var(--sem-danger)]',
};

const SRC_LABEL: Record<AdminSource['key'], TKey> = {
  nowcast: 'admin.source.nowcast',
  rainfall: 'admin.source.rainfall',
  current: 'admin.source.current',
  forecast: 'admin.source.forecast',
  lightning: 'admin.source.lightning',
};

const JOB_LABEL: Record<string, TKey> = {
  ingest_nowcast: 'admin.job.ingest_nowcast',
  ingest_rainfall: 'admin.job.ingest_rainfall',
  ingest_current: 'admin.job.ingest_current',
  ingest_open_meteo: 'admin.job.ingest_open_meteo',
  ingest_lightning: 'admin.job.ingest_lightning',
  push_check: 'admin.job.push_check',
  purge: 'admin.job.purge',
  climate_update: 'admin.job.climate_update',
};

const FB_CATEGORY: Record<FeedbackRow['category'], TKey> = {
  suggestion: 'fb.cat.suggestion',
  bug: 'fb.cat.bug',
  data: 'fb.cat.data',
  other: 'fb.cat.other',
};

const FB_STATUS: Record<FeedbackStatus, TKey> = {
  new: 'admin.fb.new',
  ack: 'admin.fb.ack',
  resolved: 'admin.fb.resolved',
  dismissed: 'admin.fb.dismissed',
};

const FB_STATUS_STYLE: Record<FeedbackStatus, string> = {
  new: 'border border-[var(--sem-danger-border)] bg-[var(--sem-danger-tint)] text-[var(--sem-danger)]',
  ack: 'border border-[var(--sem-radar-border)] bg-[var(--sem-radar-tint)] text-[var(--sem-radar)]',
  resolved: 'border border-[var(--sem-go-border)] bg-[var(--sem-go-tint)] text-[var(--sem-go)]',
  dismissed: 'border border-[var(--hairline)] bg-[var(--paper-inset)] text-[var(--ink-secondary)]',
};

const REASON_LABEL: Record<string, TKey> = {
  rejected_accuracy: 'admin.reason.rejected_accuracy',
  rejected_geofence: 'admin.reason.rejected_geofence',
  rejected_cooldown: 'admin.reason.rejected_cooldown',
  rejected_speed: 'admin.reason.rejected_speed',
  rejected_daily_limit: 'admin.reason.rejected_daily_limit',
  rejected_bad_data: 'admin.reason.rejected_bad_data',
};

const INTENSITY_STYLE: Record<string, string> = {
  none: 'bg-[var(--paper-inset)] text-[var(--ink-secondary)]',
  light: 'border border-[var(--sem-radar-border)] bg-[var(--sem-radar-tint)] text-[var(--sem-radar)]',
  moderate: 'border border-[var(--sem-caution-border)] bg-[var(--sem-caution-tint)] text-[var(--sem-caution-ink)]',
  heavy: 'border border-[var(--sem-danger-border)] bg-[var(--sem-danger-tint)] text-[var(--sem-danger)]',
};

const DB_TABLES: [string, TKey][] = [
  ['courts', 'admin.table.courts'],
  ['forecast_snapshots', 'admin.table.forecast_snapshots'],
  ['observations', 'admin.table.observations'],
  ['nowcast_snapshots', 'admin.table.nowcast_snapshots'],
  ['climatology_cells', 'admin.table.climatology_cells'],
  ['user_reports_total', 'admin.table.user_reports_total'],
  ['accepted_user_reports', 'admin.table.accepted_user_reports'],
  ['checkins', 'admin.table.checkins'],
  ['push_subscriptions', 'admin.table.push_subscriptions'],
  ['feedback', 'admin.table.feedback'],
];

function Stat({ value, label, tone }: { value: string | number; label: string; tone?: string }) {
  return (
    <div className="rounded-[10px] bg-[var(--paper-inset)] p-3">
      <div className={`text-[22px] font-bold leading-tight tabular-nums ${tone ?? 'text-[var(--ink-primary)]'}`}>
        {value}
      </div>
      <div className="mt-1 truncate text-[12px] text-[var(--ink-secondary)]">{label}</div>
    </div>
  );
}

export default function Admin() {
  const { t, lang } = useLang();
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_KEY) ?? '');
  const [input, setInput] = useState('');
  const [gateBusy, setGateBusy] = useState(false);
  const [gateMsg, setGateMsg] = useState<string | null>(null);
  const [data, setData] = useState<AdminData | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [fetchedAt, setFetchedAt] = useState(0);
  const [nowTick, setNowTick] = useState(Date.now());
  const [filter, setFilter] = useState<'all' | 'accepted' | 'rejected'>('all');
  const [activity, setActivity] = useState<AdminActivity | null>(null);
  const [actDays, setActDays] = useState(30);
  const [fb, setFb] = useState<FeedbackRow[] | null>(null);
  const [fbFilter, setFbFilter] = useState<'all' | FeedbackStatus>('all');

  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 10_000);
    return () => clearInterval(id);
  }, []);

  const handleFailure = useCallback((e: unknown) => {
    if (e instanceof ApiError && (e.status === 401 || e.status === 503)) {
      localStorage.removeItem(TOKEN_KEY);
      setToken('');
      setInput('');
      setGateMsg(e.status === 503 ? t('admin.tokenNotConfigured') : t('admin.tokenInvalid'));
    } else {
      setLoadErr(e instanceof Error ? e.message : String(e));
    }
  }, [t]);

  const load = useCallback(async () => {
    try {
      const d = await api.adminOverview(token);
      setData(d);
      setFetchedAt(Date.now());
      setNowTick(Date.now());
      setLoadErr(null);
    } catch (e) {
      handleFailure(e);
    }
  }, [token, handleFailure]);

  // Activity trends change slowly: fetched on entry / on window change /
  // manual refresh, deliberately outside the 60s overview poll.
  const loadActivity = useCallback(async () => {
    try {
      setActivity(await api.adminActivity(token, actDays));
    } catch (e) {
      if (e instanceof ApiError && (e.status === 401 || e.status === 503)) {
        handleFailure(e); // token problems are handled once, by the overview flow
      }
      /* transient errors: keep the previous data */
    }
  }, [token, actDays, handleFailure]);

  useEffect(() => {
    if (token) loadActivity();
  }, [token, loadActivity]);

  // Feedback inbox: fetched like activity - on entry, on filter change, and
  // via the manual refresh button (not on the 60s poll; keep it calm).
  const loadFeedback = useCallback(async () => {
    try {
      setFb((await api.adminFeedback(token, fbFilter)).feedback);
    } catch (e) {
      if (e instanceof ApiError && (e.status === 401 || e.status === 503)) {
        handleFailure(e);
      }
      /* transient errors: keep the previous list */
    }
  }, [token, fbFilter, handleFailure]);

  useEffect(() => {
    if (token) loadFeedback();
  }, [token, loadFeedback]);

  const setFbStatus = async (row: FeedbackRow, status: FeedbackStatus) => {
    setFb((prev) => prev?.map((r) => (r.id === row.id ? { ...r, status } : r)) ?? prev);
    try {
      await api.adminFeedbackUpdate(token, row.id, { status });
      load(); // refresh the today/pending counts
    } catch {
      loadFeedback(); // revert to server truth on failure
    }
  };

  // Poll every 60s while a token is held.
  useEffect(() => {
    if (!token) return;
    let alive = true;
    const run = () => { if (alive) load(); };
    run();
    const id = setInterval(run, 60_000);
    return () => { alive = false; clearInterval(id); };
  }, [token, load]);

  const submitToken = async () => {
    const tk = input.trim();
    if (!tk) return;
    setGateBusy(true);
    setGateMsg(null);
    try {
      const d = await api.adminOverview(tk);
      localStorage.setItem(TOKEN_KEY, tk);
      setToken(tk);
      setData(d);
      setFetchedAt(Date.now());
      setNowTick(Date.now());
    } catch (e) {
      if (e instanceof ApiError) {
        setGateMsg(e.status === 503 ? t('admin.tokenNotConfigured') : t('admin.tokenInvalid'));
      } else {
        setGateMsg(e instanceof Error ? e.message : String(e));
      }
    } finally {
      setGateBusy(false);
    }
  };

  const logout = () => {
    localStorage.removeItem(TOKEN_KEY);
    setToken('');
    setData(null);
    setLoadErr(null);
  };

  // Server-clock reference so "x ago" stays truthful between polls.
  const serverNowMs = data
    ? new Date(data.server_now).getTime() + (nowTick - fetchedAt)
    : nowTick;
  const ageSec = (iso: string | null | undefined) =>
    iso ? Math.max(0, Math.round((serverNowMs - new Date(iso).getTime()) / 1000)) : null;

  const fmtDur = (sec: number | null | undefined): string => {
    if (sec == null) return '—';
    if (sec < 60) return t('admin.t.sec', { n: sec });
    if (sec < 3600) return t('admin.t.min', { n: Math.max(1, Math.round(sec / 60)) });
    if (sec < 86400) return t('admin.t.hour', { n: Math.round(sec / 3600) });
    return t('admin.t.day', { n: Math.round(sec / 86400) });
  };
  const fmtAgo = (sec: number | null | undefined) =>
    sec == null ? '—' : t('admin.ago', { t: fmtDur(sec) });

  const jobName = (id: string) => {
    const key = JOB_LABEL[id];
    return key ? t(key) : id;
  };
  const reasonLabel = (status: string) => {
    const key = REASON_LABEL[status];
    return key ? t(key) : status;
  };

  const filteredReports = useMemo(() => {
    if (!data) return [];
    return data.recent_reports.filter((r) =>
      filter === 'all' ? true
        : filter === 'accepted' ? r.status === 'accepted'
          : r.status !== 'accepted');
  }, [data, filter]);

  // --- token gate ---
  if (!token) {
    return (
      <div className="mx-auto max-w-md px-4 pt-12">
        <section className="paper-card p-5">
          <h1 className="display-tight text-[22px] font-bold leading-tight text-[var(--ink-primary)]">
            {t('admin.title')}
          </h1>
          <p className="mt-1 text-[13px] text-[var(--ink-secondary)]">{t('admin.subtitle')}</p>
          <label htmlFor="admin-token-input" className="mt-4 block text-[13px] font-semibold text-[var(--ink-secondary)]">
            {t('admin.tokenLabel')}
          </label>
          <input
            id="admin-token-input"
            type="password"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') submitToken(); }}
            placeholder={t('admin.tokenPlaceholder')}
            className="mt-1.5 min-h-11 w-full rounded-[10px] border border-[var(--hairline-strong)] bg-[var(--paper-inset)] px-3 py-2 text-[14px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:border-[var(--brand-primary)] focus:outline-none"
          />
          <p className="mt-1.5 text-[12px] text-[var(--ink-secondary)]">{t('admin.tokenHint')}</p>
          <button
            type="button"
            onClick={submitToken}
            disabled={gateBusy || !input.trim()}
            className="mt-4 min-h-11 w-full rounded-[10px] bg-[var(--brand-primary)] px-4 text-[14px] font-semibold text-white transition-colors hover:bg-[var(--brand-primary-hover)] disabled:opacity-40"
          >
            {gateBusy ? t('admin.entering') : t('admin.enter')}
          </button>
          {gateMsg && (
            <p role="alert" className="mt-3 text-[13px] leading-relaxed text-[var(--sem-danger)]">
              {gateMsg}
            </p>
          )}
        </section>
      </div>
    );
  }

  // --- dashboard ---
  const rejectedToday = data ? data.reports_today.total - data.reports_today.accepted : 0;
  const reasons = data
    ? Object.entries(data.reports_today.by_status).filter(([, v]) => v > 0)
    : [];
  const trendMax = data ? Math.max(...data.reports_trend_7d.map((d) => d.count)) : 0;

  return (
    <div className="pb-4">
      <div className="mx-4 mt-5 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h1 className="display-tight text-[22px] font-bold leading-tight text-[var(--ink-primary)]">
            {t('admin.title')}
          </h1>
          {data && (
            <p className="mt-0.5 text-[12px] tabular-nums text-[var(--ink-secondary)]">
              {t('admin.updatedAgo', { t: fmtDur(Math.round((nowTick - fetchedAt) / 1000)) })}
              {' · '}
              {t('admin.uptime', { t: fmtDur(data.uptime_sec) })}
            </p>
          )}
        </div>
        <div className="flex shrink-0 gap-2">
          <button
            type="button"
            onClick={() => { load(); loadActivity(); loadFeedback(); }}
            className="min-h-11 rounded-[10px] border border-[var(--hairline-strong)] bg-[var(--paper-card)] px-3.5 text-[12px] font-semibold text-[var(--ink-primary)] transition-colors hover:bg-[var(--paper-hover)]"
          >
            {t('admin.refresh')}
          </button>
          <button
            type="button"
            onClick={logout}
            className="min-h-11 rounded-[10px] border border-[var(--sem-danger-border)] bg-[var(--paper-card)] px-3.5 text-[12px] font-semibold text-[var(--sem-danger)] transition-colors hover:bg-[var(--sem-danger-tint)]"
          >
            {t('admin.logout')}
          </button>
        </div>
      </div>

      {loadErr && (
        <div
          role="alert"
          className="mx-4 mt-3 rounded-[10px] border border-[var(--sem-danger-border)] bg-[var(--sem-danger-tint)] px-3.5 py-2.5 text-[13px] leading-relaxed text-[var(--sem-danger)]"
        >
          {t('admin.loadFail', { msg: loadErr })}
        </div>
      )}

      {!data && !loadErr && (
        <div role="status" className="p-8 text-center text-[14px] text-[var(--ink-secondary)]">
          {t('common.loading')}
        </div>
      )}

      {data && (
        <>
          {/* data freshness */}
          <section className="paper-card mx-4 mt-4 p-4">
            <h2 className="text-[16px] font-bold text-[var(--ink-primary)]">{t('admin.freshnessTitle')}</h2>
            <p className="mt-0.5 text-[12px] leading-relaxed text-[var(--ink-secondary)]">
              {t('admin.freshnessNote')}
            </p>
            <div className="mt-2 divide-y divide-[var(--hairline)]">
              {data.sources.map((s) => (
                <div key={s.key} className="flex items-center gap-2.5 py-2.5">
                  <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${DOT[s.status]}`} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[14px] font-medium text-[var(--ink-primary)]">
                      {t(SRC_LABEL[s.key])}
                    </div>
                    <div className="mt-0.5 text-[12px] tabular-nums text-[var(--ink-secondary)]">
                      {s.last_data_at ? s.last_data_at.slice(11, 16) : t('admin.noData')}
                    </div>
                  </div>
                  <div className="shrink-0 text-[12px] tabular-nums text-[var(--ink-secondary)]">
                    {fmtAgo(s.age_sec)}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* scheduler jobs */}
          <section className="paper-card mx-4 mt-4 p-4">
            <h2 className="text-[16px] font-bold text-[var(--ink-primary)]">{t('admin.jobsTitle')}</h2>
            <div className="mt-2 divide-y divide-[var(--hairline)]">
              {Object.entries(data.jobs).map(([id, j]) => (
                <div key={id} className="py-2.5">
                  <div className="flex items-center gap-2.5">
                    <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                      j.runs === 0
                        ? 'bg-[var(--ink-muted)]'
                        : j.last_error
                          ? 'bg-[var(--sem-danger)]'
                          : 'bg-[var(--sem-go)]'
                    }`} />
                    <div className="min-w-0 flex-1 truncate text-[14px] font-medium text-[var(--ink-primary)]">
                      {jobName(id)}
                    </div>
                    <div className="shrink-0 text-[12px] tabular-nums text-[var(--ink-secondary)]">
                      {t('admin.jobNext', { t: fmtDur(j.next_run_in_sec) })}
                    </div>
                  </div>
                  <div className="mt-0.5 pl-[18px] text-[12px] tabular-nums text-[var(--ink-secondary)]">
                    {j.runs === 0
                      ? (j.last_start ? t('admin.jobRunning') : t('admin.jobNever'))
                      : `${t('admin.jobStat', {
                          runs: j.runs, fails: j.failures,
                          dur: fmtDur(Math.round((j.last_duration_ms ?? 0) / 1000)),
                        })} · ${fmtAgo(ageSec(j.last_ok))}`}
                  </div>
                  {j.last_error && (
                    <div className="mt-1 break-all pl-[18px] text-[12px] leading-relaxed text-[var(--sem-danger)]">
                      {j.last_error}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>

          {/* today's reports */}
          <section className="paper-card mx-4 mt-4 p-4">
            <h2 className="text-[16px] font-bold text-[var(--ink-primary)]">{t('admin.reportsTitle')}</h2>
            <div className="mt-3 grid grid-cols-3 gap-2">
              <Stat value={data.reports_today.total} label={t('admin.stat.total')} />
              <Stat value={data.reports_today.accepted} label={t('admin.stat.accepted')} tone="text-[var(--sem-go)]" />
              <Stat value={rejectedToday} label={t('admin.stat.rejected')} tone="text-[var(--sem-danger)]" />
            </div>
            {reasons.length > 0 && (
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {reasons.map(([k, v]) => (
                  <span
                    key={k}
                    className="rounded-[6px] border border-[var(--sem-danger-border)] bg-[var(--sem-danger-tint)] px-2 py-0.5 text-[12px] font-medium tabular-nums text-[var(--sem-danger)]"
                  >
                    {`${reasonLabel(k)} ${v}`}
                  </span>
                ))}
              </div>
            )}
            <h3 className="mt-4 text-[13px] font-semibold text-[var(--ink-secondary)]">
              {t('admin.trendTitle')}
            </h3>
            <div className="mt-2 grid grid-cols-7 gap-1">
              {data.reports_trend_7d.map((d) => {
                const h = trendMax > 0 ? Math.max(3, Math.round((d.count / trendMax) * 44)) : 3;
                return (
                  <div key={d.date} className="flex flex-col items-center" title={`${d.date}: ${d.count}`}>
                    <div className="flex h-11 w-full items-end">
                      <div
                        className={`w-full rounded-[3px] ${d.count > 0 ? 'bg-[var(--sem-radar)]' : 'bg-[var(--paper-inset)]'}`}
                        style={{ height: `${h}px` }}
                      />
                    </div>
                    <div className="mt-1 whitespace-nowrap text-[12px] tabular-nums text-[var(--ink-secondary)]">
                      {d.date.slice(5)}
                    </div>
                    <div className="text-[12px] font-semibold tabular-nums text-[var(--ink-secondary)]">
                      {d.count}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* recent reports feed */}
          <section className="paper-card mx-4 mt-4 p-4">
            <h2 className="text-[16px] font-bold text-[var(--ink-primary)]">{t('admin.recentTitle')}</h2>
            <div className="mt-3 flex rounded-[10px] bg-[var(--paper-inset)] p-[2px] text-[12px] font-semibold">
              {(['all', 'accepted', 'rejected'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFilter(f)}
                  className={`min-h-9 flex-1 rounded-[8px] border px-3 py-1 transition-colors ${
                    filter === f
                      ? 'border-[var(--hairline)] bg-[var(--paper-card)] text-[var(--ink-primary)]'
                      : 'border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  {t(`admin.filter.${f}` as TKey)}
                </button>
              ))}
            </div>
            {filteredReports.length === 0 ? (
              <p className="py-6 text-center text-[13px] text-[var(--ink-secondary)]">{t('admin.emptyReports')}</p>
            ) : (
              <ul className="mt-1 divide-y divide-[var(--hairline)]">
                {filteredReports.map((r) => (
                  <li key={r.id}>
                    <a href={`/courts/${r.court_id}`} className="flex items-center gap-2 py-2.5">
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[14px] font-medium text-[var(--ink-primary)]">
                          {courtName({ name_sc: r.court_name_sc, name_tc: r.court_name_tc, name_en: r.court_name_en }, lang)}
                        </div>
                        <div className="mt-0.5 truncate text-[12px] tabular-nums text-[var(--ink-secondary)]">
                          {r.created_at.slice(11, 16)}
                          {' · '}
                          {r.device_id.slice(0, 8)}
                          {r.distance_m != null && ` · ${t('admin.distance', { m: Math.round(r.distance_m) })}`}
                        </div>
                      </div>
                      <span className={`shrink-0 rounded-[6px] px-2 py-0.5 text-[12px] font-medium ${INTENSITY_STYLE[r.intensity] ?? INTENSITY_STYLE.none}`}>
                        {t(`intensity.${r.intensity}` as TKey)}
                      </span>
                      <span className={`shrink-0 rounded-[6px] px-2 py-0.5 text-[12px] font-medium ${
                        r.status === 'accepted'
                          ? 'border border-[var(--sem-go-border)] bg-[var(--sem-go-tint)] text-[var(--sem-go)]'
                          : 'border border-[var(--sem-danger-border)] bg-[var(--sem-danger-tint)] text-[var(--sem-danger)]'
                      }`}>
                        {r.status === 'accepted' ? t('admin.filter.accepted') : reasonLabel(r.status)}
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* user feedback inbox */}
          <section className="paper-card mx-4 mt-4 p-4">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-[16px] font-bold text-[var(--ink-primary)]">{t('admin.fbTitle')}</h2>
              {data && (
                <span className="shrink-0 text-[12px] tabular-nums text-[var(--ink-secondary)]">
                  {t('admin.fb.pending')} {data.feedback.new_total}
                </span>
              )}
            </div>
            {data && (
              <div className="mt-3 grid grid-cols-2 gap-2">
                <Stat value={data.feedback.today} label={t('admin.fb.today')} />
                <Stat
                  value={data.feedback.new_total}
                  label={t('admin.fb.pending')}
                  tone={data.feedback.new_total > 0 ? 'text-[var(--sem-danger)]' : undefined}
                />
              </div>
            )}
            <div className="mt-3 flex gap-1.5 overflow-x-auto pb-1">
              {(['all', 'new', 'ack', 'resolved', 'dismissed'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFbFilter(f)}
                  className={`min-h-9 shrink-0 rounded-[8px] px-3 py-1 text-[12px] font-semibold transition-colors ${
                    fbFilter === f
                      ? 'bg-[var(--brand-primary)] text-white'
                      : 'bg-[var(--paper-inset)] text-[var(--ink-secondary)] hover:bg-[var(--paper-hover)]'
                  }`}
                >
                  {t(f === 'all' ? 'admin.filter.all' : FB_STATUS[f])}
                </button>
              ))}
            </div>
            {!fb || fb.length === 0 ? (
              <p className="py-6 text-center text-[13px] text-[var(--ink-secondary)]">{t('admin.fb.empty')}</p>
            ) : (
              <ul className="mt-1 divide-y divide-[var(--hairline)]">
                {fb.map((r) => (
                  <li key={r.id} className="py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="shrink-0 rounded-[6px] bg-[var(--paper-inset)] px-2 py-0.5 text-[12px] font-medium text-[var(--ink-primary)]">
                        {t(FB_CATEGORY[r.category])}
                      </span>
                      <span className={`shrink-0 rounded-[6px] px-2 py-0.5 text-[12px] font-medium ${FB_STATUS_STYLE[r.status]}`}>
                        {t(FB_STATUS[r.status])}
                      </span>
                      <span className="ml-auto shrink-0 text-[12px] tabular-nums text-[var(--ink-secondary)]">
                        {r.created_at.slice(5, 16).replace('T', ' ')}
                      </span>
                    </div>
                    <p className="mt-2 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-[var(--ink-primary)]">
                      {r.message}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[12px] text-[var(--ink-secondary)]">
                      <span className="font-mono tabular-nums">{r.device_id.slice(0, 8)}</span>
                      {r.court_id && (
                        <a
                          href={`/courts/${r.court_id}`}
                          className="font-medium text-[var(--brand-primary)] underline-offset-2 hover:underline"
                        >
                          {courtName({
                            name_sc: r.court_name_sc ?? '',
                            name_tc: r.court_name_tc ?? '',
                            name_en: r.court_name_en ?? '',
                          }, lang)}
                        </a>
                      )}
                      <span className="ml-auto flex gap-1.5">
                        {r.status === 'new' && (
                          <button
                            type="button"
                            onClick={() => setFbStatus(r, 'ack')}
                            className="min-h-8 rounded-[6px] bg-[var(--paper-inset)] px-2.5 py-1 text-[12px] font-semibold text-[var(--ink-primary)] transition-colors hover:bg-[var(--paper-hover)]"
                          >
                            {t('admin.fb.ackBtn')}
                          </button>
                        )}
                        {r.status !== 'resolved' && (
                          <button
                            type="button"
                            onClick={() => setFbStatus(r, 'resolved')}
                            className="min-h-8 rounded-[6px] border border-[var(--sem-go-border)] bg-[var(--sem-go-tint)] px-2.5 py-1 text-[12px] font-semibold text-[var(--sem-go)] transition-colors"
                          >
                            {t('admin.fb.resolveBtn')}
                          </button>
                        )}
                        {r.status !== 'dismissed' && (
                          <button
                            type="button"
                            onClick={() => setFbStatus(r, 'dismissed')}
                            className="min-h-8 rounded-[6px] bg-[var(--paper-inset)] px-2.5 py-1 text-[12px] font-semibold text-[var(--ink-secondary)] transition-colors hover:bg-[var(--paper-hover)]"
                          >
                            {t('admin.fb.dismissBtn')}
                          </button>
                        )}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* user activity */}
          <section className="paper-card mx-4 mt-4 p-4">
            <h2 className="text-[16px] font-bold text-[var(--ink-primary)]">{t('admin.usersTitle')}</h2>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
              <Stat value={data.checkins.today} label={t('admin.stat.checkinsToday')} />
              <Stat value={data.checkins.week} label={t('admin.stat.checkins7d')} />
              <Stat value={data.checkins.total} label={t('admin.stat.checkinsTotal')} />
              <Stat value={data.devices_7d} label={t('admin.stat.devices7d')} />
              <Stat value={data.subscriptions.web_push} label={t('admin.stat.subPush')} />
              <Stat value={data.subscriptions.polling} label={t('admin.stat.subPoll')} />
            </div>
          </section>

          {/* activity trends */}
          <section className="paper-card mx-4 mt-4 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[16px] font-bold text-[var(--ink-primary)]">{t('admin.activityTitle')}</h2>
              <div className="flex shrink-0 rounded-[10px] bg-[var(--paper-inset)] p-[2px] text-[12px] font-semibold">
                {([7, 30, 90] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setActDays(d)}
                    className={`rounded-[8px] border px-2.5 py-1 tabular-nums transition-colors ${
                      actDays === d
                        ? 'border-[var(--hairline)] bg-[var(--paper-card)] text-[var(--ink-primary)]'
                        : 'border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                    }`}
                  >
                    {t(d === 7 ? 'admin.activity7' : d === 30 ? 'admin.activity30' : 'admin.activity90')}
                  </button>
                ))}
              </div>
            </div>
            {!activity ? (
              <p className="mt-3 text-center text-[13px] text-[var(--ink-secondary)]">{t('common.loading')}</p>
            ) : (
              <>
                <h3 className="mt-3 text-[13px] font-semibold text-[var(--ink-secondary)]">
                  {t('admin.dauTitle')}
                </h3>
                <div className="mt-2 flex h-14 items-end gap-[2px]">
                  {(() => {
                    const dauMax = Math.max(1, ...activity.dau.map((x) => x.devices));
                    return activity.dau.map((d) => (
                      <div key={d.date} className="flex-1" title={`${d.date}: ${d.devices}`}>
                        <div
                          className="w-full rounded-[2px] bg-[var(--brand-primary)]"
                          style={{ height: `${Math.max(2, (d.devices / dauMax) * 52)}px` }}
                        />
                      </div>
                    ));
                  })()}
                </div>
                <div className="mt-1 flex justify-between text-[12px] tabular-nums text-[var(--ink-secondary)]">
                  <span>{activity.dau[0]?.date.slice(5)}</span>
                  <span>{activity.dau[activity.dau.length - 1]?.date.slice(5)}</span>
                </div>

                <h3 className="mt-4 text-[13px] font-semibold text-[var(--ink-secondary)]">
                  {t('admin.hourTitle')}
                </h3>
                <div className="mt-2 flex h-10 items-end gap-[1px]">
                  {(() => {
                    const hourMax = Math.max(1, ...activity.reports_by_hour);
                    return activity.reports_by_hour.map((c, h) => (
                      <div key={h} className="flex-1" title={`${h}:00 · ${c}`}>
                        <div
                          className="w-full rounded-[2px] bg-[var(--sem-radar)]"
                          style={{ height: `${Math.max(1, (c / hourMax) * 32)}px` }}
                        />
                      </div>
                    ));
                  })()}
                </div>
                <div className="mt-1 flex justify-between text-[12px] tabular-nums text-[var(--ink-secondary)]">
                  <span>00</span><span>12</span><span>23</span>
                </div>

                <div className="mt-3 grid grid-cols-3 gap-2">
                  <Stat value={activity.funnel.total} label={t('admin.funnelTotal')} />
                  <Stat value={activity.funnel.accepted} label={t('admin.stat.accepted')} tone="text-[var(--sem-go)]" />
                  <Stat value={activity.subscriptions.created} label={t('admin.subsCreated')} />
                </div>
              </>
            )}
          </section>

          {/* database */}
          <section className="paper-card mx-4 mt-4 p-4">
            <h2 className="text-[16px] font-bold text-[var(--ink-primary)]">{t('admin.dbTitle')}</h2>
            {data.db.error ? (
              <p className="mt-2 text-[13px] text-[var(--sem-danger)]">{t('admin.dbUnavailable')}</p>
            ) : (
              <>
                <p className="mt-0.5 text-[12px] leading-relaxed text-[var(--ink-secondary)]">
                  {t('admin.dbNote')}
                </p>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px] tabular-nums text-[var(--ink-secondary)]">
                  <span>{t('admin.dbSize', { v: data.db.db_size_mb ?? '—' })}</span>
                  {typeof data.db.db_file_created_at === 'string' && (
                    <span>{t('admin.dbCreated', { t: data.db.db_file_created_at.slice(0, 16).replace('T', ' ') })}</span>
                  )}
                  {typeof data.db.latest_observation === 'string' && (
                    <span>{t('admin.latestObservation', { t: data.db.latest_observation.slice(11, 16) })}</span>
                  )}
                </div>
                <div className="mt-3 grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-2">
                  {DB_TABLES.map(([k, key]) => (
                    <div key={k} className="flex items-baseline justify-between border-b border-[var(--hairline)] pb-1.5">
                      <span className="text-[12px] text-[var(--ink-secondary)]">{t(key)}</span>
                      <span className="text-[13px] font-semibold tabular-nums text-[var(--ink-primary)]">
                        {typeof data.db[k] === 'number' ? (data.db[k] as number).toLocaleString() : data.db[k] ?? '—'}
                      </span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </section>
        </>
      )}
    </div>
  );
}
