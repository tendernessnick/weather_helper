import { useEffect, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { useT } from '../i18n';
import Icon from './Icon';

/**
 * Vaul-style bottom drawer (migrated from emil-interaction-craft):
 * - Returns null when closed (zero hidden focusable descendants)
 * - 40% backdrop, 16px top-rounded paper surface, spring entry animation
 * - Escape & backdrop click dismissal, body scroll lock, focus restoration
 * - Drag-to-dismiss scoped strictly to the top grabber/header bar
 */
export default function BottomDrawer({
  open,
  onClose,
  titleId,
  children,
}: {
  open: boolean;
  onClose: () => void;
  titleId: string;
  children: ReactNode;
}) {
  const t = useT();
  const sheetRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const dragRef = useRef<{ active: boolean; startY: number; dy: number }>({
    active: false,
    startY: 0,
    dy: 0,
  });

  useEffect(() => {
    if (!open) return;

    previousFocusRef.current = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const frame = window.requestAnimationFrame(() => {
      sheetRef.current?.focus({ preventScroll: true });
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
      const target = previousFocusRef.current;
      previousFocusRef.current = null;
      if (target && target.isConnected) {
        target.focus({ preventScroll: true });
      }
    };
  }, [open]);

  if (!open) return null;

  const onHandlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    dragRef.current = { active: true, startY: e.clientY, dy: 0 };
    e.currentTarget.setPointerCapture(e.pointerId);
    if (sheetRef.current) {
      sheetRef.current.style.animation = 'none';
      sheetRef.current.style.transition = 'none';
    }
  };

  const onHandlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active || !sheetRef.current) return;
    const dy = Math.max(0, e.clientY - dragRef.current.startY);
    dragRef.current.dy = dy;
    sheetRef.current.style.transform = `translateY(${dy}px)`;
  };

  const finishDrag = () => {
    if (!dragRef.current.active) return;
    const dy = dragRef.current.dy;
    dragRef.current.active = false;
    dragRef.current.dy = 0;
    const sheet = sheetRef.current;
    if (dy > 80) {
      if (sheet) {
        sheet.style.transition = '';
        sheet.style.transform = '';
      }
      onClose();
      return;
    }
    if (sheet) {
      sheet.style.transition = 'transform var(--duration-drawer) var(--ease-spring)';
      sheet.style.transform = 'translateY(0)';
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center">
      <div
        aria-hidden="true"
        onClick={onClose}
        className="drawer-overlay-enter fixed inset-0 bg-[var(--drawer-overlay)]"
      />
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        style={{ borderRadius: 'var(--radius-drawer)' }}
        className="drawer-sheet-enter relative z-10 flex max-h-[88dvh] w-full max-w-lg flex-col border-x border-t border-[var(--hairline)] bg-[var(--paper-card)] px-4 pb-6 pt-2 shadow-[0_-8px_32px_rgba(22,26,23,0.12)] outline-none"
      >
        <div
          onPointerDown={onHandlePointerDown}
          onPointerMove={onHandlePointerMove}
          onPointerUp={finishDrag}
          onPointerCancel={finishDrag}
          style={{ touchAction: 'none' }}
          className="relative flex shrink-0 cursor-grab items-center justify-center pb-2 pt-1 active:cursor-grabbing"
        >
          <span
            aria-hidden="true"
            className="h-1 w-10 rounded-full bg-[rgba(22,26,23,0.18)]"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="absolute right-0 top-0 flex min-h-11 min-w-11 items-center justify-center rounded-[10px] text-[var(--ink-secondary)] transition-colors hover:bg-[var(--paper-inset)] hover:text-[var(--ink-primary)]"
          >
            <Icon name="x" className="h-5 w-5" />
          </button>
        </div>

        <div className="min-h-0 overflow-y-auto pt-2">
          {children}
        </div>
      </div>
    </div>
  );
}
