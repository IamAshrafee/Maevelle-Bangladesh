import type { ReactNode } from 'react';
import Link from 'next/link';
import { Container } from '@/components/layout/container';
import { CheckoutBackLink } from '@/components/layout/checkout-back-link';
import { CheckoutPolicyLink } from '@/components/layout/checkout-policy-link';
import { CheckoutSupportLink } from '@/components/layout/checkout-support-link';
import { LockIcon } from '@/components/ui/icons';
import { liquidGlassClassName } from '@/components/ui/liquid-glass';

export function CheckoutShell({
  children,
  storeName = 'Maevelle',
}: {
  readonly children: ReactNode;
  readonly storeName?: string;
}) {
  return (
    <div className="flex min-h-svh w-full min-w-0 flex-1 flex-col bg-background text-on-surface">
      <header className={liquidGlassClassName('chrome', 'sticky top-0 z-30 border-b pt-safe')}>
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

      <div className="min-w-0 flex-1">{children}</div>

      <footer className="border-t border-border-subtle bg-surface pt-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
        <Container className="flex flex-col gap-3 text-caption text-on-surface-variant sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <span>
              © {new Date().getFullYear()} {storeName} Bangladesh Ltd.
            </span>
            <CheckoutSupportLink />
          </div>
          <nav aria-label="Checkout policies" className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <CheckoutPolicyLink
              className="transition-colors duration-150 hover:text-primary"
              href="/policies/shipping"
            >
              Shipping
            </CheckoutPolicyLink>
            <CheckoutPolicyLink
              className="transition-colors duration-150 hover:text-primary"
              href="/policies/returns"
            >
              Returns
            </CheckoutPolicyLink>
            <CheckoutPolicyLink
              className="transition-colors duration-150 hover:text-primary"
              href="/policies/privacy"
            >
              Privacy
            </CheckoutPolicyLink>
            <CheckoutPolicyLink
              className="transition-colors duration-150 hover:text-primary"
              href="/policies/terms"
            >
              Terms
            </CheckoutPolicyLink>
            <CheckoutPolicyLink
              className="font-medium transition-colors duration-150 hover:text-primary"
              href="/contact"
            >
              Contact
            </CheckoutPolicyLink>
          </nav>
        </Container>
      </footer>
    </div>
  );
}
