'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import type { ApiEnvelope, ReviewEligibilityDto } from '@maevelle/contracts';
import { Container } from '@/components/layout/container';
import { StatePageCard } from '@/components/layout/state-page-card';
import { ReviewForm } from '@/components/reviews/review-form';
import { Button } from '@/components/ui/button';
import { AlertCircleIcon, ArrowLeftIcon, CheckIcon } from '@/components/ui/icons';
import { Spinner } from '@/components/ui/spinner';
import {
  catalogPillLinkStyle,
  catalogPrimaryPillLinkStyle,
} from '@/features/catalog/components/listing-layout';

export default function SubmitReviewPage() {
  return (
    <Suspense
      fallback={
        <StatePageCard
          description="Loading your secure review invitation…"
          icon={<Spinner label="Loading review details" size="md" />}
          title="Preparing your review"
          tone="neutral"
        />
      }
    >
      <ReviewSubmitContent />
    </Suspense>
  );
}

const errorCopy: Record<string, { title: string; description: string }> = {
  EXPIRED_TOKEN: {
    title: 'Review link expired',
    description:
      'This post-delivery review invitation has expired. Review invitations remain valid for 30 days after delivery.',
  },
  REVOKED_TOKEN: {
    title: 'Review link revoked',
    description:
      'This review invitation is no longer active. If you need assistance, please contact Maevelle customer support.',
  },
  NOT_DELIVERED: {
    title: 'Order is awaiting delivery',
    description:
      'Reviews can be submitted once your order has been successfully delivered by our courier partner.',
  },
  ORDER_CANCELLED: {
    title: 'Order was cancelled',
    description:
      'This order was cancelled before fulfillment, so it is not eligible for a product review.',
  },
  WITHDRAWN: {
    title: 'Review removed',
    description: 'Your review has been successfully removed.',
  },
  INVALID_TOKEN: {
    title: 'Invalid review link',
    description:
      'We could not verify this review invitation link. Please check your notification message for the correct link.',
  },
  NETWORK_ERROR: {
    title: 'Connection error',
    description:
      'Could not reach the Maevelle verification service. Please check your internet connection and try again.',
  },
};

function ReviewSubmitContent() {
  const searchParams = useSearchParams();
  const organizationId = searchParams.get('organizationId');
  const token = searchParams.get('token');

  const [eligibility, setEligibility] = useState<ReviewEligibilityDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorReason, setErrorReason] = useState<string | null>(null);
  const [editMode, setEditMode] = useState(false);

  useEffect(() => {
    if (!organizationId || !token) {
      setLoading(false);
      return;
    }

    const controller = new AbortController();

    async function checkEligibility() {
      try {
        setLoading(true);
        setErrorReason(null);

        const query = new URLSearchParams({
          organizationId: organizationId!,
          accessToken: token!,
        });

        const res = await fetch(`/api/reviews/eligibility?${query}`, {
          signal: controller.signal,
        });

        if (!res.ok) {
          const errPayload = await res.json().catch(() => undefined);
          setErrorReason(errPayload?.error?.code ?? 'INVALID_TOKEN');
          return;
        }

        const json = (await res.json()) as ApiEnvelope<ReviewEligibilityDto>;
        setEligibility(json.data);

        if (!json.data.eligible) {
          setErrorReason(json.data.reason ?? 'NOT_ELIGIBLE');
        }
      } catch {
        if (!controller.signal.aborted) {
          setErrorReason('NETWORK_ERROR');
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    void checkEligibility();
    return () => controller.abort();
  }, [organizationId, token]);

  // Case 1: Missing URL parameters
  if (!organizationId || !token) {
    return (
      <StatePageCard
        actions={
          <Link className={catalogPrimaryPillLinkStyle} href="/shop" prefetch={false}>
            Return to storefront
          </Link>
        }
        description="This review invitation link is incomplete or missing its secure access token. Please use the link sent in your post-delivery email or SMS."
        eyebrow="Verified purchase"
        icon={<AlertCircleIcon size={24} />}
        title="Review link unavailable"
        tone="warning"
      />
    );
  }

  // Case 2: Loading eligibility verification
  if (loading) {
    return (
      <StatePageCard
        description="Checking your review invitation securely…"
        icon={<Spinner label="Verifying review authorization" size="md" />}
        title="Verifying authorization"
        tone="neutral"
      />
    );
  }

  // Case 3: Customer already reviewed this product
  if (errorReason === 'ALREADY_REVIEWED' || eligibility?.reason === 'ALREADY_REVIEWED') {
    if (!editMode) {
      return (
        <StatePageCard
          actions={
            <>
              <Button
                className="rounded-full px-6"
                onClick={() => setEditMode(true)}
                variant="primary"
              >
                Edit your review
              </Button>
              <Link className={catalogPillLinkStyle} href="/shop" prefetch={false}>
                Continue browsing
              </Link>
            </>
          }
          description={
            <>
              Thank you for sharing your experience. We already have your active review for{' '}
              <strong className="font-semibold text-on-surface">
                {eligibility?.productTitle ?? 'this item'}
              </strong>
              .
            </>
          }
          eyebrow="Verified purchase"
          icon={<CheckIcon size={24} />}
          meta={
            eligibility?.variantLabel ? (
              <span>
                Purchased:{' '}
                <strong className="font-semibold text-on-surface">
                  {eligibility.variantLabel}
                </strong>
              </span>
            ) : undefined
          }
          title="You have already reviewed this product"
          tone="success"
        />
      );
    }

    return (
      <main className="py-8 sm:py-12">
        <Container className="space-y-4" size="narrow">
          <button
            className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-full px-3 text-label-md font-semibold text-on-surface-variant transition-colors hover:bg-surface-container-low hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            onClick={() => setEditMode(false)}
            type="button"
          >
            <ArrowLeftIcon aria-hidden="true" size={16} />
            <span>Back</span>
          </button>
          <ReviewForm
            accessToken={token}
            eligibility={eligibility!}
            existingReviewId={eligibility?.existingReviewId}
            mode="edit"
            onSuccess={() => setEditMode(false)}
            onWithdrawn={() => {
              setEligibility(null);
              setErrorReason('WITHDRAWN');
              setEditMode(false);
            }}
            organizationId={organizationId}
          />
        </Container>
      </main>
    );
  }

  // Case 4: Other eligibility failures
  if (errorReason) {
    const info = errorCopy[errorReason] ?? {
      title: 'Review not available',
      description: 'You are not currently eligible to submit a review for this purchase.',
    };

    return (
      <StatePageCard
        actions={
          <Link className={catalogPrimaryPillLinkStyle} href="/shop" prefetch={false}>
            Browse Maevelle
          </Link>
        }
        description={info.description}
        icon={<AlertCircleIcon size={24} />}
        title={info.title}
        tone={errorReason === 'WITHDRAWN' ? 'neutral' : 'danger'}
      />
    );
  }

  // Case 5: Eligible customer review form
  if (!eligibility || !eligibility.eligible) {
    return null;
  }

  return (
    <main className="py-8 sm:py-12">
      <Container size="narrow">
        <ReviewForm
          accessToken={token}
          eligibility={eligibility}
          mode="create"
          organizationId={organizationId}
        />
      </Container>
    </main>
  );
}
