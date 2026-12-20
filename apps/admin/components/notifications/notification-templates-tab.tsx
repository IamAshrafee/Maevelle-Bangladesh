'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { apiRequest } from '@/lib/api';

type CatalogEntry = {
  eventType: string;
  notificationType: string;
  audience: 'CUSTOMER' | 'STAFF';
  category: string;
};
type ExistingTemplate = {
  id: string;
  name: string;
  notification_type: string;
  channel: string;
  status: string;
  revision_number: number | null;
};
type ExistingResponse = {
  data: ExistingTemplate[];
  pagination: { page: number; pageSize: number; totalItems: number };
};

/** Cross-channel directory. Channel workspaces own authoring and delivery controls. */
export function NotificationTemplatesTab() {
  const [catalog, setCatalog] = useState<CatalogEntry[]>([]);
  const [existing, setExisting] = useState<ExistingResponse>();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const reload = useCallback(() => setRevision((value) => value + 1), []);
  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');
    void Promise.all([
      apiRequest<{ data: CatalogEntry[] }>('/admin/notifications/catalog'),
      apiRequest<ExistingResponse>(`/admin/notifications/templates?page=${page}&pageSize=20`),
    ])
      .then(([events, templates]) => {
        if (current) {
          setCatalog(events.data);
          setExisting(templates);
        }
      })
      .catch((err: unknown) => {
        if (current)
          setError(
            err instanceof Error ? err.message : 'Could not load the notification directory.',
          );
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [page, revision]);
  const filtered = catalog.filter((item) =>
    `${item.notificationType} ${item.eventType} ${item.audience}`
      .toLowerCase()
      .includes(search.toLowerCase().trim()),
  );

  return (
    <div className="space-y-6">
      <section className="rounded-lg border bg-card p-4 space-y-3">
        <h2 className="font-semibold">Where to manage templates</h2>
        <p className="text-sm text-muted-foreground">
          Email Operations contains order email versions and previews. SMS Operations contains SMS
          templates and tests. Staff inbox messages are defined by the events that create them.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button render={<Link href="/email?tab=templates" />} variant="outline">
            Email templates
          </Button>
          <Button render={<Link href="/sms?tab=templates" />} variant="outline">
            SMS templates
          </Button>
        </div>
      </section>
      {error && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/40 p-4 text-sm text-destructive"
        >
          {error}{' '}
          <Button size="sm" variant="outline" onClick={reload}>
            Try again
          </Button>
        </div>
      )}
      {loading && (
        <p className="text-sm text-muted-foreground" role="status">
          Loading notification information…
        </p>
      )}
      {!loading && !error && (
        <>
          <section className="rounded-lg border bg-card p-4 space-y-3">
            <h2 className="font-semibold">Notification event directory</h2>
            <p className="text-sm text-muted-foreground">
              These are registered events and their audiences. An event being listed does not mean a
              message is enabled or that every channel has a template.
            </p>
            <Input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search events or audience"
              aria-label="Search notification events"
            />
            {filtered.length === 0 ? (
              <p className="text-sm text-muted-foreground">No matching events.</p>
            ) : (
              <ul className="divide-y divide-border">
                {filtered.map((item, index) => (
                  <li
                    key={`${item.eventType}-${item.notificationType}-${item.audience}-${index}`}
                    className="py-3 text-sm"
                  >
                    <span className="font-medium">
                      {item.notificationType.replaceAll('_', ' ')}
                    </span>
                    <span className="ml-2 text-muted-foreground">
                      {item.audience === 'STAFF' ? 'Staff' : 'Customer'} ·{' '}
                      {item.category.toLowerCase()}
                    </span>
                    <div className="break-all font-mono text-xs text-muted-foreground">
                      {item.eventType}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="rounded-lg border bg-card p-4 space-y-3">
            <h2 className="font-semibold">Other saved notification templates</h2>
            <p className="text-sm text-muted-foreground">
              These records use the existing notification-template system. They are separate from
              order email versions; some may be used by in-app notification rules. Their presence
              alone does not confirm a customer email or SMS will use them.
            </p>
            {!existing?.data.length ? (
              <p className="text-sm text-muted-foreground">No saved records on this page.</p>
            ) : (
              <ul className="divide-y divide-border">
                {existing.data.map((item) => (
                  <li key={item.id} className="py-3 text-sm">
                    <span className="font-medium">{item.name}</span>{' '}
                    <span className="text-muted-foreground">
                      · {item.channel} · {item.status.toLowerCase()}
                      {item.revision_number ? ` · revision ${item.revision_number}` : ''}
                    </span>
                    <div className="font-mono text-xs text-muted-foreground">
                      {item.notification_type}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {existing && existing.pagination.totalItems > existing.pagination.pageSize && (
              <div className="flex items-center gap-2 text-sm">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page <= 1}
                  onClick={() => setPage(page - 1)}
                >
                  Previous
                </Button>
                <span>
                  Page {page} of{' '}
                  {Math.ceil(existing.pagination.totalItems / existing.pagination.pageSize)}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page * existing.pagination.pageSize >= existing.pagination.totalItems}
                  onClick={() => setPage(page + 1)}
                >
                  Next
                </Button>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
