'use client';

import { Money } from '@/components/commerce/price';
import { Button } from '@/components/ui/button';
import { ArrowRightIcon } from '@/components/ui/icons';
import { StickyActionBar } from '@/components/ui/sticky-action-bar';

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
    <StickyActionBar className={className} innerClassName="p-1.5" zIndexClassName="z-40">
      <Button
        className="justify-between px-5"
        disabled={disabled}
        fullWidth
        loading={loading}
        loadingLabel="Please wait…"
        onClick={onAction}
        shape="pill"
        size="lg"
        variant="primary"
      >
        <span className="font-price-md font-bold tabular-nums text-white">
          <Money amount={price} />
        </span>
        <span className="flex items-center gap-1.5 text-white">
          <span>{buttonLabel}</span>
          <ArrowRightIcon aria-hidden="true" size={18} />
        </span>
      </Button>
    </StickyActionBar>
  );
}
