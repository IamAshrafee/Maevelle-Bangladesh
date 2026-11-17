'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Boxes,
  Check,
  ChevronRight,
  CircleAlert,
  Loader2,
  Package,
  PackagePlus,
  Search,
  Truck,
  Warehouse,
  X,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { apiRequest } from '@/lib/api';
import { cn } from '@/lib/utils';
import { useFormDialogLifecycle } from '@/hooks/use-form-dialog-lifecycle';
import { EmptyState } from '@/components/ui/page-shell';

interface FulfillmentSummary {
  readonly id: string;
  readonly fulfillmentNumber: string;
  readonly orderId: string;
  readonly orderNumber: string;
  readonly locationId: string;
  readonly locationName: string;
  readonly status: string;
  readonly createdAt: string;
  readonly lines: readonly {
    readonly id: string;
    readonly sku: string;
    readonly productTitle: string;
    readonly quantity: string;
  }[];
}

interface DeliveryCreateDialogProps {
  readonly open?: boolean;
  readonly onOpenChange?: (open: boolean) => void;
  readonly onSuccess: (deliveryId?: string) => Promise<void> | void;
  readonly trigger?: React.ReactNode;
}

export function DeliveryCreateDialog({
  open: controlledOpen,
  onOpenChange: setControlledOpen,
  onSuccess,
  trigger,
}: DeliveryCreateDialogProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : internalOpen;
  const setOpen = useCallback(
    (value: boolean) => {
      if (isControlled && setControlledOpen) {
        setControlledOpen(value);
      } else {
        setInternalOpen(value);
      }
    },
    [isControlled, setControlledOpen],
  );

  const [fulfillments, setFulfillments] = useState<readonly FulfillmentSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedFulfillmentId, setSelectedFulfillmentId] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const loadFulfillments = useCallback(async () => {
    setLoading(true);
    setErrorMessage('');
    try {
      // First try fetching PACKED fulfillments, ready for delivery
      const res = await apiRequest<{ readonly data?: readonly FulfillmentSummary[] }>(
        '/admin/fulfillments?pageSize=50&status=PACKED',
      );
      const items = res.data ?? [];
      // Also fetch READY fulfillments if packed is empty to give operator visibility
      if (items.length === 0) {
        const readyRes = await apiRequest<{ readonly data?: readonly FulfillmentSummary[] }>(
          '/admin/fulfillments?pageSize=50&status=READY',
        );
        const readyItems = readyRes.data ?? [];
        setFulfillments([...items, ...readyItems]);
      } else {
        setFulfillments(items);
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to load fulfillments for shipment preparation.',
      );
      setFulfillments([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      void loadFulfillments();
      setSelectedFulfillmentId('');
      setErrorMessage('');
      setSearch('');
    }
  }, [open, loadFulfillments]);

  const filteredFulfillments = fulfillments.filter((f) => {
    if (!search.trim()) return true;
    const term = search.toLowerCase();
    return (
      f.fulfillmentNumber.toLowerCase().includes(term) ||
      f.orderNumber.toLowerCase().includes(term) ||
      f.locationName.toLowerCase().includes(term) ||
      f.lines.some(
        (l) => l.productTitle.toLowerCase().includes(term) || l.sku.toLowerCase().includes(term),
      )
    );
  });

  const selectedFulfillment = fulfillments.find((f) => f.id === selectedFulfillmentId);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFulfillmentId || busy) return;
    setBusy(true);
    setErrorMessage('');
    try {
      const res = await apiRequest<{ readonly data?: { readonly id?: string } }>(
        `/admin/fulfillments/${selectedFulfillmentId}/deliveries`,
        {
          method: 'POST',
          headers: {
            'idempotency-key': crypto.randomUUID(),
          },
          body: JSON.stringify({}),
        },
      );
      setOpen(false);
      await onSuccess(res.data?.id);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Delivery creation failed. Ensure the fulfillment is packed and not already assigned.',
      );
    } finally {
      setBusy(false);
    }
  };

  const isDirty = Boolean(selectedFulfillmentId);

  const { handleOpenChange, discardConfirmDialog } = useFormDialogLifecycle({
    open,
    onOpenChange: setOpen,
    isDirty,
    isSubmitting: busy,
    title: 'Discard delivery preparation?',
  });

  return (
    <>
      <Dialog open={open} onOpenChange={handleOpenChange}>
        {trigger ? (
          <DialogTrigger render={trigger as React.ReactElement} />
        ) : null}

        <DialogContent className="sm:max-w-xl max-h-[90vh] flex flex-col p-0 gap-0 overflow-hidden">
          {/* Header */}
          <DialogHeader className="p-5 pb-4 border-b border-border text-left">
            <DialogTitle className="flex items-center gap-2 text-base font-semibold">
              <PackagePlus className="size-5 text-primary" /> Prepare Delivery Shipment
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground mt-0.5">
              Select a packed warehouse fulfillment to generate a courier shipment consignment.
            </DialogDescription>
          </DialogHeader>

          {/* Search & Body */}
          <div className="flex-1 overflow-y-auto p-5 space-y-4 min-h-0">
            {errorMessage ? (
              <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive flex items-start gap-2">
                <CircleAlert className="size-4 shrink-0 mt-0.5" />
                <p>{errorMessage}</p>
              </div>
            ) : null}

            {/* Search Input */}
            <div className="relative">
              <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
              <Input
                placeholder="Filter by fulfillment #, order #, warehouse, or item SKU…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-8 text-xs h-9 bg-card"
              />
              {search ? (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground"
                  aria-label="Clear filter"
                >
                  <X className="size-3.5" />
                </button>
              ) : null}
            </div>

            {/* List of Fulfillments */}
            {loading ? (
              <div className="flex flex-col items-center justify-center py-12 text-muted-foreground text-xs gap-2">
                <Loader2 className="size-5 animate-spin text-primary" />
                <span>Loading packed fulfillments…</span>
              </div>
            ) : fulfillments.length === 0 ? (
              <EmptyState
                icon={Boxes}
                title="No packed fulfillments ready for delivery"
                description="Orders must be verified, picked, and packed in the warehouse before dispatching to couriers."
                action={
                  <Button
                    render={<Link href="/fulfillments" />}
                    size="sm"
                    variant="outline"
                    className="gap-1.5 text-xs"
                    onClick={() => setOpen(false)}
                  >
                    <Boxes className="size-3.5" /> Open Fulfillments
                  </Button>
                }
              />
            ) : filteredFulfillments.length === 0 ? (
              <div className="text-center py-8 text-xs text-muted-foreground">
                <p>No fulfillments match "{search}".</p>
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="text-primary hover:underline mt-1 inline-block"
                >
                  Clear search query
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider block">
                  Eligible Fulfillments ({filteredFulfillments.length})
                </Label>
                <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                  {filteredFulfillments.map((f) => {
                    const isSelected = f.id === selectedFulfillmentId;
                    const totalQty = f.lines.reduce(
                      (acc, l) => acc + (parseInt(l.quantity, 10) || 1),
                      0,
                    );
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setSelectedFulfillmentId(f.id)}
                        className={cn(
                          'w-full text-left rounded-lg border p-3 text-xs transition-colors flex items-start justify-between gap-3',
                          isSelected
                            ? 'border-primary bg-primary/5 shadow-2xs ring-1 ring-primary'
                            : 'border-border bg-card hover:bg-muted/30',
                        )}
                      >
                        <div className="space-y-1.5 flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono font-bold text-foreground">
                              {f.fulfillmentNumber}
                            </span>
                            <span className="text-[11px] text-muted-foreground">for</span>
                            <span className="font-mono font-medium text-primary">
                              {f.orderNumber}
                            </span>
                            <span className="text-[10px] uppercase font-semibold px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                              {f.status}
                            </span>
                          </div>

                          <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
                            <span className="flex items-center gap-1 truncate">
                              <Warehouse className="size-3 shrink-0" />
                              {f.locationName}
                            </span>
                            <span>•</span>
                            <span className="flex items-center gap-1 font-mono tabular-nums">
                              <Package className="size-3 shrink-0" />
                              {totalQty} item{totalQty > 1 ? 's' : ''} ({f.lines.length} SKU
                              {f.lines.length > 1 ? 's' : ''})
                            </span>
                          </div>

                          {/* Line items preview */}
                          <div className="text-[11px] text-muted-foreground truncate font-mono">
                            {f.lines.map((l) => `${l.sku} (x${l.quantity})`).join(', ')}
                          </div>
                        </div>

                        <div className="pt-0.5 shrink-0">
                          <div
                            className={cn(
                              'size-5 rounded-full border flex items-center justify-center transition-colors',
                              isSelected
                                ? 'border-primary bg-primary text-primary-foreground'
                                : 'border-muted-foreground/30 bg-background',
                            )}
                          >
                            {isSelected ? <Check className="size-3 stroke-[3]" /> : null}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Selected Fulfillment Snapshot */}
            {selectedFulfillment ? (
              <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 text-xs space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-primary flex items-center gap-1.5">
                    <Truck className="size-3.5" /> Ready for Courier Consignment
                  </span>
                  <span className="font-mono text-muted-foreground text-[11px]">
                    Fulfillment #{selectedFulfillment.fulfillmentNumber}
                  </span>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Creating this shipment will register the delivery consignment record. You can then
                  immediately book courier pickup (via Pathao, Steadfast, or manual fleet).
                </p>
              </div>
            ) : null}
          </div>

          {/* Footer */}
          <DialogFooter className="p-4 border-t border-border bg-muted/20 flex items-center justify-between gap-2 sm:justify-between">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => handleOpenChange(false)}
              disabled={busy}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="default"
              size="sm"
              disabled={!selectedFulfillmentId || busy}
              onClick={handleSubmit}
              className="gap-1.5"
            >
              {busy ? (
                <>
                  <Loader2 className="size-4 animate-spin" /> Preparing Consignment…
                </>
              ) : (
                <>
                  <PackagePlus className="size-4" /> Create Delivery Consignment
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {discardConfirmDialog}
    </>
  );
}
