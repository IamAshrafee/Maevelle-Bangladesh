'use client';

import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AlertCircleIcon, ArrowRightIcon, TagIcon } from '@/components/ui/icons';
import { advanceFocusOnEnter } from '@/lib/forms/mobile-form-utils';

export interface OrderTrackLookupCardProps {
  readonly orderId: string;
  readonly phone: string;
  readonly onOrderIdChange: (val: string) => void;
  readonly onPhoneChange: (val: string) => void;
  readonly onSubmit: (e: React.FormEvent) => void;
  readonly isLoading: boolean;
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
  errorMessage,
  compact = false,
  onClear,
}: OrderTrackLookupCardProps) {
  return (
    <section
      aria-label="Order lookup form"
      className="flex w-full flex-col gap-4 rounded-2xl border border-border-subtle bg-surface-container-lowest p-4 shadow-xs sm:p-6"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-serif text-lg font-semibold text-on-surface sm:text-xl">
            {compact ? 'Track another order' : 'Find your order'}
          </h2>
          <p className="mt-1 text-caption leading-relaxed text-on-surface-variant sm:text-body-sm">
            Enter your order number and the phone number associated with your order.
          </p>
        </div>
        {compact && onClear ? (
          <Button onClick={onClear} size="sm" variant="ghost">
            Reset
          </Button>
        ) : null}
      </div>

      {errorMessage ? (
        <div
          className="flex items-start gap-2.5 rounded-xl border border-error/25 bg-error-container/60 p-3 text-body-sm leading-relaxed text-on-error-container"
          role="alert"
        >
          <AlertCircleIcon aria-hidden="true" className="mt-0.5 shrink-0 text-error" size={16} />
          <span>{errorMessage}</span>
        </div>
      ) : null}

      <form className="flex flex-col gap-4" noValidate onSubmit={onSubmit}>
        <div>
          <label
            className="mb-1.5 block text-body-sm font-semibold text-on-surface"
            htmlFor="order-track-id"
          >
            Order number
          </label>
          <Input
            autoCapitalize="characters"
            autoComplete="off"
            autoCorrect="off"
            clearable
            enterKeyHint="next"
            id="order-track-id"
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
          <p className="mt-1.5 text-caption text-on-surface-variant">
            Shown on your order confirmation page, email, or SMS.
          </p>
        </div>

        <div>
          <label
            className="mb-1.5 block text-body-sm font-semibold text-on-surface"
            htmlFor="order-track-phone"
          >
            Phone number
          </label>
          <div className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="flex h-12 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-surface-container-low px-3 font-mono text-body-sm font-semibold text-on-surface"
            >
              +880
            </span>
            <div className="min-w-0 flex-1">
              <Input
                autoComplete="tel-national"
                clearable
                enterKeyHint="go"
                id="order-track-phone"
                inputMode="tel"
                name="phone"
                onChange={(e) => onPhoneChange(e.target.value)}
                onClear={() => onPhoneChange('')}
                placeholder="017XX-XXXXXX"
                required
                sizeVariant="lg"
                type="tel"
                value={phone}
              />
            </div>
          </div>
          <p className="mt-1.5 text-caption text-on-surface-variant">
            Use the mobile number entered when placing the order.
          </p>
        </div>

        <Button
          fullWidth
          loading={isLoading}
          loadingLabel="Looking up order…"
          size="lg"
          type="submit"
          variant="primary"
        >
          <span>Track order</span>
          <ArrowRightIcon aria-hidden="true" size={18} />
        </Button>
      </form>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-3 text-caption text-on-surface-variant">
        <span>Have a Maevelle account?</span>
        <Link
          className="inline-flex min-h-9 items-center font-semibold text-primary underline underline-offset-4 transition-colors hover:text-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          href="/account/orders"
        >
          View My Orders
        </Link>
      </div>
    </section>
  );
}
