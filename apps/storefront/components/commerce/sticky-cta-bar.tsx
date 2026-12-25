'use client';

import { cx } from '@/components/ui/classnames';
import { ArrowRightIcon } from '@/components/ui/icons';
import { Money } from '@/components/commerce/price';

export type StickyCtaBarProps = {
  buttonLabel?: string;
  className?: string;
  disabled?: boolean;
  loading?: boolean;
  onAction?: () => void;
  price: number | string;
};

export function StickyCtaBar({
  buttonLabel = 'Continue to Secure Checkout',
  className,
  disabled = false,
  loading = false,
  onAction,
  price,
}: StickyCtaBarProps) {
  return (
    <div
      className={cx(
        'fixed inset-x-0 bottom-0 z-40 border-t border-border-subtle bg-surface-container-lowest/95 pt-3 pr-[max(0.75rem,env(safe-area-inset-right,0px))] pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] pl-[max(0.75rem,env(safe-area-inset-left,0px))] shadow-[0_-8px_24px_rgba(158,42,75,0.08)] backdrop-blur-xl',
        className,
      )}
      data-storefront-bottom-controls
    >
      <div className="mx-auto max-w-lg">
        <button
          className={cx(
            'flex h-13 w-full select-none items-center justify-between rounded-xl bg-primary px-4 font-headline-sm font-semibold text-white shadow-md',
            'press-cta hover:bg-primary-hover',
            'disabled:cursor-not-allowed disabled:opacity-60',
          )}
          disabled={disabled || loading}
          onClick={onAction}
          type="button"
        >
          <span className="font-price-md font-bold tabular-nums text-white">
            <Money amount={price} />
          </span>
          <span className="flex items-center gap-1.5 text-white">
            <span>{buttonLabel}</span>
            <ArrowRightIcon size={18} />
          </span>
        </button>
      </div>
    </div>
  );
}
