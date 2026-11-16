'use client';

import type { ReactNode } from 'react';
import type { MerchandisingDraftDto } from '@maevelle/contracts';
import { StatusBadge } from '@/components/status-badge';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Skeleton } from '@/components/ui/skeleton';
import { Pagination, PaginationContent, PaginationItem } from '@/components/ui/pagination';
import {
  operationError,
  releaseStatus,
  selectionDiff,
  type Issue,
} from '@/lib/merchandising/draft';

export function PublicationLabel({
  draft,
  status,
  withdrew,
}: {
  draft: MerchandisingDraftDto;
  status?: string;
  withdrew?: boolean;
}) {
  const label = releaseStatus(draft, status, withdrew);
  return <StatusBadge status={label.label} tone={label.tone} />;
}

const dateTime = new Intl.DateTimeFormat('en-BD', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Dhaka',
});

export function PublicationStatus({
  draft,
  dirty,
  status,
  withdrew,
}: {
  draft: MerchandisingDraftDto;
  dirty: boolean;
  status?: string;
  withdrew: boolean;
}) {
  return (
    <div className="grid gap-2 border-b border-border pb-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <PublicationLabel draft={draft} {...(status ? { status } : {})} withdrew={withdrew} />
        {dirty ? <StatusBadge status="Unsaved changes" tone="warning" /> : null}
        {status === 'INACTIVE' ? <StatusBadge status="Inactive draft" /> : null}
      </div>
      {draft.version ? (
        <p className="text-muted-foreground">
          Saved revision <span className="font-mono tabular-nums">{draft.version}</span>
          {draft.publication ? (
            <>
              {' '}
              · Public revision{' '}
              <span className="font-mono tabular-nums">{draft.publication.version}</span> ·{' '}
              <time dateTime={draft.publication.publishedAt} className="font-mono tabular-nums">
                {dateTime.format(new Date(draft.publication.publishedAt))}
              </time>
            </>
          ) : null}
        </p>
      ) : null}
      {status === 'INACTIVE' && draft.publication ? (
        <p>The current release stays visible until you withdraw or archive it.</p>
      ) : null}
    </div>
  );
}

export function ReadError({ error, retry }: { error: unknown; retry?: () => void }) {
  return (
    <Alert variant="destructive" role="alert">
      <AlertTitle>Could not load this view</AlertTitle>
      <AlertDescription>{operationError(error)}</AlertDescription>
      {retry ? (
        <Button variant="outline" className="mt-2 w-fit" onClick={retry}>
          Try again
        </Button>
      ) : null}
    </Alert>
  );
}

export function EditorSkeleton({ label = 'Loading saved draft' }: { label?: string }) {
  return (
    <div role="status" className="space-y-3 rounded-xl border border-border bg-card p-4">
      <span className="sr-only">{label}</span>
      <Skeleton className="h-5 w-1/3" />
      <Skeleton className="h-12 w-full" />
      <Skeleton className="h-12 w-full" />
    </div>
  );
}

export function DraftFeedback({ error, notice }: { error: unknown; notice: string }) {
  return (
    <>
      {error ? (
        <Alert variant="destructive" role="alert">
          <AlertTitle>Action failed</AlertTitle>
          <AlertDescription>{operationError(error)}</AlertDescription>
        </Alert>
      ) : null}
      {notice ? (
        <p
          role="status"
          className="rounded-lg border border-border bg-success-subtle px-3 py-2 text-sm"
        >
          {notice}
        </p>
      ) : null}
    </>
  );
}

export function Issues({
  issues,
  resolve,
}: {
  issues: readonly Issue[];
  resolve: (issue: Issue) => string | undefined;
}) {
  if (!issues.length) return null;
  return (
    <Alert variant="destructive">
      <AlertTitle>Publication requires attention</AlertTitle>
      <AlertDescription>
        <ul className="max-h-44 list-disc space-y-1 overflow-y-auto overscroll-contain pl-4">
          {issues.map((issue) => {
            const reason =
              issue.code === 'UNPUBLISHED_COLLECTION'
                ? 'The source collection has no public release.'
                : issue.code === 'HIDDEN_CATEGORY'
                  ? 'The category is unavailable in public browsing.'
                  : 'The product cannot currently appear in this public selection.';
            return (
              <li className="break-words" key={`${issue.field}:${issue.id}`}>
                <strong>{resolve(issue) ?? issue.id}</strong> · {reason}
              </li>
            );
          })}
        </ul>
      </AlertDescription>
    </Alert>
  );
}

