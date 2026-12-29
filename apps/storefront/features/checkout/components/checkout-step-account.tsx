'use client';

import { useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import type { CheckoutDeliveryInput } from '@maevelle/contracts';
import {
  AnimatePresence,
  MAEVELLE_EASE,
  m,
} from '@/components/motion/storefront-motion';
import { Button } from '@/components/ui/button';
import { EmailInput } from '@/components/ui/email-input';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { PhoneInput } from '@/components/ui/phone-input';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { Checkbox } from '@/components/ui/selection-control';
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
  accountEmail,
  prefilledFromAccount = false,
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
  readonly accountEmail?: string | null | undefined;
  readonly prefilledFromAccount?: boolean | undefined;
  readonly value: CheckoutDeliveryInput;
  readonly email: string;
  readonly disabled?: boolean;
  readonly hidePrimaryOnMobile?: boolean;
  readonly transitionClass?: string;
  readonly onChange: (next: CheckoutDeliveryInput) => void;
  readonly onEmailChange: (email: string) => void;
  readonly onContinue: () => void;
}) {
  const [mode, setMode] = useState<'guest' | 'signin'>('guest');
  const [errors, setErrors] = useState<DeliveryErrors & { email?: string }>({});
  const personalSnapshotRef = useRef<CheckoutDeliveryInput | null>(null);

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
        <div className="flex items-start gap-2.5 rounded-xl bg-success-subtle/70 px-3.5 py-2.5 text-body-sm text-on-surface">
          <span
            aria-hidden="true"
            className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-success text-white"
          >
            <CheckIcon size={12} strokeWidth="3" />
          </span>
          <div className="min-w-0">
            <p className="font-medium">Signed in to your Maevelle account</p>
            {accountEmail && (
              <p className="break-all text-caption text-on-surface-variant">
                Order updates &amp; receipt go to {accountEmail}
              </p>
            )}
          </div>
        </div>
      ) : (
        <SegmentedControl
          ariaLabel="Checkout account mode"
          onChange={(tab) => setMode(tab)}
          options={[
            { value: 'guest', label: 'Guest checkout' },
            { value: 'signin', label: 'Sign in' },
          ]}
          size="lg"
          value={mode}
        />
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

            {isSignedIn && prefilledFromAccount && !value.isGift && (
              <p className="text-caption text-on-surface-variant">
                Prefilled from your account — edit if you are ordering for someone else.
              </p>
            )}

            <div className="rounded-xl border border-border-subtle bg-surface-container-low/55 px-3.5 py-2.5">
              <Checkbox
                checked={value.isGift === true}
                disabled={disabled}
                id="checkout-order-for-someone-else"
                label="Deliver to someone else / This is a gift"
                description={
                  accountEmail
                    ? `Receipt & updates will still go to ${accountEmail}.`
                    : 'Enter the recipient details for the courier below.'
                }
                onChange={(event) => {
                  const checked = event.target.checked;
                  setErrors({});
                  if (checked) {
                    personalSnapshotRef.current = value;
                    onChange({
                      ...value,
                      recipientName: '',
                      mobile: '',
                      geographyNodeId: '',
                      addressLine1: '',
                      addressLine2: null,
                      instructions: null,
                      isGift: true,
                      hidePricesOnParcel: true,
                      giftMessage: value.giftMessage ?? null,
                    });
                  } else {
                    const restored = personalSnapshotRef.current;
                    personalSnapshotRef.current = null;
                    onChange({
                      ...(restored ?? value),
                      email: value.email ?? restored?.email ?? null,
                      isGift: false,
                      hidePricesOnParcel: false,
                      giftMessage: null,
                    });
                  }
                }}
              />
            </div>

            <Field
              id="checkout-step-name"
              label={value.isGift ? "Recipient's full name" : 'Full name'}
              required
              error={errors.recipientName}
            >
              <Input
                name="recipientName"
                sizeVariant="lg"
                maxLength={120}
                enterKeyHint="next"
                autoCapitalize="words"
                autoComplete="shipping name"
                placeholder={value.isGift ? "Recipient's full name" : 'Your full name'}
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
              description={
                value.isGift
                  ? 'Used by the courier to contact the recipient (বাংলা digits welcome).'
                  : 'Used by the courier to call before delivery (বাংলা digits welcome).'
              }
              error={errors.mobile}
              id="checkout-step-mobile"
              label={value.isGift ? "Recipient's mobile number" : 'Mobile number'}
              required
            >
              <PhoneInput
                aria-required="true"
                autoComplete="shipping tel"
                clearable
                enterKeyHint={isSignedIn ? 'done' : 'next'}
                name="mobile"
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
                onValueChange={(local) => {
                  const next = { ...value, mobile: local };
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
                sizeVariant="lg"
                value={value.mobile}
              />
            </Field>

            {!isSignedIn && (
              <Field
                description={
                  value.isGift
                    ? 'Order updates & receipt go only to you — never sent to the recipient.'
                    : 'Add your email to receive order confirmation and updates.'
                }
                error={errors.email}
                id="checkout-step-email"
                label={value.isGift ? 'Your email address (buyer receipt)' : 'Email address'}
                optional
              >
                <EmailInput
                  clearable
                  enterKeyHint="done"
                  name="email"
                  onBlur={() => handleFieldBlur('email')}
                  onValueChange={(nextEmail) => {
                    onEmailChange(nextEmail);
                    if (errors.email && isValidOptionalEmail(nextEmail)) {
                      setErrors((prev) => {
                        const next = { ...prev };
                        delete next.email;
                        return next;
                      });
                    }
                  }}
                  sizeVariant="lg"
                  value={email}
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
