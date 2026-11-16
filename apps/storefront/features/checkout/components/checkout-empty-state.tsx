'use client';

import Link from 'next/link';
import {
  ShoppingBagIcon,
  ArrowRightIcon,
  ShieldCheckIcon,
  TruckIcon,
  VerifiedIcon,
} from '@/components/ui/icons';
import { Breadcrumb } from '@/components/ui/breadcrumb';

export function CheckoutEmptyState() {
  return (
    <div className="space-y-8 sm:space-y-12">
      <Breadcrumb
        items={[
          { label: 'Home', href: '/' },
          { label: 'Shopping bag', href: '/cart' },
          { label: 'Checkout', current: true },
        ]}
      />

      <section
        aria-labelledby="empty-checkout-heading"
        className="mx-auto max-w-2xl rounded-3xl border border-border-subtle bg-surface-container-lowest p-6 text-center shadow-raised sm:p-10 md:p-12"
      >
        <div className="mx-auto flex size-16 items-center justify-center rounded-full bg-primary-subtle text-primary sm:size-20">
          <ShoppingBagIcon size={32} />
        </div>

        <h1
          id="empty-checkout-heading"
          className="mt-6 font-serif text-2xl font-semibold text-on-surface sm:text-3xl"
        >
          Your checkout is empty
        </h1>

        <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-on-surface-variant sm:text-base">
          You don&apos;t have an active checkout session right now. Add items to your shopping bag
          or select &ldquo;Buy Now&rdquo; on any piece to begin your order.
        </p>

        <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row sm:gap-4">
          <Link
            href="/categories"
            className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-primary bg-primary px-6 text-sm font-semibold text-white shadow-xs transition-[background-color,border-color,color,transform] duration-150 ease-maevelle hover:border-primary-hover hover:bg-primary-hover active:scale-98 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus sm:w-auto"
          >
            <span>Explore collections</span>
            <ArrowRightIcon size={18} />
          </Link>
          <Link
            href="/cart"
            className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-border-strong bg-surface-container-lowest px-6 text-sm font-semibold text-on-surface transition-[background-color,border-color,color,transform] duration-150 ease-maevelle hover:border-primary hover:bg-primary-subtle hover:text-primary active:scale-98 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus sm:w-auto"
          >
            <ShoppingBagIcon size={18} />
            <span>View shopping bag</span>
          </Link>
        </div>

        <div className="mt-8 border-t border-border-subtle pt-6">
          <p className="text-xs text-on-surface-variant sm:text-sm">
            Looking for a previous order?{' '}
            <Link
              href="/account"
              className="font-medium text-primary underline underline-offset-4 hover:text-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              Check your account orders
            </Link>
          </p>
        </div>
      </section>

      {/* Trust & Reassurance Pillars */}
      <section
        aria-label="Maevelle shopping guarantees"
        className="mx-auto grid max-w-3xl grid-cols-1 gap-4 sm:grid-cols-3"
      >
        <div className="flex items-start gap-3.5 rounded-2xl border border-border-subtle bg-surface-container-low p-4">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
            <VerifiedIcon size={18} />
          </div>
          <div className="text-left">
            <h2 className="text-xs font-semibold text-on-surface sm:text-sm">
              100% Authentic Luxury
            </h2>
            <p className="mt-0.5 text-xs leading-relaxed text-on-surface-variant">
              Every jewelry piece is verified and crafted with certified authenticity.
            </p>
          </div>
        </div>

        <div className="flex items-start gap-3.5 rounded-2xl border border-border-subtle bg-surface-container-low p-4">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
            <TruckIcon size={18} />
          </div>
          <div className="text-left">
            <h2 className="text-xs font-semibold text-on-surface sm:text-sm">
              Nationwide Delivery
            </h2>
            <p className="mt-0.5 text-xs leading-relaxed text-on-surface-variant">
              Doorstep inspection available across all 64 districts of Bangladesh.
            </p>
          </div>
        </div>

        <div className="flex items-start gap-3.5 rounded-2xl border border-border-subtle bg-surface-container-low p-4">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
            <ShieldCheckIcon size={18} />
          </div>
          <div className="text-left">
            <h2 className="text-xs font-semibold text-on-surface sm:text-sm">
              Secure Checkout
            </h2>
            <p className="mt-0.5 text-xs leading-relaxed text-on-surface-variant">
              Cash on delivery, bKash, and encrypted card settlements.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
