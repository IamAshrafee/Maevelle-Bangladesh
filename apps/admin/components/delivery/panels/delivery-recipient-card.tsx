'use client';

import React, { useState } from 'react';
import { MapPin, Phone, User, Edit3, Loader2 } from 'lucide-react';
import type { DeliveryDto } from '@maevelle/contracts';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { fetchApiData } from '@/lib/api';
import { toast } from '@/components/ui/toast';
import { useFormDialogLifecycle } from '@/hooks/use-form-dialog-lifecycle';

interface DeliveryRecipientCardProps {
  readonly delivery: DeliveryDto;
  readonly onUpdated?: () => Promise<void> | void;
}

export function DeliveryRecipientCard({ delivery, onUpdated }: DeliveryRecipientCardProps) {
  const [editOpen, setEditOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [name, setName] = useState(delivery.recipient.name);
  const [phone, setPhone] = useState(delivery.recipient.phone);
  const [address, setAddress] = useState(delivery.recipient.address);
  const [reason, setReason] = useState('Customer requested address correction');

  const canEdit = ['READY', 'BOOKING', 'BOOKED'].includes(delivery.operationalStatus);

  const isDirty =
    name !== delivery.recipient.name ||
    phone !== delivery.recipient.phone ||
    address !== delivery.recipient.address;

  const { handleOpenChange, discardConfirmDialog } = useFormDialogLifecycle({
    open: editOpen,
    onOpenChange: setEditOpen,
    isDirty,
    isSubmitting: submitting,
    title: 'Discard recipient address changes?',
  });

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !phone.trim() || !address.trim() || !reason.trim()) return;
    setSubmitting(true);
    try {
      // In Maevelle, delivery addresses are corrected via the order delivery address endpoint
      await fetchApiData(`/admin/orders/${delivery.orderId}/delivery-address`, {
        method: 'POST',
        headers: { 'idempotency-key': crypto.randomUUID() },
        body: JSON.stringify({
          version: delivery.version,
          reason: reason.trim(),
          address: {
            recipientName: name.trim(),
            phone: phone.trim(),
            addressLine1: address.trim(),
            countryCode: 'BD',
          },
        }),
      });
      toast.add({
        title: 'Recipient details updated',
        description: 'Delivery address correction has been recorded for this consignment.',
        type: 'success',
      });
      handleOpenChange(false);
      if (onUpdated) await onUpdated();
    } catch (err) {
      toast.add({
        title: 'Update failed',
        description: err instanceof Error ? err.message : 'Could not update recipient address.',
        type: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <div className="rounded-lg border bg-muted/20 p-3 space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-foreground flex items-center gap-1.5 text-xs">
            <User className="size-3.5 text-primary" /> Recipient
          </span>
          <div className="flex items-center gap-2">
            <a
              href={`tel:${delivery.recipient.phone}`}
              className="text-[11px] text-primary hover:underline flex items-center gap-1 font-mono"
            >
              <Phone className="size-3" /> {delivery.recipient.phone}
            </a>
            {canEdit ? (
              <Button
                variant="ghost"
                size="xs"
                onClick={() => {
                  setName(delivery.recipient.name);
                  setPhone(delivery.recipient.phone);
                  setAddress(delivery.recipient.address);
                  setEditOpen(true);
                }}
                className="h-6 px-1.5 text-[10px] text-muted-foreground hover:text-foreground gap-1"
                title="Correct Recipient Details"
              >
                <Edit3 className="size-3" /> Edit
              </Button>
            ) : null}
          </div>
        </div>
        <p className="font-medium text-foreground text-xs">{delivery.recipient.name}</p>
        <p className="text-[11px] text-muted-foreground flex items-start gap-1">
          <MapPin className="size-3 shrink-0 mt-0.5 text-muted-foreground" />
          <span>{delivery.recipient.address}</span>
        </p>
      </div>

      {/* In-Situ Address Correction Dialog */}
      <Dialog open={editOpen} onOpenChange={handleOpenChange}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <MapPin className="size-5 text-primary" /> Correct Delivery Recipient Details
            </DialogTitle>
            <DialogDescription>
              Update recipient contact or shipping address for{' '}
              <strong className="text-foreground">{delivery.deliveryNumber}</strong> before carrier
              handover.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleEditSubmit} className="space-y-3.5 text-xs">
            <div className="space-y-1">
              <Label htmlFor="recipName" className="text-xs font-medium">
                Recipient Name
              </Label>
              <Input
                id="recipName"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                className="text-xs h-8"
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="recipPhone" className="text-xs font-medium">
                Phone Number (Bangladesh 11 digits)
              </Label>
              <Input
                id="recipPhone"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                required
                className="text-xs h-8 font-mono"
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="recipAddress" className="text-xs font-medium">
                Full Delivery Address
              </Label>
              <Textarea
                id="recipAddress"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                required
                rows={3}
                className="text-xs resize-none"
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="editReason" className="text-xs font-medium">
                Reason for Correction (Audited)
              </Label>
              <Input
                id="editReason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                required
                className="text-xs h-8"
              />
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => handleOpenChange(false)}
                disabled={submitting}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? <Loader2 className="size-3.5 animate-spin mr-1.5" /> : null}
                Save Address Correction
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      {discardConfirmDialog}
    </>
  );
}
