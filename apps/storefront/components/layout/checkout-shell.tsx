import type { ReactNode } from 'react';
import Link from 'next/link';
import { Container } from '@/components/layout/container';
import { CheckoutBackLink } from '@/components/layout/checkout-back-link';
import { CheckoutSupportLink } from '@/components/layout/checkout-support-link';
import { LockIcon } from '@/components/ui/icons';

export function CheckoutShell({
  children,
  storeName = 'Maevelle',
}: {
  readonly children: ReactNode;
  readonly storeName?: string;
}) {
  return (
    <div className="flex min-h-dvh flex-col bg-background text-on-surface">
      <header className="sticky top-0 z-30 border-b border-border-subtle bg-surface/95 pt-safe backdrop-blur-md">
        <Container className="grid h-16 grid-cols-[1fr_auto_1fr] items-center gap-3">
          <div className="flex min-w-0 justify-start">
            <CheckoutBackLink />
          </div>

          <Link
            aria-label={`${storeName} storefront`}
            className="flex flex-col items-center select-none focus-visible:rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-focus"
            href="/shop"
          >
            <span className="font-serif text-[22px] leading-none font-semibold tracking-tight text-primary sm:text-[24px]">
              {storeName}
            </span>
          </Link>

          <div className="flex min-w-0 justify-end">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-container-low/80 px-2.5 py-1 text-label-sm font-medium text-on-surface-variant sm:px-3">
              <LockIcon aria-hidden="true" className="shrink-0 text-primary" size={13} />
              <span className="hidden sm:inline">Secure checkout</span>
              <span className="sm:hidden">Secure</span>
            </span>
          </div>
        </Container>
      </header>

      <div className="flex-1">{children}</div>

      <footer className="border-t border-border-subtle bg-surface pt-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
        <Container className="flex flex-col gap-3 text-caption text-on-surface-variant sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <span>
              © {new Date().getFullYear()} {storeName} Bangladesh Ltd.
            </span>
            <CheckoutSupportLink />
          </div>
          <nav aria-label="Checkout policies" className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Link
              className="transition-colors duration-150 hover:text-primary"
              href="/policies/shipping"
              rel="noopener noreferrer"
              target="_blank"
            >
              Shipping<span className="sr-only"> (opens in a new tab)</span>
            </Link>
            <Link
              className="transition-colors duration-150 hover:text-primary"
              href="/policies/returns"
              rel="noopener noreferrer"
              target="_blank"
            >
              Returns<span className="sr-only"> (opens in a new tab)</span>
            </Link>
            <Link
              className="transition-colors duration-150 hover:text-primary"
              href="/policies/privacy"
              rel="noopener noreferrer"
              target="_blank"
            >
              Privacy<span className="sr-only"> (opens in a new tab)</span>
            </Link>
            <Link
              className="transition-colors duration-150 hover:text-primary"
              href="/policies/terms"
              rel="noopener noreferrer"
              target="_blank"
            >
              Terms<span className="sr-only"> (opens in a new tab)</span>
            </Link>
          </nav>
        </Container>
      </footer>
    </div>
  );
}
