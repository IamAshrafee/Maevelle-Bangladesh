'use client';

import { useEffect, useState } from 'react';
import { CircleAlert, Loader2, MapPin } from 'lucide-react';

import type { ManualOrderLocationOptionDto, OrderWorkspaceDto } from '@maevelle/contracts';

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
} from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/components/ui/toast';
import { useFormDialogLifecycle } from '@/hooks/use-form-dialog-lifecycle';
import { ApiRequestError, fetchApiData } from '@/lib/api';

import { orderDisplayRef } from './order-formatters';

interface EditPickupDetailsSheetProps {
  readonly order: OrderWorkspaceDto;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onCompleted: () => void;
  readonly onStaleConflict?: () => void;
}

export function EditPickupDetailsSheet({
  order,
  open,
  onOpenChange,
  onCompleted,
  onStaleConflict,
}: EditPickupDetailsSheetProps) {
  const pickup = order.pickup;
  const [locations, setLocations] = useState<readonly ManualOrderLocationOptionDto[]>([]);
  const [loadingLocations, setLoadingLocations] = useState(false);
  const [locationsError, setLocationsError] = useState('');

  const [locationId, setLocationId] = useState(pickup?.locationId ?? '');
  const [addressOverride, setAddressOverride] = useState(pickup?.addressOverride ?? '');
  const [recipientName, setRecipientName] = useState(pickup?.recipientName ?? '');
  const [recipientPhone, setRecipientPhone] = useState(pickup?.recipientPhone ?? '');
  const [instructions, setInstructions] = useState(pickup?.instructions ?? '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    setLocationId(order.pickup?.locationId ?? '');
    setAddressOverride(order.pickup?.addressOverride ?? '');
    setRecipientName(order.pickup?.recipientName ?? '');
    setRecipientPhone(order.pickup?.recipientPhone ?? '');
    setInstructions(order.pickup?.instructions ?? '');

    let cancelled = false;
    setLoadingLocations(true);
    setLocationsError('');
    fetchApiData<readonly ManualOrderLocationOptionDto[]>('/admin/orders/manual/locations')
      .then((rows) => {
        if (!cancelled) setLocations(rows ?? []);
      })
      .catch((caught) => {
        if (!cancelled) {
          setLocations([]);
          setLocationsError(
            caught instanceof Error ? caught.message : 'Pickup locations could not be loaded.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingLocations(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, order.pickup]);

  const hasActiveFulfillment = order.fulfillments.some((f) => f.status !== 'CANCELLED');
  const selectedLocation = locations.find((loc) => loc.id === locationId);

  const isDirty =
    locationId !== (pickup?.locationId ?? '') ||
    addressOverride !== (pickup?.addressOverride ?? '') ||
    recipientName !== (pickup?.recipientName ?? '') ||
    recipientPhone !== (pickup?.recipientPhone ?? '') ||
    instructions !== (pickup?.instructions ?? '');

  const lifecycle = useFormDialogLifecycle({
    open,
    onOpenChange,
    isDirty,
    isSubmitting: submitting,
    title: 'Discard pickup changes?',
    description: 'You have unsaved pickup detail edits. Are you sure you want to close?',
  });

  async function handleSave() {
    setSubmitting(true);
    setError('');
    try {
      await fetchApiData(`/admin/orders/${encodeURIComponent(order.id)}/pickup-details`, {
        method: 'PATCH',
        body: JSON.stringify({
          expectedVersion: order.version,
          ...(locationId && !hasActiveFulfillment ? { pickupLocationId: locationId } : {}),
          addressOverride: addressOverride.trim() || null,
          recipientName: recipientName.trim() || null,
          recipientPhone: recipientPhone.trim() || null,
          instructions: instructions.trim() || null,
        }),
      });
      toast.add({ title: 'Pickup details updated', type: 'success' });
      onOpenChange(false);
      onCompleted();
    } catch (caught) {
      if (caught instanceof ApiRequestError && caught.code === 'STALE_VERSION') {
        onStaleConflict?.();
      }
      setError(caught instanceof Error ? caught.message : 'Could not update pickup details.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Sheet open={open} onOpenChange={lifecycle.handleOpenChange}>
      <SheetContent className="sm:max-w-md">
        <SheetHeader className="border-b border-border">
          <SheetTitle className="flex items-center gap-2">
            <MapPin className="size-4 text-primary" aria-hidden="true" />
            Edit Pickup Details
          </SheetTitle>
          <SheetDescription>
            Update pickup location, address, or authorized collector for{' '}
            <span className="font-mono">{orderDisplayRef(order)}</span>.
          </SheetDescription>
        </SheetHeader>

        <SheetBody className="space-y-4 px-5 py-5">
          {error ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-destructive/35 bg-destructive/10 p-3 text-xs text-destructive"
            >
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          ) : null}

          <div className="space-y-1.5">
            <Label htmlFor="pickup-location">Pickup Warehouse</Label>
            <NativeSelect
              id="pickup-location"
              value={locationId}
              disabled={loadingLocations || hasActiveFulfillment || submitting}
              onChange={(e) => setLocationId(e.target.value)}
            >
              {locations.length === 0 && pickup ? (
                <option value={pickup.locationId}>{pickup.locationName}</option>
              ) : null}
              {locations.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.name} ({loc.code})
                </option>
              ))}
            </NativeSelect>
            {locationsError ? (
              <p className="text-xs text-destructive">{locationsError}</p>
            ) : hasActiveFulfillment ? (
              <p className="text-xs text-muted-foreground">
                Warehouse is locked because a fulfillment package already exists for this order.
              </p>
            ) : selectedLocation?.addressSummary || pickup?.warehouseAddress ? (
              <p className="text-xs text-muted-foreground">
                Default address: {selectedLocation?.addressSummary ?? pickup?.warehouseAddress}
              </p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="pickup-address-override">Address override (optional)</Label>
            <Textarea
              id="pickup-address-override"
              value={addressOverride}
              onChange={(e) => setAddressOverride(e.target.value.slice(0, 500))}
              placeholder={
                selectedLocation?.addressSummary ??
                pickup?.warehouseAddress ??
                'Leave blank to use warehouse address'
              }
              rows={2}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="pickup-recipient-name">Collector name</Label>
              <Input
                id="pickup-recipient-name"
                value={recipientName}
                onChange={(e) => setRecipientName(e.target.value.slice(0, 160))}
                placeholder="Defaults to customer"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pickup-recipient-phone">Collector phone</Label>
              <Input
                id="pickup-recipient-phone"
                value={recipientPhone}
                onChange={(e) => setRecipientPhone(e.target.value.slice(0, 40))}
                inputMode="tel"
                className="font-mono"
                placeholder="Defaults to customer"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="pickup-instructions">Pickup instructions</Label>
            <Textarea
              id="pickup-instructions"
              value={instructions}
              onChange={(e) => setInstructions(e.target.value.slice(0, 500))}
              placeholder="e.g. Ring desk bell, open 11 AM–8 PM, ask for pickup counter"
              rows={3}
            />
          </div>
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
            Save pickup details
          </Button>
        </SheetFooter>
      </SheetContent>
      {lifecycle.discardConfirmDialog}
    </Sheet>
  );
}
