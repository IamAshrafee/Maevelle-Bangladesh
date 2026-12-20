'use client';

import { useCallback, useEffect, useState } from 'react';
import type {
  NotificationEventCatalogItemDto,
  NotificationPreferenceDto,
} from '@maevelle/contracts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { apiRequest } from '@/lib/api';

interface Policy {
  notification_type: string;
  delivery_requirement: string;
  in_app_supported: boolean;
}

export function NotificationPreferencesTab() {
  const [events, setEvents] = useState<readonly NotificationEventCatalogItemDto[]>([]);
  const [policies, setPolicies] = useState<Record<string, Policy>>({});
  const [preferences, setPreferences] = useState<Record<string, boolean>>({});
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [catalog, policyResponse, saved] = await Promise.all([
        apiRequest<{ data: NotificationEventCatalogItemDto[] }>('/admin/notifications/catalog'),
        apiRequest<{ data: Policy[] }>('/admin/notifications/preferences/me/policies'),
        apiRequest<{ data: NotificationPreferenceDto[] }>('/admin/notifications/preferences/me'),
      ]);
      const unique = new Map<string, NotificationEventCatalogItemDto>();
      for (const item of catalog.data)
        if (item.audience === 'STAFF' && !unique.has(item.notificationType))
          unique.set(item.notificationType, item);
      setEvents([...unique.values()]);
      setPolicies(
        Object.fromEntries(policyResponse.data.map((policy) => [policy.notification_type, policy])),
      );
      setPreferences(
        Object.fromEntries(
          saved.data
            .filter((item) => item.channel === 'IN_APP')
            .map((item) => [item.notification_type, item.enabled]),
        ),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load preferences.');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function change(notificationType: string, enabled: boolean) {
    setSaving(notificationType);
    setError('');
    setNotice('');
    try {
      await apiRequest('/admin/notifications/preferences/me', {
        method: 'POST',
        body: JSON.stringify({ notificationType, channel: 'IN_APP', enabled }),
      });
      setPreferences((previous) => ({ ...previous, [notificationType]: enabled }));
      setNotice('Your inbox preference was saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save this preference.');
    } finally {
      setSaving(null);
    }
  }

  const filtered = events.filter((item) =>
    `${item.notificationType} ${item.eventType}`
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  );
  return (
    <section className="space-y-4">
      <div className="rounded-lg border bg-card p-4 space-y-2">
        <h2 className="font-semibold">My inbox preferences</h2>
        <p className="text-sm text-muted-foreground">
          These settings affect your own optional staff inbox alerts. Required alerts cannot be
          muted. Organization rules and your access still determine which alerts you receive.
        </p>
        <p className="text-sm text-muted-foreground">
          The staff event alerts listed here are delivered in the Admin inbox. Work-email
          preferences for these events are not available.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search staff alerts"
          aria-label="Search staff alerts"
          className="max-w-sm"
        />
        <Button variant="outline" onClick={() => void load()} disabled={loading}>
          Refresh
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="text-sm text-success">
          {notice}
        </p>
      )}
      {loading ? (
        <p role="status" className="text-sm text-muted-foreground">
          Loading preferences…
        </p>
      ) : (
        !error && (
          <div className="rounded-lg border bg-card divide-y divide-border">
            {filtered.length === 0 && (
              <p className="p-4 text-sm text-muted-foreground">No matching staff alerts.</p>
            )}
            {filtered.map((item) => {
              const policy = policies[item.notificationType];
              const required = policy?.delivery_requirement === 'REQUIRED_OPERATIONAL';
              const supported = policy?.in_app_supported === true;
              return (
                <div
                  key={item.notificationType}
                  className="flex flex-wrap items-center justify-between gap-3 p-4"
                >
                  <div>
                    <p className="text-sm font-medium">
                      {item.notificationType.replaceAll('_', ' ')}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {item.requiredCapability
                        ? `Requires ${item.requiredCapability}`
                        : 'Staff alert'}
                    </p>
                  </div>
                  {!supported ? (
                    <span className="text-sm text-muted-foreground">
                      Inbox preference unavailable
                    </span>
                  ) : required ? (
                    <span className="text-sm text-muted-foreground">Required</span>
                  ) : (
                    <Switch
                      aria-label={`Receive ${item.notificationType.replaceAll('_', ' ')} in your inbox`}
                      checked={preferences[item.notificationType] ?? true}
                      disabled={saving !== null}
                      onCheckedChange={(checked) => void change(item.notificationType, checked)}
                    />
                  )}
                </div>
              );
            })}
          </div>
        )
      )}
    </section>
  );
}
