import type { ReactNode } from 'react';
import Link from 'next/link';
import { Container } from '@/components/layout/container';
import { ArrowLeftIcon, LockIcon } from '@/components/ui/icons';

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
        <Container className="flex h-16 items-center justify-between gap-4">
          <Link
            aria-label="Return to shopping bag"
            className="inline-flex min-h-10 items-center gap-1.5 rounded-full px-2.5 text-label-md font-semibold text-on-surface-variant transition-colors duration-150 hover:bg-surface-container-low hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            href="/cart"
          >
            <ArrowLeftIcon aria-hidden="true" size={16} />
            <span className="hidden sm:inline">Back to bag</span>
            <span className="sm:hidden">Bag</span>
          </Link>

          <Link
            aria-label={`${storeName} storefront`}
            className="flex flex-col items-center select-none"
            href="/shop"
          >
            <span className="font-serif text-[22px] leading-none font-semibold tracking-tight text-primary sm:text-[24px]">
              {storeName}
            </span>
          </Link>

          <span className="inline-flex items-center gap-1.5 text-label-sm font-medium text-on-surface-variant">
            <LockIcon aria-hidden="true" className="text-primary" size={14} />
            <span className="hidden sm:inline">Secure checkout</span>
            <span className="sr-only sm:hidden">Secure checkout</span>
          </span>
        </Container>
      </header>

      <div className="flex-1">{children}</div>

      <footer className="border-t border-border-subtle bg-surface py-5">
        <Container className="flex flex-wrap items-center justify-between gap-3 text-caption text-on-surface-variant">
          <span>
            © {new Date().getFullYear()} {storeName} Bangladesh Ltd.
          </span>
          <nav aria-label="Checkout policies" className="flex flex-wrap items-center gap-4">
            <Link
              className="transition-colors duration-150 hover:text-primary"
              href="/policies/shipping"
            >
              Shipping
            </Link>
            <Link
              className="transition-colors duration-150 hover:text-primary"
              href="/policies/returns"
            >
              Returns
            </Link>
            <Link
              className="transition-colors duration-150 hover:text-primary"
              href="/policies/privacy"
            >
              Privacy
            </Link>
          </nav>
        </Container>
      </footer>
    </div>
  );
}
