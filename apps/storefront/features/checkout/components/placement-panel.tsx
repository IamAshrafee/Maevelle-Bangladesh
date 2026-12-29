'use client';
import { useEffect, useRef, useState } from 'react';
import type {
  CheckoutAvailabilityMethodDetailDto,
  CheckoutFinalTermsDto,
  CheckoutPlacementMethod,
} from '@maevelle/contracts';
import { CheckoutPolicyLink } from '@/components/layout/checkout-policy-link';
import { MotionCollapse } from '@/components/motion/storefront-motion';
import { Button } from '@/components/ui/button';
import { BanknoteIcon, LockIcon, PhoneIcon } from '@/components/ui/icons';
import { Notice } from '@/components/ui/notice';
import { InlineTokenSkeleton, Skeleton } from '@/components/ui/skeleton';
import { Money } from '@/components/commerce/price';
import { formatMoney } from '@/lib/format/money';
import { reviewActions } from '../foundation-runtime';
import type { ReviewSnapshot } from '../foundation-types';
import { accountTypeLabel, transferActionLabel } from '../order-payment-labels';
import { reviewedTermsInput, usableTerms } from '../placement-eligibility';
import { paymentMethodLabel } from '../placement-labels';
import { placementBusy } from '../placement-types';
import { useCheckoutAvailability } from '../use-checkout-availability';
import { CheckoutStepFooter } from './checkout-step-footer';

const methodSubtitle: Record<CheckoutPlacementMethod, string> = {
  COD: 'Pay in cash when your parcel arrives.',
  BKASH_MANUAL: 'Place your order now, then pay via bKash and submit TrxID.',
  NAGAD_MANUAL: 'Place your order now, then pay via Nagad and submit TrxID.',
};

function formatWindow(minutes?: number | null): string | null {
  if (!minutes || !Number.isFinite(minutes) || minutes <= 0) return null;
  if (minutes < 60) return `${minutes} min`;
  if (minutes % 1440 === 0) return `${minutes / 1440}d`;
  const hours = Math.round(minutes / 60);
  return `${hours}h`;
}

function WalletPreviewSteps({
  method,
  detail,
}: {
  method: Exclude<CheckoutPlacementMethod, 'COD'>;
  detail?: CheckoutAvailabilityMethodDetailDto | undefined;
}) {
  const provider = method === 'BKASH_MANUAL' ? 'bKash' : 'Nagad';
  const action = detail?.transferAction ? transferActionLabel(detail.transferAction) : 'payment';
  const account = detail?.accountType ? accountTypeLabel(detail.accountType) : `${provider} wallet`;
  const windowLabel = formatWindow(detail?.paymentWindowMinutes);

  return (
    <div className="mt-3 rounded-lg border border-primary/20 bg-surface-container-lowest/90 p-3 text-xs text-on-surface-variant">
      <p className="mb-2 text-xs font-semibold text-primary">
        How {provider} payment works · No payment taken yet
      </p>
      <ol className="space-y-1.5">
        <li className="flex items-start gap-2">
          <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-bold text-primary">
            1
          </span>
          <span>
            <strong className="text-on-surface">Place your order</strong> to lock your exact total
            and order number.
          </span>
        </li>
        <li className="flex items-start gap-2">
          <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-bold text-primary">
            2
          </span>
          <span>
            Use <strong className="text-on-surface">{action}</strong> to our {account} on the next
            screen{windowLabel ? ` (within ${windowLabel})` : ''}.
          </span>
        </li>
        <li className="flex items-start gap-2">
          <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-bold text-primary">
            3
          </span>
          <span>
            Submit your <strong className="text-on-surface">TrxID</strong> (or sender number) for
            quick verification.
          </span>
        </li>
      </ol>
    </div>
  );
}

function isNonZero(amount: string): boolean {
  return amount !== '0.0000' && amount !== '-0.0000';
}

