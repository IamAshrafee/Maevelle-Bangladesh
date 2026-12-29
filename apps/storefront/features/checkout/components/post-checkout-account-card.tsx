'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { EmailInput } from '@/components/ui/email-input';
import { Field } from '@/components/ui/field';
import { FormHoneypot, readFormHoneypot } from '@/components/ui/form-honeypot';
import { Input } from '@/components/ui/input';
import { Notice } from '@/components/ui/notice';
import { PasswordInput } from '@/components/ui/password-input';
import { OtpCodeInput, normalizeOtpInput } from '@/features/account/otp-code-input';
import {
  DEFAULT_RESEND_COOLDOWN_SECONDS,
  formatWaitDuration,
  useResendCooldown,
} from '@/features/account/use-resend-cooldown';
import { StorefrontClientApiError } from '@/lib/api/client/http';
import { shopperAuthRequest } from '@/lib/auth/shopper-auth-request';
import { normalizeEmailInput } from '@/lib/forms/mobile-form-utils';

type Stage = 'form' | 'verify' | 'done' | 'dismissed';

export interface PostCheckoutAccountCardProps {
  readonly defaultName?: string | undefined;
  readonly defaultEmail?: string | undefined;
}

/**
 * Calm, optional 1-step account signup after a guest order is placed.
 * Preserves the security rule that guest orders are never auto-linked by email.
 */
