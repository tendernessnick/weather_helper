import { Link, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { lazy, Suspense, useEffect, useState } from 'react';
import ReminderPoller from './components/ReminderPoller';
import FeedbackSheet from './components/FeedbackSheet';
import Icon from './components/Icon';
import { LANG_META, useLang, useT } from './i18n';
import type { Lang } from './i18n';

const Home = lazy(() => import('./pages/Home'));
const CourtList = lazy(() => import('./pages/CourtList'));
const CourtDetail = lazy(() => import('./pages/CourtDetail'));
const Best = lazy(() => import('./pages/Best'));
const Insights = lazy(() => import('./pages/Insights'));
const Admin = lazy(() => import('./pages/Admin'));

function SegmentedTabs() {
  const { t } = useLang();
  const tabs = [
    { to: '/courts', label: t('tab.courts') },
    { to: '/best', label: t('tab.best') },
    { to: '/insights', label: t('tab.insights') },
  ];
  return (
    <nav
      aria-label={t('app.navigation')}
      className="flex rounded-[10px] bg-[var(--paper-inset)] p-[2px] text-[13px] font-semibold"
    >
      {tabs.map(({ to, label }) => (
        <NavLink
          key={to}
          to={to}
          end={to === '/courts'}
          className={({ isActive }) =>
            `flex min-h-11 items-center justify-center whitespace-nowrap rounded-[8px] border px-2.5 min-[440px]:px-3 transition-colors ${
              isActive
                ? 'border-[var(--hairline)] bg-[var(--paper-card)] text-[var(--ink-primary)]'
                : 'border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
            }`
          }
        >
          {label}
        </NavLink>
      ))}
    </nav>
  );
}

/** Cycles 简 → 繁 → EN; the label shows the language you'd switch TO. */
function LangButton() {
  const { lang, setLang } = useLang();
  const next: Record<Lang, Lang> = { hans: 'hant', hant: 'en', en: 'hans' };
  return (
    <button
      type="button"
      onClick={() => setLang(next[lang])}
      aria-label="language"
      className="min-h-11 shrink-0 rounded-[10px] border border-[var(--hairline)] bg-[var(--paper-inset)] px-2.5 text-[12px] font-semibold text-[var(--ink-primary)] transition-colors hover:bg-[var(--paper-hover)] active:bg-[var(--paper-hover)]"
    >
      {LANG_META.find((m) => m.id === next[lang])?.label}
    </button>
  );
}

export default function App() {
  const t = useT();
  const [fbOpen, setFbOpen] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const location = useLocation();

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [location.pathname]);

  return (
    <div className="relative mx-auto min-h-screen max-w-3xl overflow-x-clip bg-[var(--paper-bg)] text-[var(--ink-primary)]">
      <header className="sticky top-0 z-20 border-b border-[var(--hairline)] bg-[var(--paper-card)]">
        <a href="#main-content" className="skip-link">{t('app.skip')}</a>
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 px-4 py-2 min-[440px]:flex-nowrap min-[440px]:py-[5px]">
          <Link to="/" className="flex min-w-0 items-center gap-2">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-[var(--brand-primary)] text-[var(--accent-court)]">
              <Icon name="ball" className="h-5 w-5" strokeWidth={1.7} />
            </span>
            <span className="truncate text-[15px] font-semibold leading-tight text-[var(--ink-primary)]">
              {t('app.title')}
            </span>
          </Link>
          <div className="flex shrink-0 items-center gap-1.5 max-[439px]:w-full max-[439px]:justify-between">
            <LangButton />
            <SegmentedTabs />
          </div>
        </div>
      </header>

      {!online && (
        <div
          role="status"
          className="border-b border-[var(--sem-caution-border)] bg-[var(--sem-caution-tint)] px-4 py-3 text-[13px] font-medium text-[var(--sem-caution-ink)]"
        >
          {t('app.offline')}
        </div>
      )}

      <main id="main-content" tabIndex={-1} className="pb-16">
        <Suspense
          fallback={
            <div role="status" className="p-8 text-center text-[14px] text-[var(--ink-secondary)]">
              {t('common.loading')}
            </div>
          }
        >
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/courts" element={<CourtList />} />
            <Route path="/courts/:id" element={<CourtDetail />} />
            <Route path="/best" element={<Best />} />
            <Route path="/insights" element={<Insights />} />
            <Route path="/admin" element={<Admin />} />
            <Route
              path="*"
              element={
                <div className="p-8 text-center text-[14px] text-[var(--ink-secondary)]">
                  {t('app.404')}
                </div>
              }
            />
          </Routes>
        </Suspense>
      </main>

      <ReminderPoller />

      <footer className="border-t border-[var(--hairline)] px-4 pt-5 pb-8 text-center text-[12px] leading-relaxed text-[var(--ink-secondary)]">
        <p>{t('app.footer1')}</p>
        <p>{t('app.footer2')}</p>
        <button
          type="button"
          onClick={() => setFbOpen(true)}
          className="mt-2 inline-flex min-h-11 items-center justify-center rounded-[10px] px-4 text-[13px] font-semibold text-[var(--brand-primary)] transition-colors hover:bg-[var(--brand-primary-tint)]"
        >
          {t('fb.entry')}
        </button>
      </footer>

      <FeedbackSheet open={fbOpen} onClose={() => setFbOpen(false)} />
    </div>
  );
}
