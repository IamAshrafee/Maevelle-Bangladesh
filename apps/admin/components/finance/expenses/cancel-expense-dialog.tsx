'use client';

import * as React from 'react';
import { Ban } from 'lucide-react';
import type { FinanceExpenseDto } from '@maevelle/contracts';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';

export interface CancelExpenseDialogProps {
  readonly open: boolean;
  readonly expense: FinanceExpenseDto | null;
  readonly busy: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onCancel: (data: {
    expenseId: string;
    expectedVersion: number;
    reason: string;
  }) => Promise<void>;
}

export function CancelExpenseDialog({
  open,
  expense,
  busy,
  onOpenChange,
  onCancel,
}: CancelExpenseDialogProps) {
  const [reason, setReason] = React.useState('');

  React.useEffect(() => {
    if (expense) {
      setReason('');
    }
  }, [expense]);

  if (!expense) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason.trim()) return;

    await onCancel({
      expenseId: expense.id,
      expectedVersion: expense.version,
      reason: reason.trim(),
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={handleSubmit} className="space-y-4">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <Ban className="size-5" /> Cancel {expense.expense_number}
            </DialogTitle>
            <DialogDescription>
              Only unpaid expenses can be cancelled. The record and reason will be retained in audit
              history.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-1.5 text-sm">
            <label className="font-medium text-foreground">
              Cancellation Reason <span className="text-destructive">*</span>
            </label>
            <Textarea
              className="bg-card min-h-[80px]"
              placeholder="Duplicate entry, mistaken amount, cancelled order…"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              minLength={4}
              maxLength={1000}
              required
            />
          </div>

          <DialogFooter className="pt-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Keep Expense
            </Button>
            <Button
              type="submit"
              variant="destructive"
              disabled={busy || !reason.trim() || reason.trim().length < 4}
            >
              {busy ? 'Cancelling…' : 'Cancel Expense'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
