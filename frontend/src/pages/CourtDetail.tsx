import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import type {
  CalibrationInfo, Court, CourtScores, LightningInfo,
  WeatherResponse,
} from '../types';
import NowcastStrip from '../components/NowcastStrip';
import HourlyBars from '../components/HourlyBars';
import ScoreCard from '../components/ScoreCard';
import ReportSheet from '../components/ReportSheet';
import SubscribeBox from '../components/SubscribeBox';
import PersistenceCard from '../components/PersistenceCard';
import CheckInCard from '../components/CheckInCard';
import FeedbackSheet from '../components/FeedbackSheet';
import FavoriteButton from '../components/FavoriteButton';
import PlayPlanner from '../components/PlayPlanner';
import Icon from '../components/Icon';
import { comfortNote, courtName, districtName, hintLines, useLang } from '../i18n';
import type { TKey } from '../i18n';
import { detailCopy } from '../detail-copy';
import { hkFormat } from '../utils/hkTime';

/**
 * Court detail inverted-pyramid view
 * (Plan A: light-paper, diagram-design, editorial-type-trio, hallmark-design):
 * 1. Compact Venue Header + Collapsible Metadata Bar (<details>)
 * 2. Active Warnings & Safety Alerts (warnings, lightning, heat comfort, microclimate)
 * 3. PlayPlanner + NowcastStrip on the first screen
 * 4. ReportSheet + HourlyBars + Calibration + Persistence + ScoreCard + CheckIn + SubscribeBox
 */

/** Heat advisory when any of the next 6 hours is poor/severe comfort. */
function ComfortBanner({ weather }: { weather: WeatherResponse }) {
  const { t } = useLang();
  const hours = weather.hourly.slice(0, 6);
  const worst = hours.find((h) => h.comfort?.level === 'severe')
    ?? hours.find((h) => h.comfort?.level === 'poor');
  if (!worst?.comfort) return null;
  const hh = hkFormat(worst.hour, { hour: '2-digit', hourCycle: 'h23' });
  const severe = worst.comfort.level === 'severe';
  return (
    <div
      className={`paper-card mx-4 mt-3 flex items-start gap-2.5 border-l-[3px] p-3.5 ${
        severe
          ? 'border-l-[var(--sem-danger)] bg-[var(--sem-danger-tint)]'
          : 'border-l-[var(--sem-caution)] bg-[var(--sem-caution-tint)]'
      }`}
    >
      <Icon
        name="sun"
        className={`mt-0.5 h-5 w-5 shrink-0 ${severe ? 'text-[var(--sem-danger)]' : 'text-[var(--sem-caution)]'}`}
      />
      <div className="min-w-0">
        <p className={`text-[13px] font-bold tabular-nums ${severe ? 'text-[var(--sem-danger-ink)]' : 'text-[var(--sem-caution-ink)]'}`}>
          {severe ? t('comfort.heatSevere') : t('comfort.heatPoor')} {t('comfort.heatPeak', { hh })}
        </p>
        <p className="mt-1 text-[12px] leading-relaxed tabular-nums text-[var(--ink-primary)]">
          {comfortNote(t, worst.comfort.level, worst.apparent_temp, worst.wind_kmh)}。{t('comfort.heatAdvice')}
        </p>
      </div>
    </div>
  );
}

/** Lightning warning when the past hour saw cloud-to-ground flashes in the
 *  court's region. Safety-first: danger red, before play advice. */
function LightningBanner({ lightning }: { lightning: LightningInfo }) {
  const { t } = useLang();
  if (lightning.cg_count <= 0) return null;
  return (
    <div className="paper-card mx-4 mt-3 flex items-start gap-2.5 border-l-[3px] border-l-[var(--sem-danger)] bg-[var(--sem-danger-tint)] p-3.5">
      <Icon name="bolt" className="mt-0.5 h-5 w-5 shrink-0 text-[var(--sem-danger)]" />
      <div className="min-w-0">
        <p className="text-[13px] font-bold text-[var(--sem-danger-ink)]">{t('lightning.title')}</p>
        <p className="mt-1 text-[12px] leading-relaxed tabular-nums text-[var(--ink-primary)]">
          {t('lightning.body', {
            region: t(`lightning.r.${lightning.region}` as TKey),
            n: lightning.cg_count,
          })}
        </p>
      </div>
    </div>
  );
}