function FinalApproval({
  terms,
  quotedTotal,
  busy,
  onBack,
  stepMode = false,
  hidePrimaryOnMobile = false,
  submit,
}: {
  terms: CheckoutFinalTermsDto;
  quotedTotal?: string | undefined;
  busy: boolean;
  onBack?: () => void;
  stepMode?: boolean;
  hidePrimaryOnMobile?: boolean;
  submit: () => void;
}) {
  const hasExtraAdjustment =
    isNonZero(terms.tax) ||
    isNonZero(terms.paymentFees) ||
    isNonZero(terms.roundingAdjustment) ||
    (quotedTotal !== undefined && quotedTotal !== terms.payable);
  const formattedPayable =
    terms.payableUnit === 'BDT_1'
      ? formatMoney(Math.round(Number(terms.payable)), terms.currency)
      : formatMoney(terms.payable, terms.currency);

  const policyNote = (
    <span className="inline-flex flex-wrap items-center justify-center gap-1.5 sm:justify-end">
      <LockIcon aria-hidden="true" size={12} className="text-primary" />
      <span>
        By placing your order, you agree to our{' '}
        <CheckoutPolicyLink
          href="/policies/shipping"
          className="underline underline-offset-2 hover:text-primary"
        >
          Shipping
        </CheckoutPolicyLink>{' '}
        and{' '}
        <CheckoutPolicyLink
          href="/policies/returns"
          className="underline underline-offset-2 hover:text-primary"
        >
          Return
        </CheckoutPolicyLink>{' '}
        policies.
      </span>
    </span>
  );

  const submitButton = (
    <Button
      className={
        stepMode
          ? 'min-h-12 w-full rounded-full px-8 tabular-nums sm:w-auto'
          : 'min-h-12 w-full rounded-full tabular-nums'
      }
      type="submit"
      size="lg"
      disabled={busy}
      loading={busy}
      loadingLabel="Placing order"
    >
      {terms.method === 'COD'
        ? `Place order · ${formattedPayable}`
        : `Place order & pay · ${formattedPayable}`}
    </Button>
  );

  return (
    <form
      id="checkout-place-order-form"
      className={stepMode ? 'space-y-4' : 'space-y-3.5 border-t border-border-subtle pt-4'}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      {hasExtraAdjustment && (
        <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1.5 rounded-xl bg-surface-container-low/70 px-3.5 py-3 text-caption">
          {isNonZero(terms.tax) && (
            <>
              <dt className="text-on-surface-variant">Tax</dt>
              <dd className="text-right font-medium tabular-nums text-on-surface">
                <Money amount={terms.tax} currency={terms.currency} />
              </dd>
            </>
          )}
          {isNonZero(terms.paymentFees) && (
            <>
              <dt className="text-on-surface-variant">Payment fee</dt>
              <dd className="text-right font-medium tabular-nums text-on-surface">
                <Money amount={terms.paymentFees} currency={terms.currency} />
              </dd>
            </>
          )}
          {isNonZero(terms.roundingAdjustment) && (
            <>
              <dt className="text-on-surface-variant">Rounding</dt>
              <dd className="text-right font-medium tabular-nums text-on-surface">
                {terms.roundingAdjustment.startsWith('-') ? '' : '+'}
                <Money amount={terms.roundingAdjustment} currency={terms.currency} mode="EXACT" />
              </dd>
            </>
          )}
          <dt className="border-t border-border-subtle pt-1.5 text-body-sm font-semibold text-on-surface">
            Final payable
          </dt>
          <dd className="border-t border-border-subtle pt-1.5 text-right text-body-sm font-semibold text-on-surface">
            <Money
              amount={terms.payable}
              currency={terms.currency}
              mode={terms.payableUnit === 'BDT_1' ? 'WHOLE_BDT' : 'RETAIL'}
            />
          </dd>
        </dl>
      )}
      {stepMode ? (
        <CheckoutStepFooter
          {...(onBack ? { onBack } : {})}
          backDisabled={busy}
          hidePrimaryOnMobile={hidePrimaryOnMobile}
          primary={submitButton}
          helperNote={policyNote}
        />
      ) : (
        <>
          {submitButton}
          <p className="flex flex-wrap items-center justify-center gap-1.5 text-center text-caption text-on-surface-variant">
            {policyNote}
          </p>
        </>
      )}
    </form>
  );
}

