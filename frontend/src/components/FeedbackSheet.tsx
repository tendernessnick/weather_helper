import { useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import { serverMsg, useLang } from '../i18n';
import type { TKey } from '../i18n';
import type { Court, FeedbackCategory } from '../types';
import BottomDrawer from './BottomDrawer';
import Icon from './Icon';

const CATEGORIES: { key: FeedbackCategory; labelKey: TKey }[] = [
  { key: 'suggestion', labelKey: 'fb.cat.suggestion' },
  { key: 'bug', labelKey: 'fb.cat.bug' },
  { key: 'data', labelKey: 'fb.cat.data' },
  { key: 'other', labelKey: 'fb.cat.other' },
];

/** Vaul-style bottom-drawer feedback form. Opened from the app footer (general)
 *  or from a court page (with the court pre-attached, category preset to data fix).
 *  Supports both controlled (`open={fbOpen}`) and conditional (`{fbOpen && <FeedbackSheet ... />}`) mounting. */
export default function FeedbackSheet({
  open = true,
  court,
  presetCategory,
  onClose,
}: {
  open?: boolean;
  court?: Court | null;
  presetCategory?: FeedbackCategory;
  onClose: () => void;
}) {
  const { t } = useLang();
  const [category, setCategory] = useState<FeedbackCategory>(presetCategory ?? 'suggestion');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setCategory(presetCategory ?? 'suggestion');
      setMessage('');
      setBusy(false);
      setDone(false);
      setError(null);
    }
  }, [open, presetCategory]);

  const tooShort = message.trim().length < 10;

  const submit = async () => {
    if (busy || tooShort) return;
    setBusy(true);
    setError(null);
    try {
      await api.submitFeedback({
        category,
        message,
        court_id: court?.id ?? null,
        page: court ? `/courts/${court.id}` : window.location.pathname,
      });
      setDone(true);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(serverMsg(err.message, t));
      } else {
        setError(String((err as Error).message ?? err));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomDrawer open={open} onClose={onClose} titleId="feedback-drawer-title">
      {done ? (
        <div className="py-4 text-center">
          <h2 id="feedback-drawer-title" className="sr-only">{t('fb.title')}</h2>
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-[var(--sem-go-border)] bg-[var(--sem-go-tint)] text-[var(--sem-go)]">
            <Icon name="check" className="h-6 w-6" />
          </div>
          <p className="mt-3 text-[14px] font-semibold text-[var(--ink-primary)]">{t('fb.done')}</p>
          <button
            type="button"
            onClick={onClose}
            className="mt-5 min-h-11 w-full rounded-[10px] border border-[var(--hairline-strong)] bg-[var(--paper-inset)] px-4 text-[14px] font-semibold text-[var(--ink-primary)] transition-colors hover:bg-[var(--paper-hover)]"
          >
            {t('fb.close')}
          </button>
        </div>
      ) : (
        <div>
          <h2 id="feedback-drawer-title" className="pr-11 text-[17px] font-bold text-[var(--ink-primary)]">
            {t('fb.title')}
          </h2>
          <p className="mt-1 text-[12px] leading-relaxed text-[var(--ink-secondary)]">
            {t('fb.subtitle')}
          </p>
          {court && (
            <p className="mt-2.5 rounded-[10px] bg-[var(--paper-inset)] px-3 py-2 text-[12px] font-medium text-[var(--ink-primary)]">
              {court.name_tc || court.name_en}
            </p>
          )}

          <div className="mt-3 grid grid-cols-2 gap-2">
            {CATEGORIES.map((c) => {
              const active = category === c.key;
              return (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => setCategory(c.key)}
                  className={`min-h-11 rounded-[10px] border px-3 text-[13px] transition-colors ${
                    active
                      ? 'border-[var(--brand-primary)] bg-[var(--brand-primary-tint)] font-semibold text-[var(--brand-primary)]'
                      : 'border-[var(--hairline)] bg-[var(--paper-inset)] font-medium text-[var(--ink-secondary)] hover:bg-[var(--paper-hover)]'
                  }`}
                >
                  {t(c.labelKey)}
                </button>
              );
            })}
          </div>

          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value.slice(0, 1000))}
            rows={4}
            maxLength={1000}
            placeholder={t('fb.placeholder')}
            className="mt-3 w-full resize-none rounded-[10px] border border-[var(--hairline-strong)] bg-[var(--paper-inset)] px-3 py-2.5 text-[14px] leading-relaxed text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:border-[var(--brand-primary)] focus:outline-none"
          />
          <p className="mt-1 text-right text-[12px] tabular-nums text-[var(--ink-secondary)]">
            {t('fb.count', { n: message.length })}
          </p>

          {error && (
            <p role="alert" className="mt-1.5 text-[12px] leading-relaxed text-[var(--sem-danger)]">
              {error}
            </p>
          )}

          <button
            type="button"
            onClick={submit}
            disabled={busy || tooShort}
            className="mt-3 min-h-11 w-full rounded-[10px] bg-[var(--brand-primary)] px-4 text-[15px] font-semibold text-white transition-colors hover:bg-[var(--brand-primary-hover)] disabled:cursor-not-allowed disabled:bg-[var(--paper-inset)] disabled:text-[var(--ink-muted)]"
          >
            {busy ? t('fb.sending') : t('fb.send')}
          </button>
        </div>
      )}
    </BottomDrawer>
  );
}
