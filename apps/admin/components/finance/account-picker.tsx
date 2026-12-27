'use client';

import { useEffect, useState } from 'react';
import type { FinancialAccountDto } from '@maevelle/contracts';
import { useAdminContext } from '@/components/admin-capabilities';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/native-select';
import { SearchInput } from '@/components/ui/search-input';
import { fetchApiData } from '@/lib/api';
import { formatMoney } from '@/lib/finance/types';

interface AccountOptions {
  readonly items: readonly FinancialAccountDto[];
  readonly hasNext: boolean;
}

export function AccountPicker({
  id,
  label,
  selected,
  onSelect,
  currency,
  excludeId,
  activeOnly = true,
  disabled,
  name,
}: {
  readonly id: string;
  readonly label: string;
  readonly selected: FinancialAccountDto | null;
  readonly onSelect: (account: FinancialAccountDto | null) => void;
  readonly currency?: string | undefined;
  readonly excludeId?: string | undefined;
  readonly activeOnly?: boolean;
  readonly disabled?: boolean;
  readonly name?: string;
}) {
  const { organizationId } = useAdminContext();
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<AccountOptions>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    const parameters = new URLSearchParams({ q: query.trim(), page: String(page) });
    if (activeOnly) parameters.set('status', 'ACTIVE');
    if (currency) parameters.set('currency', currency);
    if (excludeId) parameters.set('excludeId', excludeId);
    setBusy(true);
    setError('');
    const timer = setTimeout(() => {
      void fetchApiData<AccountOptions>(
        `/admin/finance/accounts/options?${parameters}`,
        { signal: controller.signal, headers: { 'x-organization-id': organizationId } },
        { requireData: true },
      )
        .then((data) => {
          if (controller.signal.aborted) return;
          setResult(data);
          setBusy(false);
        })
        .catch((cause: unknown) => {
          if (controller.signal.aborted) return;
          setError(cause instanceof Error ? cause.message : 'Account search failed.');
          setBusy(false);
        });
    }, 150);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [activeOnly, currency, excludeId, organizationId, page, query, retry]);

  const items = !busy && !error ? (result?.items ?? []) : [];
  const options =
    selected && !items.some((account) => account.id === selected.id) ? [selected, ...items] : items;
  return (
    <div className="grid gap-2" aria-busy={busy}>
      <SearchInput
        label={`Search ${label.toLowerCase()}`}
        value={query}
        maxLength={120}
        disabled={disabled}
        isLoading={busy}
        placeholder="Search name or account code"
        onChange={(value) => {
          setPage(1);
          setQuery(value);
        }}
      />
      <NativeSelect
        id={id}
        name={name}
        required={Boolean(name)}
        data-field-label={label}
        value={selected?.id ?? ''}
        disabled={disabled}
        onChange={(event) =>
          onSelect(options.find((option) => option.id === event.target.value) ?? null)
        }
      >
        <option value="">Select {label.toLowerCase()}</option>
        {options.map((account) => (
          <option key={account.id} value={account.id}>
            {account.name} ({account.account_number}) ·{' '}
            {formatMoney(account.ledger_balance, account.currency_code)}
          </option>
        ))}
      </NativeSelect>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}{' '}
          <Button type="button" variant="link" size="sm" onClick={() => setRetry((n) => n + 1)}>
            Retry
          </Button>
        </p>
      ) : !busy && items.length === 0 ? (
        <p role="status" className="text-sm text-muted-foreground">
          No matching accounts on this page.
        </p>
      ) : null}
      {page > 1 || result?.hasNext ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled || busy || page === 1}
            onClick={() => setPage(page - 1)}
          >
            Previous
          </Button>
          <span className="font-mono text-xs tabular-nums">Page {page}</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled || busy || !!error || !result?.hasNext}
            onClick={() => setPage(page + 1)}
          >
            Next
          </Button>
        </div>
      ) : null}
    </div>
  );
}
