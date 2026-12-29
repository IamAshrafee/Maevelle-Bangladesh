'use client';

import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Notice } from '@/components/ui/notice';
import { PhoneInput } from '@/components/ui/phone-input';
import { ArrowRightIcon, TagIcon } from '@/components/ui/icons';
import { advanceFocusOnEnter } from '@/lib/forms/mobile-form-utils';

export interface OrderTrackLookupCardProps {
  readonly orderId: string;
  readonly phone: string;
  readonly onOrderIdChange: (val: string) => void;
  readonly onPhoneChange: (val: string) => void;
  readonly onSubmit: (e: React.FormEvent) => void;
  readonly isLoading: boolean;
  readonly isSignedIn?: boolean;
  readonly hasRecentOrders?: boolean;
  readonly errorMessage?: string;
  readonly compact?: boolean;
  readonly onClear?: () => void;
}

export function OrderTrackLookupCard({
  orderId,
  phone,
  onOrderIdChange,
  onPhoneChange,
  onSubmit,
  isLoading,
  isSignedIn = false,
  hasRecentOrders = false,
  errorMessage,
  compact = false,
  onClear,
}: OrderTrackLookupCardProps) {
  return (
    <section
      aria-label="Order lookup form"
      className="flex w-full flex-col gap-4 rounded-3xl border border-border-subtle bg-surface-container-lowest p-5 shadow-xs sm:p-6"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-serif text-lg font-semibold text-on-surface sm:text-xl">
            {compact || (isSignedIn && hasRecentOrders) ? 'Track another order' : 'Find your order'}
          </h2>
          <p className="mt-1 text-caption leading-relaxed text-on-surface-variant sm:text-body-sm">
            {isSignedIn && hasRecentOrders
              ? 'Or look up any order by order number and phone number.'
              : 'Enter your order number and the phone number associated with your order.'}
          </p>
        </div>
        {compact && onClear ? (
          <Button onClick={onClear} shape="pill" size="sm" variant="ghost">
            Reset
          </Button>
        ) : null}
      </div>

      {errorMessage ? <Notice variant="danger">{errorMessage}</Notice> : null}

      <form className="flex flex-col gap-4" noValidate onSubmit={onSubmit}>
        <Field
          description="Shown on your order confirmation page, email, or SMS."
          id="order-track-id"
          label="Order number"
          required
        >
          <Input
            autoCapitalize="characters"
            autoComplete="off"
            autoCorrect="off"
            clearable
            clearLabel="Clear order number"
            enterKeyHint="next"
            leftIcon={<TagIcon size={17} />}
            name="orderNumber"
            onChange={(e) => onOrderIdChange(e.target.value)}
            onClear={() => onOrderIdChange('')}
            onKeyDown={(e) => advanceFocusOnEnter(e, 'order-track-phone')}
            placeholder="Enter your order number"
            required
            sizeVariant="lg"
            spellCheck={false}
            type="text"
            value={orderId}
          />
        </Field>

        <Field
          description="Use the Bangladesh mobile number entered when placing the order."
          id="order-track-phone"
          label="Phone number"
          required
        >
          <PhoneInput
            clearable
            enterKeyHint="go"
            name="phone"
            onValueChange={(local) => onPhoneChange(local)}
            placeholder="1712-345678"
            required
            sizeVariant="lg"
            value={phone}
          />
        </Field>

        <Button
          fullWidth
          loading={isLoading}
          loadingLabel="Looking up order…"
          loadingText="Looking up order…"
          shape="pill"
          size="lg"
          type="submit"
          variant="primary"
        >
          <span>Track order</span>
          <ArrowRightIcon aria-hidden="true" size={18} />
        </Button>
      </form>

      {!isSignedIn && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-3 text-caption text-on-surface-variant">
          <span>Have a Maevelle account?</span>
          <Link
            className="inline-flex min-h-9 items-center font-semibold text-primary underline underline-offset-4 transition-colors hover:text-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            href="/account/orders"
          >
            View My Orders
          </Link>
        </div>
      )}
    </section>
  );
}
