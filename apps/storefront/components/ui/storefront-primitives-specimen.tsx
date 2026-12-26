'use client';

import { useEffect, useState } from 'react';

import { QuantityStepper } from '@/components/commerce/quantity-stepper';
import { Accordion } from '@/components/ui/accordion';
import { Button } from '@/components/ui/button';
import { CopyButton } from '@/components/ui/copy-button';
import { EmailInput } from '@/components/ui/email-input';
import { Field } from '@/components/ui/field';
import { SearchIcon, ShoppingBagIcon, SparklesIcon } from '@/components/ui/icons';
import { Input } from '@/components/ui/input';
import { LiquidGlass } from '@/components/ui/liquid-glass';
import { OtpInput } from '@/components/ui/otp-input';
import { PasswordInput } from '@/components/ui/password-input';
import { PhoneInput } from '@/components/ui/phone-input';
import { ProgressStepper } from '@/components/ui/progress-stepper';
import { PromoCodeInput } from '@/components/ui/promo-code-input';
import { RangeSlider } from '@/components/ui/range-slider';
import { SearchInput } from '@/components/ui/search-input';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { EmptyState, ErrorState } from '@/components/ui/state-panel';
import { showStorefrontToast } from '@/components/ui/storefront-toast';
import { Textarea } from '@/components/ui/textarea';
import { formatMoney } from '@/lib/format/money';

