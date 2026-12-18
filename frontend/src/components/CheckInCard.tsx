import { useState } from 'react';
import { api } from '../api';
import Icon from './Icon';
import { serverMsg, useLang } from '../i18n';
import type { Court } from '../types';

/**
 * Personal session check-in card (Plan A: light-paper, hallmark-design):
 * - L1 .paper-card with var(--brand-primary) CTA (min-h-11) and bg-[var(--paper-inset)] duration pills (min-h-11).
 */
export default function CheckInCard({ court }: { court: Court }) {
  const { t } = useLang();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [tone, setTone] = useState<'ok' | 'err'>('ok');

  const durations = [
    { h: 0.5, label: t('check.half') },
    { h: 1, label: t('check.one') },
    { h: 2, label: t('check.two') },
  ];

  const submit = async (h: number) => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      await api.checkin(court.id, h);
      setMessage(t('check.done'));
      setTone('ok');
      setOpen(false);
    } catch (err) {
      setMessage(serverMsg(String((err as Error).message ?? err), t));
      setTone('err');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="paper-card mx-4 mt-3 p-4">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[15px] font-bold tracking-normal text-[var(--ink-primary)]">{t('check.title')}</h2>
          <p className="mt-1 text-[12px] leading-relaxed text-[var(--ink-secondary)]">
            {t('check.note')}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-[10px] bg-[var(--brand-primary)] px-4 text-[13px] font-semibold text-white transition-colors hover:bg-[var(--brand-primary-hover)]"
        >
          <Icon name="ball" className="h-4 w-4" />
          <span>{t('check.cta')}</span>
        </button>
      </div>

      {open && (
        <div className="mt-3 grid grid-cols-3 gap-2">
          {durations.map((d) => (
            <button
              key={d.h}
              type="button"
              onClick={() => submit(d.h)}
              disabled={busy}
              className="min-h-11 rounded-[10px] border border-[var(--hairline)] bg-[var(--paper-inset)] px-2 text-[13px] font-semibold tabular-nums text-[var(--ink-primary)] transition-colors hover:border-[var(--hairline-strong)] hover:bg-[var(--paper-hover)] disabled:opacity-50"
            >
              {d.label}
            </button>
          ))}
        </div>
      )}

      {message && (
        <p
          role="status"
          className={`mt-2.5 text-[12px] font-medium leading-relaxed ${
            tone === 'ok' ? 'text-[var(--sem-go)]' : 'text-[var(--sem-danger)]'
          }`}
        >
          {message}
        </p>
      )}
    </section>
  );
}
