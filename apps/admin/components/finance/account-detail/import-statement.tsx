'use client';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ActionDialog } from '@/components/ui/action-dialog';
import { statementCsv } from '@/lib/finance/statement-csv';

type Lines = ReturnType<typeof statementCsv>;
export function ImportStatement({
  currency,
  onImport,
}: {
  currency: string;
  onImport: (values: {
    reference: string;
    currency: string;
    from: string;
    to: string;
    opening: string;
    closing: string;
    lines: Lines;
  }) => Promise<void>;
}) {
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const data = new FormData(event.currentTarget),
        file = data.get('file');
      if (!(file instanceof File) || file.size > 800000)
        throw new Error('Choose a CSV file up to 800 KB.');
      const lines = statementCsv(await file.text());
      await onImport({
        reference: String(data.get('reference')),
        currency,
        from: String(data.get('from')),
        to: String(data.get('to')),
        opening: String(data.get('opening')),
        closing: String(data.get('closing')),
        lines,
      });
      setOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Import failed.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button
        size="sm"
        onClick={() => {
          setError('');
          setOpen(true);
        }}
      >
        Import statement
      </Button>
      <ActionDialog
        open={open}
        onOpenChange={(v) => {
          if (!busy) setOpen(v);
        }}
        presentation="sheet"
        title="Import bank statement"
        description={`Enter the bank’s balances in ${currency}. Use positive amounts for receipts and negative amounts for debits.`}
        submitLabel="Import statement"
        onSubmit={submit}
        busy={busy}
        error={error || null}
      >
        <div className="grid gap-3">
          <label>
            Bank statement reference
            <Input name="reference" required maxLength={160} />
          </label>
          <label>
            Period from
            <Input type="date" name="from" required />
          </label>
          <label>
            Period through
            <Input type="date" name="to" required />
          </label>
          <label>
            Opening balance
            <Input name="opening" required inputMode="decimal" />
          </label>
          <label>
            Closing balance
            <Input name="closing" required inputMode="decimal" />
          </label>
          <label>
            CSV file
            <Input name="file" type="file" accept=".csv,text/csv" required />
          </label>
          <p className="text-sm text-muted-foreground">
            Columns: date,reference,amount. Use YYYY-MM-DD dates. Example: 2026-10-12,Bank
            deposit,2500.00
          </p>
        </div>
      </ActionDialog>
    </>
  );
}
