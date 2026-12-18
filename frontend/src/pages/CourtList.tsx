/* Plan A ("Court Paper & Swiss Telemetry") — migrated from:
 * ai-content-slop, light-paper, diagram-design, editorial-type-trio */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { api } from '../api';
import type { CourtListItem } from '../types';
import Icon from '../components/Icon';
import { Link, useSearchParams } from 'react-router-dom';
import FavoriteButton from '../components/FavoriteButton';
import RequestError from '../components/RequestError';
import { useFavorites } from '../hooks/useFavorites';
import { useWeatherClock } from '../hooks/useWeatherClock';
import { hkTimestamp } from '../utils/hkTime';
import { courtName, districtName, useLang } from '../i18n';

const LETTERS = '#ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

export function Stars({ accuracy, ok }: { accuracy: number | null; ok: boolean }) {
  const { t } = useLang();
  if (!ok || accuracy === null) {
    return (
      <span className="whitespace-nowrap shrink-0 text-[12px] tabular-nums text-[var(--ink-secondary)]">
        {t('common.building')}
      </span>
    );
  }
  const stars = Math.max(1, Math.round(accuracy * 5));
  return (
    <span
      className="whitespace-nowrap shrink-0 text-[12px] tabular-nums"
      title={t('list.starsTitle', { p: Math.round(accuracy * 100) })}
    >
      <span className="text-[var(--sem-caution)]">{'★'.repeat(stars)}</span>
      <span className="text-[rgba(22,26,23,0.16)]">{'★'.repeat(5 - stars)}</span>
    </span>
  );
}

function NowcastBadge({ court }: { court: CourtListItem }) {
  const { t } = useLang();
  const now = useWeatherClock();
  if (!court.nowcast || now - hkTimestamp(court.nowcast.fetched_at) > 25 * 60_000) {
    return (
      <span className="text-[12px] text-[var(--ink-secondary)]">
        {t('list.nowcastLoading')}
      </span>
    );
  }
  const { rain, max_mm } = court.nowcast;
  return rain ? (
    <span className="inline-flex items-center gap-1 rounded-full border border-[var(--sem-radar-border)] bg-[var(--sem-radar-tint)] px-2.5 py-0.5 text-[12px] font-medium tabular-nums text-[var(--sem-radar)]">
      <Icon name="rain" className="h-3.5 w-3.5" />
      {t('list.rainBadge', { mm: max_mm.toFixed(1) })}
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 rounded-full border border-[var(--sem-go-border)] bg-[var(--sem-go-tint)] px-2.5 py-0.5 text-[12px] font-medium tabular-nums text-[var(--sem-go)]">
      <Icon name="sun" className="h-3.5 w-3.5" />
      {t('list.dryBadge')}
    </span>
  );
}

