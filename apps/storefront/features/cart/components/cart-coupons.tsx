'use client';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { beginAnchoredErrorScope, showButtonBubble } from '@/components/commerce/fly-to-target';
import { Button } from '@/components/ui/button';
import { formatMoney } from '@/lib/format/money';
import { cartStore } from '../browser-runtime';
import { cartIssue, isTransientCartIssue } from '../errors';
import type { CartView } from '../types';

export function CartCoupons({
  cart,
  busy,
  onReviewIssue,
}: {
  cart: CartView;
  busy: boolean;
  onReviewIssue?: () => void;
}) {
  const input = useId();
  const feedbackId = useId();
  const container = useRef<HTMLDivElement>(null);
  const applyButtonRef = useRef<HTMLButtonElement>(null);
  const feedbackElement = useRef<HTMLDivElement>(null);
  const actionFocus = useRef<HTMLElement | null>(null);
  const [feedback, setFeedback] = useState<'applied' | 'removed' | 'error' | null>(null);
  useEffect(() => {
    if (!feedback) return;
    const previous = actionFocus.current;
    actionFocus.current = null;
    const active = document.activeElement;
    if (
      previous &&
      (active === document.body ||
        (active === previous && (!previous.isConnected || previous.matches(':disabled'))))
    ) {
      feedbackElement.current?.focus();
    }
  }, [feedback]);

  function rememberActionFocus() {
    const active = document.activeElement;
    actionFocus.current =
      active instanceof HTMLElement && container.current?.contains(active) ? active : null;
  }
  async function applyCoupon(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const code = String(new FormData(form).get('couponCode') ?? '').trim();
    if (!code || busy) return;
    rememberActionFocus();
    setFeedback(null);
    const endAnchoredScope = beginAnchoredErrorScope();
    try {
      await cartStore.applyCoupon(code);
      if (form.isConnected) form.reset();
      setFeedback('applied');
    } catch (error) {
      const issue = cartIssue(error, Date.now(), true);
      if (
        isTransientCartIssue(issue) &&
        showButtonBubble(applyButtonRef.current, issue.message, { tone: 'danger' })
      ) {
        return;
      }
      setFeedback('error');
    } finally {
      endAnchoredScope();
    }
  }

  async function removeCoupon(code: string) {
    rememberActionFocus();
    setFeedback(null);
    try {
      await cartStore.removeCoupon(code);
      setFeedback('removed');
    } catch {
      setFeedback('error');
    }
  }

  return (
    <div ref={container} className="space-y-3">
      <form className="space-y-2" onSubmit={applyCoupon} aria-busy={busy || undefined}>
        <label className="block text-sm font-semibold" htmlFor={input}>
          Coupon code
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <input
            id={input}
            name="couponCode"
            aria-describedby={feedback ? feedbackId : undefined}
            className="min-h-12 min-w-0 flex-1 basis-32 rounded-xl border border-border bg-surface px-3 text-base"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            minLength={2}
            maxLength={64}
            pattern="[A-Za-z0-9_\-]+"
            required
            disabled={busy}
            onChange={() => {
              if (feedback) setFeedback(null);
            }}
          />
          <Button ref={applyButtonRef} variant="outline" type="submit" disabled={busy}>
            Apply
          </Button>
        </div>
      </form>
      {feedback && (
        <div
          id={feedbackId}
          ref={feedbackElement}
          tabIndex={-1}
          role="status"
          className="scroll-mb-[var(--storefront-bottom-clearance,0px)] text-sm text-on-surface-variant"
        >
          {feedback === 'applied'
            ? 'Coupon selected. Check its current discount below.'
            : feedback === 'removed'
              ? 'Coupon removed.'
              : 'Check the bag message before trying this coupon change again.'}
          {feedback === 'error' && onReviewIssue && (
            <button
              type="button"
              className="ml-1 min-h-11 font-semibold text-primary underline underline-offset-4"
              onClick={onReviewIssue}
            >
              Review message
            </button>
          )}
        </div>
      )}
      {cart.appliedCoupons.length > 0 && (
        <ul aria-label="Selected coupons" className="divide-y divide-border-subtle">
          {cart.appliedCoupons.map((code) => {
            const benefit = cart.commerceReview?.coupons.find((coupon) => coupon.code === code);
            return (
              <li className="flex flex-wrap items-center justify-between gap-x-3 py-1" key={code}>
                <div className="min-w-0 break-all text-sm">
                  <p className="font-semibold">{code}</p>
                  <p className="text-on-surface-variant">
                    {benefit?.status === 'EFFECTIVE'
                      ? `${formatMoney(benefit.discount, cart.currency)} current discount`
                      : benefit
                        ? 'Selected · No current discount'
                        : 'Selected'}
                  </p>
                </div>
                <Button
                  variant="ghost"
                  aria-label={`Remove coupon ${code}`}
                  disabled={busy}
                  onClick={() => void removeCoupon(code)}
                >
                  Remove
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
