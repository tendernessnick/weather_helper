import { useFavorites } from '../hooks/useFavorites';
import { useLang } from '../i18n';

export default function FavoriteButton({ courtId }: { courtId: string }) {
  const { lang } = useLang();
  const { favorites, toggle } = useFavorites();
  const active = favorites.includes(courtId);
  const label = lang === 'en'
    ? (active ? 'Remove from favourites' : 'Save court')
    : lang === 'hant'
      ? (active ? '取消收藏' : '收藏球場')
      : (active ? '取消收藏' : '收藏球场');

  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      onClick={() => toggle(courtId)}
      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full border text-lg transition-colors ${
        active
          ? 'border-[rgba(20,83,60,0.30)] bg-[var(--brand-primary-tint)] text-[var(--brand-primary)]'
          : 'border-[var(--hairline)] bg-[var(--paper-inset)] text-[var(--ink-secondary)] hover:bg-[var(--paper-hover)]'
      }`}
    >
      <span aria-hidden="true">{active ? '★' : '☆'}</span>
    </button>
  );
}
