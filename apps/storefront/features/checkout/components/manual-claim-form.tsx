'use client';

import { useEffect, useState } from 'react';
import type {
  CheckoutOrderPaymentDto,
  MfsGuideLanguage,
  SubmitCheckoutPaymentClaimDto,
} from '@maevelle/contracts';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Notice } from '@/components/ui/notice';
import { Spinner } from '@/components/ui/spinner';
import {
  advanceFocusOnEnter,
  canonicalizeBdMobileForDisplay,
  normalizeDigitsToAscii,
  scrollToFirstInvalidField,
} from '@/lib/forms/mobile-form-utils';
import { reviewActions } from '../foundation-runtime';
import type { OrderPaymentProjection } from '../order-payment-types';

export function ManualClaimForm({
  payment,
  projection,
  lang = 'en',
  actions,
}: {
  payment: CheckoutOrderPaymentDto;
  projection: OrderPaymentProjection;
  lang?: MfsGuideLanguage;
  actions?: {
    submit: (input: SubmitCheckoutPaymentClaimDto) => Promise<unknown>;
    retry: () => Promise<unknown>;
  };
}) {
  const claimDraftKey = `maevelle_claim_draft_v1:${payment.orderId}`;
  const [transactionId, setTransactionId] = useState(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(claimDraftKey) ?? 'null') as {
        transactionId?: unknown;
      } | null;
      return typeof saved?.transactionId === 'string' ? saved.transactionId : '';
    } catch {
      return '';
    }
  });
  const [sendingMobile, setSendingMobile] = useState(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(claimDraftKey) ?? 'null') as {
        sendingMobile?: unknown;
      } | null;
      return typeof saved?.sendingMobile === 'string' ? saved.sendingMobile : '';
    } catch {
      return '';
    }
  });
  const [clock, setClock] = useState(Date.now);
  const [fieldErrors, setFieldErrors] = useState<{
    form?: string;
    transactionId?: string;
    sendingMobile?: string;
  }>({});

  // Persist typed TrxID & mobile across mobile app switches (e.g. bKash/Nagad/SMS)
  useEffect(() => {
    try {
      if (transactionId || sendingMobile) {
        sessionStorage.setItem(
          claimDraftKey,
          JSON.stringify({ transactionId, sendingMobile }),
        );
      } else {
        sessionStorage.removeItem(claimDraftKey);
      }
    } catch {
      /* Storage may be unavailable in restricted WebViews. */
    }
  }, [claimDraftKey, transactionId, sendingMobile]);

  useEffect(() => {
    if (projection.submittedClaim) {
      try {
        sessionStorage.removeItem(claimDraftKey);
      } catch {
        /* ignore */
      }
    }
  }, [claimDraftKey, projection.submittedClaim]);

  const cooldownSeconds = Math.max(
    0,
    Math.ceil(((projection.issue?.retryAt ?? 0) - clock) / 1000),
  );
  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [cooldownSeconds]);

  const isBn = lang === 'bn';
  const isSubmitting = projection.phase === 'submitting';
  const pendingIntent = projection.pendingClaim;
  const issue = projection.issue;
  const hasAnyInput = Boolean(transactionId.trim() || sendingMobile.trim());

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const nextErrors: { form?: string; transactionId?: string; sendingMobile?: string } = {};

    const trimmedTrx = transactionId.trim().toUpperCase();
    const trimmedMobile = sendingMobile.trim();

    if (!trimmedTrx && !trimmedMobile) {
      nextErrors.form = isBn
        ? 'ট্রানজেকশন আইডি (TrxID) অথবা আপনার পাঠানো মোবাইল নাম্বার — যেকোনো একটি দিন।'
        : 'Enter your Transaction ID (preferred) or your sending mobile number.';
    }
    if (trimmedTrx && !/^[A-Za-z0-9-]{4,128}$/.test(trimmedTrx)) {
      nextErrors.transactionId = isBn
        ? 'সঠিক TrxID দিন (৪–১২৮টি ইংরেজি অক্ষর, সংখ্যা বা হাইফেন)।'
        : 'Use 4–128 letters, numbers, or hyphens only.';
    }
    if (trimmedMobile && !/^01[3-9][0-9]{8}$/.test(trimmedMobile)) {
      nextErrors.sendingMobile = isBn
        ? '১১ ডিজিটের সঠিক বাংলাদেশি মোবাইল নাম্বার দিন (যেমন: 01712345678)।'
        : 'Enter an 11-digit Bangladesh mobile number (e.g. 01712345678).';
    }

    setFieldErrors(nextErrors);
    if (nextErrors.form || nextErrors.transactionId || nextErrors.sendingMobile) {
      requestAnimationFrame(() =>
        scrollToFirstInvalidField([
          nextErrors.transactionId || nextErrors.form
            ? 'checkout-claim-txid'
            : 'checkout-claim-mobile',
        ]),
      );
      return;
    }

    void (actions ?? reviewActions.orderPayment())
      .submit({
        ...(trimmedTrx ? { transactionId: trimmedTrx } : {}),
        ...(trimmedMobile ? { sendingMobile: trimmedMobile } : {}),
      })
      .catch(() => undefined);
  }

  function handleRetry() {
    setFieldErrors({});
    void (actions ?? reviewActions.orderPayment()).retry().catch(() => undefined);
  }

  return (
    <form
      noValidate
      onSubmit={handleSubmit}
      className="space-y-4 rounded-2xl border border-border-subtle bg-surface-container-lowest p-4 sm:p-5"
      aria-labelledby="manual-claim-heading"
    >
      <div className="flex items-center gap-2.5">
        <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-white">
          2
        </span>
        <div>
          <h4
            id="manual-claim-heading"
            className="font-serif text-headline-md leading-snug font-semibold text-on-surface"
          >
            {isBn ? 'পেমেন্ট তথ্য জমা দিন' : 'Submit Payment Details'}
          </h4>
          <p className="text-caption text-on-surface-variant">
            {isBn
              ? 'যেকোনো একটি দিলেই হবে — দ্রুত যাচাইয়ের জন্য TrxID দেওয়া উত্তম।'
              : 'Enter either one — TrxID is preferred for faster verification.'}
          </p>
        </div>
      </div>

      <div role="status" aria-live="polite" className="text-xs text-on-surface-variant empty:hidden">
        {isSubmitting
          ? isBn
            ? 'আপনার পেমেন্ট তথ্য জমা হচ্ছে…'
            : 'Submitting your payment details…'
          : ''}
      </div>

      {fieldErrors.form && <Notice variant="warning">{fieldErrors.form}</Notice>}

      {issue && (
        <Notice
          variant={issue.retryable ? 'warning' : 'danger'}
          title={isBn ? 'বিজ্ঞপ্তি' : 'Submission notice'}
        >
          {issue.message}
        </Notice>
      )}

      {pendingIntent && issue?.retryable && (
        <div className="space-y-2 rounded-xl bg-surface-container-low p-3">
          <p className="text-xs text-on-surface-variant">
            {isBn
              ? 'আগের সাবমিশনটি এখনো নিশ্চিত করা যায়নি। ডুপ্লিকেট এড়াতে আবার চেষ্টা করুন।'
              : 'We could not confirm your previous submission yet. Retry safely without creating a duplicate claim.'}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isSubmitting || cooldownSeconds > 0}
            onClick={handleRetry}
          >
            {cooldownSeconds > 0 ? (
              <span className="tabular-nums">
                {isBn ? `${cooldownSeconds} সেকেন্ড অপেক্ষা করুন` : `Wait ${cooldownSeconds}s`}
              </span>
            ) : isBn ? (
              'আবার চেষ্টা করুন'
            ) : (
              'Retry submission'
            )}
          </Button>
        </div>
      )}

      <div className="grid gap-3.5 sm:grid-cols-2">
        <Field
          id="checkout-claim-txid"
          label={isBn ? 'ট্রানজেকশন আইডি (TrxID) — উত্তম' : 'Transaction ID (TrxID) — Preferred'}
          optional
          error={fieldErrors.transactionId}
          description={isBn ? 'যেমন: BL9A2K9Z81' : 'From your SMS or app receipt'}
        >
          <Input
            name="transactionId"
            type="text"
            sizeVariant="lg"
            autoCapitalize="characters"
            autoComplete="off"
            autoCorrect="off"
            enterKeyHint="next"
            spellCheck={false}
            disabled={isSubmitting}
            placeholder="e.g. BL9A2K9Z81"
            value={transactionId}
            onChange={(e) => {
              setTransactionId(e.target.value.replace(/\s+/g, '').toUpperCase());
              if (fieldErrors.transactionId || fieldErrors.form) {
                setFieldErrors((prev) => {
                  const next = { ...prev };
                  delete next.transactionId;
                  delete next.form;
                  return next;
                });
              }
            }}
            onKeyDown={(e) => advanceFocusOnEnter(e, 'checkout-claim-mobile')}
            className="font-mono tracking-wide"
          />
        </Field>

        <Field
          id="checkout-claim-mobile"
          label={isBn ? 'পাঠানো মোবাইল নাম্বার (অথবা)' : 'Sending mobile number (or)'}
          optional
          error={fieldErrors.sendingMobile}
          description={isBn ? '১১ ডিজিট (01712345678)' : '11-digit bKash/Nagad number'}
        >
          <Input
            name="sendingMobile"
            type="tel"
            inputMode="numeric"
            autoComplete="tel-national"
            enterKeyHint="done"
            sizeVariant="lg"
            disabled={isSubmitting}
            placeholder="e.g. 01712345678"
            value={sendingMobile}
            onChange={(e) => {
              const cleaned = canonicalizeBdMobileForDisplay(
                normalizeDigitsToAscii(e.target.value).replace(/[^\d+]/g, ''),
              )
                .replace(/[^\d]/g, '')
                .slice(0, 11);
              setSendingMobile(cleaned);
              if (fieldErrors.sendingMobile || fieldErrors.form) {
                setFieldErrors((prev) => {
                  const next = { ...prev };
                  delete next.sendingMobile;
                  delete next.form;
                  return next;
                });
              }
            }}
            className="font-mono"
          />
        </Field>
      </div>

      <div className="flex flex-col-reverse gap-3 border-t border-border-subtle pt-3.5 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-caption leading-relaxed text-on-surface-variant">
          {isBn
            ? 'Maevelle কখনো আপনার PIN বা OTP চাইবে না।'
            : 'Maevelle will never ask for your PIN or OTP.'}
        </p>

        <Button
          type="submit"
          size="lg"
          disabled={isSubmitting || Boolean(pendingIntent) || !hasAnyInput}
          className="min-h-11 w-full shrink-0 rounded-full sm:w-auto sm:px-7"
        >
          {isSubmitting ? (
            <>
              <Spinner className="mr-2" size="sm" />
              <span>{isBn ? 'জমা হচ্ছে…' : 'Submitting…'}</span>
            </>
          ) : isBn ? (
            'পেমেন্ট তথ্য জমা দিন'
          ) : (
            'Submit Payment Details'
          )}
        </Button>
      </div>
    </form>
  );
}
