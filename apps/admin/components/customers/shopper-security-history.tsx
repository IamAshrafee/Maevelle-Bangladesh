'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { ShopperAccountAdminEvent, ShopperSecurityEmail } from '@maevelle/contracts';
import { Button } from '@/components/ui/button';
import { PagePanel } from '@/components/ui/page-shell';
import { StatusBadge } from '@/components/status-badge';
import { useAdminCapability } from '@/components/admin-capabilities';
import { fetchApiData } from '@/lib/api';
import { shopperDate } from './shopper-account-display';

export function ShopperSecurityHistory({
  shopperId,
  revision,
  showEvents,
}: {
  shopperId: string;
  revision: number;
  showEvents: boolean;
}) {
  const [activity, setActivity] = useState(false);
  const [page, setPage] = useState(1);
  const [more, setMore] = useState(false);
  const [events, setEvents] = useState<readonly ShopperAccountAdminEvent[]>();
  const [mail, setMail] = useState<readonly ShopperSecurityEmail[]>();
  const [error, setError] = useState('');
  const canSeeEmailOperations = useAdminCapability('notifications.view');
  useEffect(() => {
    const abort = new AbortController();
    const root = '/admin/shopper-accounts/' + shopperId;
    setError('');
    setEvents(undefined);
    setMail(undefined);
    const opts = { signal: abort.signal };
    const failure = () => {
      if (!abort.signal.aborted) setError('History could not be loaded.');
    };
    if (activity)
      void fetchApiData<ShopperAccountAdminEvent[]>(root + '/activity?page=' + page, opts)
        .then((result) => {
          if (!abort.signal.aborted) {
            setEvents(result);
            setMore(result.length === 25);
          }
        })
        .catch(failure);
    else
      void fetchApiData<{ items: ShopperSecurityEmail[]; hasMore: boolean }>(
        root + '/security-emails?page=' + page,
        opts,
      )
        .then((result) => {
          if (!abort.signal.aborted) {
            setMail(result.items);
            setMore(result.hasMore);
          }
        })
        .catch(failure);
    return () => abort.abort();
  }, [activity, page, revision, shopperId]);
  const deliveryIssue = mail?.find((item) =>
    [
      'FAILED',
      'BOUNCED',
      'COMPLAINED',
      'EXPIRED',
      'SUPPRESSED',
      'UNDELIVERABLE',
      'REJECTED',
      'UNKNOWN_PROVIDER_OUTCOME',
    ].includes(item.status),
  );
  return (
    <PagePanel className="space-y-3 p-4 sm:p-5">
      <h2 className="text-base font-semibold">
        {activity ? 'Account activity' : 'Security email'}
      </h2>
      {!activity && deliveryIssue && (
        <div
          className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-foreground"
          role="alert"
        >
          <p className="font-semibold">
            Recent email issue ({deliveryIssue.status.toLowerCase().replaceAll('_', ' ')})
          </p>
          <p className="mt-0.5 text-muted-foreground">
            {deliveryIssue.status === 'BOUNCED' || deliveryIssue.status === 'UNDELIVERABLE'
              ? 'This inbox rejected delivery. Ask the shopper to check their email spelling before resending.'
              : deliveryIssue.status === 'COMPLAINED'
                ? 'This email was marked as spam by the recipient. Confirm before sending another message.'
                : 'Delivery did not succeed. Review Email Operations for provider details.'}
          </p>
        </div>
      )}
      {showEvents && (
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            setActivity((value) => !value);
            setPage(1);
          }}
        >
          {activity ? 'View security email' : 'View account activity'}
        </Button>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {!events && !mail && !error && (
        <p role="status" className="text-sm">
          Loading history…
        </p>
      )}
      {(events?.length === 0 || mail?.length === 0) && (
        <p className="text-sm text-muted-foreground">No records on this page.</p>
      )}
      {events && (
        <ul className="divide-y">
          {events.map((event) => (
            <li className="py-2 text-sm" key={event.id}>
              <p>
                {event.action.toLowerCase().replaceAll('_', ' ')}
                {event.actorName ? ' · ' + event.actorName : ''}
              </p>
              {event.reason && <p className="break-words text-muted-foreground">{event.reason}</p>}
              <p className="font-mono text-xs tabular-nums">{shopperDate(event.createdAt)}</p>
            </li>
          ))}
        </ul>
      )}
      {mail && (
        <ul className="divide-y">
          {mail.map((item) => (
            <li className="py-2 text-sm" key={item.id}>
              <p className="font-medium">
                {item.type
                  .replace(/^SHOPPER_/, '')
                  .toLowerCase()
                  .replaceAll('_', ' ')}
              </p>
              <p className="break-all text-muted-foreground">{item.recipient}</p>
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={item.status} />
                <time className="font-mono text-xs tabular-nums">
                  {shopperDate(item.createdAt)}
                </time>
              </div>
              {item.failureCode && (
                <p className="text-xs text-muted-foreground">
                  {item.failureCode.toLowerCase().replaceAll('_', ' ')}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {page > 1 && (
          <Button size="sm" variant="outline" onClick={() => setPage((value) => value - 1)}>
            Previous
          </Button>
        )}
        {more && (events || mail) && (
          <Button size="sm" variant="outline" onClick={() => setPage((value) => value + 1)}>
            Next
          </Button>
        )}
        {canSeeEmailOperations && !activity && (
          <Link className="text-sm underline" href={'/email?tab=activity&sourceId=' + shopperId}>
            Email Operations
          </Link>
        )}
      </div>
    </PagePanel>
  );
}
