/**
 * MyReportCard — Personal match log & passcode recovery.
 * Plan A ("Court Paper & Swiss Telemetry") provenance:
 * - light-paper / diagram-design: flat `.paper-card` (L1), `--paper-inset` stat tiles (L2), hairline dividers.
 * - rauno-craft: state-machine Copy button (`Copy` -> `Copied` for 1.6s with busy lock).
 * - editorial-type-trio: >= 12px CJK floor, `tabular-nums` on counts, dates, and durations.
 */
import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { hkFormat } from '../utils/hkTime';
import type { CheckinReport as ReportData, CheckinSession } from '../types';
import { getDeviceId } from '../device';
import Icon from './Icon';
import { useLang } from '../i18n';
import type { TKey } from '../i18n';

const TAG_STYLE: Record<string, { labelKey: TKey; cls: string }> = {
  win: {
    labelKey: 'mr.tag.win',
    cls: 'border border-[var(--sem-go-border)] bg-[var(--sem-go-tint)] text-[var(--sem-go)]',
  },
  clean: {
    labelKey: 'mr.tag.clean',
    cls: 'border border-[var(--hairline)] bg-[var(--paper-inset)] text-[var(--ink-secondary)]',
  },
  ambush: {
    labelKey: 'mr.tag.ambush',
    cls: 'border border-[var(--sem-danger-border)] bg-[var(--sem-danger-tint)] text-[var(--sem-danger)]',
  },
  hit: {
    labelKey: 'mr.tag.hit',
    cls: 'border border-[var(--sem-radar-border)] bg-[var(--sem-radar-tint)] text-[var(--sem-radar)]',
  },
};

function fmtDay(iso: string): string {
  return hkFormat(iso, { month: 'numeric', day: 'numeric' }, 'en-US');
}

function SessionRow({ s }: { s: CheckinSession }) {
  const { t, lang } = useLang();
  const tag = TAG_STYLE[s.tag] ?? TAG_STYLE.clean;
  const name = lang === 'en' ? (s.court_name_en ?? s.court_name)
    : lang === 'hant' ? (s.court_name_tc ?? s.court_name) : s.court_name;
  return (
    <li className="flex items-center gap-2.5 py-2 text-[13px]">
      <span className="w-11 shrink-0 text-[12px] tabular-nums text-[var(--ink-secondary)]">
        {fmtDay(s.played_at)}
      </span>
      <span className="min-w-0 flex-1 truncate font-medium text-[var(--ink-primary)]">{name}</span>
      <span className="shrink-0 text-[12px] tabular-nums text-[var(--ink-secondary)]">
        {s.duration_hours}h
      </span>
      <span className={`shrink-0 rounded-[6px] px-2 py-0.5 text-[12px] font-semibold ${tag.cls}`}>
        {t(tag.labelKey)}
      </span>
    </li>
  );
}