export function PlacementPanel({
  review,
  clock,
  methods: explicitMethods,
  onBack,
  onUpdateQuote,
  deliverySaved = false,
  transitionClass = 'checkout-step-enter',
  stepMode = false,
  hidePrimaryOnMobile = false,
}: {
  review: ReviewSnapshot;
  clock: number;
  methods?: readonly CheckoutPlacementMethod[];
  onBack?: () => void;
  onUpdateQuote?: () => void;
  deliverySaved?: boolean;
  transitionClass?: string;
  stepMode?: boolean;
  hidePrimaryOnMobile?: boolean;
}) {
  const availability = useCheckoutAvailability();
  const methods = explicitMethods ?? availability.methods;
  const [selectedMethod, setMethod] = useState<CheckoutPlacementMethod | ''>('');
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (stepMode) headingRef.current?.focus({ preventScroll: true });
  }, [stepMode]);
  const methodUnavailableNotice = Boolean(selectedMethod && !methods.includes(selectedMethod));
  const method =
    selectedMethod && methods.includes(selectedMethod)
      ? selectedMethod
      : (methods[0] ?? '');
  const canChoosePayment = methods.some((option) => !!reviewedTermsInput(review, option, clock));
  const p = review.placement;
  const busy = placementBusy(p);
  const final =
    p.terms &&
    p.terms.method === method &&
    methods.includes(method) &&
    !busy &&
    usableTerms(review, p.terms, clock)
      ? p.terms
      : null;
  const input =
    method && methods.includes(method) ? reviewedTermsInput(review, method, clock) : null;
  const canCheck = Boolean(input && !busy && clock >= (p.issue?.retryAt ?? 0));
  const autoChecked = useRef('');

  // Clear cached auto-check token when returning from a suspended session so final
  // terms re-verify automatically instead of dropping the shopper on a manual button.
  useEffect(() => {
    if (review.suspended) {
      autoChecked.current = '';
    }
  }, [review.suspended]);

  useEffect(() => {
    if (
      review.suspended ||
      !input ||
      !method ||
      !canCheck ||
      final ||
      p.issue ||
      p.pending ||
      p.receipt
    )
      return;
    const token = `${input.revision}:${input.quoteId}:${method}`;
    if (autoChecked.current === token) return;
    autoChecked.current = token;
    void reviewActions
      .placement()
      .check(method)
      .catch(() => undefined);
  }, [review.suspended, input, method, canCheck, final, p.issue, p.pending, p.receipt]);

  return (
    <section
      aria-labelledby="checkout-final-payment"
      className={`grid min-w-0 gap-4 rounded-2xl border border-border-subtle bg-surface-container-lowest p-4 sm:p-7 ${
        stepMode ? transitionClass : ''
      }`}
    >
      <header className="space-y-1.5">
        <h2
          id="checkout-final-payment"
          ref={headingRef}
          tabIndex={-1}
          className={
            stepMode
              ? 'font-serif text-[1.625rem] leading-[1.18] font-semibold tracking-[-0.015em] text-on-surface outline-none sm:text-[1.875rem]'
              : 'font-serif text-headline-md font-semibold text-on-surface outline-none'
          }
        >
          {stepMode ? 'Choose how to pay' : '2. Payment method'}
        </h2>
        <p className="text-body-sm text-on-surface-variant">
          All transactions are secure and confirmed before dispatch.
        </p>
      </header>
      {methodUnavailableNotice && (
        <Notice variant="warning" title="Payment method updated">
          Your previously selected payment method is temporarily unavailable. Please confirm your
          current selection before placing your order.
        </Notice>
      )}

      {!explicitMethods && availability.loading && (
        <div role="status" aria-busy="true" className="grid gap-2.5">
          <p className="sr-only">Checking available payment methods…</p>
          {[0, 1].map((item) => (
            <div
              key={item}
              aria-hidden="true"
              className="flex min-h-[76px] items-start gap-3 rounded-xl border border-border-subtle bg-surface-container-lowest px-4 py-3.5"
            >
              <Skeleton variant="circular" className="mt-1 size-4 shrink-0 animate-none" />
              <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-surface-container-low text-primary/40">
                {item === 0 ? <BanknoteIcon size={16} /> : <PhoneIcon size={16} />}
              </span>
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="text-body-sm font-semibold text-on-surface">
                  <InlineTokenSkeleton preset="label" widthClassName="w-[14ch]" />
                </p>
                <p className="text-caption text-on-surface-variant">
                  <InlineTokenSkeleton preset="title" widthClassName="w-[24ch]" />
                </p>
              </div>
            </div>
          ))}
        </div>
      )}

      {!explicitMethods && !availability.loading && methods.length === 0 && (
        <Notice variant="warning" title="Checkout temporarily unavailable">
          No payment methods are currently accepting orders. Please try again shortly.
        </Notice>
      )}

      {methods.length > 0 && (
        <div
          role="radiogroup"
          aria-label="Payment method"
          className={`grid gap-2.5 ${!canChoosePayment ? 'opacity-65' : ''}`}
        >
          {methods.map((item) => {
            const selected = item === method;
            const detail = availability.methodDetails.find((entry) => entry.method === item);
            return (
              <div
                key={item}
                className={`rounded-xl border px-4 py-3.5 transition-colors duration-150 ${
                  selected
                    ? 'border-primary bg-primary-fixed/20'
                    : 'border-border-subtle bg-surface-container-lowest hover:border-border'
                }`}
              >
                <label
                  className={`flex min-h-11 cursor-pointer items-start gap-3 ${
                    busy || !canChoosePayment ? 'cursor-not-allowed' : ''
                  }`}
                >
                  <input
                    type="radio"
                    name="checkout-payment-method"
                    value={item}
                    checked={selected}
                    disabled={busy || !canChoosePayment}
                    onChange={() => {
                      setMethod(item);
                      autoChecked.current = '';
                      reviewActions.placement().clearTerms();
                    }}
                    className="mt-1 size-4 shrink-0 accent-[var(--color-primary)]"
                  />
                  <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-surface-container-low text-primary">
                    {item === 'COD' ? (
                      <BanknoteIcon aria-hidden="true" size={16} />
                    ) : (
                      <PhoneIcon aria-hidden="true" size={16} />
                    )}
                  </span>
                  <span className="min-w-0 flex-1 space-y-0.5">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="text-body-sm font-semibold text-on-surface">
                        {paymentMethodLabel[item]}
                      </span>
                      {item !== 'COD' && detail?.transferAction && (
                        <span className="inline-flex items-center rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">
                          {transferActionLabel(detail.transferAction)}
                        </span>
                      )}
                    </span>
                    <span className="block text-caption text-on-surface-variant">
                      {methodSubtitle[item]}
                    </span>
                  </span>
                </label>
                {item !== 'COD' && (
                  <MotionCollapse open={selected}>
                    <WalletPreviewSteps method={item} detail={detail} />
                  </MotionCollapse>
                )}
                {item === 'COD' && selected && review.delivery.confirmed?.delivery?.isGift && (
                  <Notice className="mt-3" variant="warning" title="Sending a surprise gift?">
                    With Cash on Delivery, the recipient will be asked to pay when the parcel
                    arrives. Choose bKash or Nagad to prepay instead.
                  </Notice>
                )}
              </div>
            );
          })}
        </div>
      )}

      {!canChoosePayment && methods.length > 0 && (
        <p className="text-caption text-on-surface-variant">
          {stepMode &&
          (deliverySaved ||
            ['loading', 'saving'].includes(review.delivery.phase) ||
            ['loading', 'saving'].includes(review.quote.phase) ||
            (review.delivery.confirmed?.delivery &&
              review.delivery.confirmed.eligibility?.status === 'ELIGIBLE' &&
              !review.delivery.confirmed.reviewRequired &&
              !review.delivery.confirmed.configurationChanged))
            ? review.quote.current?.reviewRequired &&
              review.quote.current.issues.length === 0 &&
              review.quote.current.changes.some((change) => change !== 'DELIVERY')
              ? 'Confirm your updated order summary before placing your order.'
              : 'Confirming your order total. This only takes a moment.'
            : stepMode
              ? 'Review your delivery details to see your final total and place your order.'
              : 'Save your delivery address above to see your final total and place your order.'}
        </p>
      )}

      {(busy || p.issue?.message) && (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-wrap items-center justify-between gap-2 text-body-sm text-on-surface-variant"
        >
          <span>{busy ? 'Confirming final total…' : p.issue?.message}</span>
          {!busy && p.issue?.retryable && canCheck && method && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="rounded-full"
              onClick={() => {
                autoChecked.current = '';
                void reviewActions
                  .placement()
                  .check(method)
                  .catch(() => undefined);
              }}
            >
              Try again
            </Button>
          )}
        </div>
      )}

      {p.phase === 'review' && (
        <Notice variant="warning" title="Please review your updated total">
          Your bag, price, or delivery rate changed. Check your summary and try again.
        </Notice>
      )}

      {canChoosePayment && !final && !busy && method && (
        stepMode ? (
          <CheckoutStepFooter
            {...(onBack ? { onBack } : {})}
            backDisabled={busy}
            primary={
              <Button
                className="min-h-12 w-full rounded-full px-8 sm:w-auto"
                size="lg"
                variant="outline"
                disabled={!canCheck}
                onClick={() => {
                  autoChecked.current = '';
                  void reviewActions
                    .placement()
                    .check(method)
                    .catch(() => undefined);
                }}
              >
                Check final total
              </Button>
            }
          />
        ) : (
          <Button
            className="min-h-11 w-full rounded-full"
            size="lg"
            variant="outline"
            disabled={!canCheck}
            onClick={() => {
              autoChecked.current = '';
              void reviewActions
                .placement()
                .check(method)
                .catch(() => undefined);
            }}
          >
            Check final total
          </Button>
        )
      )}

      {!canChoosePayment && stepMode && !busy && (
        <CheckoutStepFooter
          {...(onBack ? { onBack } : {})}
          primary={
            deliverySaved && review.quote.current?.reviewRequired && review.quote.current.issues.length === 0 ? (
              <Button
                type="button"
                size="lg"
                className="min-h-12 w-full rounded-full px-8 sm:w-auto"
                onClick={() => void reviewActions.quote().acknowledge().catch(() => undefined)}
              >
                Confirm total &amp; continue
              </Button>
            ) : deliverySaved && onUpdateQuote ? (
              <Button
                type="button"
                size="lg"
                variant="outline"
                className="min-h-12 w-full rounded-full px-8 sm:w-auto"
                onClick={onUpdateQuote}
              >
                Update total
              </Button>
            ) : (
              <Button size="lg" disabled className="min-h-12 w-full rounded-full px-8 sm:w-auto">
                Confirming total…
              </Button>
            )
          }
        />
      )}

      {final && (
        <FinalApproval
          key={final.fingerprint}
          terms={final}
          quotedTotal={review.quote.current?.facts.evaluatedTotal}
          busy={busy}
          stepMode={stepMode}
          hidePrimaryOnMobile={hidePrimaryOnMobile}
          {...(onBack ? { onBack } : {})}
          submit={() => {
            void reviewActions
              .placement()
              .submit(final.fingerprint)
              .catch(() => undefined);
          }}
        />
      )}
    </section>
  );
}
