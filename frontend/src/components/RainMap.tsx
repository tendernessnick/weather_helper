/* Plan A ("Court Paper & Swiss Telemetry") — migrated from:
 * diagram-design, light-paper, hallmark-design */
import { useWeatherClock } from '../hooks/useWeatherClock';
import { hkFormat, hkTimestamp } from '../utils/hkTime';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import type { CourtListItem } from '../types';
import { HK_LAND } from '../assets/hkGeo';
import Icon from './Icon';
import { hintLines, useLang } from '../i18n';
import type { TKey } from '../i18n';

// HK display bbox (covers all courts plus margin)
const LAT0 = 22.14, LAT1 = 22.56, LON0 = 113.82, LON1 = 114.45;
const W = 340, H = Math.round(W * (LAT1 - LAT0) / (LON1 - LON0) * 0.82);
// one 0.02° grid cell in viewBox units (~10.8 x 8.9) — cells render at full footprint
const CELL_W = W / (LON1 - LON0) * 0.02;
const CELL_H = H / (LAT1 - LAT0) * 0.02;

interface MapStep { ending: string; cells: [number, number, number][] }
interface RainMapData { fetched_at: string; steps: MapStep[] }
interface ViewBox { x: number; y: number; w: number; h: number }

const FULL_VIEW: ViewBox = { x: 0, y: 0, w: W, h: H };
const MAX_ZOOM = 4; // furthest zoom-in (view.w >= W / MAX_ZOOM)

// compass index → i18n key
const DIR_KEYS: TKey[] = ['dir.N', 'dir.NE', 'dir.E', 'dir.SE', 'dir.S', 'dir.SW', 'dir.W', 'dir.NW'];

function compassKeyOf(latFrom: number, lonFrom: number, latTo: number, lonTo: number): TKey {
  const dy = latTo - latFrom, dx = lonTo - lonFrom;
  if (Math.abs(dx) < 0.004 && Math.abs(dy) < 0.004) return 'dir.overhead';
  const ang = Math.atan2(dx, dy) * 180 / Math.PI; // 0=N, 90=E
  return DIR_KEYS[Math.round(((ang + 360) % 360) / 45) % 8];
}

// Static place-name anchors; kept sparse so the data layer stays dominant.
const DISTRICT_LABELS: { name: string; lon: number; lat: number }[] = [
  { name: '深圳', lon: 114.06, lat: 22.53 },
  { name: '上水', lon: 114.13, lat: 22.49 },
  { name: '屯门', lon: 113.97, lat: 22.39 },
  { name: '沙田', lon: 114.19, lat: 22.385 },
  { name: '荃湾', lon: 114.11, lat: 22.36 },
  { name: '将军澳', lon: 114.258, lat: 22.315 },
  { name: '九龙', lon: 114.168, lat: 22.325 },
  { name: '港岛', lon: 114.152, lat: 22.268 },
  { name: '大屿山', lon: 113.938, lat: 22.25 },
];

function project(lat: number, lon: number): [number, number] {
  return [(lon - LON0) / (LON1 - LON0) * W, (LAT1 - lat) / (LAT1 - LAT0) * H];
}

