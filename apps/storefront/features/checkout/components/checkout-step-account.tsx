'use client';

import { useId, useState, type FormEvent } from 'react';
import Link from 'next/link';
import type { CheckoutDeliveryInput } from '@maevelle/contracts';
import {
  AnimatePresence,
  LayoutGroup,
  MAEVELLE_EASE,
  MotionIndicator,
  m,
} from '@/components/motion/storefront-motion';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { CheckCircleIcon, CheckIcon, LockIcon, ShieldCheckIcon } from '@/components/ui/icons';
import {
  clearChangedDeliveryErrors,
  validateContactFields,
  type DeliveryErrors,
} from './delivery-fields';
import { CheckoutStepFooter } from './checkout-step-footer';
import {
  advanceFocusOnEnter,
  canonicalizeBdMobileForDisplay,
  isValidOptionalEmail,
  normalizeEmailInput,
  scrollToFirstInvalidField,
} from '@/lib/forms/mobile-form-utils';

export function CheckoutStepAccount({
  isSignedIn,
  value,
  email,
  disabled = false,
  hidePrimaryOnMobile = false,
  transitionClass = 'checkout-step-enter',
  onChange,
  onEmailChange,
  onContinue,
}: {
  readonly isSignedIn: boolean;
  readonly value: CheckoutDeliveryInput;
  readonly email: string;
  readonly disabled?: boolean;
  readonly hidePrimaryOnMobile?: boolean;
  readonly transitionClass?: string;
  readonly onChange: (next: CheckoutDeliveryInput) => void;
  readonly onEmailChange: (email: string) => void;
  readonly onContinue: () => void;
}) {
  const tabGroupId = useId();
  const [mode, setMode] = useState<'guest' | 'signin'>('guest');
  const [errors, setErrors] = useState<DeliveryErrors & { email?: string }>({});

  function handleFieldBlur(field: 'recipientName' | 'mobile' | 'email', nextValue?: CheckoutDeliveryInput) {
    const current = nextValue ?? value;
    if (field === 'email') {
      const trimmed = normalizeEmailInput(email);
      if (trimmed !== email) onEmailChange(trimmed);
      if (!isValidOptionalEmail(trimmed)) {
        setErrors((prev) => ({
          ...prev,
          email: 'Enter a valid email address or leave this field empty.',
        }));
      } else if (errors.email) {
        setErrors((prev) => {
          const next = { ...prev };
          delete next.email;
          return next;
        });
      }
      return;
    }

    // Calm validate-on-blur: only show errors for fields the shopper interacted with.
    const rawText = current[field];
    if (!rawText.trim() && !errors[field]) return;
    const contactError = validateContactFields(current)[field];
    setErrors((prev) => {
      if (!contactError && !prev[field]) return prev;
      const next = { ...prev };
      if (contactError) next[field] = contactError;
      else delete next[field];
      return next;
    });
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (disabled) return;
    const cleanedValue = {
      ...value,
      recipientName: value.recipientName.trim(),
      mobile: canonicalizeBdMobileForDisplay(value.mobile),
    };
    const trimmedEmail = normalizeEmailInput(email);
    if (
      cleanedValue.recipientName !== value.recipientName ||
      cleanedValue.mobile !== value.mobile
    ) {
      onChange(cleanedValue);
    }
    if (trimmedEmail !== email) {
      onEmailChange(trimmedEmail);
    }
    const nextErrors: DeliveryErrors & { email?: string } = validateContactFields(cleanedValue);
    if (!isValidOptionalEmail(trimmedEmail)) {
      nextErrors.email = 'Enter a valid email address or leave this field empty.';
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      requestAnimationFrame(() =>
        scrollToFirstInvalidField([
          nextErrors.recipientName ? 'checkout-step-name' : null,
          nextErrors.mobile ? 'checkout-step-mobile' : null,
          nextErrors.email ? 'checkout-step-email' : null,
        ]),
      );
      return;
    }
    onContinue();
  }

  return (
    <section
      aria-labelledby="checkout-step-account-heading"
      className={`${transitionClass} min-w-0 space-y-5 rounded-2xl border border-border-subtle bg-surface-container-lowest p-4 sm:p-7`}
    >
      <header className="space-y-1.5">
        <h2
          id="checkout-step-account-heading"
          className="font-serif text-[1.625rem] leading-[1.18] font-semibold tracking-[-0.015em] text-on-surface sm:text-[1.875rem]"
        >
          Your details
        </h2>
        <p className="text-body-sm text-on-surface-variant">
          {isSignedIn
            ? 'You are signed in. Confirm your contact details for delivery updates.'
            : 'Checkout quickly as a guest, or sign in to use your saved addresses.'}
        </p>
      </header>

      {/* Account status or Guest / Sign in pill switcher */}
      {isSignedIn ? (
        <div className="flex items-center gap-2.5 rounded-xl bg-success-subtle/70 px-3.5 py-2.5 text-body-sm text-on-surface">
          <span
            aria-hidden="true"
            className="flex size-5 shrink-0 items-center justify-center rounded-full bg-success text-white"
          >
            <CheckIcon size={12} strokeWidth="3" />
          </span>
          <span className="font-medium">Signed in to your Maevelle account</span>
        </div>
      ) : (
        <LayoutGroup id={`${tabGroupId}-account-mode`}>
          <div
            role="tablist"
            aria-label="Checkout account mode"
            className="grid grid-cols-2 rounded-full border border-border-subtle bg-surface-container-low p-1"
          >
            {(
              [
                { id: 'guest', label: 'Guest checkout' },
                { id: 'signin', label: 'Sign in' },
              ] as const
            ).map((tab) => {
              const active = mode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setMode(tab.id)}
                  className={`relative min-h-11 rounded-full px-3 text-body-sm font-semibold transition-colors duration-150 press-chip select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${
                    active ? 'text-on-surface' : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  {active ? (
                    <MotionIndicator
                      layoutId="checkout-account-mode-pill"
                      className="rounded-full bg-surface-container-lowest shadow-2xs"
                    />
                  ) : null}
                  <span className="relative z-10">{tab.label}</span>
                </button>
              );
            })}
          </div>
        </LayoutGroup>
      )}

      <AnimatePresence initial={false} mode="wait">
        {!isSignedIn && mode === 'signin' ? (
          <m.div
            key="signin"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18, ease: MAEVELLE_EASE }}
            className="space-y-5 pt-1"
          >
          <div className="space-y-3 rounded-xl bg-surface-container-low/70 p-4 sm:p-5">
            <div className="flex items-start gap-3">
              <span
                aria-hidden="true"
                className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full bg-surface-container-lowest text-primary"
              >
                <LockIcon size={17} />
              </span>
              <div className="space-y-1">
                <p className="text-body-sm font-semibold text-on-surface">
                  Have a Maevelle account?
                </p>
                <p className="text-caption leading-relaxed text-on-surface-variant">
                  Sign in to access saved addresses, automatic order confirmation emails, and your
                  order history in one place.
                </p>
              </div>
            </div>
            <ul className="space-y-1.5 pl-12 text-caption text-on-surface-variant">
              <li className="flex items-center gap-1.5">
                <ShieldCheckIcon aria-hidden="true" size={13} className="text-primary" />
                <span>Saved addresses ready for faster checkout</span>
              </li>
              <li className="flex items-center gap-1.5">
                <CheckCircleIcon aria-hidden="true" size={13} className="text-primary" />
                <span>Instant order confirmation &amp; status emails</span>
              </li>
            </ul>
            <p className="pl-12 text-caption text-on-surface-variant">
              Your bag items stay saved — after signing in, return to Checkout from your bag.
            </p>
          </div>

          <CheckoutStepFooter
            onBack={() => setMode('guest')}
            backLabel="Continue as guest"
            primary={
              <Link
                href="/account?returnTo=/checkout"
                className="inline-flex min-h-12 w-full items-center justify-center rounded-full bg-primary px-8 text-label-md font-semibold text-white transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus sm:w-auto"
              >
                Go to sign in
              </Link>
            }
            />
          </m.div>
        ) : (
          <m.form
            key="guest"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18, ease: MAEVELLE_EASE }}
            id="checkout-account-form"
            onSubmit={handleSubmit}
            noValidate
            className="space-y-5"
          >
          <fieldset disabled={disabled} className="min-w-0 space-y-4">
            <legend className="sr-only">Contact details</legend>

            <Field id="checkout-step-name" label="Full name" required error={errors.recipientName}>
              <Input
                name="recipientName"
                sizeVariant="lg"
                maxLength={120}
                enterKeyHint="next"
                autoCapitalize="words"
                autoComplete="shipping name"
                placeholder="Your full name"
                value={value.recipientName}
                onChange={(event) => {
                  const next = { ...value, recipientName: event.target.value };
                  setErrors(clearChangedDeliveryErrors(value, next, errors));
                  onChange(next);
                }}
                onBlur={() => {
                  const trimmed = value.recipientName.trim();
                  const next =
                    trimmed !== value.recipientName ? { ...value, recipientName: trimmed } : value;
                  if (next !== value) onChange(next);
                  handleFieldBlur('recipientName', next);
                }}
                onKeyDown={(event) => advanceFocusOnEnter(event, 'checkout-step-mobile')}
                aria-required="true"
              />
            </Field>

            <Field
              id="checkout-step-mobile"
              label="Mobile number"
              required
              error={errors.mobile}
              description="01XXXXXXXXX · Used by the courier to call before delivery (বাংলা digits welcome)"
            >
              <Input
                name="mobile"
                type="tel"
                inputMode="tel"
                sizeVariant="lg"
                maxLength={40}
                enterKeyHint={isSignedIn ? 'done' : 'next'}
                autoComplete="shipping tel"
                placeholder="01712345678"
                value={value.mobile}
                onChange={(event) => {
                  const next = { ...value, mobile: event.target.value };
                  if (errors.mobile && !validateContactFields(next).mobile) {
                    setErrors((prev) => {
                      const updated = { ...prev };
                      delete updated.mobile;
                      return updated;
                    });
                  } else if (errors.mobile) {
                    setErrors(clearChangedDeliveryErrors(value, next, errors));
                  }
                  onChange(next);
                }}
                onBlur={() => {
                  const formatted = canonicalizeBdMobileForDisplay(value.mobile);
                  const next = formatted !== value.mobile ? { ...value, mobile: formatted } : value;
                  if (next !== value) onChange(next);
                  handleFieldBlur('mobile', next);
                }}
                onKeyDown={(event) => {
                  if (!isSignedIn) {
                    advanceFocusOnEnter(event, 'checkout-step-email');
                  }
                }}
                aria-required="true"
              />
            </Field>

            {!isSignedIn && (
              <Field
                id="checkout-step-email"
                label="Email address"
                optional
                error={errors.email}
                description="Add your email to receive order confirmation and updates."
              >
                <Input
                  name="email"
                  type="email"
                  inputMode="email"
                  sizeVariant="lg"
                  maxLength={160}
                  enterKeyHint="done"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  autoComplete="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(event) => {
                    const nextEmail = event.target.value;
                    onEmailChange(nextEmail);
                    if (errors.email && isValidOptionalEmail(nextEmail)) {
                      setErrors((prev) => {
                        const next = { ...prev };
                        delete next.email;
                        return next;
                      });
                    }
                  }}
                  onBlur={() => handleFieldBlur('email')}
                />
              </Field>
            )}
          </fieldset>

          <CheckoutStepFooter
            hidePrimaryOnMobile={hidePrimaryOnMobile}
            primary={
              <Button
                type="submit"
                size="lg"
                disabled={disabled}
                className="min-h-12 w-full rounded-full px-8 sm:w-auto"
              >
                Continue to delivery
              </Button>
            }
            />
          </m.form>
        )}
      </AnimatePresence>
    </section>
  );
}
