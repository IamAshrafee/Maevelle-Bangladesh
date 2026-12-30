'use client';

import { useState } from 'react';
import { CircleAlert, Loader2 } from 'lucide-react';
import { useRouter } from 'next/navigation';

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
import { ApiRequestError, fetchApiData } from '@/lib/api';

export function HoldOrderDialog({
  orderId,
  orderNumber,
  currentVersion,
  onCompleted,
  onStaleConflict,
  trigger,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
}: {
  readonly orderId: string;
  readonly orderNumber?: string | undefined;
  readonly currentVersion: number;
  readonly onCompleted?: () => void;
  readonly onStaleConflict?: (() => void) | undefined;
  readonly trigger?: React.ComponentProps<typeof DialogTrigger>['render'];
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

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage('');

    try {
      await fetchApiData(`/admin/orders/${orderId}/status`, {
        method: 'POST',
        body: JSON.stringify({ version: currentVersion, status: 'ON_HOLD' }),
      });
      setOpen(false);
      if (onCompleted) {
        onCompleted();
      } else {
        router.refresh();
      }
    } catch (error) {
      if (error instanceof ApiRequestError && error.code === 'STALE_VERSION') {
        onStaleConflict?.();
      }
      setMessage(error instanceof Error ? error.message : 'Order could not be put on hold.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {!isControlled ? (
        <DialogTrigger render={trigger}>
          {!trigger && (
            <Button variant="outline" size="sm">
              Put On Hold
            </Button>
          )}
        </DialogTrigger>
      ) : null}
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {orderNumber ? `Put Order ${orderNumber} On Hold` : 'Put Order On Hold'}
          </DialogTitle>
          <DialogDescription>
            This action will suspend fulfillment activities for this order. Existing inventory
            reservations will be kept intact.
          </DialogDescription>
        </DialogHeader>

        {message ? (
          <div className="flex items-start gap-2 rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            <CircleAlert className="mt-0.5 size-4 shrink-0" />
            <p className="leading-tight">{message}</p>
          </div>
        ) : null}

        <form onSubmit={submit} className="space-y-4">
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
              Hold Order
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
