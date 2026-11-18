'use client';

import * as React from 'react';
import { Pencil } from 'lucide-react';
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
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';

export interface EditExpenseDialogProps {
  readonly open: boolean;
  readonly expense: FinanceExpenseDto | null;
  readonly busy: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSave: (data: {
    expenseId: string;
    payeeName?: string | null | undefined;
    externalReference?: string | null | undefined;
    notes?: string | null | undefined;
  }) => Promise<void>;
}

export function EditExpenseDialog({
  open,
  expense,
  busy,
  onOpenChange,
  onSave,
}: EditExpenseDialogProps) {
  const [payeeName, setPayeeName] = React.useState('');
  const [externalReference, setExternalReference] = React.useState('');
  const [notes, setNotes] = React.useState('');

  React.useEffect(() => {
    if (expense) {
      setPayeeName(expense.payee_name || '');
      setExternalReference(expense.external_reference || '');
      setNotes(expense.notes || '');
    }
  }, [expense]);

  if (!expense) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSave({
      expenseId: expense.id,
      payeeName: payeeName.trim() ? payeeName.trim() : null,
      externalReference: externalReference.trim() ? externalReference.trim() : null,
      notes: notes.trim() ? notes.trim() : null,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={handleSubmit} className="space-y-4">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Pencil className="size-4 text-primary" /> Edit Expense Details
            </DialogTitle>
            <DialogDescription>
              Update vendor name, invoice reference, or notes for {expense.expense_number}.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 text-sm">
            <div className="space-y-1.5">
              <label className="font-medium text-foreground">Payee / Vendor</label>
              <Input
                className="bg-card"
                placeholder="Pathao, Daraz Hub, Electric Supply…"
                value={payeeName}
                onChange={(e) => setPayeeName(e.target.value)}
                maxLength={200}
              />
            </div>

            <div className="space-y-1.5">
              <label className="font-medium text-foreground">Invoice / Receipt Reference</label>
              <Input
                className="bg-card font-mono text-xs"
                placeholder="INV-2026-992…"
                value={externalReference}
                onChange={(e) => setExternalReference(e.target.value)}
                maxLength={200}
              />
            </div>

            <div className="space-y-1.5">
              <label className="font-medium text-foreground">Internal Notes</label>
              <Textarea
                className="bg-card min-h-[70px] text-xs"
                placeholder="Operational notes, memo…"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                maxLength={2000}
              />
            </div>
          </div>

          <DialogFooter className="pt-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? 'Saving…' : 'Save Changes'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
