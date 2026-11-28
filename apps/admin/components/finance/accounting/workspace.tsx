'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useAdminCapability, useAdminContext } from '@/components/admin-capabilities';
import { Button } from '@/components/ui/button';
import { ActionDialog } from '@/components/ui/action-dialog';
import { Input } from '@/components/ui/input';
import {
  AdminPage,
  ErrorState,
  LoadingState,
  PageDescription,
  PageHeader,
  PageSection,
  PageTitle,
} from '@/components/ui/page-shell';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { FinanceRecoveryNotice } from '../finance-recovery-notice';
import { fetchApiData } from '@/lib/api';
import { createFinanceCommand } from '@/lib/finance/command';
import { formatMoney } from '@/lib/finance/types';
import { AccountingForm, type AccountingDialog } from './form';

const root = '/admin/finance/accounting';
const sections = [
  { id: 'accounts', label: 'Chart of accounts' },
  { id: 'periods', label: 'Accounting periods' },
  { id: 'journals', label: 'Posted journals' },
  { id: 'trial-balance', label: 'Trial balance' },
] as const;
type Section = (typeof sections)[number]['id'];
type Account = { id: string; code: string; name: string; class: string };
type Period = {
  id: string;
  label: string;
  starts_on: string;
  ends_on: string;
  closed_at: string | null;
};
type Journal = {
  id: string;
  accounting_date: string;
  currency: string;
  description: string;
  reversal_of: string | null;
  reversed_by: string | null;
};
type Trial = {
  code: string;
  name: string;
  class: string;
  opening: string;
  debit: string;
  credit: string;
  closing: string;
};
type JournalLine = { code: string; name: string; amount: string };
type Result = { items: readonly (Account | Period | Journal | Trial)[]; hasNext: boolean };
type ManagementReport = {
  journal_count: number;
  assets: string;
  liabilities: string;
  equity: string;
  cumulative_result: string;
  income: string;
  expenses: string;
  period_result: string;
  position_difference: string;
};
type TrialFilter = { from: string; to: string; currency: string };

export function AccountingWorkspace() {
  const owner = useAdminContext();
  return <Workspace key={`${owner.organizationId}/${owner.actorId}`} />;
}