export function StorefrontPrimitivesSpecimen() {
  // Quantity Steppers
  const [bagQty, setBagQty] = useState(1);
  const [stockQty, setStockQty] = useState(2);
  const [bulkQty, setBulkQty] = useState(12);
  const [stepperPending, setStepperPending] = useState(false);

  // Phone Input
  const [phoneLocal, setPhoneLocal] = useState('01712345678');
  const [phoneMeta, setPhoneMeta] = useState<{ e164: string; operator: string | null; isValid: boolean }>({
    e164: '+8801712345678',
    operator: 'Grameenphone',
    isValid: true,
  });

  // OTP Input
  const [otp, setOtp] = useState('');
  const [otpMode, setOtpMode] = useState<'idle' | 'verifying' | 'verified' | 'error'>('idle');
  const [resendSeconds, setResendSeconds] = useState(42);

  // Email & Password
  const [email, setEmail] = useState('amina@gmial.com');
  const [password, setPassword] = useState('Maevelle');
  const [confirmPwd, setConfirmPwd] = useState('Maevelle');

  // Layout / Action Controls
  const [segment, setSegment] = useState<'overview' | 'delivery' | 'payment'>('overview');
  const [promo, setPromo] = useState('');
  const [promoError, setPromoError] = useState('');
  const [promoLoading, setPromoLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [note, setNote] = useState('');
  const [priceCap, setPriceCap] = useState(3400);
  const [demoStep, setDemoStep] = useState<'account' | 'delivery' | 'payment'>('delivery');
  const [btnLoading, setBtnLoading] = useState(false);
  const [btnDone, setBtnDone] = useState(false);

  useEffect(() => {
    if (resendSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setResendSeconds((s) => Math.max(0, s - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendSeconds]);

  const simulateOtpVerify = (code: string) => {
    setOtpMode('verifying');
    window.setTimeout(() => {
      if (code === '123456') {
        setOtpMode('verified');
        showStorefrontToast({ message: 'OTP verified successfully.', icon: 'check' });
      } else {
        setOtpMode('error');
      }
    }, 650);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="rounded-3xl border border-border-subtle bg-surface-container-lowest p-5 shadow-xs sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-primary">
              Unified Luxury Primitive System
            </span>
            <h3 className="mt-1 font-serif text-headline-md font-semibold text-on-surface">
              Rounded, Calm &amp; Distraction-Free Controls
            </h3>
            <p className="mt-1 text-body-sm text-on-surface-variant">
              Upgraded QuantityStepper, Bangladesh PhoneInput, Input, Button &amp; Textarea alongside
              new OtpInput, EmailInput, PasswordInput, SegmentedControl, PromoCodeInput,
              SearchInput, and State Panels.
            </p>
          </div>
          <Button
            confirmed={btnDone}
            confirmedLabel="Saved"
            loading={btnLoading}
            loadingText="Saving…"
            onClick={() => {
              setBtnLoading(true);
              setBtnDone(false);
              window.setTimeout(() => {
                setBtnLoading(false);
                setBtnDone(true);
                window.setTimeout(() => setBtnDone(false), 1600);
              }, 700);
            }}
            shape="pill"
            size="sm"
            variant="primary"
          >
            Test pill loading
          </Button>
        </div>
      </div>

      {/* 1. Quantity Stepper Showcase */}
      <div className="space-y-4 rounded-3xl border border-border-subtle bg-surface-container-lowest p-5 shadow-xs sm:p-6">
        <div>
          <h4 className="font-headline-sm text-sm font-semibold text-on-surface">
            QuantityStepper (Upgraded)
          </h4>
          <p className="mt-0.5 text-caption text-on-surface-variant">
            Real icons, trash-at-min, direct numeric typing (Bangla digits supported), hold-to-repeat,
            keyboard spinbutton arrows, limit nudge feedback, and calm pending state.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
          <div className="space-y-2 rounded-2xl border border-border-subtle bg-surface-container-low/40 p-4">
            <span className="block text-caption font-semibold text-on-surface">
              Bag mode (Trash at 1)
            </span>
            <QuantityStepper
              allowRemoveAtMin
              label="Silk scarf"
              max={10}
              min={0}
              onChange={(next) => {
                setStepperPending(true);
                setBagQty(next);
                window.setTimeout(() => setStepperPending(false), 450);
              }}
              onRemove={() =>
                showStorefrontToast({ message: 'Removed item (onRemove fired)', icon: 'bag' })
              }
              pending={stepperPending}
              showLimitFeedback
              size="md"
              value={bagQty}
              variant="pill"
            />
          </div>

          <div className="space-y-2 rounded-2xl border border-border-subtle bg-surface-container-low/40 p-4">
            <span className="block text-caption font-semibold text-on-surface">
              Limited stock (tap + at 3)
            </span>
            <QuantityStepper
              label="Pearl earrings"
              max={3}
              maxMessage="Only 3 left in stock"
              min={1}
              onChange={setStockQty}
              showLimitFeedback
              size="lg"
              stockHint={stockQty >= 2 ? `${3 - stockQty} left to add` : '3 left in stock'}
              value={stockQty}
              variant="bordered"
            />
          </div>

          <div className="space-y-2 rounded-2xl border border-border-subtle bg-surface-container-low/40 p-4">
            <span className="block text-caption font-semibold text-on-surface">
              Editable bulk (tap number)
            </span>
            <QuantityStepper
              editable
              helperText="Hold −/+ or type digits directly"
              label="Gift boxes"
              max={150}
              min={1}
              onChange={setBulkQty}
              showLimitFeedback
              size="md"
              value={bulkQty}
              variant="pill"
            />
          </div>
        </div>
      </div>

      {/* 2. Phone & Email & Password Showcase */}
      <div className="grid grid-cols-1 gap-5 rounded-3xl border border-border-subtle bg-surface-container-lowest p-5 shadow-xs sm:p-6 md:grid-cols-2">
        <div className="space-y-4">
          <Field
            description={`Emitted: ${phoneLocal || '—'} · E.164: ${phoneMeta.e164 || '—'} · Carrier: ${phoneMeta.operator ?? '—'}`}
            id="specimen-bd-phone"
            label="Bangladesh PhoneInput (Upgraded)"
            required
          >
            <PhoneInput
              clearable
              onValueChange={(local, meta) => {
                setPhoneLocal(local);
                setPhoneMeta({
                  e164: meta.e164,
                  operator: meta.operator,
                  isValid: meta.isValid,
                });
              }}
              sizeVariant="lg"
              value={phoneLocal}
            />
          </Field>

          <Field
            description="Try clicking the typo fix below (gmial.com → gmail.com)."
            id="specimen-email"
            label="EmailInput (New)"
            required
          >
            <EmailInput
              clearable
              onValueChange={setEmail}
              sizeVariant="lg"
              value={email}
            />
          </Field>

          <Field id="specimen-price-addon" label="Input with prefix addon" optional>
            <Input
              placeholder="2,450"
              prefixAddon={<span className="font-semibold text-primary">৳</span>}
              sizeVariant="lg"
              suffixAddon={
                <span className="rounded-full bg-surface-container-low px-2.5 py-1 text-[11px] font-semibold text-on-surface-variant">
                  BDT
                </span>
              }
            />
          </Field>
        </div>

        <div className="space-y-4">
          <Field id="specimen-password" label="PasswordInput (New — strength & checklist)" required>
            <PasswordInput
              autoComplete="new-password"
              onChange={(e) => setPassword(e.target.value)}
              showRequirements
              showStrength
              sizeVariant="lg"
              value={password}
            />
          </Field>

          <Field id="specimen-confirm-password" label="Confirm password" required>
            <PasswordInput
              autoComplete="new-password"
              matchValue={password}
              onChange={(e) => setConfirmPwd(e.target.value)}
              sizeVariant="lg"
              value={confirmPwd}
            />
          </Field>

          <Field id="specimen-textarea" label="Auto-growing gift note" optional>
            <Textarea
              autoGrow
              maxCharacters={160}
              maxRows={5}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Write a personal note…"
              showCharacterCount
              sizeVariant="compact"
              value={note}
            />
          </Field>
        </div>
      </div>

      {/* 3. OTP Verification Showcase */}
      <div className="space-y-4 rounded-3xl border border-border-subtle bg-surface-container-lowest p-5 shadow-xs sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="font-headline-sm text-sm font-semibold text-on-surface">
              OtpInput (New)
            </h4>
            <p className="mt-0.5 text-caption text-on-surface-variant">
              Paste full code or type Bangla/ASCII digits. Try <strong className="font-mono">123456</strong>{' '}
              for verified, or anything else for calm error nudge.
            </p>
          </div>
          <SegmentedControl
            ariaLabel="OTP preview state"
            fullWidth={false}
            onChange={(next) => {
              setOtpMode(next);
              if (next === 'verified') setOtp('123456');
              if (next === 'idle') setOtp('');
            }}
            options={[
              { value: 'idle', label: 'Idle' },
              { value: 'error', label: 'Error' },
              { value: 'verified', label: 'Verified' },
            ]}
            size="sm"
            value={otpMode === 'verifying' ? 'idle' : otpMode}
          />
        </div>

        <div className="mx-auto max-w-md py-2">
          <OtpInput
            error={otpMode === 'error' ? 'That code did not match. Please try again.' : undefined}
            helperText="Enter the 6-digit verification code sent to +880 1712-345678"
            length={6}
            onChange={(next) => {
              setOtp(next);
              if (otpMode === 'error' || otpMode === 'verified') setOtpMode('idle');
            }}
            onComplete={simulateOtpVerify}
            onResend={() => {
              setResendSeconds(45);
              setOtp('');
              setOtpMode('idle');
              showStorefrontToast({ message: 'Sent a fresh demo code.', icon: 'check' });
            }}
            resendCooldownSeconds={resendSeconds}
            value={otp}
            verified={otpMode === 'verified'}
            verifying={otpMode === 'verifying'}
          />
        </div>
      </div>

      {/* 4. SegmentedControl, PromoCodeInput, SearchInput */}
      <div className="grid grid-cols-1 gap-5 rounded-3xl border border-border-subtle bg-surface-container-lowest p-5 shadow-xs sm:p-6 md:grid-cols-2">
        <div className="space-y-4">
          <span className="block font-headline-sm text-sm font-semibold text-on-surface">
            SegmentedControl &amp; SearchInput (New)
          </span>
          <SegmentedControl
            ariaLabel="Checkout section"
            onChange={setSegment}
            options={[
              { value: 'overview', label: 'Overview' },
              { value: 'delivery', label: 'Delivery', badge: 2 },
              { value: 'payment', label: 'Payment' },
            ]}
            size="md"
            value={segment}
          />
          <SearchInput
            leftIcon={<SearchIcon size={17} />}
            onValueChange={setSearch}
            placeholder="Search silk, pearl, or SKU…"
            sizeVariant="lg"
            value={search}
          />
        </div>

        <div className="space-y-3">
          <span className="block font-headline-sm text-sm font-semibold text-on-surface">
            PromoCodeInput (New)
          </span>
          <PromoCodeInput
            error={promoError || undefined}
            hint="Try MAEVELLE10 (valid) or any other code (error)."
            loading={promoLoading}
            onChange={(next) => {
              setPromo(next);
              if (promoError) setPromoError('');
            }}
            onSubmit={(code) => {
              setPromoLoading(true);
              window.setTimeout(() => {
                setPromoLoading(false);
                if (code === 'MAEVELLE10') {
                  showStorefrontToast({ message: `Applied ${code} (demo).`, icon: 'check' });
                } else {
                  setPromoError(`“${code}” is not active right now.`);
                }
              }, 500);
            }}
            placeholder="Enter promo code"
            value={promo}
          />
        </div>
      </div>

      {/* 5. CopyButton, RangeSlider, ProgressStepper & Accordion */}
      <div className="space-y-5 rounded-3xl border border-border-subtle bg-surface-container-lowest p-5 shadow-xs sm:p-6">
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          <div className="space-y-3">
            <span className="block font-headline-sm text-sm font-semibold text-on-surface">
              CopyButton (New)
            </span>
            <div className="flex flex-wrap items-center gap-2.5">
              <CopyButton
                label="Copy order #MV-2048"
                toastMessage="Copied MV-2048"
                value="MV-2048"
              />
              <CopyButton iconOnly value="01712345678" />
            </div>
          </div>

          <RangeSlider
            formatValue={(val) => `${formatMoney(val)}${val >= 5000 ? '+' : ''}`}
            label="RangeSlider (New — Price Budget)"
            max={5000}
            min={500}
            onChange={setPriceCap}
            step={100}
            value={priceCap}
          />
        </div>

        <div className="space-y-3 border-t border-border-subtle pt-5">
          <span className="block font-headline-sm text-sm font-semibold text-on-surface">
            ProgressStepper (New — Bar &amp; Timeline)
          </span>
          <ProgressStepper
            ariaLabel="Demo checkout steps"
            onSelectStep={(id) => setDemoStep(id as 'account' | 'delivery' | 'payment')}
            steps={[
              {
                id: 'account',
                label: 'Account',
                state: demoStep === 'account' ? 'current' : 'done',
                interactive: true,
              },
              {
                id: 'delivery',
                label: 'Delivery',
                state:
                  demoStep === 'delivery'
                    ? 'current'
                    : demoStep === 'payment'
                      ? 'done'
                      : 'upcoming',
                interactive: demoStep === 'payment',
              },
              {
                id: 'payment',
                label: 'Payment',
                state: demoStep === 'payment' ? 'current' : 'upcoming',
              },
            ]}
            variant="bar"
          />
          <ProgressStepper
            ariaLabel="Demo order milestones"
            steps={[
              { id: 'placed', label: 'Placed', meta: 'Dec 24', state: 'done' },
              { id: 'confirmed', label: 'Confirmed', meta: 'Dec 24', state: 'done' },
              { id: 'preparing', label: 'Preparing', state: 'current' },
              { id: 'shipped', label: 'Shipped', state: 'upcoming' },
              { id: 'delivered', label: 'Delivered', state: 'upcoming' },
            ]}
            variant="timeline"
          />
        </div>

        <div className="space-y-2 border-t border-border-subtle pt-5">
          <span className="block font-headline-sm text-sm font-semibold text-on-surface">
            Accordion &amp; Disclosure (New)
          </span>
          <Accordion
            defaultOpenIds={['shipping']}
            items={[
              {
                id: 'shipping',
                title: 'Delivery across Bangladesh',
                content: 'Inside Dhaka arrives in 1–2 days; outside Dhaka arrives in 2–3 days.',
              },
              {
                id: 'care',
                title: 'Jewelry & silk care',
                content: 'Store pieces in their soft pouch away from direct perfume or moisture.',
              },
            ]}
            variant="subtle"
          />
        </div>
      </div>

      {/* 6. Liquid Glass Tiers Preview */}
      <div className="relative overflow-hidden rounded-3xl border border-border-subtle bg-linear-to-br from-primary-fixed/50 via-surface-container-low to-secondary-fixed/40 p-6">
        <div className="relative z-10 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <LiquidGlass className="p-4 text-center" tier="dock">
            <span className="block text-body-sm font-semibold text-on-surface">Dock Glass</span>
            <span className="mt-0.5 block text-caption text-on-surface-variant">
              Floating pills &amp; islands
            </span>
          </LiquidGlass>
          <LiquidGlass className="rounded-2xl border p-4 text-center" tier="chrome">
            <span className="block text-body-sm font-semibold text-on-surface">Chrome Glass</span>
            <span className="mt-0.5 block text-caption text-on-surface-variant">
              Sticky headers &amp; shells
            </span>
          </LiquidGlass>
          <LiquidGlass className="p-4 text-center" tier="popover">
            <span className="block text-body-sm font-semibold text-on-surface">Popover Glass</span>
            <span className="mt-0.5 block text-caption text-on-surface-variant">
              Toasts &amp; dropdowns
            </span>
          </LiquidGlass>
        </div>
      </div>

      {/* 7. State Panels */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <EmptyState
          action={
            <Button
              onClick={() => showStorefrontToast({ message: 'Browsing collection', icon: 'bag' })}
              shape="pill"
              size="sm"
            >
              <ShoppingBagIcon size={15} />
              <span>Explore new arrivals</span>
            </Button>
          }
          compact
          description="Pieces you love and save will appear here for easy revisiting."
          icon={<SparklesIcon size={20} />}
          title="Your collection is empty"
        />
        <ErrorState
          action={
            <Button
              onClick={() => showStorefrontToast({ message: 'Retried request', icon: 'check' })}
              shape="pill"
              size="sm"
              variant="outline"
            >
              Try again
            </Button>
          }
          compact
          description="We could not refresh your delivery estimates. Your saved bag is untouched."
          title="Connection interrupted"
        />
      </div>
    </div>
  );
}
