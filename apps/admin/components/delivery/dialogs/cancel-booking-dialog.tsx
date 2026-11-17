'use client';

import React, { useState } from 'react';
import { Ban, Loader2 } from 'lucide-react';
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
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';

const COMMON_REASONS = [
  'Customer requested reschedule',
  'Customer cancelled order',
  'Incorrect package weight or dimensions',
  'Carrier missed pickup window',
  'Switching to alternative courier',
];

interface CancelBookingDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly delivery: DeliveryDto | null;
  readonly onConfirm: (reason: string) => Promise<void>;
  readonly loading: boolean;
}

export function CancelBookingDialog({
  open,
  onOpenChange,
  delivery,
  onConfirm,
  loading,
}: CancelBookingDialogProps) {
  const [reason, setReason] = useState('Operator rebooking');
  const [error, setError] = useState('');

  if (!delivery) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = reason.trim();
    if (!trimmed) {
      setError('Please provide a reason for cancelling this courier booking.');
      return;
    }
    setError('');
    await onConfirm(trimmed);
  };

  const carrier =
    delivery.manualCarrierName || delivery.activeBooking?.providerCode || 'Courier';
  const consignment =
    delivery.activeBooking?.externalConsignmentId ||
    delivery.trackingReference ||
    delivery.deliveryNumber;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-destructive">
            <Ban className="size-5" /> Cancel Courier Consignment
          </DialogTitle>
          <DialogDescription>
            Cancel active {carrier} booking for shipment{' '}
            <strong className="text-foreground">{delivery.deliveryNumber}</strong> (Consignment #{' '}
            <span className="font-mono">{consignment}</span>). The shipment will return to{' '}
            <strong>Needs Booking</strong> status.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="cancelReason" className="text-xs font-medium">
              Cancellation Reason <span className="text-destructive">*</span>
            </Label>
            <Textarea
              id="cancelReason"
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                if (error) setError('');
              }}
              placeholder="Explain why this consignment is being cancelled with the carrier…"
              rows={3}
              className="text-xs resize-none"
              disabled={loading}
              autoFocus
            />
            {error ? <p className="text-xs text-destructive">{error}</p> : null}
          </div>

          <div className="space-y-1.5">
            <span className="text-[11px] text-muted-foreground font-medium">Quick presets:</span>
            <div className="flex flex-wrap gap-1.5">
              {COMMON_REASONS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    setReason(preset);
                    if (error) setError('');
                  }}
                  className="rounded-full border px-2.5 py-0.5 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          <DialogFooter className="pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={loading}
            >
              Keep Booking
            </Button>
            <Button type="submit" variant="destructive" disabled={loading || !reason.trim()}>
              {loading ? <Loader2 className="size-4 animate-spin mr-1.5" /> : null}
              Confirm Cancellation
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
