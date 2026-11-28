'use client';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAdminContext } from '@/components/admin-capabilities';

export function StatementExport({ accountId }: { accountId: string }) {
  const { organizationId } = useAdminContext();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function download(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const from = String(values.get('from')),
      to = String(values.get('to'));
    setError('');
    if (from > to) {
      setError('Choose an end date on or after the start date.');
      return;
    }
    setBusy(true);
    try {
      const response = await fetch(
        `/api/admin/finance/accounts/${accountId}/statement.csv?${new URLSearchParams({ from, to })}`,
        { headers: { 'x-organization-id': organizationId }, cache: 'no-store' },
      );
      if (!response.ok || !response.headers.get('content-type')?.startsWith('text/csv')) {
        const failure = await response.json().catch(() => null);
        throw new Error(failure?.error?.message ?? 'The statement could not be downloaded.');
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = `statement-${accountId}-${from}-${to}.csv`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Statement export failed.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      onSubmit={download}
      className="mb-4 flex flex-wrap items-end gap-3 rounded-lg border border-border bg-card p-3"
    >
      <label className="grid gap-1 text-sm">
        Statement from
        <Input required type="date" name="from" />
      </label>
      <label className="grid gap-1 text-sm">
        Statement through
        <Input required type="date" name="to" />
      </label>
      <Button type="submit" variant="outline" disabled={busy}>
        {busy ? 'Downloading…' : 'Download statement CSV'}
      </Button>
      {error && (
        <p role="alert" className="w-full text-sm text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}
