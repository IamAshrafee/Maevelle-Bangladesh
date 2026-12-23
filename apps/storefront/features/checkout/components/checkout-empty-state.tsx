'use client';

import Link from 'next/link';
import { Breadcrumb } from '@/components/ui/breadcrumb';
import {
  ArrowRightIcon,
  ShieldCheckIcon,
  ShoppingBagIcon,
  TruckIcon,
  VerifiedIcon,
} from '@/components/ui/icons';

export function CheckoutEmptyState() {
  return (
    <div className="space-y-8 sm:space-y-12">
      <Breadcrumb
        items={[
          { label: 'All Pieces', href: '/shop' },
          { label: 'Shopping bag', href: '/cart' },
          { label: 'Checkout', current: true },
        ]}
      />

      <section
        aria-labelledby="empty-checkout-heading"
        className="mx-auto max-w-2xl rounded-3xl border border-border-subtle bg-surface-container-low/80 p-6 text-center sm:p-10 md:p-12"
      >
        <div className="mx-auto flex size-16 items-center justify-center rounded-full bg-surface-container-lowest text-primary shadow-raised sm:size-20">
          <ShoppingBagIcon size={30} />
        </div>

        <h1
          id="empty-checkout-heading"
          className="mt-6 font-serif text-[1.75rem] leading-[1.15] font-semibold tracking-[-0.02em] text-on-surface sm:text-[2.25rem]"
        >
          Your checkout is empty
        </h1>

        <p className="mx-auto mt-3 max-w-md text-body-md leading-relaxed text-on-surface-variant">
          You don&apos;t have an active checkout session right now. Add items to your shopping bag
          or select &ldquo;Buy Now&rdquo; on any piece to begin your order.
        </p>

        <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row sm:gap-3.5">
          <Link
            href="/categories"
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-primary px-6 text-label-md font-semibold text-white transition-[background-color,transform] duration-150 ease-maevelle hover:bg-primary-hover active:scale-98 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus sm:w-auto"
          >
            <span>Explore collections</span>
            <ArrowRightIcon size={16} />
          </Link>
          <Link
            href="/cart"
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-surface-container-lowest px-6 text-label-md font-semibold text-on-surface transition-[background-color,color,transform] duration-150 ease-maevelle hover:bg-surface-container hover:text-primary active:scale-98 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus sm:w-auto"
          >
            <ShoppingBagIcon size={16} />
            <span>View shopping bag</span>
          </Link>
        </div>

        <div className="mt-8 border-t border-border-subtle pt-6">
          <p className="text-body-sm text-on-surface-variant">
            Looking for a previous order?{' '}
            <Link
              href="/account"
              className="font-semibold text-primary underline underline-offset-4 hover:text-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              Check your account orders
            </Link>
          </p>
        </div>
      </section>

      {/* Trust & Reassurance Pillars */}
      <section
        aria-label="Maevelle shopping guarantees"
        className="mx-auto grid max-w-3xl grid-cols-1 gap-3.5 sm:grid-cols-3"
      >
        <div className="flex items-start gap-3 rounded-2xl border border-border-subtle bg-surface-container-lowest p-4">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary-fixed/40 text-primary">
            <VerifiedIcon size={17} />
          </div>
          <div className="text-left">
            <h2 className="text-body-sm font-semibold text-on-surface">100% Authentic Luxury</h2>
            <p className="mt-0.5 text-caption leading-relaxed text-on-surface-variant">
              Every piece is quality-checked before dispatch for authentic craftsmanship.
            </p>
          </div>
        </div>

        <div className="flex items-start gap-3 rounded-2xl border border-border-subtle bg-surface-container-lowest p-4">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary-fixed/40 text-primary">
            <TruckIcon size={17} />
          </div>
          <div className="text-left">
            <h2 className="text-body-sm font-semibold text-on-surface">Nationwide Delivery</h2>
            <p className="mt-0.5 text-caption leading-relaxed text-on-surface-variant">
              Reliable doorstep delivery across all 64 districts of Bangladesh.
            </p>
          </div>
        </div>

        <div className="flex items-start gap-3 rounded-2xl border border-border-subtle bg-surface-container-lowest p-4">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary-fixed/40 text-primary">
            <ShieldCheckIcon size={17} />
          </div>
          <div className="text-left">
            <h2 className="text-body-sm font-semibold text-on-surface">Secure Checkout</h2>
            <p className="mt-0.5 text-caption leading-relaxed text-on-surface-variant">
              Cash on Delivery and supported mobile wallet payments.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
