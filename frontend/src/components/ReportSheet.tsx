import { useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import BottomDrawer from './BottomDrawer';
import Icon from './Icon';
import RecentReports from './RecentReports';
import { serverMsg, useLang } from '../i18n';
import type { TKey } from '../i18n';
import type { Court } from '../types';

/**
 * Crowdsourced ground-truth report action card + Vaul-style BottomDrawer
 * (Plan A: light-paper, emil-interaction-craft, hallmark-design):
 * - Inline .paper-card with var(--brand-primary) trigger (min-h-11) + inline RecentReports.
 * - Trigger opens BottomDrawer with 4 spacious intensity cards (min-h-[64px], >= 12px).
 */
const INTENSITIES = [
  { key: 'none', labelKey: 'intensity.none', icon: 'sun', tone: 'text-[var(--sem-go)]' },
  { key: 'light', labelKey: 'intensity.light', icon: 'drizzle', tone: 'text-[var(--sem-radar)]' },
  { key: 'moderate', labelKey: 'intensity.moderate', icon: 'rain', tone: 'text-[var(--sem-radar)]' },
  { key: 'heavy', labelKey: 'intensity.heavy', icon: 'storm', tone: 'text-[var(--sem-danger)]' },
] as const;

function getPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('NO_GEO'));
      return;
    }
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: true,
      timeout: 15000,
      maximumAge: 60000,
    });
  });
}

export default function ReportSheet({ court }: { court: Court }) {
  const { t } = useLang();
  const [status, setStatus] = useState<{ cooldown_remaining_sec: number } | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [messageTone, setMessageTone] = useState<'ok' | 'err'>('ok');

  const countdown = (sec: number): string => {
    if (sec <= 0) return '';
    const m = Math.ceil(sec / 60);
    return m >= 60
      ? t('report.hours', { h: Math.floor(m / 60), m: m % 60 })
      : t('report.minutes', { m });
  };

  const refreshStatus = () => {
    api.reportStatus(court.id)
      .then(setStatus)
      .catch(() => setStatus(null));
  };

  useEffect(() => {
    refreshStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [court.id]);

  const cooldown = status?.cooldown_remaining_sec ?? 0;

  const submit = async (intensity: string) => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const pos = await getPosition();
      const result = await api.submitReport({
        court_id: court.id,
        intensity,
        lat: pos.coords.latitude,
        lon: pos.coords.longitude,
        accuracy_m: pos.coords.accuracy ?? null,
      });
      setMessage(t('report.ok', { t: countdown(result.cooldown_remaining_sec) }));
      setMessageTone('ok');
      setOpen(false);
      refreshStatus();
    } catch (err) {
      if (err instanceof ApiError) {
        setMessage(serverMsg(err.message, t));
      } else if (err instanceof GeolocationPositionError || (err instanceof Error && err.message === 'NO_GEO')) {
        setMessage(t('report.geoFail'));
      } else {
        setMessage(String((err as Error).message ?? err));
      }
      setMessageTone('err');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="paper-card mx-4 mt-3 p-4">
      <h2 className="text-[15px] font-bold tracking-normal text-[var(--ink-primary)]">{t('report.title')}</h2>
      <p className="mt-1 text-[12px] leading-relaxed text-[var(--ink-secondary)]">
        {t('report.note')}
        {cooldown > 0 && (
          <span className="ml-1 font-semibold tabular-nums text-[var(--ink-primary)]">
            {t('report.cooldownLeft', { t: countdown(cooldown) })}
          </span>
        )}
      </p>
      <button
        type="button"
        onClick={() => {
          setMessage(null);
          setOpen(true);
        }}
        disabled={cooldown > 0}
        className="mt-3 min-h-11 w-full rounded-[10px] bg-[var(--brand-primary)] px-4 text-[15px] font-semibold text-white transition-colors hover:bg-[var(--brand-primary-hover)] disabled:cursor-not-allowed disabled:bg-[var(--paper-inset)] disabled:text-[var(--ink-muted)]"
      >
        {cooldown > 0 ? t('report.cooling') : t('report.cta')}
      </button>

      <RecentReports courtId={court.id} />

      {message && (
        <p
          role="status"
          className={`mt-2.5 text-[12px] leading-relaxed ${
            messageTone === 'ok' ? 'font-medium text-[var(--sem-go)]' : 'font-medium text-[var(--sem-danger)]'
          }`}
        >
          {message}
        </p>
      )}

      <BottomDrawer open={open} onClose={() => setOpen(false)} titleId="report-drawer-title">
        <div>
          <h3 id="report-drawer-title" className="pr-11 text-[17px] font-bold text-[var(--ink-primary)]">
            {t('report.cta')}
          </h3>
          <p className="mt-1 text-[12px] leading-relaxed text-[var(--ink-secondary)]">
            {t('report.note')}
          </p>
          <div className="mt-3.5 grid grid-cols-2 gap-2.5">
            {INTENSITIES.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => submit(item.key)}
                disabled={busy}
                className="flex min-h-[64px] flex-col items-center justify-center gap-1.5 rounded-[10px] border border-[var(--hairline)] bg-[var(--paper-inset)] px-3 py-3 text-[13px] font-semibold text-[var(--ink-primary)] transition-colors hover:border-[var(--hairline-strong)] hover:bg-[var(--paper-hover)] disabled:opacity-50"
              >
                <Icon name={item.icon} className={`h-5 w-5 ${item.tone}`} strokeWidth={1.8} />
                <span>{t(item.labelKey as TKey)}</span>
              </button>
            ))}
          </div>
          {message && messageTone === 'err' && (
            <p role="alert" className="mt-3 text-[12px] leading-relaxed text-[var(--sem-danger)]">
              {message}
            </p>
          )}
        </div>
      </BottomDrawer>
    </section>
  );
}
