import { useEffect, useState } from 'react';
import { api } from '../api';
import type { Reminder } from '../types';
import { useLang } from '../i18n';
import Icon from './Icon';
import { reminderCopy } from './reminder-copy';

interface Toast extends Reminder {
  id: string;
}

// Older API responses have no status field. Missing PoP with no positive
// radar signal has always meant unknown, never evidence of a dry session.
function unknownRisk(reminder: Reminder): boolean {
  return reminder.risk_status === 'unknown' || (!reminder.risky && reminder.pop == null);
}

/** Polls for due polling-mode reminders (fallback when Web Push is
 * unavailable) and shows them as a system notification when possible,
 * otherwise as an in-page banner. Mounted once at the app root. */
export default function ReminderPoller() {
  const { t, lang } = useLang();
  const copy = reminderCopy(lang);
  const [toasts, setToasts] = useState<Toast[]>([]);

  useEffect(() => {
    const nameOf = (r: Reminder) =>
      lang === 'en' ? (r.court_name_en ?? r.court_name)
        : lang === 'hant' ? (r.court_name_tc ?? r.court_name) : r.court_name;

    const deliver = (r: Reminder) => {
      const body = unknownRisk(r) ? copy.unknown : r.risky
        ? r.pop == null ? copy.radarRain : t('remind.riskyBody', { p: r.pop })
        : copy.dry;
      const text = `${nameOf(r)} · ${r.play_hhmm} — ${body}`;
      if ('Notification' in window && Notification.permission === 'granted') {
        try {
          const n = new Notification(t('remind.title'), { body: text, icon: '/icon.svg' });
          n.onclick = () => {
            window.focus();
            window.location.href = `/courts/${r.court_id}`;
          };
          return;
        } catch {
          /* fall through to banner */
        }
      }
      setToasts((prev) => [...prev, { ...r, id: crypto.randomUUID() }]);
    };

    const tick = () => {
      api.checkReminders()
        .then((res) => res.reminders.forEach(deliver))
        .catch(() => { /* server unreachable; retry next tick */ });
    };
    const id = setInterval(tick, 60_000);
    void tick();
    return () => clearInterval(id);
    // rebuild the closure when the language changes so new toasts use it
  }, [lang, t]);

  useEffect(() => {
    if (toasts.length === 0) return;
    const timer = setTimeout(
      () => setToasts((prev) => prev.slice(1)), 60_000);
    return () => clearTimeout(timer);
  }, [toasts]);

  if (toasts.length === 0) return null;

  return (
    <div className="fixed inset-x-4 bottom-4 z-50 mx-auto max-w-lg space-y-2">
      {toasts.map((tm) => {
        const isUnknown = unknownRisk(tm);
        const isCaution = tm.risky || isUnknown;
        const statusIcon = isUnknown ? 'clock' : tm.risky ? 'rain' : 'sun';
        const statusBody = isUnknown
          ? copy.unknown
          : tm.risky
            ? tm.pop == null ? copy.radarRain : t('remind.riskyBody', { p: tm.pop })
            : copy.dry;

        return (
          <div
            key={tm.id}
            className={`paper-card border-l-[3px] p-3.5 shadow-[0_8px_24px_rgba(22,26,23,0.12)] ${
              isCaution
                ? 'border-l-[var(--sem-caution)]'
                : 'border-l-[var(--sem-go)]'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-[13px] font-semibold tabular-nums text-[var(--ink-primary)]">
                  <Icon
                    name={statusIcon}
                    className={`h-4 w-4 shrink-0 ${
                      isCaution ? 'text-[var(--sem-caution)]' : 'text-[var(--sem-go)]'
                    }`}
                  />
                  <span>{t('remind.banner', { hhmm: tm.play_hhmm })}</span>
                </div>
                <div className="mt-1 text-[12px] text-[var(--ink-secondary)]">
                  {lang === 'en'
                    ? tm.court_name_en ?? tm.court_name
                    : lang === 'hant'
                      ? tm.court_name_tc ?? tm.court_name
                      : tm.court_name}
                </div>
                <div
                  className={`mt-0.5 text-[12px] font-medium tabular-nums ${
                    isCaution ? 'text-[var(--sem-caution)]' : 'text-[var(--sem-go)]'
                  }`}
                >
                  {statusBody}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setToasts((prev) => prev.filter((x) => x.id !== tm.id))}
                className="-mr-1 -mt-1 flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-[10px] text-[var(--ink-secondary)] transition-colors hover:bg-[var(--paper-inset)] hover:text-[var(--ink-primary)]"
                aria-label={t('remind.close')}
              >
                <Icon name="x" className="h-4 w-4" />
              </button>
            </div>
            <a
              href={`/courts/${tm.court_id}`}
              className="mt-1.5 inline-flex min-h-11 items-center text-[12px] font-semibold text-[var(--brand-primary)] underline underline-offset-2"
            >
              {t('remind.view')}
            </a>
          </div>
        );
      })}
    </div>
  );
}
