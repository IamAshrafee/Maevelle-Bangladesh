'use client';

import { useEffect, useState } from 'react';
import { Gift, Loader2 } from 'lucide-react';

import type { OrderWorkspaceDto } from '@maevelle/contracts';

import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/components/ui/toast';
import { useFormDialogLifecycle } from '@/hooks/use-form-dialog-lifecycle';
import { ApiRequestError, fetchApiData } from '@/lib/api';

import { orderDisplayRef } from './order-formatters';

interface EditGiftOptionsSheetProps {
  readonly order: OrderWorkspaceDto;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onCompleted: () => void;
  readonly onStaleConflict?: () => void;
}

export function EditGiftOptionsSheet({
  order,
  open,
  onOpenChange,
  onCompleted,
  onStaleConflict,
}: EditGiftOptionsSheetProps) {
  const [isGift, setIsGift] = useState(order.isGift);
  const [giftMessage, setGiftMessage] = useState(order.giftMessage ?? '');
  const [hidePrices, setHidePrices] = useState(order.hidePricesOnParcel);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setIsGift(order.isGift);
      setGiftMessage(order.giftMessage ?? '');
      setHidePrices(order.hidePricesOnParcel);
    }
  }, [open, order.isGift, order.giftMessage, order.hidePricesOnParcel]);

  const isDirty =
    isGift !== order.isGift ||
    giftMessage !== (order.giftMessage ?? '') ||
    hidePrices !== order.hidePricesOnParcel;

  const lifecycle = useFormDialogLifecycle({
    open,
    onOpenChange,
    isDirty,
    isSubmitting: submitting,
    title: 'Discard gift changes?',
    description: 'You have unsaved gift option edits. Are you sure you want to close?',
  });

  async function handleSave() {
    setSubmitting(true);
    try {
      await fetchApiData(`/admin/orders/${encodeURIComponent(order.id)}/gift`, {
        method: 'PATCH',
        body: JSON.stringify({
          expectedVersion: order.version,
          isGift,
          giftMessage: isGift ? giftMessage.trim() || null : null,
          hidePricesOnParcel: isGift ? hidePrices : false,
        }),
      });
      toast.add({ title: 'Gift options updated', type: 'success' });
      onOpenChange(false);
      onCompleted();
    } catch (caught) {
      if (caught instanceof ApiRequestError && caught.code === 'STALE_VERSION') {
        onStaleConflict?.();
      }
      toast.add({
        title: 'Could not update gift options',
        description: caught instanceof Error ? caught.message : 'Please try again.',
        type: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Sheet open={open} onOpenChange={lifecycle.handleOpenChange}>
      <SheetContent className="sm:max-w-md">
        <SheetHeader className="border-b border-border">
          <SheetTitle className="flex items-center gap-2">
            <Gift className="size-4 text-primary" aria-hidden="true" />
            Gift Options
          </SheetTitle>
          <SheetDescription>
            Configure gifting presentation for order{' '}
            <span className="font-mono">{orderDisplayRef(order)}</span>.
          </SheetDescription>
        </SheetHeader>

        <SheetBody className="space-y-4 px-5 py-5">
          <div className="flex items-center justify-between gap-4 rounded-xl border border-border bg-muted/25 p-4">
            <div className="space-y-0.5">
              <Label htmlFor="edit-is-gift" className="text-sm font-medium">
                Mark as gift order
              </Label>
              <p className="text-xs text-muted-foreground">
                Enables the price-redacted Gift Packing Slip print option.
              </p>
            </div>
            <Switch id="edit-is-gift" checked={isGift} onCheckedChange={setIsGift} />
          </div>

          {isGift ? (
            <>
              <div className="flex items-center justify-between gap-4 rounded-xl border border-border p-4">
                <div className="space-y-0.5">
                  <Label htmlFor="edit-hide-prices" className="text-sm font-medium">
                    Hide prices on parcel
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Defaults Ctrl+P / Cmd+P to the Gift Packing Slip without prices.
                  </p>
                </div>
                <Switch
                  id="edit-hide-prices"
                  checked={hidePrices}
                  onCheckedChange={setHidePrices}
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="edit-gift-message">Gift message (optional)</Label>
                  <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                    {giftMessage.length}/300
                  </span>
                </div>
                <Textarea
                  id="edit-gift-message"
                  value={giftMessage}
                  onChange={(e) => setGiftMessage(e.target.value.slice(0, 300))}
                  placeholder="Write a personal note to print on the gift slip..."
                  rows={4}
                />
              </div>

              {giftMessage.trim() ? (
                <div className="rounded-xl border border-info/30 bg-info/10 p-3.5 text-xs">
                  <p className="font-semibold uppercase tracking-wider text-info text-[10px]">
                    Slip Preview
                  </p>
                  <p className="mt-1.5 whitespace-pre-wrap leading-relaxed text-foreground">
                    “{giftMessage.trim()}”
                  </p>
                </div>
              ) : null}
            </>
          ) : null}
        </SheetBody>

        <SheetFooter>
          <Button
            type="button"
            variant="outline"
            disabled={submitting}
            onClick={() => lifecycle.handleOpenChange(false)}
          >
            Cancel
          </Button>
          <Button type="button" disabled={submitting} onClick={() => void handleSave()}>
            {submitting ? <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" /> : null}
            Save changes
          </Button>
        </SheetFooter>
      </SheetContent>
      {lifecycle.discardConfirmDialog}
    </Sheet>
  );
}
