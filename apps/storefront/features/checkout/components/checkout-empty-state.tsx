'use client';

import Link from 'next/link';
import { Breadcrumb } from '@/components/ui/breadcrumb';
import { EmptyState } from '@/components/ui/state-panel';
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

      <EmptyState
        action={
          <>
            <Link
              href="/categories"
              className="inline-flex min-h-11 w-full select-none items-center justify-center gap-2 rounded-full bg-primary px-6 text-label-md font-semibold text-white press-cta hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus sm:w-auto"
            >
              <span>Explore collections</span>
              <ArrowRightIcon size={16} />
            </Link>
            <Link
              href="/cart"
              className="inline-flex min-h-11 w-full select-none items-center justify-center gap-2 rounded-full bg-surface-container-lowest px-6 text-label-md font-semibold text-on-surface press-cta hover:bg-surface-container hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus sm:w-auto"
            >
              <ShoppingBagIcon size={16} />
              <span>View shopping bag</span>
            </Link>
          </>
        }
        className="mx-auto max-w-2xl"
        description={
          <>
            You don&apos;t have an active checkout session right now. Add items to your shopping bag
            or select &ldquo;Buy Now&rdquo; on any piece to begin your order.{' '}
            <span className="mt-3 block">
              Looking for a previous order?{' '}
              <Link
                href="/account"
                className="font-semibold text-primary underline underline-offset-4 hover:text-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              >
                Check your account orders
              </Link>
            </span>
          </>
        }
        icon={<ShoppingBagIcon size={26} />}
        title="Your checkout is empty"
        tone="neutral"
      />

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
