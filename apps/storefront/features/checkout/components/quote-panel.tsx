'use client';
import { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import type { StorefrontProductDto } from '@maevelle/contracts';
import { MotionChevron, MotionCollapse } from '@/components/motion/storefront-motion';
import { TopProgressActivity } from '@/components/navigation/navigation-progress-store';
import { Button } from '@/components/ui/button';
import { ChevronDownIcon } from '@/components/ui/icons';
import { NumericValueSlot } from '@/components/ui/inline-token-skeleton';
import { Notice } from '@/components/ui/notice';
import { reviewActions } from '../foundation-runtime';
import type { ReviewSnapshot } from '../foundation-types';
import { placementLocked } from '../placement-types';
import { quoteIssueMessages } from '../quote-workflow';
import { QuoteLines } from './quote-lines';
import { QuoteBreakdown } from './quote-breakdown';
import { QuoteComparison } from './quote-comparison';
import { QuoteCouponForm } from './quote-coupon-form';

export function QuotePanel({
  review,
  clock,
  products,
  headingId = 'quote-heading',
  autoSync = true,
}: {
  review: ReviewSnapshot;
  clock: number;
  products: Readonly<Record<string, StorefrontProductDto>>;
  headingId?: string;
  autoSync?: boolean;
}) {
  const actions = reviewActions.quote(),
    s = review.quote,
    q = s.current,
    draft = review.draft!;
  const promoPanelId = useId();
  const [couponEditing, setCouponEditing] = useState(false),
    [promoOpen, setPromoOpen] = useState(() => Boolean(q?.facts.coupons.length)),
    [actionIssue, setActionIssue] = useState('');
  const showPromoPanel = promoOpen || Boolean(q?.facts.coupons.length);
  const heading = useRef<HTMLHeadingElement>(null),
    feedback = useRef<HTMLDivElement>(null),
    loaded = useRef('');
  const isSyncing =
    ['loading', 'saving'].includes(s.phase) ||
    ['loading', 'saving'].includes(review.delivery.phase);
  const busy =
    review.suspended ||
    placementLocked(review.placement) ||
    ['checking', 'pending'].includes(review.phase) ||
    isSyncing;
  const pending = Boolean(s.pending || review.pending || review.delivery.pending);
  const expired = draft.status !== 'ACTIVE' || Date.parse(draft.expiresAt) <= clock;
  const inputNeedsReview =
    review.deliveryEditing ||
    draft.sourceReviewRequired ||
    review.delivery.confirmed?.reviewRequired !== false ||
    review.delivery.phase !== 'ready';
  const localExpiry = Boolean(q && Date.parse(q.expiresAt) <= clock);
  const checked =
    !!q && s.observedRevision === draft.revision && q.draftRevision === draft.revision;
  const eligible =
    checked && q?.status === 'CURRENT' && !localExpiry && !inputNeedsReview && !expired;
  const locked =
    busy || pending || expired || s.phase === 'conflict' || clock < (s.issue?.retryAt ?? 0);
  const isQuoteExpired = Boolean(q && (localExpiry || q.status === 'EXPIRED') && !expired);
  const hasRealIssue = Boolean(
    q && (q.issues.length > 0 || q.status === 'INVALIDATED' || q.status === 'SUPERSEDED'),
  );
  const revisionBehind = Boolean(
    q &&
      !isSyncing &&
      !inputNeedsReview &&
      !expired &&
      !isQuoteExpired &&
      !hasRealIssue &&
      q.status === 'CURRENT' &&
      !checked,
  );
  const showRefreshStatus = revisionBehind && s.observedRevision !== draft.revision;
  const showStaleDeliveryNotice = revisionBehind && s.observedRevision === draft.revision;
  const hasMeaningfulQuoteChange = Boolean(
    q?.previousQuoteId &&
      s.previous &&
      (q.changes.some((change) => change !== 'DELIVERY') ||
        q.facts.currency !== s.previous.facts.currency ||
        q.facts.merchandiseSubtotal !== s.previous.facts.merchandiseSubtotal ||
        q.facts.discountTotal !== s.previous.facts.discountTotal ||
        q.facts.shipping !== s.previous.facts.shipping ||
        q.facts.evaluatedTotal !== s.previous.facts.evaluatedTotal ||
        q.facts.lines.length !== s.previous.facts.lines.length ||
        q.facts.lines.some((line) => {
          const old = s.previous!.facts.lines.find((p) => p.variantId === line.variantId);
          return (
            !old ||
            old.quantity !== line.quantity ||
            old.unitPrice !== line.unitPrice ||
            old.net !== line.net
          );
        })),
  );
  useEffect(
    () => () => {
      loaded.current = '';
    },
    [],
  );
  useEffect(() => {
    if (
      !autoSync ||
      busy ||
      pending ||
      review.suspended ||
      review.delivery.phase === 'idle' ||
      s.phase === 'error' ||
      s.phase === 'conflict'
    )
      return;
    const token = `${draft.id}:${draft.revision}`;
    if (s.observedRevision === draft.revision) {
      loaded.current = token;
      return;
    }
    if (loaded.current === token) return;
    loaded.current = token;
    void actions.refresh().catch(() => undefined);
  }, [
    autoSync,
    actions,
    busy,
    pending,
    review.suspended,
    review.delivery.phase,
    draft.id,
    draft.revision,
    s.phase,
    s.observedRevision,
  ]);
  async function action(run: () => Promise<unknown>, focus = false) {
    setActionIssue('');
    try {
      await run();
      if (focus) {
        setCouponEditing(false);
        requestAnimationFrame(() => heading.current?.focus());
      }
    } catch {
      setActionIssue(
        'This action could not be confirmed. Check the current session, delivery details and evaluation before continuing.',
      );
      requestAnimationFrame(() => feedback.current?.focus());
    }
  }
  const itemCount = draft.lines.reduce((sum, line) => sum + (Number(line.quantity) || 0), 0);
  return (
    <section
      aria-labelledby={headingId}
      className="relative min-w-0 space-y-4 overflow-hidden rounded-2xl border border-border-subtle bg-surface-container-low/80 p-5 sm:p-6"
    >
      <TopProgressActivity
        active={isSyncing}
        activeLabel={
          s.phase === 'saving' && s.pending?.kind === 'acknowledge'
            ? 'Preparing payment…'
            : 'Updating your total…'
        }
        doneLabel="Order summary updated."
      />
      <header className="flex items-baseline justify-between gap-3">
        <div className="flex items-baseline gap-2">
          <h2
            ref={heading}
            tabIndex={-1}
            id={headingId}
            className="font-serif text-headline-md font-semibold text-on-surface outline-none"
          >
            Order summary
          </h2>
          <span className="text-caption tabular-nums text-on-surface-variant">
            ({itemCount})
          </span>
        </div>
        {draft.source.kind === 'CART' && (
          <Link
            href="/cart"
            className="text-caption font-semibold text-primary underline-offset-4 hover:underline"
          >
            Edit bag
          </Link>
        )}
      </header>
      <div
        ref={feedback}
        tabIndex={-1}
        className="space-y-3 empty:hidden"
        aria-live="polite"
        aria-atomic="true"
      >
        {actionIssue && !s.issue && (
          <p role="alert" className="text-body-sm text-error">
            {actionIssue}
          </p>
        )}
        {s.issue && (
          <Notice
            variant="warning"
            title={
              s.phase === 'unknown' ? 'Update awaiting confirmation' : 'Check your order summary'
            }
          >
            {s.issue.message}
          </Notice>
        )}
        {s.pending && s.phase === 'unknown' && (
          <div className="space-y-2.5">
            <p className="text-body-sm text-on-surface-variant">
              The update result could not be confirmed. Retry the same request before making
              changes.
            </p>
            <Button
              size="sm"
              className="rounded-full"
              variant="outline"
              disabled={busy || clock < (s.issue?.retryAt ?? 0)}
              onClick={() => void action(actions.retry, true)}
            >
              {clock < (s.issue?.retryAt ?? 0)
                ? `Wait ${Math.max(1, Math.ceil(((s.issue?.retryAt ?? 0) - clock) / 1000))}s`
                : 'Retry update'}
            </Button>
          </div>
        )}
        {s.phase === 'conflict' && (
          <div className="space-y-2.5">
            <p className="text-body-sm text-on-surface-variant">
              Your order details changed. Check the latest total to continue.
            </p>
            <Button
              size="sm"
              className="rounded-full"
              variant="outline"
              disabled={busy}
              onClick={() =>
                void action(
                  s.conflictReady ? async () => actions.reviewConflict() : actions.refresh,
                )
              }
            >
              {s.conflictReady ? 'Continue with latest total' : 'Reload latest total'}
            </Button>
          </div>
        )}
      </div>
      {q && (
        <>
          {showRefreshStatus && (
            <span role="status" className="sr-only">
              Confirming your latest total…
            </span>
          )}
          {showStaleDeliveryNotice && (
            <Notice variant="info" title="Delivery details updated">
              <p>Refresh your total to confirm the latest delivery charge before placing your order.</p>
            </Notice>
          )}
          {(isQuoteExpired || hasRealIssue) && (
            <Notice
              variant="warning"
              title={
                isQuoteExpired && !hasRealIssue
                  ? 'Your quote expired'
                  : 'Please review your updated total'
              }
            >
              {isQuoteExpired && !hasRealIssue ? (
                <p>Refresh to confirm the latest prices and delivery charge.</p>
              ) : (
                <>
                  <p>Your delivery or prices changed. Update your total before placing the order.</p>
                  {q.issues.length > 0 && (
                    <ul className="mt-1 list-inside list-disc space-y-1">
                      {q.issues.map((issue) => (
                        <li key={issue}>{quoteIssueMessages[issue]}</li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </Notice>
          )}
          <QuoteLines quote={q} products={products} handles={review.handles} />
          {q.facts.coupons.length > 0 && (
            <ul className="space-y-1.5 border-t border-border-subtle pt-3 text-caption">
              {q.facts.coupons.map((c) => (
                <li key={c.code} className="flex items-center justify-between gap-2">
                  <span translate="no" className="font-mono font-medium text-on-surface">
                    {c.code}
                  </span>
                  <span className="text-on-surface-variant">
                    {c.status === 'EFFECTIVE' ? 'Applied' : 'Not eligible'}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <QuoteBreakdown facts={q.facts} />
          {hasMeaningfulQuoteChange && s.previous && (
            <QuoteComparison current={q} previous={s.previous} />
          )}
          {q.previousQuoteId &&
            !s.previous &&
            q.changes.some((change) => change !== 'DELIVERY') && (
              <Button
                size="sm"
                className="rounded-full"
                variant="ghost"
                disabled={busy || pending}
                onClick={() => void action(actions.previous)}
              >
                See what changed
              </Button>
            )}
          {eligible && q.reviewRequired && (
            <div className="space-y-2.5 pt-1">
              {couponEditing && (
                <p className="text-caption text-on-surface-variant">
                  Apply your promo code changes to update the total.
                </p>
              )}
              <Button
                className="min-h-11 rounded-full"
                fullWidth
                disabled={locked || couponEditing}
                loading={s.phase === 'saving' && s.pending?.kind === 'acknowledge'}
                loadingLabel="Continuing to payment"
                onClick={() => void action(actions.acknowledge, true)}
              >
                Continue to payment
              </Button>
            </div>
          )}
        </>
      )}
      {!q && s.phase === 'loading' && (
        <div
          aria-busy="true"
          className="space-y-3.5 border-t border-border-subtle pt-4"
          role="status"
        >
          <span className="sr-only">Calculating your order total…</span>
          <dl className="text-body-sm">
            <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-x-3 pb-2">
              <dt className="text-on-surface-variant">Subtotal</dt>
              <dd className="min-w-[8ch] text-right font-medium tabular-nums text-on-surface">
                <NumericValueSlot loading minWidthClassName="min-w-[8ch]" preset="price" srLabel="" />
              </dd>
            </div>
            <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-x-3">
              <dt className="text-on-surface-variant">Delivery</dt>
              <dd className="min-w-[8ch] text-right font-medium tabular-nums text-on-surface">
                <NumericValueSlot loading minWidthClassName="min-w-[8ch]" preset="price-sm" srLabel="" />
              </dd>
            </div>
          </dl>
          <div className="flex items-baseline justify-between gap-3 border-t border-border-subtle pt-3.5">
            <div>
              <p className="text-body-md font-semibold text-on-surface">Total</p>
              <p className="text-caption text-on-surface-variant">Taxes included where applicable</p>
            </div>
            <p className="min-w-[8ch] text-right text-price-lg font-semibold tabular-nums text-on-surface">
              <NumericValueSlot loading minWidthClassName="min-w-[8ch]" preset="price" srLabel="" />
            </p>
          </div>
        </div>
      )}
      {!q && s.phase !== 'loading' && !inputNeedsReview && !expired && (
        <Button
          className="min-h-11 rounded-full"
          fullWidth
          disabled={locked}
          loading={s.phase === 'saving' && s.pending?.kind === 'create'}
          loadingLabel="Calculating total"
          onClick={() => void action(() => actions.create(), true)}
        >
          Calculate total
        </Button>
      )}
      {expired && (
        <Notice variant="warning" title="Checkout session expired">
          Return to your bag to start a fresh checkout.
        </Notice>
      )}
      {draft.source.kind === 'BUY_NOW' ? (
        <div className="border-t border-border-subtle pt-3.5">
          <button
            aria-controls={promoPanelId}
            aria-expanded={showPromoPanel}
            className="flex min-h-9 w-full cursor-pointer items-center justify-between gap-2 rounded-lg text-left text-body-sm font-medium text-on-surface transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            onClick={() => setPromoOpen((current) => !current)}
            type="button"
          >
            <span>Have a promo code?</span>
            <MotionChevron className="text-on-surface-variant" open={showPromoPanel}>
              <ChevronDownIcon size={16} />
            </MotionChevron>
          </button>
          <MotionCollapse id={promoPanelId} innerClassName="pt-3" open={showPromoPanel}>
            <QuoteCouponForm
              key={q?.id ?? 'new'}
              initialCodes={q?.facts.coupons.map((c) => c.code) ?? []}
              disabled={locked || inputNeedsReview}
              loading={s.phase === 'saving' && s.pending?.kind === 'create'}
              onEditing={setCouponEditing}
              onEvaluate={(codes) => action(() => actions.create(codes), true)}
            />
          </MotionCollapse>
        </div>
      ) : (
        <div className="border-t border-border-subtle pt-3.5">
          <button
            aria-controls={promoPanelId}
            aria-expanded={promoOpen}
            className="flex min-h-9 w-full cursor-pointer items-center justify-between gap-2 rounded-lg text-left text-body-sm font-medium text-on-surface transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            onClick={() => setPromoOpen((current) => !current)}
            type="button"
          >
            <span>Have a promo code?</span>
            <MotionChevron className="text-on-surface-variant" open={promoOpen}>
              <ChevronDownIcon size={16} />
            </MotionChevron>
          </button>
          <MotionCollapse id={promoPanelId} open={promoOpen}>
            <p className="pt-2 text-caption leading-relaxed text-on-surface-variant">
              Promo codes for bag orders can be added in your{' '}
              <Link
                className="font-semibold text-primary underline underline-offset-4 hover:text-primary-hover"
                href="/cart"
              >
                shopping bag
              </Link>
              .
            </p>
          </MotionCollapse>
        </div>
      )}
      {(s.issue ||
        (!isSyncing &&
          q &&
          !inputNeedsReview &&
          !expired &&
          (isQuoteExpired || hasRealIssue || showStaleDeliveryNotice))) && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button
            className="rounded-full"
            size="sm"
            variant="outline"
            disabled={busy || pending || clock < (s.issue?.retryAt ?? 0)}
            onClick={() => void action(() => actions.create(), true)}
          >
            {clock < (s.issue?.retryAt ?? 0)
              ? `Wait ${Math.max(1, Math.ceil(((s.issue?.retryAt ?? 0) - clock) / 1000))}s`
              : isQuoteExpired && !hasRealIssue
                ? 'Refresh total'
                : 'Update total'}
          </Button>
        </div>
      )}
    </section>
  );
}
