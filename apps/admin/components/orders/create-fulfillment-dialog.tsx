'use client';

import { useEffect, useState } from 'react';
import { CircleAlert, Loader2, PackagePlus } from 'lucide-react';
import { useRouter } from 'next/navigation';

import type { OrderLineDto, WarehouseLocationDto } from '@maevelle/contracts';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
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
import { toast } from '@/components/ui/toast';
import { useFormDialogLifecycle } from '@/hooks/use-form-dialog-lifecycle';
import { ApiRequestError, fetchApiData } from '@/lib/api';
import { formatQuantity } from '@/lib/format/numbers';

export function CreateFulfillmentDialog({
  orderId,
  currentVersion,
  lines,
  onCompleted,
  onStaleConflict,
  trigger,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
}: {
  readonly orderId: string;
  readonly currentVersion: number;
  readonly lines: readonly OrderLineDto[];
  readonly onCompleted?: (() => void) | undefined;
  readonly onStaleConflict?: (() => void) | undefined;
  readonly trigger?: React.ReactElement | undefined;
  readonly open?: boolean | undefined;
  readonly onOpenChange?: ((open: boolean) => void) | undefined;
}) {
  const router = useRouter();
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : uncontrolledOpen;
  const setOpen = (next: boolean) => {
    if (isControlled) controlledOnOpenChange?.(next);
    else setUncontrolledOpen(next);
  };
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const [locations, setLocations] = useState<WarehouseLocationDto[]>([]);
  const [locationsLoading, setLocationsLoading] = useState(false);
  const [locationsError, setLocationsError] = useState('');
  const [locationId, setLocationId] = useState('');
  const [quantities, setQuantities] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) return;
    setMessage('');
    const initial: Record<string, string> = {};
    for (const line of lines) {
      const remaining = Math.max(0, Number(line.remainingFulfillableQuantity ?? line.quantity));
      initial[line.id] = String(remaining);
    }
    setQuantities(initial);

    let mounted = true;
    setLocationsLoading(true);
    setLocationsError('');
    fetchApiData<WarehouseLocationDto[]>('/admin/warehouse/locations')
      .then((data) => {
        if (!mounted) return;
        const rows = data ?? [];
        setLocations(rows);
        if (!locationId && rows[0]?.id) setLocationId(rows[0].id);
      })
      .catch((caught) => {
        if (!mounted) return;
        setLocations([]);
        setLocationsError(
          caught instanceof Error ? caught.message : 'Warehouse locations could not be loaded.',
        );
      })
      .finally(() => {
        if (mounted) setLocationsLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [open, lines]);

  const totalSelected = Object.values(quantities).reduce(
    (sum, val) => sum + (Number.isFinite(Number(val)) ? Math.max(0, Number(val)) : 0),
    0,
  );

  const isDirty = lines.some((line) => {
    const remaining = Math.max(0, Number(line.remainingFulfillableQuantity ?? line.quantity));
    const current = quantities[line.id];
    return current !== undefined && current !== String(remaining);
  });

  const lifecycle = useFormDialogLifecycle({
    open,
    onOpenChange: setOpen,
    isDirty,
    isSubmitting: busy,
    title: 'Discard fulfillment package?',
    description: 'You have adjusted fulfillment quantities. Close without creating a package?',
  });

  const formId = `create-fulfillment-form-${orderId}`;

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || locationsLoading) return;
    setBusy(true);
    setMessage('');

    const fulfillLines = lines
      .map((line) => {
        const remaining = Math.max(0, Number(line.remainingFulfillableQuantity ?? line.quantity));
        const inputQty = Number(quantities[line.id] ?? 0);
        const effectiveQty = Math.min(remaining, Math.max(0, Number.isFinite(inputQty) ? inputQty : 0));
        return { orderLineId: line.id, quantity: String(effectiveQty) };
      })
      .filter((l) => Number(l.quantity) > 0);

    if (!locationId) {
      setMessage('Select a fulfillment warehouse location.');
      setBusy(false);
      return;
    }
    if (fulfillLines.length === 0) {
      setMessage('Enter a quantity above 0 for at least one item.');
      setBusy(false);
      return;
    }

    try {
      await fetchApiData(`/admin/orders/${encodeURIComponent(orderId)}/fulfillments`, {
        method: 'POST',
        body: JSON.stringify({
          locationId,
          expectedVersion: currentVersion,
          lines: fulfillLines,
        }),
        headers: { 'idempotency-key': crypto.randomUUID() },
      });
      toast.add({ title: 'Fulfillment package created', type: 'success' });
      setOpen(false);
      if (onCompleted) onCompleted();
      else router.refresh();
    } catch (error) {
      if (error instanceof ApiRequestError && error.code === 'STALE_VERSION') {
        onStaleConflict?.();
      }
      setMessage(error instanceof Error ? error.message : 'Fulfillment could not be created.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open={open} onOpenChange={lifecycle.handleOpenChange}>
      {!isControlled ? (
        <SheetTrigger render={trigger ?? <Button />}>
          {!trigger ? 'Create Fulfillment' : undefined}
        </SheetTrigger>
      ) : null}

      <SheetContent side="right" className="sm:max-w-xl">
        <SheetHeader className="border-b border-border">
          <SheetTitle className="flex items-center gap-2">
            <PackagePlus className="size-4 text-primary" aria-hidden="true" />
            Create Fulfillment
          </SheetTitle>
          <SheetDescription>
            Allocate remaining items to a warehouse package for picking and dispatch.
          </SheetDescription>
        </SheetHeader>

        <SheetBody className="px-5 py-4">
          <form id={formId} onSubmit={submit} className="space-y-5">
            {message ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-destructive/35 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive"
              >
                <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <p className="leading-snug">{message}</p>
              </div>
            ) : null}

            <div className="space-y-1.5">
              <Label htmlFor="fulfillment-location-id">Fulfillment Warehouse *</Label>
              <NativeSelect
                id="fulfillment-location-id"
                value={locationId}
                required
                disabled={locationsLoading || busy}
                onChange={(e) => setLocationId(e.target.value)}
              >
                <option value="">
                  {locationsLoading ? 'Loading warehouses…' : 'Select a warehouse'}
                </option>
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name} ({l.code})
                  </option>
                ))}
              </NativeSelect>
              {locationsError ? (
                <p className="text-xs text-destructive">{locationsError}</p>
              ) : null}
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Items to Fulfill
                </h3>
                <span className="font-mono text-xs tabular-nums text-muted-foreground">
                  Selected: <strong className="text-foreground">{totalSelected}</strong> pcs
                </span>
              </div>

              <div className="divide-y divide-border rounded-xl border border-border">
                {lines.map((line) => {
                  const remaining = Math.max(
                    0,
                    Number(line.remainingFulfillableQuantity ?? line.quantity),
                  );
                  const fulfilled = Number(line.fulfilledQuantity ?? 0);
                  const isFullyFulfilled = remaining <= 0;

                  return (
                    <div
                      key={line.id}
                      className="flex flex-col gap-2.5 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <p className="truncate text-sm font-medium text-foreground">
                          {line.productTitle}
                        </p>
                        <p className="font-mono text-xs tabular-nums text-muted-foreground">
                          {line.sku} · {formatQuantity(line.quantity)} ordered
                          {fulfilled > 0 ? ` · ${fulfilled} already allocated` : ''}
                        </p>
                      </div>
                      <div className="flex items-center justify-between gap-2 sm:justify-end shrink-0">
                        <span className="font-mono text-xs tabular-nums text-muted-foreground">
                          {isFullyFulfilled ? 'Done' : `Max ${remaining}`}
                        </span>
                        <Input
                          aria-label={`Quantity to fulfill for ${line.sku}`}
                          type="number"
                          inputMode="numeric"
                          min={0}
                          max={remaining}
                          value={quantities[line.id] ?? '0'}
                          onChange={(e) =>
                            setQuantities((prev) => ({ ...prev, [line.id]: e.target.value }))
                          }
                          disabled={isFullyFulfilled || busy}
                          className="w-24 text-right font-mono tabular-nums"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </form>
        </SheetBody>

        <SheetFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => lifecycle.handleOpenChange(false)}
            disabled={busy}
          >
            Cancel
          </Button>
          <Button type="submit" form={formId} disabled={busy || locationsLoading || totalSelected <= 0}>
            {busy ? <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" /> : null}
            Create Fulfillment ({totalSelected})
          </Button>
        </SheetFooter>
      </SheetContent>
      {lifecycle.discardConfirmDialog}
    </Sheet>
  );
}