function kmBetween(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371, d = Math.PI / 180;
  const a = Math.sin((lat2 - lat1) * d / 2) ** 2
    + Math.cos(lat1 * d) * Math.cos(lat2 * d) * Math.sin((lon2 - lon1) * d / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function cellColor(mm: number): string {
  if (mm >= 5) return 'rgba(29, 111, 165, 0.95)';
  if (mm >= 2) return 'rgba(29, 111, 165, 0.72)';
  if (mm >= 0.5) return 'rgba(56, 152, 214, 0.48)';
  return 'rgba(110, 184, 232, 0.30)';
}

function Legend() {
  const { t, lang } = useLang();
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-[var(--ink-secondary)]">
      <span className="inline-flex items-center gap-1.5">
        <span className="inline-block h-2.5 w-2.5 rounded-[2px] bg-[#22C55E]" />
        {t('map.legendDry')}
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="inline-block h-2.5 w-2.5 rounded-[2px] bg-[#C2362B]" />
        {t('map.legendWet')}
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="inline-block h-2.5 w-2.5 rounded-[2px] bg-[#94A3B8]" />
        {lang === 'en' ? 'No data' : lang === 'hant' ? '暫缺' : '暂无'}
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="inline-flex items-center gap-0.5 rounded-[4px] bg-[#0F2033] p-0.5">
          {[0.1, 0.5, 2, 5].map((mm) => (
            <span key={mm} className="inline-block h-2 w-2.5 rounded-[1px]" style={{ background: cellColor(mm) }} />
          ))}
        </span>
        {t('map.legendRain')}
      </span>
    </div>
  );
}

function MapSvg({ step, courts, me, view = FULL_VIEW }:
  { step?: MapStep; courts: CourtListItem[]; me: { lat: number; lon: number } | null; view?: ViewBox }) {
  // shrink overlay glyph sizes with the view so they stay constant on screen
  const k = view.w / W;
  const now = useWeatherClock();

  const landPath = useMemo(() => HK_LAND.map((ring) =>
    'M' + ring.map(([lon, lat]) => {
      const [x, y] = project(lat, lon);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join('L') + 'Z',
  ).join(' '), []);

  return (
    <svg viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`} className="h-full w-full">
      {/* land mass under everything */}
      <path d={landPath} fill="#16283C" stroke="#2C4A6A" strokeWidth={0.7 * k} strokeLinejoin="round" />
      {/* wet cells at full footprint so they read as a continuous radar field */}
      {step?.cells.map(([lat, lon, mm]) => {
        const [x, y] = project(lat, lon);
        if (x < -CELL_W || x > W + CELL_W || y < -CELL_H || y > H + CELL_H) return null;
        return (
          <rect
            key={`${lat},${lon}`}
            x={x - CELL_W / 2}
            y={y - CELL_H / 2}
            width={CELL_W}
            height={CELL_H}
            fill={cellColor(mm)}
          />
        );
      })}
      {/* place-name anchors under the data dots (micro SVG label exemption) */}
      {DISTRICT_LABELS.map((d) => {
        const [x, y] = project(d.lat, d.lon);
        return (
          <text
            key={d.name}
            x={x}
            y={y}
            textAnchor="middle"
            fontSize={6.5 * k}
            fill="rgba(255,255,255,0.42)"
            style={{ pointerEvents: 'none' }}
          >
            {d.name}
          </text>
        );
      })}
      {/* courts — preserve fill="#94A3B8" on unknown dots */}
      {courts.map((c) => {
        const [x, y] = project(c.lat, c.lon);
        if (x < 0 || x > W || y < 0 || y > H) return null;
        const issue = c.nowcast ? hkTimestamp(c.nowcast.fetched_at) : Number.NaN;
        const known = Number.isFinite(issue) && now >= issue && now - issue <= 25 * 60_000;
        const wet = known ? c.nowcast?.rain : undefined;
        return (
          <circle
            key={c.id}
            cx={x}
            cy={y}
            r={2.2 * k}
            data-court-id={c.id}
            fill={wet === undefined ? '#94A3B8' : wet ? '#C2362B' : '#22C55E'}
            fillOpacity="0.95"
            stroke="#FFFFFF"
            strokeWidth={0.6 * k}
          />
        );
      })}
      {/* user */}
      {me && (() => {
        const [x, y] = project(me.lat, me.lon);
        return (
          <g>
            <circle cx={x} cy={y} r={4 * k} fill="none" stroke="#D8F338" strokeWidth={1.2 * k} />
            <circle cx={x} cy={y} r={1.6 * k} fill="#D8F338" />
          </g>
        );
      })()}
    </svg>
  );
}

/** Fullscreen map with pinch-zoom / drag-pan / double-tap-zoom (wheel on desktop).
 *  All gestures rewrite the SVG viewBox; geometry stays resolution-independent. */
function ZoomableMap({ step, courts, me }:
  { step: MapStep; courts: CourtListItem[]; me: { lat: number; lon: number } | null }) {
  const { t } = useLang();
  const [view, setView] = useState<ViewBox>(FULL_VIEW);
  const hostRef = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const lastPinch = useRef(0);

  const zoomAt = (clientX: number, clientY: number, factor: number) => {
    const host = hostRef.current;
    if (!host) return;
    const rect = host.getBoundingClientRect();
    const fx = Math.min(Math.max((clientX - rect.left) / rect.width, 0), 1);
    const fy = Math.min(Math.max((clientY - rect.top) / rect.height, 0), 1);
    setView((v) => {
      const w = Math.min(Math.max(v.w * factor, W / MAX_ZOOM), W);
      const h = v.h * (w / v.w);
      const x = Math.min(Math.max(v.x + fx * (v.w - w), 0), W - w);
      const y = Math.min(Math.max(v.y + fy * (v.h - h), 0), H - h);
      return { x, y, w, h };
    });
  };

  // wheel zoom needs a non-passive native listener to block page scroll
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomAt(e.clientX, e.clientY, e.deltaY > 0 ? 1.15 : 0.87);
    };
    host.addEventListener('wheel', onWheel, { passive: false });
    return () => host.removeEventListener('wheel', onWheel);
  }, []);

  const onPointerDown = (e: React.PointerEvent) => {
    try {
      (e.target as Element).setPointerCapture?.(e.pointerId);
    } catch { /* pointer not active (e.g. synthetic events) */ }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      lastPinch.current = Math.hypot(a.x - b.x, a.y - b.y);
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const prev = pointers.current.get(e.pointerId);
    const host = hostRef.current;
    if (!prev || !host) return;
    if (pointers.current.size === 1) {
      const rect = host.getBoundingClientRect();
      // scale from the last-rendered view; the updater stays pure (StrictMode safe)
      const dx = (e.clientX - prev.x) / rect.width * view.w;
      const dy = (e.clientY - prev.y) / rect.height * view.h;
      pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      setView((v) => ({
        ...v,
        x: Math.min(Math.max(v.x - dx, 0), W - v.w),
        y: Math.min(Math.max(v.y - dy, 0), H - v.h),
      }));
    } else if (pointers.current.size === 2) {
      pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (lastPinch.current > 0 && dist > 0) {
        zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, lastPinch.current / dist);
      }
      lastPinch.current = dist;
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    lastPinch.current = 0;
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      lastPinch.current = Math.hypot(a.x - b.x, a.y - b.y);
    }
  };

  const zoomed = view.w < W - 0.5;

  return (
    <div
      ref={hostRef}
      className="relative h-full w-full select-none"
      style={{ touchAction: 'none' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={(e) => zoomAt(e.clientX, e.clientY, 0.5)}
    >
      <MapSvg step={step} courts={courts} me={me} view={view} />
      <span className="pointer-events-none absolute left-2 top-2 rounded-[6px] bg-[#0F2033]/80 px-2 py-0.5 text-[12px] text-white/85">
        {t('map.hint')}
      </span>
      {zoomed && (
        <button
          type="button"
          onClick={() => setView(FULL_VIEW)}
          className="absolute right-2 top-2 min-h-11 rounded-[10px] border border-white/25 bg-[#0F2033]/90 px-3 text-[12px] font-semibold text-white transition-opacity active:opacity-80"
        >
          {t('map.reset')}
        </button>
      )}
    </div>
  );
}

export default function RainMap() {
  const { t, lang } = useLang();
  const now = useWeatherClock();
  const [map, setMap] = useState<RainMapData | null>(null);
  const [courts, setCourts] = useState<CourtListItem[]>([]);
  const [stepIdx, setStepIdx] = useState(0);
  const [me, setMe] = useState<{ lat: number; lon: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [full, setFull] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const load = () => Promise.all([
    api.rainMap<RainMapData>().catch(() => null),
    api.courts('', ''),
  ]).then(([m, c]) => {
    if (m) setMap(m);
    setCourts(c.courts);
  }).catch(() => {}).finally(() => setLoaded(true));

  useEffect(() => {
    load();
    const id = setInterval(load, 5 * 60_000);
    return () => clearInterval(id);
  }, []);

  // fullscreen sheet: lock page scroll, close on Esc
  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setFull(false); };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [full]);

  const step = map?.steps?.[stepIdx];
  const nearest = useMemo(() => {
    if (!me || !step || step.cells.length === 0) return null;
    let best = { km: Infinity, lat: 0, lon: 0 };
    for (const [lat, lon] of step.cells) {
      const km = kmBetween(me.lat, me.lon, lat, lon);
      if (km < best.km) best = { km, lat, lon };
    }
    return best.km === Infinity ? null : best;
  }, [me, step]);

  const locate = () => {
    if (!navigator.geolocation) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setMe({ lat: pos.coords.latitude, lon: pos.coords.longitude });
        setLocating(false);
      },
      () => setLocating(false),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const updatedAgo = map
    ? Math.max(0, Math.round((now - hkTimestamp(map.fetched_at)) / 60000))
    : null;
  const fresh = map && Number.isFinite(hkTimestamp(map.fetched_at)) && now >= hkTimestamp(map.fetched_at) && now - hkTimestamp(map.fetched_at) <= 25 * 60_000;
  const updatedLabel = updatedAgo !== null ? t('map.updated', { n: updatedAgo }) : loaded ? '—' : t('common.loading');

  /* Never add aria-pressed to RainMap buttons — Best.tsx relies on main button[aria-pressed] for hour chips only. */
  const stepChips = (map?.steps ?? []).map((_, i) => (
    <button
      key={i}
      type="button"
      onClick={() => setStepIdx(i)}
      className={`min-h-11 rounded-[10px] border px-3 py-1.5 text-[12px] font-semibold tabular-nums transition-colors ${
        i === stepIdx
          ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white'
          : 'border-[var(--hairline)] bg-[var(--paper-inset)] text-[var(--ink-primary)] hover:bg-[var(--paper-hover)]'
      }`}
    >
      {hkFormat(map!.steps[i].ending)} HKT
    </button>
  ));

  const nearestNote = fresh && me && nearest && (
    <p className="mt-2.5 flex items-start gap-2 rounded-[10px] bg-[var(--paper-inset)] p-2.5 text-[12px] font-medium leading-relaxed text-[var(--ink-primary)]">
      <Icon name="pin" className="mt-0.5 h-4 w-4 shrink-0 text-[var(--brand-primary)]" />
      <span>
        {t('map.nearest', { dir: t(compassKeyOf(me.lat, me.lon, nearest.lat, nearest.lon)), km: nearest.km.toFixed(0) })}
        {nearest.km < 8 ? t('map.near') : nearest.km < 20 ? t('map.mid') : t('map.far')}
      </span>
    </p>
  );

  return (
    <section className="paper-card mx-4 mt-3 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[15px] font-bold text-[var(--ink-primary)]">{t('map.title')}</h2>
        <span className="text-[12px] tabular-nums text-[var(--ink-secondary)]">{updatedLabel}</span>
      </div>
      <p className="mt-0.5 text-[12px] text-[var(--ink-secondary)]">{t('map.subtitle')}</p>

      {loaded && !fresh && (
        <p
          role="status"
          className="mt-2.5 rounded-[10px] border border-[var(--sem-caution-border)] bg-[var(--sem-caution-tint)] p-3 text-[12px] font-medium text-[var(--sem-caution-ink)]"
        >
          {lang === 'en'
            ? 'Rain map unavailable or out of date. Do not use it as a live picture.'
            : lang === 'hant'
              ? '雨圖缺失或已過期，不能用來判斷即時雨勢。'
              : '雨图缺失或已过期，不能用来判断即时雨势。'}
        </p>
      )}

      {step && (
        <button
          type="button"
          onClick={() => setFull(true)}
          aria-label={t('map.openAria')}
          className="relative mt-2.5 block w-full cursor-pointer overflow-hidden rounded-[10px] border border-[var(--hairline)] bg-[#0F2033] text-left transition-opacity active:opacity-90"
          style={{ height: H }}
        >
          <MapSvg step={step} courts={courts} me={me} />
          <span className="absolute right-2 top-2 rounded-[6px] border border-white/20 bg-[#0F2033]/85 px-2.5 py-1 text-[12px] font-semibold text-white">
            {t('map.fullBadge')}
          </span>
        </button>
      )}

      {/* Legend strip placed outside the SVG canvas so labels stay >=12px and never collide */}
      <div className="mt-2.5">
        <Legend />
      </div>

      {/* step switcher + locate */}
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        {stepChips}
        <button
          type="button"
          onClick={locate}
          disabled={locating}
          className="ml-auto flex min-h-11 items-center gap-1.5 rounded-[10px] border border-[var(--hairline-strong)] bg-[var(--paper-card)] px-3 py-1.5 text-[12px] font-semibold text-[var(--brand-primary)] transition-colors hover:bg-[var(--paper-inset)] disabled:opacity-60"
        >
          <Icon name="pin" className="h-3.5 w-3.5" />
          {locating ? t('map.locating') : me ? t('map.located') : t('map.locate')}
        </button>
      </div>

      {nearestNote}

      <p className="mt-2 whitespace-pre-line text-[12px] leading-relaxed text-[var(--ink-secondary)]">
        {hintLines(t('map.footnote'))}
      </p>

      {/* full-screen sheet */}
      {full && step && (
        <div className="sheet-up fixed inset-0 z-50 flex flex-col bg-[var(--paper-bg)]">
          <div className="flex items-center justify-between border-b border-[var(--hairline)] bg-[var(--paper-card)] px-4 pb-2.5 pt-3.5">
            <div>
              <h2 className="text-[17px] font-bold text-[var(--ink-primary)]">{t('map.title')}</h2>
              <p className="text-[12px] tabular-nums text-[var(--ink-secondary)]">{updatedLabel}</p>
            </div>
            <button
              type="button"
              onClick={() => setFull(false)}
              aria-label={t('map.closeAria')}
              className="min-h-11 rounded-[10px] border border-[var(--hairline-strong)] bg-[var(--paper-card)] px-3.5 text-[13px] font-semibold text-[var(--brand-primary)] transition-colors hover:bg-[var(--paper-inset)]"
            >
              {t('map.close')}
            </button>
          </div>
          <div className="min-h-0 flex-1 px-3 pt-3">
            <div className="relative h-full overflow-hidden rounded-[12px] border border-[var(--hairline)] bg-[#0F2033]">
              <ZoomableMap step={step} courts={courts} me={me} />
            </div>
          </div>
          <div className="space-y-2.5 px-4 pb-6 pt-3">
            <Legend />
            <div className="flex flex-wrap items-center gap-1.5">
              {stepChips}
            </div>
            {nearestNote}
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={locate}
                disabled={locating}
                className="flex min-h-11 items-center gap-1.5 rounded-[10px] border border-[var(--hairline-strong)] bg-[var(--paper-card)] px-3.5 text-[12px] font-semibold text-[var(--brand-primary)] transition-colors hover:bg-[var(--paper-inset)] disabled:opacity-60"
              >
                <Icon name="pin" className="h-3.5 w-3.5" />
                {locating ? t('map.locating') : me ? t('map.located') : t('map.locate')}
              </button>
              <p className="min-w-0 flex-1 whitespace-pre-line text-[12px] leading-snug text-[var(--ink-secondary)]">
                {hintLines(t('map.footnote'))}
              </p>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
