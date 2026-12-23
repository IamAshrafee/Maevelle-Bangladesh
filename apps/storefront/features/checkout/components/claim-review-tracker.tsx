'use client';

import type {
  CheckoutOrderPaymentDto,
  CheckoutPaymentClaimDto,
  MfsGuideLanguage,
} from '@maevelle/contracts';
import { CheckIcon, ClockIcon } from '@/components/ui/icons';
import { Notice } from '@/components/ui/notice';
import {
  claimReviewStateLabel,
  claimReviewStateLabelBn,
  claimStatusLabel,
  claimStatusLabelBn,
  formatDhakaDateTime,
} from '../order-payment-labels';

function VerificationTimeline({
  claim,
  isBn,
}: {
  claim: CheckoutPaymentClaimDto;
  isBn: boolean;
}) {
  if (claim.status === 'REJECTED' || claim.reviewState === 'CORRECTION_REQUESTED') return null;
  const verified = claim.status === 'VERIFIED';

  const steps = [
    { label: isBn ? 'তথ্য জমা হয়েছে' : 'Details submitted', state: 'done' as const },
    {
      label: isBn ? 'স্টেটমেন্ট যাচাই' : 'Verifying transfer',
      state: verified ? ('done' as const) : ('active' as const),
    },
    {
      label: isBn ? 'অর্ডার নিশ্চিত ও ডিসপ্যাচ' : 'Confirmed & dispatch',
      state: verified ? ('done' as const) : ('pending' as const),
    },
  ];

  return (
    <ol
      aria-label={isBn ? 'যাচাইয়ের ধাপ' : 'Verification progress'}
      className="grid gap-2.5 rounded-xl bg-surface-container-low/65 p-3.5 sm:grid-cols-3 sm:gap-3"
    >
      {steps.map((step) => (
        <li key={step.label} className="flex items-center gap-2 text-xs">
          <span
            aria-hidden="true"
            className={`flex size-5 shrink-0 items-center justify-center rounded-full ${
              step.state === 'done'
                ? 'bg-success-subtle text-success'
                : step.state === 'active'
                  ? 'bg-primary-fixed/60 text-primary'
                  : 'bg-surface-container text-on-surface-variant'
            }`}
          >
            {step.state === 'done' ? (
              <CheckIcon size={11} strokeWidth="3" />
            ) : step.state === 'active' ? (
              <ClockIcon size={11} />
            ) : (
              <span className="size-1.5 rounded-full bg-current opacity-60" />
            )}
          </span>
          <span
            className={
              step.state === 'active'
                ? 'font-semibold text-on-surface'
                : step.state === 'done'
                  ? 'font-medium text-on-surface'
                  : 'text-on-surface-variant'
            }
          >
            {step.label}
          </span>
        </li>
      ))}
    </ol>
  );
}

