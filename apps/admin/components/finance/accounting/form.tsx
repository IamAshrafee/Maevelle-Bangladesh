'use client';

import { useState, type FormEvent } from 'react';
import { ActionDialog } from '@/components/ui/action-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';

export type AccountingDialog = 'accounts' | 'periods' | 'journals';
const titles = {
  accounts: 'Add ledger account',
  periods: 'Open accounting period',
  journals: 'Post manual journal',
};

export function AccountingForm({
  kind,
  onClose,
  onSave,
}: {
  kind: AccountingDialog;
  onClose: () => void;
  onSave: (values: Record<string, unknown>) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [changed, setChanged] = useState(false);
  const [lines, setLines] = useState([0, 1]);
  const [nextId, setNextId] = useState(2);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const value = (name: string) => String(form.get(name) ?? '').trim();
    let input: Record<string, unknown>;
    if (kind === 'accounts') {
      input = { code: value('code'), name: value('name'), class: value('class') };
    } else if (kind === 'periods') {
      input = { label: value('label'), from: value('from'), to: value('to') };
    } else {
      input = {
        date: value('date'),
        currency: value('currency').toUpperCase(),
        description: value('description'),
        lines: lines.map((id) => ({
          code: value(`code-${id}`),
          amount:
            value(`side-${id}`) === 'credit' ? `-${value(`amount-${id}`)}` : value(`amount-${id}`),
        })),
      };
    }
    setError('');
    setBusy(true);
    try {
      await onSave(input);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The record could not be saved.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <ActionDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={titles[kind]}
      presentation={kind === 'journals' ? 'sheet' : 'dialog'}
      description={
        kind === 'journals'
          ? 'Enter equal debits and credits in one currency. Posted journal lines are permanent.'
          : undefined
      }
      busy={busy}
      error={error}
      isDirty={changed}
      submitLabel={kind === 'journals' ? 'Post journal' : 'Save'}
      onSubmit={submit}
    >
      <fieldset disabled={busy} className="grid gap-3" onChange={() => setChanged(true)}>
        {kind === 'accounts' ? (
          <>
            <label className="grid gap-1 text-sm">
              Code
              <Input name="code" maxLength={32} required />
            </label>
            <label className="grid gap-1 text-sm">
              Name
              <Input name="name" maxLength={160} required />
            </label>
            <label className="grid gap-1 text-sm">
              Class
              <NativeSelect name="class" required>
                <option value="ASSET">Asset</option>
                <option value="LIABILITY">Liability</option>
                <option value="EQUITY">Equity</option>
                <option value="INCOME">Income</option>
                <option value="EXPENSE">Expense</option>
              </NativeSelect>
            </label>
          </>
        ) : kind === 'periods' ? (
          <>
            <label className="grid gap-1 text-sm">
              Period name
              <Input name="label" required maxLength={100} />
            </label>
            <label className="grid gap-1 text-sm">
              Start date
              <Input name="from" type="date" required />
            </label>
            <label className="grid gap-1 text-sm">
              End date
              <Input name="to" type="date" required />
            </label>
          </>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1 text-sm">
                Accounting date
                <Input name="date" type="date" required />
              </label>
              <label className="grid gap-1 text-sm">
                Currency
                <Input name="currency" pattern="[A-Za-z]{3}" maxLength={3} required />
              </label>
            </div>
            <label className="grid gap-1 text-sm">
              Explanation
              <Input name="description" minLength={4} maxLength={500} required />
            </label>
            {lines.map((id, index) => (
              <fieldset
                key={id}
                className="grid gap-2 rounded-lg border p-3 sm:grid-cols-[1fr_1fr_1fr_auto]"
              >
                <legend className="px-1 text-sm">Journal line {index + 1}</legend>
                <label className="grid gap-1 text-sm">
                  Account code
                  <Input name={`code-${id}`} maxLength={32} required />
                </label>
                <label className="grid gap-1 text-sm">
                  Side
                  <NativeSelect name={`side-${id}`} defaultValue={index === 1 ? 'credit' : 'debit'}>
                    <option value="debit">Debit</option>
                    <option value="credit">Credit</option>
                  </NativeSelect>
                </label>
                <label className="grid gap-1 text-sm">
                  Amount
                  <Input
                    name={`amount-${id}`}
                    required
                    inputMode="decimal"
                    maxLength={21}
                    pattern="(?:0|[1-9][0-9]{0,15})(?:[.][0-9]{1,4})?"
                  />
                </label>
                <Button
                  type="button"
                  variant="outline"
                  disabled={lines.length <= 2}
                  className="self-end"
                  onClick={() => setLines(lines.filter((line) => line !== id))}
                  aria-label={`Remove journal line ${index + 1}`}
                >
                  Remove
                </Button>
              </fieldset>
            ))}
            <Button
              type="button"
              variant="outline"
              disabled={lines.length >= 100}
              onClick={() => {
                setLines([...lines, nextId]);
                setNextId(nextId + 1);
              }}
            >
              Add line
            </Button>
          </>
        )}
      </fieldset>
    </ActionDialog>
  );
}
