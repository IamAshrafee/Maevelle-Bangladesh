'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowLeftIcon } from '@/components/ui/icons';

type BackTarget = { readonly href: string; readonly label: string; readonly mobileLabel: string };

const DEFAULT_BACK: BackTarget = {
  href: '/cart',
  label: 'Back to bag',
  mobileLabel: 'Bag',
};

const BACK_EVENT = 'maevelle:checkout-back-target';

export function setCheckoutBackTarget(target: BackTarget | null) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<BackTarget | null>(BACK_EVENT, { detail: target }));
}

export function CheckoutBackLink() {
  const [target, setTarget] = useState<BackTarget>(DEFAULT_BACK);

  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<BackTarget | null>).detail;
      setTarget(detail ?? DEFAULT_BACK);
    };
    window.addEventListener(BACK_EVENT, handler);
    return () => window.removeEventListener(BACK_EVENT, handler);
  }, []);

  return (
    <Link
      aria-label={target.label}
      className="inline-flex min-h-10 items-center gap-1.5 rounded-full px-2.5 text-label-md font-semibold text-on-surface-variant transition-colors duration-150 hover:bg-surface-container-low hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      href={target.href}
    >
      <ArrowLeftIcon aria-hidden="true" size={16} />
      <span className="hidden sm:inline">{target.label}</span>
      <span className="sm:hidden">{target.mobileLabel}</span>
    </Link>
  );
}
