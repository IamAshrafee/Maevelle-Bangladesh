'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { cx } from '@/components/ui/classnames';
import {
  AlertCircleIcon,
  CheckIcon,
  CloseIcon,
  HeartIcon,
  ShoppingBagIcon,
} from '@/components/ui/icons';
import {
  dismissStorefrontToast,
  pauseStorefrontToast,
  resumeStorefrontToast,
  type StorefrontToastIcon,
  type StorefrontToastState,
  useStorefrontToast,
} from './storefront-toast';

function ToastIcon({ icon }: { icon: StorefrontToastIcon }) {
  switch (icon) {
    case 'heart':
      return <HeartIcon aria-hidden="true" className="text-secondary-fixed-dim" filled size={14} />;
    case 'heart-outline':
      return <HeartIcon aria-hidden="true" className="text-inverse-on-surface/80" size={14} />;
    case 'bag':
      return <ShoppingBagIcon aria-hidden="true" className="text-inverse-primary" size={14} />;
    case 'check':
      return <CheckIcon aria-hidden="true" className="text-inverse-primary" size={14} />;
    case 'alert':
      return <AlertCircleIcon aria-hidden="true" className="text-error-container" size={14} />;
  }
}

export function StorefrontToastViewport() {
  const toast = useStorefrontToast();
  const [rendered, setRendered] = useState<StorefrontToastState | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (toast) {
      setRendered(toast);
      const frame = window.requestAnimationFrame(() => setVisible(true));
      return () => window.cancelAnimationFrame(frame);
    }

    setVisible(false);
    const timer = window.setTimeout(() => setRendered(null), 220);
    return () => window.clearTimeout(timer);
  }, [toast]);

  if (!rendered) return null;

  return (
    <div
      aria-live={rendered.tone === 'danger' ? 'assertive' : 'polite'}
      className="pointer-events-none fixed inset-x-0 bottom-[calc(var(--storefront-bottom-clearance,calc(env(safe-area-inset-bottom,0px)+5.25rem))+0.5rem)] z-[60] flex justify-center px-4 lg:bottom-6"
      role="status"
    >
      <div
        key={rendered.revision}
        className={cx(
          'pointer-events-auto inline-flex max-w-[min(92vw,26rem)] items-center gap-2 rounded-full border px-3.5 py-2 font-label-md text-xs font-semibold shadow-[0_10px_28px_rgb(30_27_25/24%)] transition-[opacity,transform] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-opacity',
          rendered.tone === 'danger'
            ? 'border-danger/30 bg-error-container text-on-error-container'
            : 'border-white/10 bg-inverse-surface/95 text-inverse-on-surface backdrop-blur-md',
          visible ? 'translate-y-0 scale-100 opacity-100' : 'translate-y-2 scale-95 opacity-0',
        )}
        onBlur={resumeStorefrontToast}
        onFocus={pauseStorefrontToast}
        onMouseEnter={pauseStorefrontToast}
        onMouseLeave={resumeStorefrontToast}
      >
        {rendered.icon ? <ToastIcon icon={rendered.icon} /> : null}
        <span className="truncate">{rendered.message}</span>
        {rendered.action ? (
          rendered.action.href ? (
            <Link
              className="ml-1 inline-flex shrink-0 select-none items-center rounded-full bg-white/12 px-2.5 py-1 text-[11px] font-bold text-inverse-on-surface press-chip hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-inverse-primary"
              href={rendered.action.href}
              onClick={dismissStorefrontToast}
            >
              {rendered.action.label}
            </Link>
          ) : (
            <button
              className="ml-1 inline-flex shrink-0 cursor-pointer select-none items-center rounded-full bg-white/12 px-2.5 py-1 text-[11px] font-bold text-inverse-on-surface press-chip hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-inverse-primary"
              onClick={() => {
                rendered.action?.onClick?.();
                dismissStorefrontToast();
              }}
              type="button"
            >
              {rendered.action.label}
            </button>
          )
        ) : null}
        {rendered.tone === 'danger' && !rendered.action ? (
          <button
            aria-label="Dismiss message"
            className="ml-0.5 inline-flex size-6 shrink-0 cursor-pointer select-none items-center justify-center rounded-full text-current/70 press-icon hover:bg-black/10 hover:text-current focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            onClick={dismissStorefrontToast}
            type="button"
          >
            <CloseIcon size={12} />
          </button>
        ) : null}
      </div>
    </div>
  );
}
