'use client';

import Link, { type LinkProps } from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import { detectInAppBrowser } from '@/lib/browser/in-app-browser';

export type CheckoutPolicyLinkProps = Omit<LinkProps, 'target' | 'rel'> & {
  readonly className?: string;
  readonly children: ReactNode;
};

/**
 * Opens policy pages in a new tab on desktop/standard browsers, while navigating
 * cleanly in-place inside embedded WebViews (Instagram/Facebook/Messenger IAB) where
 * `target="_blank"` popups can silently fail or lose state. Checkout drafts persist
 * automatically on `pagehide` / `visibilitychange`.
 */
export function CheckoutPolicyLink({ children, className, ...props }: CheckoutPolicyLinkProps) {
  const [inApp, setInApp] = useState(false);

  useEffect(() => {
    setInApp(detectInAppBrowser().isInAppBrowser);
  }, []);

  return (
    <Link
      {...props}
      className={className}
      rel={inApp ? undefined : 'noopener noreferrer'}
      target={inApp ? undefined : '_blank'}
    >
      {children}
      {!inApp && <span className="sr-only"> (opens in a new tab)</span>}
    </Link>
  );
}