function Workspace() {
  const owner = useAdminContext();
  const canView = useAdminCapability('finance.accounting.view');
  const canPost = useAdminCapability('finance.accounting.post');
  const canClose = useAdminCapability('finance.accounting.close');
  const [section, setSection] = useState<Section>('accounts');
  const [page, setPage] = useState(1);
  const [revision, refresh] = useState(0);
  const [query, setQuery] = useState('');
  const [trial, setTrial] = useState<TrialFilter>();
  const [form, setForm] = useState<AccountingDialog>();
  const [closing, setClosing] = useState<Period>();
  const [journal, setJournal] = useState<Journal>();
  const [reversing, setReversing] = useState<Journal>();
  const [closeBusy, setCloseBusy] = useState(false);
  const [closeError, setCloseError] = useState('');
  const [notice, setNotice] = useState('');
  const [send] = useState(createFinanceCommand);

  const parameters = new URLSearchParams({ page: String(page) });
  if (section === 'accounts' && query) parameters.set('q', query);
  if (section === 'trial-balance' && trial) {
    parameters.set('from', trial.from);
    parameters.set('to', trial.to);
    parameters.set('currency', trial.currency);
  }
  const list = useAccountingRead<Result>(
    canView && (section !== 'trial-balance' || trial)
      ? `${root}/${section}?${parameters}`
      : undefined,
    owner.organizationId,
    revision,
  );
  const lines = useAccountingRead<readonly JournalLine[]>(
    journal ? `${root}/journals/${journal.id}/lines` : undefined,
    owner.organizationId,
    revision,
  );

  const report = useAccountingRead<ManagementReport>(
    canView && section === 'trial-balance' && trial
      ? `${root}/management-report?${new URLSearchParams(trial)}`
      : undefined,
    owner.organizationId,
    revision,
  );

  function loadTrial(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setPage(1);
    setTrial({
      from: String(data.get('from')),
      to: String(data.get('to')),
      currency: String(data.get('currency')).toUpperCase(),
    });
  }
  async function save(path: string, values: Record<string, unknown>, idempotent: boolean) {
    await send(path, values, owner, idempotent);
    refresh((number) => number + 1);
    setNotice('Accounting record saved.');
  }
  const retry = () => refresh((number) => number + 1);

  return (
    <AdminPage variant="wide">
      <PageHeader>
        <PageTitle>General ledger</PageTitle>
        <PageDescription>
          Manage manual accounting journals, accounting periods, and trial balances.
        </PageDescription>
      </PageHeader>
      {!canView ? (
        <ErrorState title="Accounting permission is required" />
      ) : (
        <PageSection className="grid gap-4">
          <FinanceRecoveryNotice />
          <nav className="flex flex-wrap gap-2" aria-label="Accounting workspace">
            {sections.map(({ id, label }) => (
              <Button
                key={id}
                aria-pressed={section === id}
                variant={section === id ? 'default' : 'outline'}
                onClick={() => {
                  setSection(id);
                  setPage(1);
                  setNotice('');
                }}
              >
                {label}
              </Button>
            ))}
          </nav>
          {notice ? (
            <p role="status" className="text-sm text-success">
              {notice}
            </p>
          ) : null}
          {section === 'accounts' ? (
            <div className="flex flex-wrap items-end justify-between gap-3">
              <form
                className="flex items-end gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  setPage(1);
                  setQuery(String(new FormData(event.currentTarget).get('search') ?? '').trim());
                }}
              >
                <label className="grid gap-1 text-sm">
                  Account code or name
                  <Input name="search" maxLength={100} defaultValue={query} />
                </label>
                <Button type="submit" variant="outline">
                  Search
                </Button>
              </form>
              {canPost ? (
                <Button onClick={() => setForm('accounts')}>Add ledger account</Button>
              ) : null}
            </div>
          ) : null}
          {section === 'periods' && canClose ? (
            <div>
              <Button onClick={() => setForm('periods')}>Open period</Button>
            </div>
          ) : null}
          {section === 'journals' && canPost ? (
            <div>
              <Button onClick={() => setForm('journals')}>Post journal</Button>
            </div>
          ) : null}
          {section === 'trial-balance' ? (
            <form className="flex flex-wrap items-end gap-3" onSubmit={loadTrial}>
              <label className="grid gap-1 text-sm">
                From
                <Input name="from" type="date" required defaultValue={trial?.from} />
              </label>
              <label className="grid gap-1 text-sm">
                To
                <Input name="to" type="date" required defaultValue={trial?.to} />
              </label>
              <label className="grid gap-1 text-sm">
                Currency
                <Input
                  name="currency"
                  maxLength={3}
                  pattern="[A-Za-z]{3}"
                  required
                  defaultValue={trial?.currency}
                />
              </label>
              <Button type="submit">Run report</Button>
            </form>
          ) : null}
          {report.error ? (
            <ErrorState
              title="Management summary could not be loaded"
              message={report.error}
              onRetry={retry}
            />
          ) : null}
          {report.loading ? <LoadingState message="Loading management summary..." /> : null}
          {report.data && trial ? <ManagementSummary report={report.data} filter={trial} /> : null}
          {list.error ? <ErrorState message={list.error} onRetry={retry} /> : null}
          {list.loading ? <LoadingState /> : null}
          {list.data ? (
            <>
              <AccountingTable
                section={section}
                result={list.data}
                currency={trial?.currency}
                onJournal={setJournal}
                onClosePeriod={
                  canClose
                    ? (period) => {
                        setCloseError('');
                        setClosing(period);
                      }
                    : undefined
                }
              />
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage(page - 1)}
                >
                  Previous
                </Button>
                <span className="font-mono text-sm tabular-nums">Page {page}</span>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!list.data.hasNext}
                  onClick={() => setPage(page + 1)}
                >
                  Next
                </Button>
              </div>
            </>
          ) : null}
        </PageSection>
      )}
      {form ? (
        <AccountingForm
          key={form}
          kind={form}
          onClose={() => setForm(undefined)}
          onSave={(payload) => save(`${root}/${form}`, payload, form === 'journals')}
        />
      ) : null}
      {closing ? (
        <ActionDialog
          open
          onOpenChange={(open) => {
            if (!open) setClosing(undefined);
          }}
          title={`Close ${closing.label}`}
          description="Closing this period prevents future journal postings for its dates."
          busy={closeBusy}
          error={closeError}
          submitLabel="Close period"
          onSubmit={async (event) => {
            event.preventDefault();
            setCloseBusy(true);
            setCloseError('');
            try {
              await save(`${root}/periods/${closing.id}/close`, {}, false);
              setClosing(undefined);
            } catch (cause) {
              setCloseError(
                cause instanceof Error ? cause.message : 'The close could not be confirmed.',
              );
            } finally {
              setCloseBusy(false);
            }
          }}
        >
          <p className="font-mono text-sm tabular-nums">
            {closing.starts_on} to {closing.ends_on}
          </p>
        </ActionDialog>
      ) : null}
      {journal ? (
        <ActionDialog
          open
          onOpenChange={(open) => {
            if (!open) setJournal(undefined);
          }}
          title="Posted journal"
          description={journal.description}
        >
          <p className="font-mono text-sm tabular-nums">
            {journal.accounting_date} · {journal.currency}
          </p>
          {journal.reversal_of || journal.reversed_by ? (
            <p className="text-sm">
              {journal.reversal_of ? 'Reversal of' : 'Reversed by'}{' '}
              <span className="font-mono break-all">
                {journal.reversal_of ?? journal.reversed_by}
              </span>
            </p>
          ) : canPost ? (
            <Button
              variant="outline"
              onClick={() => {
                setReversing(journal);
                setJournal(undefined);
                setCloseError('');
              }}
            >
              Reverse journal
            </Button>
          ) : null}
          {lines.loading ? <LoadingState /> : null}
          {lines.error ? <ErrorState message={lines.error} onRetry={retry} /> : null}
          {lines.data ? (
            <ul className="divide-y">
              {lines.data.map((line, index) => (
                <li key={index} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
                  <span>
                    {line.code} · {line.name}
                  </span>
                  <span className="font-mono tabular-nums">
                    {line.amount.startsWith('-') ? 'Credit' : 'Debit'}{' '}
                    {formatMoney(line.amount.replace(/^-/, ''), journal.currency)}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </ActionDialog>
      ) : null}
      {reversing ? (
        <ActionDialog
          open
          presentation="sheet"
          onOpenChange={(open) => {
            if (!open) setReversing(undefined);
          }}
          title="Reverse posted journal"
          description="Record equal and opposite lines in an open accounting period."
          busy={closeBusy}
          error={closeError}
          submitLabel="Post reversal"
          onSubmit={async (event) => {
            event.preventDefault();
            const fields = new FormData(event.currentTarget);
            setCloseBusy(true);
            setCloseError('');
            try {
              await save(
                `${root}/journals/${reversing.id}/reverse`,
                { date: fields.get('date'), reason: fields.get('reason') },
                true,
              );
              setReversing(undefined);
            } catch (error) {
              setCloseError(
                error instanceof Error ? error.message : 'The reversal could not be confirmed.',
              );
            } finally {
              setCloseBusy(false);
            }
          }}
        >
          <div className="grid gap-3">
            <label className="grid gap-1 text-sm">
              Accounting date
              <Input name="date" type="date" min={reversing.accounting_date} required />
            </label>
            <label className="grid gap-1 text-sm">
              Reason
              <Input name="reason" minLength={4} maxLength={500} required />
            </label>
          </div>
        </ActionDialog>
      ) : null}
    </AdminPage>
  );
}

function useAccountingRead<T>(path: string | undefined, org: string, revision: number) {
  const key = `${path}/${org}/${revision}`;
  const [result, setResult] = useState<{ key: string; data?: T; error?: string }>();
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    void fetchApiData<T>(
      path,
      { signal: controller.signal, headers: { 'x-organization-id': org } },
      { requireData: true },
    )
      .then((data) => {
        if (!controller.signal.aborted) setResult({ key, data });
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted)
          setResult({
            key,
            error:
              cause instanceof Error ? cause.message : 'Accounting records could not be loaded.',
          });
      });
    return () => controller.abort();
  }, [key, path, org]);
  return result?.key === key
    ? { ...result, loading: false }
    : { loading: !!path, error: undefined, data: undefined };
}