export default function CourtList() {
  const { t, lang } = useLang();
  const [params, setParams] = useSearchParams();
  const search = params.get('q') ?? '';
  const district = params.get('district') ?? '';
  const onlyFavorites = params.get('saved') === '1';
  const { favorites } = useFavorites();
  const [retry, setRetry] = useState(0);
  const update = (key: string, value: string) => setParams((previous) => {
    const next = new URLSearchParams(previous);
    if (value) next.set(key, value); else next.delete(key);
    return next;
  }, { replace: true });
  const text = (a: string, b: string, c: string) => lang === 'en' ? c : lang === 'hant' ? b : a;
  const [courts, setCourts] = useState<CourtListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    api.courts('', '', controller.signal)
      .then((data) => { if (!controller.signal.aborted) setCourts(data.courts); })
      .catch((err) => { if (!controller.signal.aborted) setError(String(err.message)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [retry]);

  // 57 courts are fetched once; filtering never waits for a network round trip.
  const districts = useMemo(() => [...new Map(courts.map((c) => [c.district_en, c])).values()]
    .sort((a, b) => districtName(a.district_tc, a.district_en, lang).localeCompare(districtName(b.district_tc, b.district_en, lang))), [courts, lang]);
  const filtered = useMemo(() => courts.filter((court) => {
    const query = search.trim().toLocaleLowerCase();
    const aliases = court.district_tc.replaceAll('區', '区').replaceAll('觀', '观').replaceAll('灣', '湾').replaceAll('東', '东').replaceAll('黃', '黄').replaceAll('龍', '龙').replaceAll('離', '离').replaceAll('門', '门');
    const haystack = [court.name_sc, court.name_tc, court.name_en, court.district_tc, court.district_en, aliases].join(' ').toLocaleLowerCase();
    return (!query || haystack.includes(query)) && (!district || court.district_en === district)
      && (!onlyFavorites || favorites.includes(court.id));
  }), [courts, search, district, onlyFavorites, favorites]);

  const grouped = useMemo(() => {
    const map = new Map<string, CourtListItem[]>();
    for (const court of filtered) {
      const list = map.get(court.letter) ?? [];
      list.push(court);
      map.set(court.letter, list);
    }
    return map;
  }, [filtered]);

  const activeLetters = LETTERS.filter((l) => grouped.has(l));

  useEffect(() => () => { document.body.style.userSelect = ''; }, []);

  const jump = (letter: string, smooth = true) => {
    document
      .getElementById(`letter-${letter}`)
      ?.scrollIntoView({ behavior: smooth && !window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto', block: 'start' });
  };

  // --- A-Z rail: tap a letter, or press-and-drag for fast seeking ------------
  const railRef = useRef<HTMLElement>(null);
  const draggingRef = useRef(false);
  const lastLetterRef = useRef<string | null>(null);
  const [seekLetter, setSeekLetter] = useState<string | null>(null);

  const letterUnderPointer = (x: number, y: number): string | null => {
    const el = document.elementFromPoint(x, y)?.closest('button[data-letter]');
    return (el as HTMLElement | null)?.dataset.letter ?? null;
  };

  const onRailPointerDown = (e: ReactPointerEvent) => {
    e.preventDefault(); // no native text selection while seeking
    draggingRef.current = true;
    lastLetterRef.current = null;
    document.body.style.userSelect = 'none';
    railRef.current?.setPointerCapture(e.pointerId);
    const letter = letterUnderPointer(e.clientX, e.clientY);
    if (letter) {
      lastLetterRef.current = letter;
      setSeekLetter(letter);
      jump(letter, false);
    }
  };

  const onRailPointerMove = (e: ReactPointerEvent) => {
    if (!draggingRef.current) return;
    const letter = letterUnderPointer(e.clientX, e.clientY);
    if (letter && letter !== lastLetterRef.current) {
      lastLetterRef.current = letter;
      setSeekLetter(letter);
      jump(letter, false);
    }
  };

  const endDrag = () => {
    draggingRef.current = false;
    document.body.style.userSelect = '';
    setTimeout(() => setSeekLetter(null), 250);
  };

  return (
    <div className="relative">
      {/* A-Z rail: fixed, vertically centred, separated from FavoriteButton */}
      {activeLetters.length > 0 && (
        <>
          <nav
            ref={railRef}
            className="fixed top-1/2 z-30 w-6 -translate-y-1/2 touch-none select-none"
            style={{ right: 'calc(max(0px, 100vw - 48rem) / 2 + 6px)' }}
            aria-label={t('list.railAria')}
            onPointerDown={onRailPointerDown}
            onPointerMove={onRailPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onLostPointerCapture={endDrag}
          >
            <ul className="flex w-6 flex-col items-center gap-[1px] rounded-full border border-[var(--hairline)] bg-[var(--paper-card)] py-1.5 text-[10px] font-semibold text-[var(--ink-secondary)]">
              {activeLetters.map((letter) => (
                <li key={letter}>
                  <button
                    type="button"
                    data-letter={letter}
                    onClick={() => jump(letter)}
                    className="flex h-[15px] w-6 items-center justify-center rounded-full transition-colors active:bg-[var(--brand-primary-tint)] active:text-[var(--brand-primary)]"
                  >
                    {letter}
                  </button>
                </li>
              ))}
            </ul>
          </nav>

          {seekLetter && (
            <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center">
              <div className="flex h-20 w-20 items-center justify-center rounded-[16px] border border-[var(--hairline)] bg-[var(--brand-primary)] text-4xl font-bold text-white">
                {seekLetter}
              </div>
            </div>
          )}
        </>
      )}

      <div className="px-4 pt-5">
        <div className="mb-4 flex items-baseline justify-between gap-3">
          <h1 className="display-tight text-[24px] font-bold leading-tight text-[var(--ink-primary)]">
            {text('找到你的下一场', '找到你的下一場', 'Find your next court')}
          </h1>
          <span className="shrink-0 text-[12px] tabular-nums text-[var(--ink-secondary)]">
            {text('香港时间 HKT', '香港時間 HKT', 'HKT')}
          </span>
        </div>

        <div className="relative">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--ink-muted)]">
            <Icon name="search" className="h-4 w-4" />
          </span>
          <input
            value={search}
            onChange={(e) => update('q', e.target.value)}
            aria-label={t('list.search')}
            type="search"
            placeholder={t('list.search')}
            className="min-h-11 w-full rounded-[10px] border border-[var(--hairline-strong)] bg-[var(--paper-card)] py-2 pl-9 pr-3 text-[15px] text-[var(--ink-primary)] outline-none transition-colors placeholder:text-[var(--ink-muted)] focus:border-[var(--brand-primary)]"
          />
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={onlyFavorites}
            onClick={() => update('saved', onlyFavorites ? '' : '1')}
            className={`min-h-11 rounded-[10px] border px-3.5 text-[13px] font-semibold tabular-nums transition-colors ${
              onlyFavorites
                ? 'border-[var(--brand-primary)] bg-[var(--brand-primary-tint)] text-[var(--brand-primary)]'
                : 'border-[var(--hairline-strong)] bg-[var(--paper-card)] text-[var(--ink-primary)] hover:bg-[var(--paper-inset)]'
            }`}
          >
            <span aria-hidden="true">★ </span>
            {text('我的收藏', '我的收藏', 'Saved')} · {favorites.length}
          </button>

          <div className="relative min-w-0 max-w-full">
            <select
              aria-label={text('筛选地区', '篩選地區', 'Filter district')}
              value={district}
              onChange={(e) => update('district', e.target.value)}
              className="min-h-11 w-full max-w-full appearance-none rounded-[10px] border border-[var(--hairline-strong)] bg-[var(--paper-card)] py-2 pl-3 pr-9 text-[13px] font-medium text-[var(--ink-primary)] transition-colors focus:border-[var(--brand-primary)]"
            >
              <option value="">{text('全部地区', '全部地區', 'All districts')}</option>
              {districts.map((c) => (
                <option key={c.district_en} value={c.district_en}>
                  {districtName(c.district_tc, c.district_en, lang)}
                </option>
              ))}
            </select>
            <span
              aria-hidden="true"
              className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rotate-90 text-[var(--ink-secondary)]"
            >
              <Icon name="chevron" className="h-4 w-4" />
            </span>
          </div>

          {(search || district || onlyFavorites) && (
            <button
              type="button"
              onClick={() => setParams({})}
              className="min-h-11 rounded-[10px] px-3 text-[13px] font-semibold text-[var(--brand-primary)] transition-colors hover:bg-[var(--brand-primary-tint)]"
            >
              {text('清除筛选', '清除篩選', 'Clear filters')}
            </button>
          )}
        </div>

        <p className="mt-2.5 text-[12px] tabular-nums text-[var(--ink-secondary)]" role="status">
          {t('list.count', { n: filtered.length })}
        </p>
      </div>

      {error && (
        <RequestError onRetry={() => setRetry((n) => n + 1)} />
      )}
      {loading && (
        <div className="space-y-2 px-4 pt-2" aria-label="loading">
          {Array.from({ length: 9 }).map((_, i) => (
            <div
              key={i}
              className="paper-card !rounded-[14px] flex animate-pulse items-center gap-3 p-3.5"
              style={{ animationDelay: `${i * 90}ms` }}
            >
              <div className="flex-1 space-y-2">
                <div className="h-3.5 w-2/5 rounded bg-[var(--paper-inset)]" />
                <div className="h-3 w-3/5 rounded bg-[var(--paper-inset)]" />
              </div>
              <div className="h-6 w-14 rounded-full bg-[var(--paper-inset)]" />
            </div>
          ))}
        </div>
      )}
      {!loading && !error && filtered.length === 0 && (
        <div className="p-8 text-center text-[14px] text-[var(--ink-secondary)]">
          {onlyFavorites && favorites.length === 0
            ? text(
                '点球场旁的 ☆ 收藏，常去的球场下次一眼找到。收藏只保存在本机。',
                '點球場旁的 ☆ 收藏，常去的球場下次一眼找到。收藏只保存在本機。',
                'Tap ☆ beside a court to save it for next time. Saved on this device only.',
              )
            : t('list.noMatch')}
        </div>
      )}

      {/* List reserves pr-10 when A-Z rail is visible so FavoriteButton stays clear. */}
      <div className={`pl-4 pt-2 ${activeLetters.length > 0 ? 'pr-10' : 'pr-4'}`}>
        <ul>
          {!loading && !error && activeLetters.map((letter) => (
            <li
              key={letter}
              id={`letter-${letter}`}
              className="scroll-mt-[calc(var(--header-h)+8px)]"
            >
              <div className="sticky top-[var(--header-h)] z-10 -ml-0.5 py-1">
                <span className="inline-block rounded-full border border-[var(--hairline)] bg-[var(--paper-card)] px-2.5 py-0.5 text-[12px] font-bold text-[var(--ink-secondary)]">
                  {letter}
                </span>
              </div>
              <ul className="space-y-2 pb-1.5">
                {(grouped.get(letter) ?? []).map((court) => (
                  <li
                    key={court.id}
                    className="paper-card !rounded-[14px] flex items-center gap-1 pr-2"
                  >
                    <Link
                      to={`/courts/${court.id}`}
                      className="flex min-w-0 flex-1 items-center gap-1.5 rounded-[14px] p-3.5 transition-colors active:bg-[var(--paper-inset)]"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-[var(--ink-primary)]">
                            {courtName(court, lang)}
                          </span>
                          <Stars
                            accuracy={court.score?.accuracy ?? null}
                            ok={court.score?.sufficient_samples ?? false}
                          />
                        </div>
                        <div className="mt-0.5 truncate text-[12px] text-[var(--ink-secondary)]">
                          {court.name_en} · {districtName(court.district_tc, court.district_en, lang)}
                        </div>
                        <div className="mt-1.5">
                          <NowcastBadge court={court} />
                        </div>
                      </div>
                      <span className="shrink-0 text-[var(--ink-muted)]">
                        <Icon name="chevron" className="h-4 w-4" strokeWidth={2.2} />
                      </span>
                    </Link>
                    <FavoriteButton courtId={court.id} />
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
