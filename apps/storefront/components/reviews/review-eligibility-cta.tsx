'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ShieldCheckIcon } from '@/components/ui/icons';

export interface ReviewEligibilityCtaProps {
  readonly productId: string;
  readonly organizationId: string;
}

export function ReviewEligibilityCta({ organizationId }: ReviewEligibilityCtaProps) {
  const searchParams = useSearchParams();
  const token = searchParams.get('token');

  return (
    <aside
      aria-label="Review authenticity information"
      className="flex flex-col items-start justify-between gap-4 rounded-3xl border border-border-subtle bg-surface-container-low/65 p-4 sm:flex-row sm:items-center sm:p-5"
    >
      <div className="flex min-w-0 items-start gap-3">
        <div
          aria-hidden="true"
          className="flex size-10 shrink-0 items-center justify-center rounded-full bg-surface-container-high text-primary"
        >
          <ShieldCheckIcon size={19} />
        </div>
        <div className="min-w-0 space-y-0.5">
          <strong className="block text-body-sm font-semibold text-on-surface">
            Authentic Verified Reviews
          </strong>
          <p className="m-0 text-caption leading-relaxed text-on-surface-variant">
            Maevelle reviews are collected exclusively from customers with verified purchases. When
            your order is delivered, you receive a secure link to share your experience.
          </p>
        </div>
      </div>

      {token ? (
        <Link
          className="inline-flex min-h-10 shrink-0 items-center justify-center rounded-full bg-primary px-5 text-label-md font-semibold text-white no-underline shadow-xs press-cta hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          href={`/reviews/submit?token=${encodeURIComponent(token)}&organizationId=${encodeURIComponent(organizationId)}`}
        >
          Write a Review
        </Link>
      ) : null}
    </aside>
  );
}