export function PostCheckoutAccountCard({
  defaultName = '',
  defaultEmail = '',
}: PostCheckoutAccountCardProps) {
  const [stage, setStage] = useState<Stage>('form');
  const [name, setName] = useState(defaultName.trim());
  const [email, setEmail] = useState(defaultEmail.trim());
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [codeLocked, setCodeLocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const cooldown = useResendCooldown('verification', email);

  if (stage === 'dismissed') return null;

  async function createAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    const trimmedEmail = normalizeEmailInput(email);
    const maevelleFax = readFormHoneypot(event.currentTarget);
    if (trimmedEmail !== email) setEmail(trimmedEmail);
    try {
      const result = await shopperAuthRequest<{ cooldownSeconds?: number }>('sign-up/email', {
        name: name.trim(),
        email: trimmedEmail,
        password,
        maevelleFax,
        source: 'POST_CHECKOUT',
      });
      setPassword('');
      cooldown.start(result?.cooldownSeconds ?? DEFAULT_RESEND_COOLDOWN_SECONDS, trimmedEmail);
      setStage('verify');
      setMessage(`We sent a 6-digit code to ${trimmedEmail}. Expires in 14 minutes.`);
    } catch (caught) {
      if (caught instanceof StorefrontClientApiError && caught.status === 429) {
        const waitSeconds = caught.retryAfterSeconds ?? DEFAULT_RESEND_COOLDOWN_SECONDS;
        cooldown.start(waitSeconds, trimmedEmail);
        setError(`Too many attempts. Try again in ${formatWaitDuration(waitSeconds)}.`);
      } else {
        setError(caught instanceof Error ? caught.message : 'Account could not be created right now.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function verifyCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || codeLocked) return;
    const cleaned = normalizeOtpInput(code, 6);
    if (cleaned.length !== 6) {
      setError('Enter the 6-digit code from your email.');
      return;
    }
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await shopperAuthRequest('verify-email-code', {
        email: normalizeEmailInput(email),
        code: cleaned,
      });
      setStage('done');
    } catch (caught) {
      if (caught instanceof StorefrontClientApiError && caught.code === 'CODE_LOCKED') {
        setCodeLocked(true);
        setCode('');
        setError('Too many incorrect codes. Request a new code below.');
      } else {
        setError(caught instanceof Error ? caught.message : 'Incorrect or expired code.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function resendCode() {
    if (busy || cooldown.coolingDown) return;
    setBusy(true);
    setError('');
    try {
      const trimmedEmail = normalizeEmailInput(email);
      const result = await shopperAuthRequest<{ cooldownSeconds?: number }>(
        'send-verification-email',
        { email: trimmedEmail, maevelleFax: '' },
      );
      cooldown.start(result?.cooldownSeconds ?? DEFAULT_RESEND_COOLDOWN_SECONDS, trimmedEmail);
      setCode('');
      setCodeLocked(false);
      setMessage('A new 6-digit verification code has been sent if needed.');
    } catch (caught) {
      if (caught instanceof StorefrontClientApiError && caught.status === 429) {
        const waitSeconds = caught.retryAfterSeconds ?? DEFAULT_RESEND_COOLDOWN_SECONDS;
        cooldown.start(waitSeconds, email);
        setError(`Too many attempts. Try again in ${formatWaitDuration(waitSeconds)}.`);
      } else {
        setError(caught instanceof Error ? caught.message : 'Could not resend code.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      aria-labelledby="post-checkout-account-heading"
      className="min-w-0 space-y-4 rounded-2xl border border-border-subtle bg-surface-container-lowest p-4 sm:p-6"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <h3
            id="post-checkout-account-heading"
            className="font-serif text-headline-md font-semibold text-on-surface"
          >
            {stage === 'done'
              ? 'Your Maevelle account is ready'
              : stage === 'verify'
                ? 'Verify your email'
                : 'Save your details for next time'}
          </h3>
          <p className="text-caption leading-relaxed text-on-surface-variant">
            {stage === 'done'
              ? 'Sign in anytime for faster checkout and saved addresses. This guest order stays tracked with your order number.'
              : 'Optional — create an account now for faster future orders and saved addresses. This guest order stays tracked with your order number above.'}
          </p>
        </div>
        {stage === 'form' && (
          <button
            className="min-h-9 shrink-0 rounded-full px-2.5 text-caption font-medium text-on-surface-variant transition-colors hover:text-on-surface"
            onClick={() => setStage('dismissed')}
            type="button"
          >
            Not now
          </button>
        )}
      </div>

      {message && <Notice variant="brand">{message}</Notice>}
      {error && <Notice variant="danger">{error}</Notice>}

      {stage === 'done' ? (
        <Link
          className="inline-flex min-h-11 w-full items-center justify-center rounded-full bg-primary px-6 text-label-md font-semibold text-on-primary transition-colors hover:bg-primary-hover sm:w-auto"
          href="/account?notice=email-verified"
        >
          Go to sign in
        </Link>
      ) : stage === 'verify' ? (
        <form className="space-y-3" onSubmit={(event) => void verifyCode(event)}>
          <Field id="post-checkout-otp" label="6-digit verification code" required>
            <OtpCodeInput
              autoFocus
              disabled={busy || codeLocked}
              hasError={Boolean(error)}
              id="post-checkout-otp"
              onChange={(next) => {
                setCode(next);
                if (error) setError('');
              }}
              value={code}
            />
          </Field>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button
              className="rounded-full sm:flex-1"
              disabled={busy || codeLocked || code.length !== 6}
              loading={busy}
              type="submit"
            >
              Verify account
            </Button>
            <Button
              className="rounded-full tabular-nums sm:flex-1"
              disabled={busy || cooldown.coolingDown}
              onClick={() => void resendCode()}
              type="button"
              variant="outline"
            >
              {cooldown.coolingDown ? `Resend in ${cooldown.remainingSeconds}s` : 'Resend code'}
            </Button>
          </div>
        </form>
      ) : (
        <form className="space-y-3" onSubmit={(event) => void createAccount(event)}>
          <FormHoneypot />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="post-checkout-name" label="Full name" required>
              <Input
                autoComplete="name"
                id="post-checkout-name"
                maxLength={120}
                onChange={(event) => setName(event.target.value)}
                required
                value={name}
              />
            </Field>
            <Field id="post-checkout-email" label="Email address" required>
              <EmailInput
                id="post-checkout-email"
                onValueChange={setEmail}
                required
                value={email}
              />
            </Field>
          </div>
          <Field id="post-checkout-password" label="Create a password" required>
            <PasswordInput
              autoComplete="new-password"
              id="post-checkout-password"
              maxLength={128}
              minLength={12}
              onChange={(event) => setPassword(event.target.value)}
              required
              showRequirements
              showStrength
              value={password}
            />
          </Field>
          <Button
            className="w-full rounded-full sm:w-auto"
            disabled={busy || cooldown.coolingDown}
            loading={busy}
            type="submit"
          >
            Create account
          </Button>
        </form>
      )}
    </section>
  );
}
