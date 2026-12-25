'use client';

import { type FormEvent, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { useKeyboardOpen } from '@/components/ui/keyboard-viewport-observer';
import { showStorefrontToast } from '@/components/ui/storefront-toast';
import {
  advanceFocusOnEnter,
  canonicalizeBdMobileForDisplay,
  isValidBdMobile,
  isValidOptionalEmail,
  normalizeDigitsToAscii,
  normalizeEmailInput,
  normalizePromoCodeInput,
  scrollToFirstInvalidField,
} from '@/lib/forms/mobile-form-utils';

type SpecimenErrors = Partial<Record<'name' | 'mobile' | 'email' | 'promo' | 'otp', string>>;

/**
 * Interactive real-phone QA form exercising Maevelle's mobile form ergonomics:
 * zero iOS auto-zoom, exact virtual keypads, OS one-tap autofill tokens,
 * calm validate-on-blur / clear-on-fix, Enter-to-Next progression,
 * scroll-to-first-invalid-field recovery, and visualViewport keyboard detection.
 */
export function MobileFormErgonomicsSpecimen() {
  const keyboardOpen = useKeyboardOpen();
  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [email, setEmail] = useState('');
  const [promo, setPromo] = useState('');
  const [otp, setOtp] = useState('');
  const [errors, setErrors] = useState<SpecimenErrors>({});
  const [submitting, setSubmitting] = useState(false);

  const validateField = (
    field: keyof SpecimenErrors,
    overrides?: Partial<Record<keyof SpecimenErrors, string>>,
  ): string | undefined => {
    const values = { name, mobile, email, promo, otp, ...overrides };
    if (field === 'name') {
      return values.name.trim().length >= 2 ? undefined : 'Enter your full name.';
    }
    if (field === 'mobile') {
      if (!values.mobile.trim()) return 'Enter your mobile number.';
      return isValidBdMobile(values.mobile)
        ? undefined
        : 'Enter a valid Bangladesh mobile number (e.g. 01712345678).';
    }
    if (field === 'email') {
      return isValidOptionalEmail(values.email)
        ? undefined
        : 'Enter a valid email address or leave this blank.';
    }
    if (field === 'promo') {
      if (!values.promo.trim()) return undefined;
      return /^[A-Z0-9_-]{3,32}$/.test(values.promo.trim().toUpperCase())
        ? undefined
        : 'Use letters, numbers, hyphens, or underscores.';
    }
    if (field === 'otp') {
      if (!values.otp.trim()) return undefined;
      return /^\d{6}$/.test(normalizeDigitsToAscii(values.otp))
        ? undefined
        : 'Enter a 6-digit verification code.';
    }
    return undefined;
  };

  const updateError = (field: keyof SpecimenErrors, message: string | undefined) => {
    setErrors((prev) => {
      if (!message && !prev[field]) return prev;
      const next = { ...prev };
      if (message) next[field] = message;
      else delete next[field];
      return next;
    });
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const cleanedMobile = canonicalizeBdMobileForDisplay(mobile);
    const cleanedEmail = normalizeEmailInput(email);
    const cleanedPromo = normalizePromoCodeInput(promo);
    const cleanedOtp = normalizeDigitsToAscii(otp).replace(/[^\d]/g, '').slice(0, 6);

    setMobile(cleanedMobile);
    setEmail(cleanedEmail);
    setPromo(cleanedPromo);
    setOtp(cleanedOtp);

    const overrides = {
      name: name.trim(),
      mobile: cleanedMobile,
      email: cleanedEmail,
      promo: cleanedPromo,
      otp: cleanedOtp,
    };
    const nextErrors: SpecimenErrors = {};
    for (const key of ['name', 'mobile', 'email', 'promo', 'otp'] as const) {
      const msg = validateField(key, overrides);
      if (msg) nextErrors[key] = msg;
    }
    setErrors(nextErrors);

    if (Object.keys(nextErrors).length > 0) {
      requestAnimationFrame(() =>
        scrollToFirstInvalidField([
          nextErrors.name ? 'qa-form-name' : null,
          nextErrors.mobile ? 'qa-form-mobile' : null,
          nextErrors.email ? 'qa-form-email' : null,
          nextErrors.promo ? 'qa-form-promo' : null,
          nextErrors.otp ? 'qa-form-otp' : null,
        ]),
      );
      return;
    }

    setSubmitting(true);
    window.setTimeout(() => {
      setSubmitting(false);
      showStorefrontToast({
        message: 'QA form passed validation and normalization.',
        icon: 'check',
      });
    }, 550);
  };

  return (
    <div className="space-y-4 rounded-2xl border border-border/40 bg-surface-container-lowest p-4 shadow-xs sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="block font-label-sm text-xs font-bold uppercase tracking-wider text-on-surface">
            Mobile Form &amp; Validation Ergonomics QA
          </span>
          <p className="mt-0.5 text-caption text-on-surface-variant">
            Test keypads, one-tap autofill, Bangla digits / +880 paste, calm blur validation, and
            submit focus-jump on a real phone.
          </p>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-caption font-medium ${
            keyboardOpen
              ? 'bg-primary-fixed/60 text-primary'
              : 'bg-surface-container-low text-on-surface-variant'
          }`}
        >
          <span
            aria-hidden="true"
            className={`size-2 rounded-full ${keyboardOpen ? 'bg-primary' : 'bg-outline-variant'}`}
          />
          {keyboardOpen ? 'Keyboard open' : 'Keyboard closed'}
        </span>
      </div>

      <form className="space-y-4" noValidate onSubmit={handleSubmit}>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Field error={errors.name} id="qa-form-name" label="Full name" required>
            <Input
              autoCapitalize="words"
              autoComplete="name"
              enterKeyHint="next"
              onBlur={() => {
                const trimmed = name.trim();
                if (trimmed !== name) setName(trimmed);
                if (trimmed || errors.name) updateError('name', validateField('name', { name: trimmed }));
              }}
              onChange={(e) => {
                const next = e.target.value;
                setName(next);
                if (errors.name && !validateField('name', { name: next })) updateError('name', undefined);
              }}
              onKeyDown={(e) => advanceFocusOnEnter(e, 'qa-form-mobile')}
              placeholder="Amina Rahman"
              sizeVariant="lg"
              value={name}
            />
          </Field>

          <Field
            description="Try pasting +880 1712-345678 or ০১৭১২৩৪৫৬৭৮"
            error={errors.mobile}
            id="qa-form-mobile"
            label="Bangladesh mobile"
            required
          >
            <Input
              autoComplete="tel"
              enterKeyHint="next"
              inputMode="tel"
              onBlur={() => {
                const cleaned = canonicalizeBdMobileForDisplay(mobile);
                if (cleaned !== mobile) setMobile(cleaned);
                if (cleaned || errors.mobile) {
                  updateError('mobile', validateField('mobile', { mobile: cleaned }));
                }
              }}
              onChange={(e) => {
                const next = e.target.value;
                setMobile(next);
                if (errors.mobile && !validateField('mobile', { mobile: next })) {
                  updateError('mobile', undefined);
                }
              }}
              onKeyDown={(e) => advanceFocusOnEnter(e, 'qa-form-email')}
              placeholder="01712345678"
              sizeVariant="lg"
              type="tel"
              value={mobile}
            />
          </Field>

          <Field error={errors.email} id="qa-form-email" label="Email address" optional>
            <Input
              autoCapitalize="none"
              autoComplete="email"
              autoCorrect="off"
              enterKeyHint="next"
              inputMode="email"
              onBlur={() => {
                const cleaned = normalizeEmailInput(email);
                if (cleaned !== email) setEmail(cleaned);
                updateError('email', validateField('email', { email: cleaned }));
              }}
              onChange={(e) => {
                const next = e.target.value;
                setEmail(next);
                if (errors.email && !validateField('email', { email: next })) {
                  updateError('email', undefined);
                }
              }}
              onKeyDown={(e) => advanceFocusOnEnter(e, 'qa-form-promo')}
              placeholder="you@example.com"
              sizeVariant="lg"
              spellCheck={false}
              type="email"
              value={email}
            />
          </Field>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field error={errors.promo} id="qa-form-promo" label="Promo code" optional>
              <Input
                autoCapitalize="characters"
                autoComplete="off"
                autoCorrect="off"
                enterKeyHint="next"
                onBlur={() => {
                  const cleaned = normalizePromoCodeInput(promo);
                  if (cleaned !== promo) setPromo(cleaned);
                  updateError('promo', validateField('promo', { promo: cleaned }));
                }}
                onChange={(e) => {
                  const next = e.target.value;
                  setPromo(next);
                  if (errors.promo && !validateField('promo', { promo: next })) {
                    updateError('promo', undefined);
                  }
                }}
                onKeyDown={(e) => advanceFocusOnEnter(e, 'qa-form-otp')}
                placeholder="MAEVELLE10"
                sizeVariant="lg"
                spellCheck={false}
                value={promo}
              />
            </Field>

            <Field error={errors.otp} id="qa-form-otp" label="SMS code (OTP)" optional>
              <Input
                autoComplete="one-time-code"
                className="font-mono tracking-[0.2em] tabular-nums"
                enterKeyHint="done"
                inputMode="numeric"
                maxLength={6}
                onBlur={() => {
                  updateError('otp', validateField('otp'));
                }}
                onChange={(e) => {
                  const next = normalizeDigitsToAscii(e.target.value).replace(/[^\d]/g, '').slice(0, 6);
                  setOtp(next);
                  if (errors.otp && !validateField('otp', { otp: next })) {
                    updateError('otp', undefined);
                  }
                }}
                placeholder="••••••"
                sizeVariant="lg"
                value={otp}
              />
            </Field>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <Button
            className="rounded-full px-6"
            loading={submitting}
            loadingLabel="Checking"
            type="submit"
          >
            Test submit &amp; focus jump
          </Button>
          <Button
            className="rounded-full"
            onClick={() => {
              setName('');
              setMobile('');
              setEmail('');
              setPromo('');
              setOtp('');
              setErrors({});
            }}
            type="button"
            variant="ghost"
          >
            Reset
          </Button>
        </div>
      </form>
    </div>
  );
}
