'use client';
import { useEffect, useState } from 'react';
import { useAdminContext } from '@/components/admin-capabilities';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { fetchApiData } from '@/lib/api';
import { ImportStatement } from './import-statement';
import { StatementMatchPicker } from './statement-match-picker';

type Header = {
  id: string;
  reference: string;
  period_from: string;
  period_to: string;
  opening: string;
  closing: string;
  closed_at: string | null;
};
type Line = {
  id: string;
  line_number: number;
  business_date: string;
  reference: string;
  amount: string;
  transaction_number: string | null;
};
type Detail = {
  header: Header;
  lines: Line[];
  comparison: {
    ledgerOpening: string;
    ledgerClosing: string;
    unmatchedStatementLines: number;
    unmatchedLedgerEntries: number;
    matches: boolean;
  };
};
export function BankStatements({
  accountId,
  currency,
  manage,
}: {
  accountId: string;
  currency: string;
  manage: boolean;
}) {
  const owner = useAdminContext();
  return (
    <Workspace
      key={owner.organizationId + accountId + owner.actorId}
      accountId={accountId}
      currency={currency}
      manage={manage}
      org={owner.organizationId}
      actor={owner.actorId}
    />
  );
}
function Workspace({
  accountId,
  currency,
  manage,
  org,
  actor,
}: {
  accountId: string;
  currency: string;
  manage: boolean;
  org: string;
  actor: string;
}) {
  const [list, setList] = useState<Header[]>(),
    [selected, setSelected] = useState(''),
    [detail, setDetail] = useState<Detail>();
  const [page, setPage] = useState(1),
    [linePage, setLinePage] = useState(1),
    [version, refresh] = useState(0);
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const root = '/admin/finance',
    collection = `${root}/accounts/${accountId}/statements`,
    resource = `${root}/statements/${selected}`;
  useEffect(() => {
    const controller = new AbortController();
    setDetail(undefined);
    setList(undefined);
    setError('');
    const options = { headers: { 'x-organization-id': org }, signal: controller.signal };
    void Promise.all([
      fetchApiData<Header[]>(`${collection}?page=${page}`, options, { requireData: true }),
      selected
        ? fetchApiData<Detail>(`${resource}?page=${linePage}`, options, { requireData: true })
        : undefined,
    ])
      .then(([items, d]) => {
        if (!controller.signal.aborted) {
          setList(items);
          setDetail(d);
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [collection, page, resource, selected, linePage, version, org]);
  async function post(path: string, body: unknown) {
    const result = await fetchApiData<{ id: string }>(
      path,
      {
        method: 'POST',
        headers: { 'x-organization-id': org, 'x-expected-actor-id': actor },
        body: JSON.stringify(body),
      },
      { requireData: true },
    );
    refresh((n) => n + 1);
    return result;
  }
  async function change(path: string, body: unknown) {
    setBusy(true);
    setError('');
    try {
      await post(path, body);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : 'Unable to confirm the change. Refresh to check its outcome.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      className="my-4 grid gap-3 rounded-lg border border-border bg-card p-4"
      aria-label="Bank statements"
    >
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="font-semibold">Bank statements</h3>
        {manage && (
          <ImportStatement
            currency={currency}
            onImport={async (values) => {
              const saved = await post(collection, values);
              setPage(1);
              setLinePage(1);
              setSelected(saved.id);
            }}
          />
        )}
        <Button size="sm" variant="outline" onClick={() => refresh((n) => n + 1)}>
          Refresh statements
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {!list && !error && <p role="status">Loading statements…</p>}
      {list?.length === 0 && <p>No statements on this page.</p>}
      {list?.map((h) => (
        <Button
          key={h.id}
          size="sm"
          variant={selected === h.id ? 'secondary' : 'outline'}
          onClick={() => {
            setSelected(h.id);
            setLinePage(1);
          }}
        >
          {h.reference} · {h.period_to} · {h.closed_at ? 'Closed' : 'Open'}
        </Button>
      ))}
      {(page > 1 || list?.length === 25) && (
        <div className="flex gap-2">
          <Button disabled={page <= 1} onClick={() => setPage(page - 1)}>
            Previous statements
          </Button>
          <Button disabled={list?.length !== 25} onClick={() => setPage(page + 1)}>
            More statements
          </Button>
        </div>
      )}
      {detail && (
        <>
          <h4 className="font-semibold">{detail.header.reference}</h4>
          <p className="font-mono text-sm tabular-nums">
            {detail.header.period_from} – {detail.header.period_to} · {currency}{' '}
            {detail.header.opening} → {detail.header.closing}
          </p>
          <div className="grid gap-1 text-sm">
            <p className="font-mono tabular-nums">
              Current ledger for this period {currency} {detail.comparison.ledgerOpening} to{' '}
              {detail.comparison.ledgerClosing}
            </p>
            <p>
              {detail.comparison.unmatchedStatementLines} unmatched statement lines and{' '}
              {detail.comparison.unmatchedLedgerEntries} unmatched ledger entries.
            </p>
            {detail.header.closed_at && !detail.comparison.matches ? (
              <p role="alert" className="text-destructive">
                The current ledger differs from the closed statement. Review movements dated in or
                before this period.
              </p>
            ) : null}
          </div>
          {detail.lines.map((l) => (
            <div key={l.id} className="grid gap-2 border-t border-border py-2">
              <p>
                {l.business_date} · {l.reference} ·{' '}
                <strong className="font-mono tabular-nums">{l.amount}</strong>
              </p>
              {l.transaction_number ? <p>Matched to {l.transaction_number}</p> : <p>Unmatched</p>}
              {manage &&
                !detail.header.closed_at &&
                (l.transaction_number ? (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() =>
                      void change(`${resource}/lines/${l.id}/match`, {
                        transactionNumber: null,
                        expectedTransactionNumber: l.transaction_number,
                      })
                    }
                  >
                    Remove match
                  </Button>
                ) : (
                  <>
                    <StatementMatchPicker
                      path={`${resource}/lines/${l.id}/candidates`}
                      org={org}
                      disabled={busy}
                      onMatch={(transactionNumber) =>
                        void change(`${resource}/lines/${l.id}/match`, { transactionNumber })
                      }
                    />
                    <form
                      className="flex flex-wrap gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void change(`${resource}/lines/${l.id}/match`, {
                          transactionNumber: new FormData(e.currentTarget).get('number'),
                        });
                      }}
                    >
                      <Input
                        aria-label={`Ledger transaction for line ${l.line_number}`}
                        name="number"
                        required
                        placeholder="Ledger transaction number"
                      />
                      <Button size="sm" disabled={busy}>
                        Match
                      </Button>
                    </form>
                  </>
                ))}
            </div>
          ))}
          {(linePage > 1 || detail.lines.length === 50) && (
            <div className="flex gap-2">
              <Button disabled={linePage <= 1} onClick={() => setLinePage(linePage - 1)}>
                Previous lines
              </Button>
              <Button
                disabled={detail.lines.length !== 50}
                onClick={() => setLinePage(linePage + 1)}
              >
                More lines
              </Button>
            </div>
          )}
          {manage && !detail.header.closed_at && (
            <Button disabled={busy} onClick={() => void change(resource + '/close', {})}>
              Verify balances and close statement
            </Button>
          )}
        </>
      )}
    </section>
  );
}