export default function CourtDetail() {
  const { t, lang } = useLang();
  const { id } = useParams<{ id: string }>();
  const [court, setCourt] = useState<Court | null>(null);
  const [scores, setScores] = useState<CourtScores | null>(null);
  const [weather, setWeather] = useState<WeatherResponse | null>(null);
  const [calibration, setCalibration] = useState<CalibrationInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [fbOpen, setFbOpen] = useState(false);
  const [reload, setReload] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') setReload((value) => value + 1); };
    const timer = window.setInterval(refresh, 5 * 60 * 1000);
    document.addEventListener('visibilitychange', refresh);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
  }, []);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 20000);
    setError(null);
    setNotFound(false);
    setRefreshing(true);
    Promise.all([
      fetch(`/api/courts/${encodeURIComponent(id)}`, { signal: controller.signal }).then((r) => {
        if (r.status === 404) throw new Error('NOT_FOUND');
        if (!r.ok) throw new Error(`request failed (${r.status})`);
        return r.json();
      }),
      api.courtWeather(id),
      api.courtCalibration(id).catch(() => null),
    ])
      .then(([courtData, weatherData, calib]) => {
        if (cancelled) return;
        setCourt(courtData);
        setScores(courtData.scores);
        setWeather(weatherData);
        setCalibration(calib);
      })
      .catch((err) => {
        if (cancelled) return;
        if (err instanceof Error && err.message === 'NOT_FOUND') setNotFound(true);
        else setError(String(err.message ?? err));
      })
      .finally(() => { clearTimeout(timeout); if (!cancelled) setRefreshing(false); });
    return () => { cancelled = true; clearTimeout(timeout); controller.abort(); };
  }, [id, reload]);

  if (notFound) {
    return (
      <div className="paper-card mx-4 mt-4 p-6 text-center text-[14px] text-[var(--ink-secondary)]">
        {t('detail.notFound')}
        <Link to="/courts" className="font-semibold text-[var(--brand-primary)] underline underline-offset-2">
          {t('detail.backList')}
        </Link>
      </div>
    );
  }
  if (error && (!court || court.id !== id || !weather)) {
    return (
      <div role="alert" className="paper-card mx-4 mt-4 border-l-[3px] border-l-[var(--sem-danger)] p-6 text-center">
        <h1 className="text-[18px] font-bold text-[var(--ink-primary)]">{detailCopy(lang, 'detailFailed')}</h1>
        <p className="mt-2 break-words text-[13px] text-[var(--ink-secondary)]">{error}</p>
        <button
          type="button"
          onClick={() => setReload((value) => value + 1)}
          className="mt-4 min-h-11 rounded-[10px] bg-[var(--brand-primary)] px-5 text-[14px] font-semibold text-white transition-colors hover:bg-[var(--brand-primary-hover)]"
        >
          {detailCopy(lang, 'retry')}
        </button>
      </div>
    );
  }
  if (!court || court.id !== id || !weather) {
    return (
      <div role="status" className="p-8 text-center text-[14px] text-[var(--ink-secondary)]">
        {t('common.loading')}
      </div>
    );
  }

  const temp = weather.current?.temperature?.data
    ?.find((tm) => tm.place === 'Hong Kong Observatory')?.value;
  const humidity = weather.current?.humidity?.data?.[0]?.value;
  const uv = weather.current?.uvindex?.data?.[0]?.value;
  const microclimate = calibration?.divergence?.microclimate;
  const district = districtName(court.district_tc, court.district_en, lang);

  return (
    <div>
      {/* 1. Compact Venue Header + Collapsible Metadata Bar */}
      <section className="paper-card mx-4 mt-4 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link
            to="/courts"
            className="inline-flex min-h-11 items-center gap-1 rounded-[10px] px-1.5 text-[13px] font-semibold text-[var(--brand-primary)] transition-colors hover:bg-[var(--brand-primary-tint)]"
          >
            ← {t('detail.backList')}
          </Link>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={refreshing}
              onClick={() => setReload((value) => value + 1)}
              className="min-h-11 rounded-[10px] border border-[var(--hairline-strong)] bg-[var(--paper-card)] px-3 text-[12px] font-semibold text-[var(--ink-primary)] transition-colors hover:bg-[var(--paper-inset)] disabled:opacity-60"
            >
              {detailCopy(lang, refreshing ? 'refreshing' : 'refresh')}
            </button>
            <FavoriteButton courtId={court.id} />
          </div>
        </div>

        <h1 className="display-tight mt-2 min-w-0 text-[22px] font-bold leading-snug tracking-normal text-[var(--ink-primary)] sm:text-[25px]">
          {courtName(court, lang)}
        </h1>
        <p className="mt-0.5 text-[12px] text-[var(--ink-secondary)]">
          {lang === 'en' ? `${court.name_tc} · ${court.name_sc}` : `${court.name_tc} · ${court.name_en}`}
        </p>

        {(temp !== undefined || humidity !== undefined) && (
          <p className="mt-2 text-[12px] font-medium tabular-nums text-[var(--ink-secondary)]">
            {t('detail.now', { t: temp ?? '—', h: humidity ?? '—' })}
            {uv != null && ` · UV ${uv}`}
          </p>
        )}

        <details className="group mt-2.5 border-t border-[var(--hairline)] pt-1">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-[8px] px-1 text-[12px] tabular-nums text-[var(--ink-secondary)] transition-colors hover:text-[var(--ink-primary)] [&::-webkit-details-marker]:hidden">
            <span className="min-w-0 leading-relaxed">
              {district} · {court.court_no || '—'} · {court.opening_hours || '—'}
            </span>
            <span className="inline-flex shrink-0 items-center gap-1 font-medium text-[var(--ink-primary)]">
              <span>{t('detail.venueInfo')}</span>
              <Icon
                name="chevron"
                className="h-4 w-4 text-[var(--ink-secondary)] transition-transform group-open:rotate-90"
              />
            </span>
          </summary>
          <div className="mt-1 space-y-2 border-t border-[var(--hairline)] pt-2.5 text-[12px] text-[var(--ink-primary)]">
            <p className="flex items-start gap-2 leading-relaxed">
              <Icon name="pin" className="mt-0.5 h-4 w-4 shrink-0 text-[var(--ink-secondary)]" />
              <span>{lang === 'en' ? (court.address_en || court.address_tc) : (court.address_tc || court.address_en)}</span>
            </p>
            {court.phone && (
              <p className="flex items-center gap-2">
                <Icon name="phone" className="h-4 w-4 shrink-0 text-[var(--ink-secondary)]" />
                <a
                  href={`tel:${court.phone.replace(/\s+/g, '')}`}
                  className="inline-flex min-h-11 items-center font-medium tabular-nums text-[var(--brand-primary)] underline-offset-2 hover:underline"
                >
                  {court.phone}
                </a>
              </p>
            )}
            <button
              type="button"
              onClick={() => setFbOpen(true)}
              className="inline-flex min-h-11 items-center rounded-[10px] px-1 text-left text-[12px] font-semibold text-[var(--brand-primary)] transition-colors hover:bg-[var(--brand-primary-tint)]"
            >
              {t('fb.entryCourt')}
            </button>
          </div>
        </details>
      </section>

      {error && (
        <p
          role="alert"
          className="paper-card mx-4 mt-3 border-l-[3px] border-l-[var(--sem-caution)] bg-[var(--sem-caution-tint)] p-3 text-[13px] font-medium text-[var(--ink-primary)]"
        >
          {detailCopy(lang, 'refreshFailed')}
        </p>
      )}

      {/* 2. Active Warnings & Safety Alerts */}
      {weather.warnings.length > 0 && (
        <div className="paper-card mx-4 mt-3 flex items-start gap-2.5 border-l-[3px] border-l-[var(--sem-caution)] bg-[var(--sem-caution-tint)] p-3.5">
          <Icon name="warn" className="mt-0.5 h-5 w-5 shrink-0 text-[var(--sem-caution)]" />
          <div className="min-w-0">
            <p className="text-[13px] font-bold text-[var(--sem-caution-ink)]">{t('detail.warnings')}</p>
            <ul className="mt-1 list-inside list-disc text-[12px] leading-relaxed text-[var(--ink-primary)]">
              {weather.warnings.map((w) => <li key={w}>{w}</li>)}
            </ul>
          </div>
        </div>
      )}

      {weather.lightning && <LightningBanner lightning={weather.lightning} />}
      <ComfortBanner weather={weather} />

      {microclimate && (
        <div className="paper-card mx-4 mt-3 flex items-start gap-2.5 border-l-[3px] border-l-[var(--sem-radar)] bg-[var(--sem-radar-tint)] p-3.5">
          <Icon name="people" className="mt-0.5 h-5 w-5 shrink-0 text-[var(--sem-radar)]" />
          <div className="min-w-0">
            <p className="text-[13px] font-bold text-[var(--sem-radar-ink)]">{t('detail.microTitle')}</p>
            <p className="mt-1 text-[12px] leading-relaxed text-[var(--ink-primary)]">
              {t('detail.microBody')}
            </p>
          </div>
        </div>
      )}

      {/* 3 & 4. Playability Decision + 2-Hour Radar on the first screen */}
      <PlayPlanner key={court.id} weather={weather} />
      <NowcastStrip steps={weather.nowcast.steps} fetchedAt={weather.nowcast.fetched_at} freshness={weather.data_status?.nowcast} />

      {/* 5. Crowdsourced ground-truth reporting */}
      <ReportSheet court={court} />

      {/* 6. 48-hour forecast bars */}
      <HourlyBars hourly={weather.hourly} freshness={weather.data_status?.hourly} radarFreshness={weather.data_status?.nowcast} />

      {/* 7. Calibration card */}
      {calibration && calibration.basis && (() => {
        const deltas = calibration.mapping
          .map((m) => (m.official_pct - m.corrected * 100) / 100)
          .filter((d) => Number.isFinite(d));
        const avgDelta = deltas.length ? deltas.reduce((a, b) => a + b, 0) / deltas.length : 0;
        const interpretation = Math.abs(avgDelta) < 0.05
          ? t('detail.calibOk')
          : avgDelta > 0
            ? t('detail.calibHigh', { p: Math.round(avgDelta * 100), hi: Math.round(avgDelta * 100) + 40 })
            : t('detail.calibLow', { p: Math.round(-avgDelta * 100) });
        return (
          <section className="paper-card mx-4 mt-3 p-4">
            <h2 className="text-[15px] font-bold tracking-normal text-[var(--ink-primary)]">{t('detail.calibTitle')}</h2>
            <p className="mt-2 rounded-[10px] border border-[var(--hairline)] bg-[var(--paper-inset)] p-3 text-[12px] font-medium leading-relaxed tabular-nums text-[var(--ink-primary)]">
              {interpretation}
            </p>
            <p className="mt-2 whitespace-pre-line text-[12px] leading-relaxed tabular-nums text-[var(--ink-secondary)]">
              {hintLines(t('detail.calibBasis', {
                basis: calibration.basis === 'court' ? t('detail.basisCourt') : t('detail.basisPooled'),
                n: calibration.n,
              }))}
            </p>
            <div className="mt-2.5 grid grid-cols-5 gap-1.5 text-center text-[12px] tabular-nums">
              {calibration.mapping.map((m) => (
                <div key={m.official_pct} className="rounded-[10px] border border-[var(--hairline)] bg-[var(--paper-inset)] px-1 py-2">
                  <div className="text-[var(--ink-secondary)]">{t('detail.saidPct', { p: m.official_pct })}</div>
                  <div className="mt-0.5 font-bold text-[var(--ink-primary)]">
                    {t('detail.actualPct', { p: Math.round(m.corrected * 100) })}
                  </div>
                </div>
              ))}
            </div>
          </section>
        );
      })()}

      {/* 8. Persistence, Accuracy Scorecard, Check-in, Reminders */}
      {weather.persistence && <PersistenceCard data={weather.persistence} />}
      {scores && <ScoreCard scores={scores} />}
      <CheckInCard court={court} />
      <SubscribeBox court={court} />

      <FeedbackSheet
        open={fbOpen}
        court={court}
        presetCategory="data"
        onClose={() => setFbOpen(false)}
      />
    </div>
  );
}
