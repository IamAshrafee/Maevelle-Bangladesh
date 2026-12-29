'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { EmailInput } from '@/components/ui/email-input';
import { Field } from '@/components/ui/field';
import { LockIcon } from '@/components/ui/icons';
import { Notice } from '@/components/ui/notice';
import { PasswordInput } from '@/components/ui/password-input';
import { CheckoutStepFooter } from './checkout-step-footer';
import { cartStore } from '@/features/cart/browser-runtime';
import {
  DEFAULT_RESEND_COOLDOWN_SECONDS,
  formatWaitDuration,
} from '@/features/account/use-resend-cooldown';
import { shopperAuthRequest } from '@/lib/auth/shopper-auth-request';
import { useShopperAuthority } from '@/lib/auth/use-shopper-authority';
import { StorefrontClientApiError } from '@/lib/api/client/http';
import {
  advanceFocusOnEnter,
  isValidOptionalEmail,
  normalizeEmailInput,
  scrollToFirstInvalidField,
} from '@/lib/forms/mobile-form-utils';

export function CheckoutInlineSignIn({
  initialEmail = '',
  disabled = false,
  onBackToGuest,
  onSignedIn,
}: {
  readonly initialEmail?: string | undefined;
  readonly disabled?: boolean | undefined;
  readonly onBackToGuest: () => void;
  readonly onSignedIn?: (() => void) | undefined;
}) {
  const { check } = useShopperAuthority();
  const [email, setEmail] = useState(() => normalizeEmailInput(initialEmail));
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [emailNotVerified, setEmailNotVerified] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});

  const locked = disabled || busy;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (locked) return;

    const trimmedEmail = normalizeEmailInput(email);
    if (trimmedEmail !== email) setEmail(trimmedEmail);

    const nextErrors: { email?: string; password?: string } = {};
    if (!trimmedEmail || !isValidOptionalEmail(trimmedEmail)) {
      nextErrors.email = 'Enter a valid email address.';
    }
    if (!password) {
      nextErrors.password = 'Enter your password.';
    }
    setFieldErrors(nextErrors);
    setError('');
    setEmailNotVerified(false);

    if (Object.keys(nextErrors).length > 0) {
      requestAnimationFrame(() =>
        scrollToFirstInvalidField([
          nextErrors.email ? 'checkout-signin-email' : null,
          nextErrors.password ? 'checkout-signin-password' : null,
        ]),
      );
      return;
    }

    setBusy(true);
    try {
      // Verify credentials BEFORE announcing an identity transition so a mistyped
      // password never invalidates the guest checkout draft or cart.
      await shopperAuthRequest('sign-in/email', { email: trimmedEmail, password });
      setPassword('');
      cartStore.ownerTransition('begin');
      cartStore.ownerTransition('settled');
      if ((await check()).status !== 'account') {
        throw new Error('Sign-in could not be confirmed. Try again.');
      }
      onSignedIn?.();
    } catch (caught) {
      if (caught instanceof StorefrontClientApiError && caught.code === 'EMAIL_NOT_VERIFIED') {
        setEmailNotVerified(true);
        setError('Verify your email before signing in to continue with your account.');
      } else if (caught instanceof StorefrontClientApiError && caught.status === 429) {
        const waitSeconds = caught.retryAfterSeconds ?? DEFAULT_RESEND_COOLDOWN_SECONDS;
        setError(`Too many attempts. Please try again in ${formatWaitDuration(waitSeconds)}.`);
      } else {
        setError(caught instanceof Error ? caught.message : 'Unable to sign in right now. Try again.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      id="checkout-inline-signin-form"
      noValidate
      onSubmit={(event) => void handleSubmit(event)}
      className="space-y-4 pt-1"
    >
      <div className="flex items-start gap-2.5 rounded-xl bg-surface-container-low/70 px-3.5 py-2.5 text-caption text-on-surface-variant">
        <span
          aria-hidden="true"
          className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-surface-container-lowest text-primary"
        >
          <LockIcon size={13} />
        </span>
        <p className="leading-relaxed">
          Sign in right here to use saved addresses and order history. Your bag stays intact.
        </p>
      </div>

      {error && (
        <Notice role="alert" variant="danger">
          <div className="space-y-1.5">
            <p>{error}</p>
            {emailNotVerified && (
              <Link
                href="/account?view=verification&returnTo=/checkout"
                className="inline-flex text-caption font-semibold underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              >
                Resend verification link
              </Link>
            )}
          </div>
        </Notice>
      )}

      <fieldset disabled={locked} className="min-w-0 space-y-4">
        <legend className="sr-only">Sign in to your Maevelle account</legend>

        <Field
          error={fieldErrors.email}
          id="checkout-signin-email"
          label="Email address"
          required
        >
          <EmailInput
            aria-required="true"
            autoComplete="email"
            clearable
            enterKeyHint="next"
            name="email"
            onKeyDown={(event) => advanceFocusOnEnter(event, 'checkout-signin-password')}
            onValueChange={(nextEmail) => {
              setEmail(nextEmail);
              if (error) {
                setError('');
                setEmailNotVerified(false);
              }
              if (fieldErrors.email) {
                setFieldErrors((prev) => {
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

        <Field
          error={fieldErrors.password}
          id="checkout-signin-password"
          label="Password"
          required
        >
          <PasswordInput
            aria-required="true"
            autoComplete="current-password"
            enterKeyHint="done"
            name="password"
            onChange={(event) => {
              setPassword(event.target.value);
              if (error) {
                setError('');
                setEmailNotVerified(false);
              }
              if (fieldErrors.password) {
                setFieldErrors((prev) => {
                  const next = { ...prev };
                  delete next.password;
                  return next;
                });
              }
            }}
            sizeVariant="lg"
            value={password}
          />
        </Field>

        <div className="flex flex-wrap items-center justify-between gap-2 text-caption">
          <Link
            href="/account?view=forgot&returnTo=/checkout"
            className="font-medium text-primary underline decoration-border-strong underline-offset-4 transition-colors hover:text-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            Forgot password?
          </Link>
          <Link
            href="/account?view=register&returnTo=/checkout"
            className="font-medium text-on-surface-variant underline decoration-border-strong underline-offset-4 transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            Create account
          </Link>
        </div>
      </fieldset>

      <CheckoutStepFooter
        backLabel="Continue as guest"
        onBack={onBackToGuest}
        primary={
          <Button
            className="min-h-12 w-full rounded-full px-8 sm:w-auto"
            disabled={locked}
            size="lg"
            type="submit"
          >
            {busy ? 'Signing in…' : 'Sign in & continue'}
          </Button>
        }
      />
    </form>
  );
}
