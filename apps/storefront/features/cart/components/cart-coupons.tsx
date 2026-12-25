'use client';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { beginAnchoredErrorScope, showButtonBubble } from '@/components/commerce/fly-to-target';
import {
  AnimatePresence,
  AnimatedListRow,
  MotionChevron,
  MotionCollapse,
} from '@/components/motion/storefront-motion';
import { Button } from '@/components/ui/button';
import { ChevronDownIcon } from '@/components/ui/icons';
import {
  ACTION_TOAST_DURATION_MS,
  showStorefrontToast,
} from '@/components/ui/storefront-toast';
import { formatMoney } from '@/lib/format/money';
import { normalizePromoCodeInput } from '@/lib/forms/mobile-form-utils';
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
  const panelId = useId();
  const feedbackId = useId();
  const container = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const applyButtonRef = useRef<HTMLButtonElement>(null);
  const feedbackElement = useRef<HTMLDivElement>(null);
  const actionFocus = useRef<HTMLElement | null>(null);
  const [expanded, setExpanded] = useState(() => cart.appliedCoupons.length > 0);
  const [feedback, setFeedback] = useState<{
    kind: 'applied' | 'removed' | 'error';
    message?: string;
  } | null>(null);
  const isOpen = expanded || cart.appliedCoupons.length > 0 || feedback !== null;

  // Auto-open when navigated directly to #cart-coupons
  useEffect(() => {
    const syncFromHash = () => {
      if (window.location.hash === '#cart-coupons') setExpanded(true);
    };
    syncFromHash();
    window.addEventListener('hashchange', syncFromHash);
    window.addEventListener('popstate', syncFromHash);
    return () => {
      window.removeEventListener('hashchange', syncFromHash);
      window.removeEventListener('popstate', syncFromHash);
    };
  }, []);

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

  function handleToggle() {
    const next = !isOpen;
    setExpanded(next);
    if (next) {
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }

  async function applyCoupon(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const code = normalizePromoCodeInput(String(new FormData(form).get('couponCode') ?? ''));
    if (!code || busy) return;
    if (inputRef.current) inputRef.current.value = code;
    rememberActionFocus();
    setFeedback(null);
    const endAnchoredScope = beginAnchoredErrorScope();
    try {
      await cartStore.applyCoupon(code);
      if (form.isConnected) form.reset();
      setFeedback({ kind: 'applied' });
    } catch (error) {
      const issue = cartIssue(error, Date.now(), true);
      if (
        isTransientCartIssue(issue) &&
        showButtonBubble(applyButtonRef.current, issue.message, { tone: 'danger' })
      ) {
        setFeedback({ kind: 'error', message: issue.message });
        return;
      }
      setFeedback({ kind: 'error', message: issue.message });
    } finally {
      endAnchoredScope();
    }
  }

  async function removeCoupon(code: string) {
    rememberActionFocus();
    setFeedback(null);
    try {
      await cartStore.removeCoupon(code);
      setFeedback({ kind: 'removed' });
      showStorefrontToast({
        message: `Removed coupon “${code}”`,
        icon: 'check',
        durationMs: ACTION_TOAST_DURATION_MS,
        action: {
          label: 'Undo',
          ariaLabel: `Undo removing coupon ${code}`,
          onClick: async () => {
            try {
              await cartStore.applyCoupon(code);
            } catch (error) {
              const issue = cartIssue(error, Date.now(), true);
              showStorefrontToast({
                message: issue.message,
                icon: 'alert',
                tone: 'danger',
                durationMs: ACTION_TOAST_DURATION_MS,
              });
            }
          },
        },
      });
    } catch (error) {
      const issue = cartIssue(error, Date.now(), true);
      setFeedback({ kind: 'error', message: issue.message });
      showStorefrontToast({
        message: issue.message,
        icon: 'alert',
        tone: 'danger',
        durationMs: ACTION_TOAST_DURATION_MS,
      });
    }
  }

  return (
    <div ref={container} className="space-y-3">
      <button
        aria-controls={panelId}
        aria-expanded={isOpen}
        className="flex min-h-9 w-full cursor-pointer items-center justify-between gap-2 rounded-lg text-left text-body-sm font-medium text-on-surface-variant transition-colors duration-150 hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        onClick={handleToggle}
        type="button"
      >
        <span>Have a coupon code?</span>
        <MotionChevron className={isOpen ? 'text-primary' : undefined} open={isOpen}>
          <ChevronDownIcon size={16} />
        </MotionChevron>
      </button>

      <MotionCollapse id={panelId} innerClassName="space-y-3 pt-0.5" open={isOpen}>
        <form className="space-y-2" onSubmit={applyCoupon} aria-busy={busy || undefined}>
          <label className="sr-only" htmlFor={input}>
            Coupon code
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={inputRef}
              id={input}
              name="couponCode"
              placeholder="Enter code"
              aria-describedby={feedback ? feedbackId : undefined}
              className="min-h-11 min-w-0 flex-1 basis-32 rounded-full border border-border-subtle bg-surface-container-lowest px-4 text-base text-on-surface placeholder:text-on-surface-variant/70 transition-colors focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus lg:text-body-sm pointer-coarse:text-base"
              autoComplete="off"
              autoCapitalize="characters"
              autoCorrect="off"
              enterKeyHint="go"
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
            <Button
              className="min-h-11 rounded-full px-5"
              ref={applyButtonRef}
              variant="outline"
              type="submit"
              disabled={busy}
            >
              Apply
            </Button>
          </div>
        </form>

        <MotionCollapse open={Boolean(feedback)}>
          {feedback ? (
            <div
              id={feedbackId}
              ref={feedbackElement}
              tabIndex={-1}
              role="status"
              className="scroll-mb-[var(--storefront-bottom-clearance,0px)] text-caption text-on-surface-variant"
            >
              {feedback.kind === 'applied'
                ? 'Coupon selected. Check its current discount below.'
                : feedback.kind === 'removed'
                  ? 'Coupon removed.'
                  : (feedback.message ?? 'Check the bag message before trying this coupon change again.')}
              {feedback.kind === 'error' && onReviewIssue && (
                <button
                  type="button"
                  className="ml-1 min-h-9 font-semibold text-primary underline underline-offset-4"
                  onClick={onReviewIssue}
                >
                  Review message
                </button>
              )}
            </div>
          ) : null}
        </MotionCollapse>

        <ul aria-label="Selected coupons" className="space-y-2">
          <AnimatePresence initial={false}>
            {cart.appliedCoupons.map((code) => {
              const benefit = cart.commerceReview?.coupons.find((coupon) => coupon.code === code);
              return (
                <AnimatedListRow as="li" key={code}>
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-2xl bg-surface-container-lowest px-3.5 py-2">
                    <div className="min-w-0 break-all text-caption">
                      <p className="font-semibold tracking-wide text-on-surface">{code}</p>
                      <p className="text-on-surface-variant">
                        {benefit?.status === 'EFFECTIVE'
                          ? `${formatMoney(benefit.discount, cart.currency)} current discount`
                          : benefit
                            ? 'Selected · No current discount'
                            : 'Selected'}
                      </p>
                    </div>
                    <Button
                      className="rounded-full text-on-surface-variant hover:text-danger"
                      size="sm"
                      variant="ghost"
                      aria-label={`Remove coupon ${code}`}
                      disabled={busy}
                      onClick={() => void removeCoupon(code)}
                    >
                      Remove
                    </Button>
                  </div>
                </AnimatedListRow>
              );
            })}
          </AnimatePresence>
        </ul>
      </MotionCollapse>
    </div>
  );
}
