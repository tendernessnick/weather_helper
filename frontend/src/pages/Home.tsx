/* Plan A ("Court Paper & Swiss Telemetry") — migrated from:
 * light-paper, diagram-design, hallmark-design, ai-content-slop */
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { hkTimestamp } from '../utils/hkTime';
import Icon from '../components/Icon';
import { courtName, useLang } from '../i18n';
import type { TKey } from '../i18n';
import type { CourtListItem, LatestReport } from '../types';

const INTENSITY_ICON: Record<string, string> = {
  none: 'sun', light: 'drizzle', moderate: 'rain', heavy: 'storm',
};
const INTENSITY_KEY: Record<string, TKey> = {
  none: 'intensity.none', light: 'intensity.light',
  moderate: 'intensity.moderate', heavy: 'intensity.heavy',
};

const STEPS: { num: string; title: TKey; body: TKey }[] = [
  { num: '01', title: 'home.step1Title', body: 'home.step1Body' },
  { num: '02', title: 'home.step2Title', body: 'home.step2Body' },
  { num: '03', title: 'home.step3Title', body: 'home.step3Body' },
];

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div className="rounded-[10px] bg-[var(--paper-inset)] p-3">
      <div className="text-[22px] font-bold leading-tight tabular-nums text-[var(--ink-primary)]">
        {value}
      </div>
      <div className="mt-1 text-[12px] leading-snug text-[var(--ink-secondary)]">
        {label}
      </div>
    </div>
  );
}

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * rad) / 2) ** 2
    + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lon2 - lon1) * rad) / 2) ** 2;
  return 6371000 * 2 * Math.asin(Math.sqrt(a));
}

