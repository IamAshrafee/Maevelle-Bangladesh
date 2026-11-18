'use client';

import * as React from 'react';
import { PencilLine } from 'lucide-react';
import type { FinanceExpenseDto } from '@maevelle/contracts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';

export interface ExpenseAdjustmentSheetProps {
  readonly open: boolean;
  readonly expense: FinanceExpenseDto | null;
  readonly busy: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onAdjust: (data: {
    expenseId: string;
    expectedVersion: number;
    adjustmentType: string;
    amount: string;
    reason: string;
  }) => Promise<void>;
}

export function ExpenseAdjustmentSheet({
  open,
  expense,
  busy,
  onOpenChange,
  onAdjust,
}: ExpenseAdjustmentSheetProps) {
  const [adjustmentType, setAdjustmentType] = React.useState('CORRECTION');
  const [amount, setAmount] = React.useState('');
  const [reason, setReason] = React.useState('');

  React.useEffect(() => {
    if (expense) {
      setAdjustmentType('CORRECTION');
      setAmount('');
      setReason('');
    }
  }, [expense]);

  if (!expense) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!amount || !reason.trim()) return;

    await onAdjust({
      expenseId: expense.id,
      expectedVersion: expense.version,
      adjustmentType,
      amount: String(amount),
      reason: reason.trim(),
    });
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="gap-0 p-0 sm:max-w-md">
        <form className="flex min-h-0 flex-1 flex-col" onSubmit={handleSubmit}>
          <SheetHeader className="shrink-0 border-b border-border px-5 py-4 pr-11 text-left">
            <SheetTitle className="flex items-center gap-2">
              <PencilLine className="size-4 text-primary" /> Adjust {expense.expense_number}
            </SheetTitle>
            <SheetDescription>
              Keep the original expense intact while recording a traceable correction. Credits and
              reductions require a negative amount (e.g. -500.00).
            </SheetDescription>
          </SheetHeader>

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-5 text-sm">
            <div className="space-y-1.5">
              <label className="font-medium text-foreground">Adjustment Type</label>
              <NativeSelect
                className="w-full bg-card"
                value={adjustmentType}
                onChange={(e) => setAdjustmentType(e.target.value)}
                required
              >
                <option value="CORRECTION">Correction</option>
                <option value="CREDIT">Vendor Credit</option>
                <option value="REVERSAL">Reversal</option>
              </NativeSelect>
            </div>

            <div className="space-y-1.5">
              <label className="font-medium text-foreground">
                Signed Amount <span className="text-destructive">*</span>
              </label>
              <Input
                type="number"
                inputMode="decimal"
                step="0.0001"
                placeholder="Use -500.00 to reduce obligation"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="bg-card font-mono tabular-nums"
                required
              />
              <span className="text-xs text-muted-foreground">
                Positive amounts increase the payable; negative amounts reduce it.
              </span>
            </div>

            <div className="space-y-1.5">
              <label className="font-medium text-foreground">
                Reason <span className="text-destructive">*</span>
              </label>
              <Textarea
                className="bg-card min-h-[80px]"
                placeholder="Reason for adjustment, revised invoice note…"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                minLength={4}
                maxLength={1000}
                required
              />
            </div>
          </div>

          <SheetFooter className="shrink-0 flex-row items-center justify-end gap-2 border-t border-border bg-card/50 px-5 py-3.5">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !amount || !reason.trim()}>
              {busy ? 'Recording…' : 'Record Adjustment'}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}
