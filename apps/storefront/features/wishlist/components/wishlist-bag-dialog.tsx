'use client';

import Link from 'next/link';
import { useEffect, useId, useState } from 'react';
import { QuantityStepper } from '@/components/commerce/quantity-stepper';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { InlineTokenSkeleton } from '@/components/ui/inline-token-skeleton';
import { Select } from '@/components/ui/select';
import { loadCartConfigurations } from '@/features/cart/configurations';
import type { CartView, WishlistTransfer } from '@/features/cart/types';
import { formatMoney } from '@/lib/format/money';
import type { WishlistDisplayItem } from './wishlist-view-model';

export interface WishlistBagSelection {
  item: WishlistDisplayItem;
  action: WishlistTransfer['action'];
  source: { generation: number; partition: string | null; version: number };
  bag: Pick<CartView, 'ownerContext' | 'version' | 'currency'> | null;
}

export function WishlistBagDialog({
  selection,
  disabled,
  onClose,
  onSubmit,
  fallbackFocusId,
}: {
  selection: WishlistBagSelection;
  disabled: boolean;
  onClose(): void;
  onSubmit(variantId: string, quantity: string): Promise<void>;
  fallbackFocusId: string;
}) {
  const { item, action, source, bag } = selection;
  const product = item.product!;
  const preferred = item.entry.preferredVariantId;
  const optionId = useId();
  const [options, setOptions] = useState<Awaited<ReturnType<typeof loadCartConfigurations>>>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [target, setTarget] = useState('');
  const [quantity, setQuantity] = useState(1);

  useEffect(() => {
    let cancelled = false;
    void loadCartConfigurations(product.handle, bag?.currency, product.id).then(
      (result) => {
        if (!cancelled) setOptions(result);
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [product.handle, product.id, bag?.currency, attempt]);

  const saved = options?.find(({ id }) => id === preferred);
  const blockedPreference = Boolean(source.partition && preferred && options && !saved);
  const selected = saved ?? options?.find(({ id }) => id === target);
  const label = action === 'MOVE' ? 'Move to bag' : 'Add to bag';
  const validQuantity = Number.isInteger(quantity) && quantity >= 1 && quantity <= 99;

  return (
    <ConfirmDialog
      open
      title={`${label} · ${product.title}`}
      confirmLabel={label}
      confirmDisabled={disabled || blockedPreference || !selected || !validQuantity}
      variant="primary"
      fallbackFocusId={fallbackFocusId}
      onClose={onClose}
      onConfirm={() => (selected ? onSubmit(selected.id, String(quantity)) : Promise.resolve())}
    >
      <div className="space-y-4">
        <p className="text-body-sm text-on-surface-variant">
          {action === 'MOVE'
            ? 'This piece leaves your Wishlist after it is moved to your bag.'
            : 'This piece stays saved in your Wishlist.'}
        </p>

        {!options && !failed && (
          <div aria-busy="true" className="space-y-4" role="status">
            <span className="sr-only">Loading current selections…</span>
            <div className="space-y-1.5">
              <p className="text-label-md font-semibold text-on-surface">Choose a selection</p>
              <div className="flex h-12 w-full items-center rounded-xl border border-border-subtle bg-surface-container-low/70 px-4 text-body-sm text-on-surface-variant">
                <InlineTokenSkeleton preset="label" widthClassName="w-[18ch]" />
              </div>
            </div>
            <div className="flex items-center justify-between gap-3 pt-1">
              <span className="text-label-md font-semibold text-on-surface">Quantity</span>
              <span
                aria-hidden="true"
                className="inline-flex h-10 w-32 rounded-full bg-surface-container-low"
              />
            </div>
          </div>
        )}

        {failed && (
          <p className="text-body-sm text-danger" role="alert">
            Selections could not be loaded.{' '}
            <button
              className="min-h-10 font-semibold text-primary underline underline-offset-4"
              type="button"
              onClick={() => {
                setFailed(false);
                setAttempt((value) => value + 1);
              }}
            >
              Try again
            </button>
          </p>
        )}

        {blockedPreference ? (
          <p className="rounded-2xl bg-warning-subtle p-3.5 text-body-sm text-warning-foreground" role="status">
            Your saved selection is unavailable.{' '}
            <Link
              className="font-semibold underline underline-offset-4"
              href={`/products/${product.handle}`}
            >
              View current options
            </Link>
            . You can keep this piece saved while shopping for another option.
          </p>
        ) : options?.length === 0 ? (
          <p className="text-body-sm text-on-surface-variant" role="status">
            No selection is currently available. This piece stays saved.
          </p>
        ) : saved ? (
          <div className="rounded-2xl bg-surface-container-low px-4 py-3 text-body-md font-medium text-on-surface">
            <span>{saved.label}</span>
            <span className="mx-2 text-border-strong">·</span>
            <span className="font-semibold tabular-nums">
              {formatMoney(saved.unitPrice, saved.currency)}
            </span>
          </div>
        ) : options?.length ? (
          <div className="space-y-1.5">
            <label className="block text-label-md font-semibold text-on-surface" htmlFor={optionId}>
              Choose a selection
            </label>
            <Select
              className="max-md:text-base pointer-coarse:text-base"
              id={optionId}
              onChange={(event) => setTarget(event.target.value)}
              sizeVariant="lg"
              value={target}
            >
              <option value="">Choose an option</option>
              {options.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label} · {formatMoney(option.unitPrice, option.currency)}
                </option>
              ))}
            </Select>
          </div>
        ) : null}

        {selected && !blockedPreference && (
          <div className="flex items-center justify-between gap-3 pt-1">
            <span className="text-label-md font-semibold text-on-surface">Quantity</span>
            <QuantityStepper
              label={`Quantity for ${product.title}`}
              max={99}
              min={1}
              onChange={setQuantity}
              showLimitFeedback
              size="lg"
              value={quantity}
              variant="pill"
            />
          </div>
        )}

        <p className="text-caption text-on-surface-variant">
          Your bag checks current price and stock when you confirm.
        </p>

        {disabled && (
          <p className="text-caption font-medium text-warning" role="status">
            Check your current Wishlist and bag before confirming.
          </p>
        )}
      </div>
    </ConfirmDialog>
  );
}
