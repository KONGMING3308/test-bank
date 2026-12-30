import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Close } from './icons.jsx';

export function SkipLink() {
  return <a className="skip-link" href="#main-content">跳到主要内容</a>;
}

export function Brand({ href = '/', compact = false, className = '' }) {
  return (
    <a className={`brand ${compact ? 'brand-compact' : ''} ${className}`} href={href} aria-label="测试题库 首页">
      <span className="brand-mark" aria-hidden="true">
        <svg viewBox="0 0 44 44" width="36" height="36" fill="none">
          <path d="M22 2.5 41.5 22 22 41.5 2.5 22 22 2.5Z" stroke="currentColor" strokeWidth="1.15" opacity=".52" />
          <path d="M22 8.5 35.5 22 22 35.5 8.5 22 22 8.5Z" stroke="currentColor" strokeWidth="1.1" />
          <path d="m14.3 29.6 7.7-15.6 7.7 15.6M17.3 24.4h9.4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
      <span className="brand-text">
        <span className="brand-cn">测试题库</span>
        {!compact && <span className="brand-en">TEST BANK</span>}
      </span>
    </a>
  );
}

export function Ambient({ variant = 'home' }) {
  return (
    <div className={`ambient ambient-${variant}`} aria-hidden="true">
      <div className="ambient-glow" />
      <div className="ambient-grid" />
      <div className="ambient-beam" />
    </div>
  );
}

export function LoadingScreen({ label = '正在加载…' }) {
  return (
    <div className="loading-screen">
      <Brand />
      <div className="loading-core" role="status" aria-live="polite">
        <span className="loading-ring" aria-hidden="true" />
        <p>{label}</p>
      </div>
    </div>
  );
}

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="footer-inner">
        <span>© 2026 测试题库 · TEST BANK</span>
        <span className="footer-motto">LOCAL-FIRST · 让每一次作答都有回响</span>
      </div>
    </footer>
  );
}

export function Modal({ open, onClose, children, size = 'md', ariaLabel = '弹窗' }) {
  const cardRef = useRef(null);
  const restoreRef = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return undefined;
    restoreRef.current = document.activeElement;
    const card = cardRef.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const getFocusable = () => Array.from(
      card?.querySelectorAll(
        'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ) || [],
    ).filter((el) => el.getClientRects().length > 0);

    const timer = window.setTimeout(() => {
      const first = card?.querySelector('[data-autofocus]') || getFocusable()[0] || card;
      first?.focus?.();
    }, 20);

    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeRef.current?.();
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = getFocusable();
      if (!focusable.length) {
        event.preventDefault();
        card?.focus?.();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !card?.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      if (restoreRef.current && typeof restoreRef.current.focus === 'function') {
        window.setTimeout(() => restoreRef.current?.focus?.(), 0);
      }
    };
  }, [open]);

  if (!open) return null;
  return createPortal(
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) closeRef.current?.();
      }}
    >
      <section ref={cardRef} className={`modal-card modal-${size}`} role="dialog" aria-modal="true" aria-label={ariaLabel} tabIndex={-1}>
        <button type="button" className="modal-close" onClick={() => closeRef.current?.()} aria-label="关闭弹窗">
          <Close size={18} />
        </button>
        {children}
      </section>
    </div>,
    document.body,
  );
}

export function InlineError({ children, onRetry, retryText = '重试' }) {
  if (!children) return null;
  return (
    <div className="inline-error" role="alert">
      <span>{children}</span>
      {onRetry && <button type="button" className="text-btn" onClick={onRetry}>{retryText}</button>}
    </div>
  );
}
