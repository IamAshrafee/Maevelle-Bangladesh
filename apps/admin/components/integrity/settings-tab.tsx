'use client';

import * as React from 'react';
import Link from 'next/link';
import { Bell, Calendar, Clock, ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ErrorState, LoadingState, PagePanel, PageSection } from '@/components/ui/page-shell';
import type { IntegrityCheckDto } from '@/lib/integrity/types';

const cadences = [
  { schedule: 'FREQUENT', title: 'Hourly', label: 'Every hour', icon: Clock },
  { schedule: 'NIGHTLY', title: 'Nightly', label: 'Midnight in Asia/Dhaka', icon: Calendar },
] as const;

function ScheduledChecks({ checks }: { checks: readonly IntegrityCheckDto[] }) {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      {cadences.map(({ schedule, title, label, icon: Icon }) => {
        const scheduledChecks = checks.filter((check) => check.schedule === schedule);
        return (
          <PagePanel key={schedule} className="space-y-3 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-semibold">
                <Icon aria-hidden="true" className="size-4 text-primary" />
                {title}
              </h3>
              <span className="text-xs text-muted-foreground">{label}</span>
            </div>
            {scheduledChecks.length > 0 ? (
              <ul className="divide-y divide-border border-t border-border">
                {scheduledChecks.map((check) => (
                  <li key={check.id} className="space-y-0.5 py-2">
                    <p className="text-sm font-medium">{check.name}</p>
                    <code className="break-all font-mono text-xs text-muted-foreground">
                      {check.id}
                    </code>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">No checks use this schedule.</p>
            )}
          </PagePanel>
        );
      })}
    </div>
  );
}

export function SettingsTab({
  checks,
  loading,
  unavailable,
  onRetry,
}: {
  checks: readonly IntegrityCheckDto[];
  loading: boolean;
  unavailable: boolean;
  onRetry: () => void;
}) {
  return (
    <div className="space-y-6">
      {/* 1. Scheduled Cadences Overview */}
      <PageSection
        title="Automated Integrity Scan Cadence"
        description="Checks the background worker queues automatically."
      >
        {loading ? (
          <LoadingState message="Loading scheduled checks…" />
        ) : unavailable ? (
          <ErrorState title="Could not load scheduled checks" onRetry={onRetry} />
        ) : (
          <ScheduledChecks checks={checks} />
        )}
      </PageSection>

      <PageSection title="Nightly catch-up">
        <PagePanel className="space-y-2 p-5 text-sm text-muted-foreground">
          <p>Nightly scans are due at midnight in Asia/Dhaka.</p>
          <p>
            After downtime, the worker queues the most recent due nightly scan. Each scheduled
            window can queue once.
          </p>
        </PagePanel>
      </PageSection>

      {/* 3. Alert Routing Configuration */}
      <PageSection
        title="Notification & Alert Routing"
        description="Automated alerts emitted when new critical inconsistencies are detected."
      >
        <PagePanel className="p-5 space-y-3 text-xs border-border bg-card">
          <div className="flex items-start gap-3">
            <Bell className="size-5 text-primary shrink-0 mt-0.5" />
            <div className="space-y-1.5 min-w-0">
              <h4 className="font-semibold text-foreground">Critical Finding Outbox Events</h4>
              <p className="text-muted-foreground leading-relaxed">
                When a new <strong className="text-destructive font-semibold">CRITICAL</strong>{' '}
                finding is detected, the integrity engine emits an outbox event (
                <code className="font-mono">integrity.critical_finding.detected</code>). Staff
                members possessing the <code className="font-mono">admin.integrity.view</code>{' '}
                capability receive an operational notification with a direct link to the finding.
              </p>
              <div className="pt-2">
                <Button
                  variant="outline"
                  size="sm"
                  render={
                    <Link href="/notifications?tab=rules">
                      View Dispatch Rules in Notifications Center
                      <ExternalLink className="size-3 ml-1" />
                    </Link>
                  }
                  className="h-8 text-xs cursor-pointer"
                />
              </div>
            </div>
          </div>
        </PagePanel>
      </PageSection>
    </div>
  );
}
