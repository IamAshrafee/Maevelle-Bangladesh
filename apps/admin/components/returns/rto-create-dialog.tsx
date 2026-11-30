'use client';

import { AlertCircle, AlertTriangle, Loader2, RotateCcw } from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';

import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { useFormDialogLifecycle } from '@/hooks/use-form-dialog-lifecycle';
import { fetchApiData } from '@/lib/api';
import type { DeliveryDto } from '@maevelle/contracts';

interface RtoCreateDialogProps {
  onSuccess: (newRtoId?: string) => Promise<void> | void;
}

export function RtoCreateDialog({ onSuccess }: RtoCreateDialogProps) {
  const [open, setOpen] = useState(false);
  const [failedDeliveries, setFailedDeliveries] = useState<readonly DeliveryDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedDeliveryId, setSelectedDeliveryId] = useState('');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const isDirty = Boolean(selectedDeliveryId);
  const lifecycle = useFormDialogLifecycle({
    open,
    onOpenChange: setOpen,
    isDirty,
    isSubmitting: busy,
    title: 'Discard RTO initiation draft?',
    description:
      'You have selected a failed delivery for return processing. Are you sure you want to dismiss?',
  });

  const loadFailedDeliveries = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchApiData<readonly DeliveryDto[]>(
        '/admin/deliveries?status=FAILED&pageSize=50',
      );
      const items = data || [];
      setFailedDeliveries(items);
      if (items.length > 0 && items[0]) {
        setSelectedDeliveryId(items[0].id);
      }
    } catch {
      setFailedDeliveries([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      setError('');
      setSearch('');
      void loadFailedDeliveries();
    }
  }, [open, loadFailedDeliveries]);

  const filtered = useMemo(() => {
    if (!search.trim()) return failedDeliveries;
    const term = search.toLowerCase();
    return failedDeliveries.filter(
      (d) =>
        d.deliveryNumber.toLowerCase().includes(term) ||
        d.orderNumber.toLowerCase().includes(term) ||
        d.recipient.name.toLowerCase().includes(term) ||
        d.recipient.phone.toLowerCase().includes(term),
    );
  }, [failedDeliveries, search]);

  // Keep selected delivery in sync with filtered list
  useEffect(() => {
    if (filtered.length > 0) {
      if (!filtered.some((d) => d.id === selectedDeliveryId)) {
        setSelectedDeliveryId(filtered[0]?.id || '');
      }
    } else {
      setSelectedDeliveryId('');
    }
  }, [filtered, selectedDeliveryId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDeliveryId || busy) return;

    setBusy(true);
    setError('');
    try {
      const res = await fetchApiData<{ id: string }>('/admin/rto', {
        method: 'POST',
        headers: { 'idempotency-key': crypto.randomUUID() },
        body: JSON.stringify({
          deliveryId: selectedDeliveryId,
          idempotencyKey: crypto.randomUUID(),
        }),
      });
      lifecycle.handleOpenChange(false);
      await onSuccess(res?.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not initiate RTO case.');
    } finally {
      setBusy(false);
    }
  };

  const selectedDelivery = failedDeliveries.find((d) => d.id === selectedDeliveryId);

  return (
    <>
      <Sheet open={open} onOpenChange={lifecycle.handleOpenChange}>
        <SheetTrigger render={<Button variant="outline" className="gap-1.5" />}>
          <RotateCcw className="size-4" /> Initiate RTO from Delivery
        </SheetTrigger>
        <SheetContent side="right" className="gap-0 p-0 sm:max-w-md">
          <SheetHeader className="shrink-0 border-b border-border px-5 py-4 pr-11 text-left">
            <SheetTitle className="flex items-center gap-2">
              <RotateCcw className="size-5 text-destructive" /> Initiate Return to Origin (RTO)
            </SheetTitle>
            <SheetDescription>
              Begin reverse courier transport and warehouse receiving for a failed delivery
              shipment.
            </SheetDescription>
          </SheetHeader>

          <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col text-xs">
            <SheetBody className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
              {error ? (
                <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive flex items-start gap-2">
                  <AlertCircle className="size-4 shrink-0 mt-0.5" />
                  <p>{error}</p>
                </div>
              ) : null}

              <div className="space-y-1.5">
                <Label htmlFor="searchFailed" className="text-xs font-medium">
                  Select Failed Delivery
                </Label>
                <Input
                  id="searchFailed"
                  placeholder="Search delivery #, order #, phone…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="text-xs h-8"
                />
              </div>

              {loading ? (
                <div className="flex items-center justify-center p-6 text-muted-foreground">
                  <Loader2 className="size-4 animate-spin mr-2" /> Loading failed deliveries…
                </div>
              ) : filtered.length === 0 ? (
                <div className="rounded-lg border border-dashed p-4 text-center text-muted-foreground">
                  <AlertTriangle className="size-5 mx-auto mb-1 text-warning" />
                  <p className="font-medium text-foreground">No failed deliveries awaiting RTO</p>
                  <p className="text-[11px] mt-0.5">
                    Only deliveries marked as FAILED are eligible for RTO initiation.
                  </p>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <Label htmlFor="deliverySelect" className="text-xs font-medium">
                    Eligible Delivery
                  </Label>
                  <NativeSelect
                    id="deliverySelect"
                    value={selectedDeliveryId}
                    onChange={(e) => setSelectedDeliveryId(e.target.value)}
                    required
                  >
                    {filtered.map((d) => (
                      <NativeSelectOption key={d.id} value={d.id}>
                        {d.deliveryNumber} · Order #{d.orderNumber} ({d.recipient.name} -{' '}
                        {d.recipient.phone})
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </div>
              )}

              {selectedDelivery ? (
                <div className="rounded-xl border bg-card p-3.5 space-y-2 text-xs shadow-2xs">
                  <div className="flex items-start justify-between gap-2 border-b border-border/60 pb-2">
                    <div>
                      <p className="font-semibold text-foreground">
                        Order #{selectedDelivery.orderNumber}
                      </p>
                      <p className="text-[11px] font-mono text-muted-foreground">
                        Delivery #{selectedDelivery.deliveryNumber}
                      </p>
                    </div>
                    <span className="text-[10px] font-mono uppercase rounded px-1.5 py-0.5 bg-destructive/10 text-destructive font-semibold">
                      Delivery Failed
                    </span>
                  </div>

                  <div className="space-y-1 text-muted-foreground">
                    <p className="text-foreground font-medium">
                      {selectedDelivery.recipient.name} · {selectedDelivery.recipient.phone}
                    </p>
                    {selectedDelivery.recipient.address && (
                      <p className="text-[11px] line-clamp-2">
                        {selectedDelivery.recipient.address}
                      </p>
                    )}
                    <p className="text-[11px]">
                      Carrier:{' '}
                      <strong className="text-foreground">
                        {selectedDelivery.manualCarrierName ||
                          selectedDelivery.activeBooking?.providerCode ||
                          'Unassigned'}
                      </strong>
                      {selectedDelivery.trackingReference
                        ? ` (${selectedDelivery.trackingReference})`
                        : ''}
                    </p>
                  </div>

                  <p className="text-[11px] text-destructive font-medium pt-1 border-t border-border/40">
                    Initiating RTO creates a dedicated reverse transport case so warehouse staff can
                    inspect items before restocking.
                  </p>
                </div>
              ) : null}
            </SheetBody>

            <SheetFooter className="shrink-0 flex-row items-center justify-end gap-2 border-t border-border bg-card/50 px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))]">
              <Button
                type="button"
                variant="outline"
                onClick={() => lifecycle.handleOpenChange(false)}
                disabled={busy}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={busy || !selectedDeliveryId || filtered.length === 0}
                className="gap-1.5"
              >
                {busy ? (
                  <>
                    <Loader2 className="size-3.5 animate-spin mr-1" /> Initiating…
                  </>
                ) : (
                  'Confirm & Initiate RTO'
                )}
              </Button>
            </SheetFooter>
          </form>
        </SheetContent>
      </Sheet>
      {lifecycle.discardConfirmDialog}
    </>
  );
}