function ClaimCard({
  claim,
  lang,
}: {
  claim: CheckoutPaymentClaimDto;
  lang: MfsGuideLanguage;
}) {
  const isBn = lang === 'bn';
  const isVerified = claim.status === 'VERIFIED';
  const isRejected = claim.status === 'REJECTED';

  const statusVariantClass = isVerified
    ? 'bg-success/10 text-success border-success/30'
    : isRejected
      ? 'bg-error-container/70 text-on-error-container border-error/30'
      : 'bg-warning/10 text-warning border-warning/30';

  const reviewStateVariantClass =
    claim.reviewState === 'CORRECTION_REQUESTED'
      ? 'bg-error-container/70 text-on-error-container'
      : claim.reviewState === 'UNDER_REVIEW' || claim.reviewState === 'ESCALATED'
        ? 'bg-primary/10 text-primary'
        : claim.reviewState === 'RESOLVED'
          ? 'bg-success/10 text-success'
          : 'bg-surface-container text-on-surface-variant';

  const statusText = isBn ? claimStatusLabelBn[claim.status] : claimStatusLabel[claim.status];
  const reviewText = isBn
    ? claimReviewStateLabelBn[claim.reviewState]
    : claimReviewStateLabel[claim.reviewState];

  return (
    <div className="space-y-3 rounded-xl border border-border-subtle bg-surface-container-low/60 p-3.5 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-on-surface-variant">
            {claim.referenceKind === 'SENDER_MOBILE'
              ? isBn
                ? 'পাঠানো মোবাইল নাম্বার'
                : 'Sender Mobile'
              : claim.customerReference
                ? isBn
                  ? 'জমা দেওয়া TrxID'
                  : 'Submitted TrxID'
                : isBn
                  ? 'ক্লেইম রেফারেন্স'
                  : 'Claim Reference'}
          </span>
          <p className="font-mono text-sm font-semibold text-on-surface break-all">
            {claim.customerReference ?? `${claim.id.slice(0, 8)}…${claim.id.slice(-4)}`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${statusVariantClass}`}
          >
            {statusText}
          </span>
          <span
            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${reviewStateVariantClass}`}
          >
            {reviewText}
          </span>
        </div>
      </div>

      <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-xs text-on-surface-variant">
        <span>
          {isBn ? 'জমার সময়: ' : 'Submitted: '}
          <strong>{formatDhakaDateTime(claim.submittedAt)}</strong>{' '}
          {isBn ? '(বাংলাদেশ সময়)' : '(BD Time)'}
        </span>
      </div>

      {claim.reviewState === 'CORRECTION_REQUESTED' && (
        <Notice variant="warning">
          {isBn ? (
            <>
              <strong>সংশোধন প্রয়োজন:</strong> এই তথ্যটি যাচাই করা যায়নি। অনুগ্রহ করে SMS রিসিট
              মিলিয়ে সঠিক TrxID বা নাম্বার আবার জমা দিন অথবা সাপোর্টে যোগাযোগ করুন।
            </>
          ) : (
            <>
              <strong>Correction requested:</strong> Our team could not verify this transfer. Please
              double-check your SMS receipt and submit the correct TrxID or sender number, or
              contact support.
            </>
          )}
        </Notice>
      )}

      {claim.reviewState === 'UNDER_REVIEW' && (
        <p className="text-xs text-on-surface-variant">
          {isBn
            ? 'আমাদের টিম এখন এই পেমেন্টটি স্টেটমেন্টের সাথে মিলিয়ে দেখছে।'
            : 'Our team is currently verifying this transfer against incoming statements.'}
        </p>
      )}

      {claim.reviewState === 'ESCALATED' && (
        <p className="text-xs text-on-surface-variant">
          {isBn
            ? 'পেমেন্টটি সিনিয়র টিম দ্বারা পুনরায় যাচাই করা হচ্ছে।'
            : 'This payment submission is under senior review for reconciliation.'}
        </p>
      )}
    </div>
  );
}

export function ClaimReviewTracker({
  payment,
  lang = 'en',
  hideStepNumber = false,
}: {
  payment: CheckoutOrderPaymentDto;
  lang?: MfsGuideLanguage;
  hideStepNumber?: boolean;
}) {
  const isBn = lang === 'bn';
  const claims =
    payment.openClaims.length > 0
      ? payment.openClaims
      : payment.latestClaim
        ? [payment.latestClaim]
        : [];

  if (claims.length === 0) return null;

  const reviewDeadline = formatDhakaDateTime(payment.reviewDeadline);
  const primaryClaim = claims[0]!;

  return (
    <div className="space-y-4 rounded-2xl border border-border-subtle bg-surface-container-lowest p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-3">
        <div className="flex items-center gap-2.5">
          {!hideStepNumber && (
            <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-white">
              3
            </span>
          )}
          <div>
            <h4 className="font-serif text-headline-md leading-snug font-semibold text-on-surface">
              {isBn ? 'যাচাইয়ের অবস্থা' : 'Verification Status'}
            </h4>
            <p className="text-caption text-on-surface-variant">
              {isBn
                ? 'আপনার জমা দেওয়া পেমেন্ট তথ্যের আপডেট।'
                : 'Tracking your submitted payment details.'}
            </p>
          </div>
        </div>
        {reviewDeadline && (
          <span className="rounded-full bg-surface-container-low px-2.5 py-1 text-caption text-on-surface-variant">
            {isBn ? 'প্রত্যাশিত যাচাই: ' : 'Expected by: '}
            <strong className="text-on-surface">{reviewDeadline}</strong>
          </span>
        )}
      </div>

      <VerificationTimeline claim={primaryClaim} isBn={isBn} />

      <div className="space-y-3">
        {claims.map((claim) => (
          <ClaimCard key={claim.id} claim={claim} lang={lang} />
        ))}
      </div>

      <p className="text-caption leading-relaxed text-on-surface-variant">
        {isBn
          ? 'নতুন করে টাকা পাঠানোর প্রয়োজন নেই। আপনি নির্ভয়ে এই পেজটি বন্ধ করতে পারেন — যাচাই শেষে My Orders বা Track Order থেকে আপডেট দেখতে পারবেন।'
          : 'No need to send money again. You can safely close this page — check back anytime in My Orders or Track Order.'}
      </p>
    </div>
  );
}