export default function Home() {
  const { t, lang } = useLang();
  const navigate = useNavigate();
  const [stats, setStats] = useState<{
    courts: string; reports: string; checkins: string; median: string;
  } | null>(null);
  const [pulse, setPulse] = useState<LatestReport[] | null>(null);
  const [locating, setLocating] = useState(false);
  const [locateHint, setLocateHint] = useState<string | null>(null);

  useEffect(() => {
    api.health()
      .then((h) => {
        const db = h.db ?? {};
        setStats((s) => ({
          ...(s ?? { median: '—' }),
          courts: String(db.courts ?? '—'),
          reports: String(db.user_reports_total ?? '—'),
          checkins: String(db.checkins ?? '—'),
        }));
      })
      .catch(() => setStats((s) => s ?? { courts: '—', reports: '—', checkins: '—', median: '—' }));
    api.best()
      .then((b) => setStats((s) => ({
        ...(s ?? { courts: '—', reports: '—', checkins: '—' }),
        median: b.city_median_pop != null ? `${b.city_median_pop}%` : '—',
      })))
      .catch(() => { /* keep placeholder */ });
    api.latestReports(5)
      .then((r) => setPulse(r.reports))
      .catch(() => setPulse([]));
  }, []);

  /** "I'm at a court now": locate → nearest court → its detail page, where the
   *  report card sits right under the nowcast. Falls back to the list. */
  const goToNearest = () => {
    if (locating) return;
    if (!navigator.geolocation) {
      navigate('/courts');
      return;
    }
    setLocating(true);
    setLocateHint(null);
    navigator.geolocation.getCurrentPosition(async (pos) => {
      try {
        const { latitude: lat, longitude: lon } = pos.coords;
        const { courts } = await api.courts('', '');
        if (!courts.length) throw new Error('No courts available');
        const nearest = (courts as CourtListItem[]).reduce((best, c) =>
          haversineMeters(lat, lon, c.lat, c.lon)
          < haversineMeters(lat, lon, best.lat, best.lon) ? c : best);
        navigate(`/courts/${nearest.id}`);
      } catch {
        setLocating(false);
        setLocateHint(t('home.geoFail'));
      }
    }, () => {
      setLocating(false);
      setLocateHint(t('home.geoFail'));
      setTimeout(() => setLocateHint(null), 4000);
      navigate('/courts');
    }, { enableHighAccuracy: true, timeout: 12_000, maximumAge: 60_000 });
  };

  const timeAgo = (iso: string): string => {
    const min = Math.max(1, Math.round((Date.now() - hkTimestamp(iso)) / 60000));
    return min < 60
      ? t('recent.ago', { m: min })
      : t('recent.agoH', { h: Math.floor(min / 60) });
  };

  return (
    <div className="pb-4">
      {/* hero */}
      <div className="px-6 pb-3 pt-10 text-center">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-[16px] bg-[var(--brand-primary)] text-[var(--accent-court)]">
          <Icon name="ball" className="h-8 w-8" strokeWidth={1.7} />
        </span>
        <h1 className="display-tight mt-4 text-[26px] font-bold leading-tight text-[var(--ink-primary)] sm:text-[32px]">
          {t('home.heroTitle')}
        </h1>
        <p className="mx-auto mt-2 max-w-[360px] text-[14px] leading-relaxed text-[var(--ink-secondary)] [text-wrap:balance]">
          {t('home.heroSub')}
        </p>

        <div className="mx-auto mt-5 max-w-[340px] space-y-2.5">
          <Link
            to="/courts"
            className="flex min-h-11 items-center justify-center rounded-[10px] bg-[var(--brand-primary)] px-5 py-2.5 text-[15px] font-semibold text-white transition-colors hover:bg-[var(--brand-primary-hover)] active:bg-[var(--brand-primary-hover)]"
          >
            {t('home.ctaCourts')} →
          </Link>
          <button
            type="button"
            onClick={goToNearest}
            disabled={locating}
            className="flex min-h-11 w-full items-center justify-center rounded-[10px] border border-[var(--hairline-strong)] bg-[var(--paper-card)] px-5 py-2.5 text-[15px] font-semibold text-[var(--brand-primary)] transition-colors hover:bg-[var(--paper-inset)] active:bg-[var(--paper-hover)] disabled:opacity-60"
          >
            {locating ? t('home.locating') : t('home.ctaReport')}
          </button>
        </div>

        <p className="mx-auto mt-3 max-w-[340px] text-[12px] leading-relaxed text-[var(--ink-secondary)]">
          {t('home.callTitle')}
        </p>

        {locateHint && (
          <p className="mt-2 text-center text-[12px] font-medium text-[var(--sem-caution-ink)]">
            {locateHint}
          </p>
        )}
      </div>

      {/* live telemetry */}
      {stats && (
        <section className="paper-card mx-4 mt-4 p-4">
          <div className="grid grid-cols-2 gap-2.5">
            <Stat value={stats.courts} label={t('home.statCourts')} />
            <Stat value={stats.median} label={t('home.statMedian')} />
            <Stat value={stats.reports} label={t('home.statReports')} />
            <Stat value={stats.checkins} label={t('home.statCheckins')} />
          </div>
        </section>
      )}

      {/* 3-step explainer */}
      <section className="paper-card mx-4 mt-4 p-4">
        <h2 className="text-[15px] font-bold text-[var(--ink-primary)]">{t('home.whatTitle')}</h2>
        <div className="mt-2 divide-y divide-[var(--hairline)]">
          {STEPS.map((s) => (
            <div key={s.num} className="flex items-start gap-3 py-3 first:pt-2 last:pb-1">
              <span className="mt-0.5 flex h-7 w-8 shrink-0 items-center justify-center rounded-[6px] bg-[var(--paper-inset)] font-mono text-[12px] font-semibold tabular-nums text-[var(--brand-primary)]">
                {s.num}
              </span>
              <div className="min-w-0">
                <p className="text-[14px] font-semibold text-[var(--ink-primary)]">
                  {t(s.title).replace(/^[①②③]\s*/, '')}
                </p>
                <p className="mt-0.5 text-[13px] leading-relaxed text-[var(--ink-secondary)]">
                  {t(s.body)}
                </p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* community pulse */}
      <section className="paper-card mx-4 mt-4 p-4">
        <h2 className="text-[15px] font-bold text-[var(--ink-primary)]">{t('home.pulseTitle')}</h2>
        {pulse === null ? (
          <p className="mt-3 text-center text-[13px] text-[var(--ink-secondary)]">{t('common.loading')}</p>
        ) : pulse.length === 0 ? (
          <p className="mt-2.5 flex items-center gap-1.5 text-[13px] leading-relaxed text-[var(--ink-secondary)]">
            <Icon name="people" className="h-4 w-4 shrink-0 text-[var(--ink-secondary)]" />
            <span>{t('home.pulseEmpty')}</span>
          </p>
        ) : (
          <ul className="mt-2 divide-y divide-[var(--hairline)]">
            {pulse.map((r) => (
              <li key={`${r.court_id}-${r.created_at}`}>
                <Link
                  to={`/courts/${r.court_id}`}
                  className="-mx-1.5 flex items-center gap-2.5 rounded-[10px] px-1.5 py-2.5 transition-colors hover:bg-[var(--paper-inset)]"
                >
                  <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] ${
                      r.was_raining
                        ? 'bg-[var(--sem-radar-tint)] text-[var(--sem-radar)]'
                        : 'bg-[var(--sem-go-tint)] text-[var(--sem-go)]'
                    }`}
                  >
                    <Icon name={INTENSITY_ICON[r.intensity] ?? 'sun'} className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[14px] font-medium text-[var(--ink-primary)]">
                      {courtName(
                        { name_sc: r.court_name_sc, name_tc: r.court_name_tc, name_en: r.court_name_en },
                        lang,
                      )}
                    </div>
                    <div className="text-[12px] tabular-nums text-[var(--ink-secondary)]">
                      {timeAgo(r.created_at)}
                    </div>
                  </div>
                  <span
                    className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[12px] font-medium tabular-nums ${
                      r.was_raining
                        ? 'border-[var(--sem-radar-border)] bg-[var(--sem-radar-tint)] text-[var(--sem-radar)]'
                        : 'border-[var(--sem-go-border)] bg-[var(--sem-go-tint)] text-[var(--sem-go)]'
                    }`}
                  >
                    {t(INTENSITY_KEY[r.intensity] ?? 'intensity.none')}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
