'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import type { CartView } from '../types';
import { beginAnchoredErrorScope, showButtonBubble } from '@/components/commerce/fly-to-target';
import { QuantityStepper } from '@/components/commerce/quantity-stepper';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { ShoppingBagIcon } from '@/components/ui/icons';
import { formatMoney, wholeQuantity } from '@/lib/format/money';
import { publicMediaPath } from '@/lib/media/url';
import { cartStore } from '../browser-runtime';
import { cartIssue, isTransientCartIssue } from '../errors';
import { CartVariantEditor } from './cart-variant-editor';
import { cx } from '@/components/ui/classnames';

const issueMessages = {
  INVALID_CONFIGURATION:
    'This selection has changed. Choose a current selection or remove the item.',
  UNAVAILABLE: 'This selection is currently unavailable.',
  INSUFFICIENT_CURRENT_STOCK: 'Reduce the quantity or choose another selection.',
  UNPRICED: 'A current price is unavailable for this selection.',
};

export function CartLine({
  cart,
  line,
  busy,
  onNavigate,
  fallbackFocusId,
  focusId,
  confirmationPlacement = 'center',
  hasCartIssue = false,
  onReviewIssue,
  layout = 'default',
}: {
  cart: CartView;
  line: CartView['lines'][number];
  busy: boolean;
  onNavigate?: () => void;
  fallbackFocusId: string;
  focusId?: string;
  confirmationPlacement?: 'center' | 'bottom-sheet';
  hasCartIssue?: boolean;
  onReviewIssue?: () => void;
  layout?: 'default' | 'page';
}) {
  const [observedVersion, setObservedVersion] = useState<number | null>(null);
  const [actionFailed, setActionFailed] = useState(false);
  const stepperRef = useRef<HTMLDivElement>(null);

  async function updateQuantity(next: number) {
    setActionFailed(false);
    const endAnchoredScope = beginAnchoredErrorScope();
    try {
      await cartStore.setQuantity(line.id, String(next));
    } catch (error) {
      const parsed = cartIssue(error, Date.now(), true);
      if (
        isTransientCartIssue(parsed) &&
        showButtonBubble(stepperRef.current, parsed.message, { tone: 'danger' })
      ) {
        return;
      }
      setActionFailed(true);
    } finally {
      endAnchoredScope();
    }
  }
  const changed = observedVersion !== null && observedVersion !== cart.version;
  const issue = cart.commerceReview?.issues.find(
    (item) => 'lineId' in item && item.lineId === line.id,
  );
  const suggestedQuantity =
    issue && 'suggestedQuantity' in issue ? issue.suggestedQuantity : undefined;
  const code = issue?.code ?? line.availability;
  const quantity = wholeQuantity(line.quantity);
  const options = line.options.map(({ name, value }) => `${name}: ${value}`).join(' · ');
  const selection = options ? `${line.productTitle} (${options})` : line.productTitle;
  const url = line.productHandle ? `/products/${encodeURIComponent(line.productHandle)}` : null;
  const productDetails = (
    <>
      <div className="flex h-20 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-surface-container-low text-outline sm:h-28 sm:w-24">
        {line.mediaAssetId ? (
          <img
            alt=""
            loading="lazy"
            className="size-full object-cover"
            src={publicMediaPath(line.mediaAssetId, 'thumbnail')}
            width={96}
            height={112}
          />
        ) : (
          <ShoppingBagIcon size={22} />
        )}
      </div>
      <div className="min-w-0 flex-1 break-words">
        <h3 className="font-semibold text-on-surface">{line.productTitle}</h3>
        {options && <p className="text-sm text-on-surface-variant">{options}</p>}
        <p className="mt-1 text-sm tabular-nums text-on-surface-variant">
          {line.unitPrice === null
            ? 'Price unavailable'
            : `${formatMoney(line.unitPrice, cart.currency)} each`}
        </p>
        {line.unitPrice !== null && (
          <div className={cx('mt-2', layout === 'page' && 'lg:hidden')}>
            <LineAmount line={line} currency={cart.currency} />
          </div>
        )}
      </div>
    </>
  );
  return (
    <article
      id={focusId}
      tabIndex={focusId ? -1 : undefined}
      className={cx(
        'scroll-mt-36 space-y-2 py-3 sm:space-y-3 sm:py-4',
        layout === 'page' &&
          'lg:grid lg:grid-cols-[minmax(0,1fr)_9rem_8rem] lg:items-start lg:gap-x-4 lg:gap-y-3 lg:space-y-0',
      )}
    >
      {url ? (
        <Link
          href={url}
          {...(onNavigate ? { onNavigate } : {})}
          className={cx(
            'group flex min-w-0 items-start gap-3 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus [&_h3]:underline-offset-4 hover:[&_h3]:underline',
            layout === 'page' && 'lg:col-start-1 lg:row-start-1',
          )}
        >
          {productDetails}
        </Link>
      ) : (
        <div
          className={cx(
            'flex min-w-0 items-start gap-3',
            layout === 'page' && 'lg:col-start-1 lg:row-start-1',
          )}
        >
          {productDetails}
        </div>
      )}
      {code !== 'AVAILABLE' && code !== 'EMPTY_CART' && (
        <p
          className={cx(
            'rounded-lg bg-warning-subtle p-2 text-sm text-warning-foreground',
            layout === 'page' && 'lg:col-span-3',
          )}
        >
          {issueMessages[code]}
        </p>
      )}
      <div
        className={cx(
          'flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2',
          layout === 'page' && 'lg:col-start-2 lg:row-start-1',
        )}
      >
        {suggestedQuantity !== undefined && suggestedQuantity > 0 && (
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => void updateQuantity(suggestedQuantity)}
          >
            Reduce quantity to {suggestedQuantity}
          </Button>
        )}
        {(suggestedQuantity === undefined || suggestedQuantity <= 0) &&
          (code === 'AVAILABLE' ||
            issue?.action === 'REDUCE_OR_REPLACE_OR_REMOVE' ||
            code === 'INSUFFICIENT_CURRENT_STOCK') && (
            <div className="inline-flex" ref={stepperRef}>
              <QuantityStepper
                label={`Quantity for ${selection}`}
                size="touch"
                value={quantity}
                max={code === 'AVAILABLE' ? 99 : quantity}
                disabled={busy}
                onChange={(next) => void updateQuantity(next)}
              />
            </div>
          )}
        <Button
          variant="ghost"
          aria-label={`Remove ${selection} from bag`}
          disabled={busy}
          onClick={() => setObservedVersion(cart.version)}
        >
          Remove
        </Button>
        <ConfirmDialog
          open={observedVersion !== null}
          onClose={() => setObservedVersion(null)}
          title="Remove this item?"
          confirmLabel="Remove item"
          confirmDisabled={changed || busy}
          fallbackFocusId={fallbackFocusId}
          placement={confirmationPlacement}
          onConfirm={async () => {
            if (observedVersion !== null) {
              setActionFailed(false);
              try {
                await cartStore.removeItem(line.id, {
                  ownerContext: cart.ownerContext,
                  version: observedVersion,
                });
              } catch (error) {
                setActionFailed(true);
                throw error;
              }
            }
          }}
        >
          {changed ? (
            <p role="status">
              Your bag changed. Close this confirmation and review the item before removing it.
            </p>
          ) : (
            <p>
              Remove {selection} (quantity {quantity}) from your bag?
            </p>
          )}
        </ConfirmDialog>
      </div>
      {layout === 'page' && (
        <div className="hidden min-w-0 text-end lg:col-start-3 lg:row-start-1 lg:block">
          {line.unitPrice === null ? (
            <p className="text-sm text-on-surface-variant">Line total unavailable</p>
          ) : (
            <LineAmount line={line} currency={cart.currency} />
          )}
        </div>
      )}
      {actionFailed && hasCartIssue && onReviewIssue && (
        <p
          role="status"
          className={cx('text-sm text-on-surface-variant', layout === 'page' && 'lg:col-span-3')}
        >
          This item change could not be confirmed.{' '}
          <button
            type="button"
            className="min-h-11 font-semibold text-primary underline underline-offset-4"
            onClick={onReviewIssue}
          >
            Review bag message
          </button>
        </p>
      )}
      {url && (line.options.length > 0 || code !== 'AVAILABLE') && (
        <div className={layout === 'page' ? 'lg:col-span-3' : undefined}>
          <CartVariantEditor
            cart={cart}
            line={line}
            busy={busy}
            hasCartIssue={hasCartIssue}
            {...(onReviewIssue ? { onReviewIssue } : {})}
          />
        </div>
      )}
    </article>
  );
}

function LineAmount({ line, currency }: { line: CartView['lines'][number]; currency: string }) {
  return (
    <div className="break-words text-sm tabular-nums">
      {Number(line.discount) > 0 ? (
        <>
          <p className="font-semibold text-on-surface">
            {formatMoney(line.net, currency)}{' '}
            <span className="font-normal text-on-surface-variant">after discount</span>
          </p>
          <p className="text-on-surface-variant">
            Before discount: {formatMoney(line.gross, currency)}
          </p>
        </>
      ) : (
        <p className="font-semibold text-on-surface">
          Line total: {formatMoney(line.gross, currency)}
        </p>
      )}
    </div>
  );
}
