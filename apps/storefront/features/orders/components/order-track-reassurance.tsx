'use client';

import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { ShieldCheckIcon, SupportAgentIcon } from '@/components/ui/icons';
import { openStorefrontChat } from '@/features/chat/page-context';

export function OrderTrackReassurance() {
  return (
    <section aria-label="Order help and support" className="flex w-full flex-col gap-3">
      <div className="flex flex-col gap-3 rounded-2xl border border-border-subtle bg-surface-container-lowest p-4 shadow-xs sm:p-5">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-primary-subtle text-primary">
            <SupportAgentIcon aria-hidden="true" size={17} />
          </span>
          <div className="min-w-0">
            <h3 className="font-serif text-base font-semibold text-on-surface">
              Need help with your order?
            </h3>
            <p className="mt-1 text-caption leading-relaxed text-on-surface-variant">
              Our team can help with delivery updates, address questions, or payment verification.
            </p>
          </div>
        </div>

        <Button
          fullWidth
          onClick={() => openStorefrontChat()}
          size="md"
          type="button"
          variant="outline"
        >
          Chat with support
        </Button>

        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-border-subtle pt-3 text-caption">
          <Link
            className="inline-flex min-h-9 items-center font-semibold text-primary underline underline-offset-4 transition-colors hover:text-primary-hover"
            href="/account/orders"
          >
            My Orders
          </Link>
          <Link
            className="inline-flex min-h-9 items-center font-medium text-on-surface-variant underline underline-offset-4 transition-colors hover:text-primary"
            href="/policies/shipping"
          >
            Shipping &amp; delivery
          </Link>
          <Link
            className="inline-flex min-h-9 items-center font-semibold text-primary underline underline-offset-4 transition-colors hover:text-primary-hover"
            href="/contact"
          >
            Contact Us
          </Link>
        </div>
      </div>

      <div className="flex items-start gap-2.5 rounded-xl border border-border-subtle/80 bg-surface-container-low px-3.5 py-3 text-caption text-on-surface-variant">
        <ShieldCheckIcon aria-hidden="true" className="mt-0.5 shrink-0 text-primary" size={15} />
        <p className="leading-relaxed">
          For your privacy, this lookup hides your full street address, email, and payment
          credentials. Sign in to My Orders for full account order details.
        </p>
      </div>
    </section>
  );
}