export default function MyReportCard() {
  const { t } = useLang();
  const [report, setReport] = useState<ReportData | null>(null);
  const [codeOpen, setCodeOpen] = useState(false);
  const [codeInput, setCodeInput] = useState('');
  const [codeMsg, setCodeMsg] = useState<{ text: string; isError: boolean } | null>(null);
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const deviceId = getDeviceId();

  useEffect(() => {
    api.myReport().then(setReport).catch(() => setReport(null));
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleCopy = () => {
    if (copied) return;
    navigator.clipboard?.writeText(deviceId).catch(() => {});
    setCopied(true);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopied(false);
      copyTimerRef.current = null;
    }, 1600);
  };

  const claim = async () => {
    const code = codeInput.trim();
    if (!code) return;
    try {
      const r = await api.peekCode(code);
      if (!r.exists) {
        setCodeMsg({ text: t('mr.noRecord'), isError: true });
        return;
      }
      localStorage.setItem('wh_device_id', code.toLowerCase());
      setCodeMsg({ text: t('mr.claimed', { c: r.checkins, r: r.reports }), isError: false });
      setTimeout(() => window.location.reload(), 900);
    } catch (err) {
      setCodeMsg({ text: String((err as Error).message ?? err), isError: true });
    }
  };

  return (
    <section className="paper-card mx-4 mt-3 p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-[16px] font-bold text-[var(--ink-primary)]">{t('mr.title')}</h2>
        {report && report.total > 0 && (
          <span className="text-[12px] tabular-nums text-[var(--ink-secondary)]">
            {t('mr.totalN', { n: report.total })}
          </span>
        )}
      </div>

      {report === null ? (
        <p className="mt-2 text-[13px] text-[var(--ink-secondary)]">{t('common.loading')}</p>
      ) : report.total === 0 ? (
        <p className="mt-2 text-[13px] leading-relaxed text-[var(--ink-secondary)]">
          {t('mr.empty')}
        </p>
      ) : (
        <>
          <div className="mt-3 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-[10px] bg-[var(--paper-inset)] px-2 py-2.5">
              <div className="text-[22px] font-bold leading-tight tabular-nums text-[var(--sem-go)]">
                {report.total}
              </div>
              <div className="mt-0.5 text-[12px] text-[var(--ink-secondary)]">{t('mr.statTotal')}</div>
            </div>
            <div className="rounded-[10px] bg-[var(--paper-inset)] px-2 py-2.5">
              <div className="text-[22px] font-bold leading-tight tabular-nums text-[var(--sem-radar)]">
                {report.rain_sessions}
              </div>
              <div className="mt-0.5 text-[12px] text-[var(--ink-secondary)]">{t('mr.statRain')}</div>
            </div>
            <div className="rounded-[10px] bg-[var(--paper-inset)] px-2 py-2.5">
              <div className="text-[22px] font-bold leading-tight tabular-nums text-[var(--sem-caution)]">
                {report.gamble_wins}
              </div>
              <div className="mt-0.5 text-[12px] text-[var(--ink-secondary)]">{t('mr.statWin')}</div>
            </div>
          </div>
          <ul className="mt-2 divide-y divide-[var(--hairline)]">
            {report.sessions.slice(0, 8).map((s) => <SessionRow key={s.played_at} s={s} />)}
          </ul>
        </>
      )}

      {/* recovery code */}
      <button
        type="button"
        onClick={() => setCodeOpen((v) => !v)}
        aria-expanded={codeOpen}
        className="mt-3 inline-flex min-h-11 items-center gap-1.5 text-[12px] font-semibold text-[var(--brand-primary)] transition-colors hover:text-[var(--brand-primary-hover)]"
      >
        <Icon name="people" className="h-4 w-4 shrink-0" />
        <span>{t('mr.recover')}</span>
      </button>

      {codeOpen && (
        <div className="mt-1 border-t border-[var(--hairline)] pt-3">
          <p className="text-[12px] text-[var(--ink-secondary)]">{t('mr.codeCurrent')}</p>
          <div className="mt-1.5 flex items-center gap-2">
            <p className="min-w-0 flex-1 break-all rounded-[10px] bg-[var(--paper-inset)] px-3 py-2.5 font-mono text-[13px] font-semibold tabular-nums text-[var(--ink-primary)]">
              {deviceId}
            </p>
            <button
              type="button"
              onClick={handleCopy}
              className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-[10px] border px-3.5 text-[12px] font-semibold transition-[background-color,border-color,color] duration-150 ${
                copied
                  ? 'border-[var(--sem-go-border)] bg-[var(--sem-go-tint)] text-[var(--sem-go)]'
                  : 'border-[var(--hairline-strong)] bg-[var(--paper-card)] text-[var(--ink-primary)] hover:bg-[var(--paper-hover)]'
              }`}
            >
              <Icon name={copied ? 'check' : 'copy'} className="h-3.5 w-3.5 shrink-0" />
              <span>{copied ? t('mr.copied') : t('mr.copy')}</span>
            </button>
          </div>
          <div className="mt-2.5 flex gap-2">
            <input
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value)}
              placeholder={t('mr.codePlaceholder')}
              aria-label={t('mr.codePlaceholder')}
              className="min-h-11 min-w-0 flex-1 rounded-[10px] border border-[var(--hairline-strong)] bg-[var(--paper-inset)] px-3 font-mono text-[13px] text-[var(--ink-primary)] placeholder:font-sans placeholder:text-[var(--ink-muted)] focus:border-[var(--brand-primary)] focus:outline-none"
            />
            <button
              type="button"
              onClick={claim}
              className="min-h-11 shrink-0 rounded-[10px] bg-[var(--brand-primary)] px-4 text-[13px] font-semibold text-white transition-colors hover:bg-[var(--brand-primary-hover)]"
            >
              {t('mr.claim')}
            </button>
          </div>
          {codeMsg && (
            <p className={`mt-2 text-[12px] tabular-nums ${codeMsg.isError ? 'text-[var(--sem-danger)]' : 'text-[var(--sem-go)]'}`}>
              {codeMsg.text}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