function AccountingTable({
  section,
  result,
  currency,
  onJournal,
  onClosePeriod,
}: {
  section: Section;
  result: Result;
  currency?: string | undefined;
  onJournal: (journal: Journal) => void;
  onClosePeriod?: ((period: Period) => void) | undefined;
}) {
  if (!result.items.length)
    return <p className="text-sm text-muted-foreground">No records on this page.</p>;
  const headings = {
    accounts: ['Code', 'Name', 'Class'],
    periods: ['Period', 'Starts', 'Ends', 'Status', 'Action'],
    journals: ['Date', 'Currency', 'Explanation', 'Action'],
    'trial-balance': ['Code', 'Name', 'Class', 'Opening', 'Debits', 'Credits', 'Closing'],
  }[section];
  return (
    <Table density="compact">
      <TableHeader>
        <TableRow>
          {headings.map((name) => (
            <TableHead key={name}>{name}</TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {result.items.map((row) => {
          if ('closing' in row)
            return (
              <TableRow key={row.code}>
                <TableCell>{row.code}</TableCell>
                <TableCell>{row.name}</TableCell>
                <TableCell>{row.class}</TableCell>
                {[row.opening, row.debit, row.credit, row.closing].map((amount, index) => (
                  <TableCell key={index} className="text-right font-mono tabular-nums">
                    {formatMoney(amount, currency)}
                  </TableCell>
                ))}
              </TableRow>
            );
          if ('starts_on' in row)
            return (
              <TableRow key={row.id}>
                <TableCell>{row.label}</TableCell>
                <TableCell className="font-mono tabular-nums">{row.starts_on}</TableCell>
                <TableCell className="font-mono tabular-nums">{row.ends_on}</TableCell>
                <TableCell>{row.closed_at ? 'Closed' : 'Open'}</TableCell>
                <TableCell>
                  {!row.closed_at && onClosePeriod ? (
                    <Button variant="outline" size="sm" onClick={() => onClosePeriod(row)}>
                      Close
                    </Button>
                  ) : null}
                </TableCell>
              </TableRow>
            );
          if ('accounting_date' in row)
            return (
              <TableRow key={row.id}>
                <TableCell className="font-mono tabular-nums">{row.accounting_date}</TableCell>
                <TableCell>{row.currency}</TableCell>
                <TableCell>{row.description}</TableCell>
                <TableCell>
                  <Button variant="outline" size="sm" onClick={() => onJournal(row)}>
                    View lines
                  </Button>
                </TableCell>
              </TableRow>
            );
          return (
            <TableRow key={row.id}>
              <TableCell>{row.code}</TableCell>
              <TableCell>{row.name}</TableCell>
              <TableCell>{row.class}</TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

function ManagementSummary({ report, filter }: { report: ManagementReport; filter: TrialFilter }) {
  if (!report.journal_count)
    return (
      <p className="text-sm text-muted-foreground">
        No posted journals in {filter.currency} through {filter.to}.
      </p>
    );
  const groups = [
    {
      name: 'Income and expenses',
      date: `${filter.from} to ${filter.to}`,
      values: [
        ['Income', report.income],
        ['Expenses', report.expenses],
        ['Net result', report.period_result],
      ],
    },
    {
      name: 'Financial position',
      date: `Through ${filter.to}`,
      values: [
        ['Assets', report.assets],
        ['Liabilities', report.liabilities],
        ['Recorded equity', report.equity],
        ['Cumulative income less expenses', report.cumulative_result],
      ],
    },
  ];
  return (
    <section aria-label="Management accounting summary" className="grid gap-3">
      <p className="text-sm text-muted-foreground">
        Amounts reflect posted general-ledger journals in {filter.currency}.
      </p>
      {!/^0(?:[.]0+)?$/.test(report.position_difference) ? (
        <p role="alert" className="text-sm text-destructive">
          The statement of position is out of balance. Review the posted journals before relying on
          this summary.
        </p>
      ) : null}
      <div className="grid gap-3 md:grid-cols-2">
        {groups.map((group) => (
          <div key={group.name} className="rounded-lg border bg-card p-3">
            <h3 className="font-semibold">{group.name}</h3>
            <p className="font-mono text-sm tabular-nums text-muted-foreground">{group.date}</p>
            <dl className="mt-3 grid gap-2">
              {group.values.map(([label, amount]) => (
                <div key={label} className="flex flex-wrap justify-between gap-2 text-sm">
                  <dt>{label}</dt>
                  <dd className="font-mono tabular-nums">
                    {formatMoney(amount ?? '0', filter.currency)}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
    </section>
  );
}