export function Pager({
  page,
  total,
  onPage,
  label,
}: {
  page: number;
  total: number;
  onPage: (page: number) => void;
  label: string;
}) {
  if (total <= 1 && page === 1) return null;
  return (
    <Pagination aria-label={label} className="justify-start">
      <PaginationContent className="flex-wrap gap-2">
        <PaginationItem>
          <Button
            variant="outline"
            size="sm"
            aria-label="Previous page"
            disabled={page <= 1}
            onClick={() => onPage(page - 1)}
          >
            Previous
          </Button>
        </PaginationItem>
        <PaginationItem className="text-sm font-mono tabular-nums text-muted-foreground">
          Page {page} of {Math.max(total, 1)}
        </PaginationItem>
        <PaginationItem>
          <Button
            variant="outline"
            size="sm"
            aria-label="Next page"
            disabled={page >= total}
            onClick={() => onPage(page + 1)}
          >
            Next
          </Button>
        </PaginationItem>
      </PaginationContent>
    </Pagination>
  );
}

export function RecoveryPanel<D extends MerchandisingDraftDto>({
  recovery,
  review,
  useLatest,
  reapply,
  children,
}: {
  recovery: { kind: 'stale' | 'uncertain'; latest?: D; loading?: boolean; error?: unknown };
  review: () => void;
  useLatest: () => void;
  reapply?: (() => void) | undefined;
  children?: ReactNode;
}) {
  return (
    <section
      aria-label="Save recovery"
      className="space-y-3 rounded-xl border border-warning bg-warning-subtle p-4"
    >
      <h2 className="font-semibold">
        {recovery.kind === 'stale'
          ? 'Another operator saved a newer draft'
          : 'The result of this action is unknown'}
      </h2>
      <p className="text-sm">
        Your edits are still here. Review the saved draft before sending another change.
      </p>
      {recovery.error ? <ReadError error={recovery.error} retry={review} /> : null}
      {!recovery.latest && !recovery.error ? (
        <Button variant="outline" disabled={recovery.loading} onClick={review}>
          {recovery.loading ? 'Loading latest draft…' : 'Review latest draft'}
        </Button>
      ) : null}
      {recovery.latest ? (
        <>
          <p className="text-sm">
            Latest revision{' '}
            <span className="font-mono tabular-nums">{recovery.latest.version}</span> ·{' '}
            <PublicationLabel draft={recovery.latest} />
          </p>
          {children}
          {reapply ? (
            <p className="text-sm">
              Reapplying puts your proposed changes back in the editor for review. It sends nothing
              to the server.
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={useLatest}>
              Use latest draft
            </Button>
            {reapply ? <Button onClick={reapply}>Reapply my edits</Button> : null}
          </div>
        </>
      ) : null}
    </section>
  );
}

export function OrderReview({
  latest,
  proposed,
  name,
  label = 'Products',
}: {
  latest: readonly string[];
  proposed: readonly string[];
  name: (id: string) => string;
  label?: string;
}) {
  const diff = selectionDiff(latest, proposed);
  return (
    <details className="rounded-lg border border-border bg-card p-3 text-sm">
      <summary className="cursor-pointer font-medium">
        {label} · {diff.added.length} to add, {diff.removed.length} to remove
        {diff.reordered ? ', order changed' : ''}
      </summary>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {[
          { title: 'Latest saved order', ids: latest },
          { title: 'Order after reapplying', ids: proposed },
        ].map(({ title, ids }) => (
          <div key={title} className="min-w-0">
            <p className="font-medium">{title}</p>
            {ids.length ? (
              <ol className="max-h-48 list-decimal overflow-y-auto overscroll-contain pl-5 text-muted-foreground">
                {ids.map((id) => (
                  <li key={id} className="break-words">
                    {name(id)}
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-muted-foreground">Empty</p>
            )}
          </div>
        ))}
      </div>
    </details>
  );
}
