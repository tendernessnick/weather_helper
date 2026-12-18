import { useLang } from '../i18n';
import Icon from './Icon';

export default function RequestError({ onRetry }: { onRetry: () => void }) {
  const { lang } = useLang();
  const message = lang === 'en'
    ? 'Weather could not be loaded. Check your connection and try again.'
    : lang === 'hant'
      ? '未能載入天氣，請檢查網絡後重試。'
      : '未能加载天气，请检查网络后重试。';

  return (
    <div
      role="alert"
      className="paper-card mx-4 my-4 border-l-[3px] border-l-[var(--sem-danger)] p-4"
    >
      <div className="flex items-start gap-2.5">
        <Icon name="warn" className="mt-0.5 h-5 w-5 shrink-0 text-[var(--sem-danger)]" />
        <p className="text-[14px] leading-relaxed text-[var(--ink-primary)]">{message}</p>
      </div>
      <button
        type="button"
        onClick={onRetry}
        className="mt-3 min-h-11 rounded-[10px] bg-[var(--brand-primary)] px-5 text-[14px] font-semibold text-white transition-colors hover:bg-[var(--brand-primary-hover)]"
      >
        {lang === 'en' ? 'Try again' : lang === 'hant' ? '重新載入' : '重新加载'}
      </button>
    </div>
  );
}
