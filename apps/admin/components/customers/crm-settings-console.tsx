'use client';

import { useCallback, useEffect, useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import type { CustomerCustomFieldDefinitionDto } from '@maevelle/contracts';

import { fetchApiData } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { RefreshButton } from '@/components/ui/refresh-button';
import { StatusBadge } from '@/components/status-badge';
import {
  AdminPage,
  EmptyState,
  ErrorState,
  PageHeader,
  PagePanel,
  PageSection,
} from '@/components/ui/page-shell';
import { Skeleton } from '@/components/ui/skeleton';
import { useAdminCapability } from '@/components/admin-capabilities';
import { CreateCustomFieldDialog } from './create-custom-field-dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

export function CrmSettingsConsole() {
  const [fields, setFields] = useState<readonly CustomerCustomFieldDefinitionDto[]>();
  const [error, setError] = useState('');
  const [reconciling, setReconciling] = useState(false);
  const [reconciliation, setReconciliation] = useState<{
    created: number;
    alreadyReconciled: number;
    withoutIdentity: number;
  } | null>(null);

  const canManageIdentity = useAdminCapability('customers.identity.manage');
  const canManage = useAdminCapability('customers.manage');

  const load = useCallback(async () => {
    setError('');
    try {
      setFields(await fetchApiData('/admin/crm/custom-fields'));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'CRM settings could not be loaded.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function reconcile() {
    setReconciling(true);
    setError('');
    try {
      setReconciliation(
        await fetchApiData('/admin/crm/identity-links/reconciliation', { method: 'POST' }),
      );
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : 'Historical identity reconciliation failed.',
      );
    } finally {
      setReconciling(false);
    }
  }

  return (
    <AdminPage variant="wide">
      <PageHeader
        eyebrow="Customer 360"
        title="CRM settings"
        description="Govern lifecycle thresholds, custom profile attributes, and identity reconciliation behavior."
        actions={
          <div className="flex items-center gap-2">
            <RefreshButton onRefresh={() => void load()} tooltip="Refresh CRM settings" />
            {canManage && <CreateCustomFieldDialog onFieldCreated={() => void load()} />}
          </div>
        }
      />

      {error ? <ErrorState message={error} onRetry={() => void load()} /> : null}

      {/* Historical Identity Reconciliation */}
      {canManageIdentity ? (
        <PageSection
          title="Historical identity reconciliation"
          description="Idempotently imports legacy Messaging contact-to-customer projections as explicitly low-assurance links. It never upgrades assurance or overwrites an existing active link."
        >
          <PagePanel className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between p-4">
            <div>
              {reconciliation ? (
                <p className="text-sm">
                  <span className="font-mono tabular-nums font-semibold">
                    {reconciliation.created}
                  </span>{' '}
                  created ·{' '}
                  <span className="font-mono tabular-nums font-semibold">
                    {reconciliation.alreadyReconciled}
                  </span>{' '}
                  already reconciled ·{' '}
                  <span className="font-mono tabular-nums font-semibold">
                    {reconciliation.withoutIdentity}
                  </span>{' '}
                  without a provider identity
                </p>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Run after importing legacy database records that predate the CRM identity
                  authority.
                </p>
              )}
            </div>
            <Button
              variant="outline"
              size="sm"
              disabled={reconciling}
              onClick={() => void reconcile()}
              className="text-xs h-9"
            >
              {reconciling ? 'Reconciling…' : 'Run reconciliation'}
            </Button>
          </PagePanel>
        </PageSection>
      ) : null}

      {/* Custom Profile Attributes Section */}
      <PageSection
        title="Custom profile attributes"
        description="Configured customer attributes with validation schemas, type constraints, and searchable indexes."
        actions={canManage && <CreateCustomFieldDialog onFieldCreated={() => void load()} />}
      >
        {!fields ? (
          <PagePanel className="p-0 overflow-hidden" aria-busy="true">
            <Table density="compact" stickyHeader>
              <TableHeader>
                <TableRow>
                  <TableHead>Attribute Label</TableHead>
                  <TableHead>Key Identifier</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Rules</TableHead>
                  <TableHead className="text-right">Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {[1, 2, 3].map((i) => (
                  <TableRow key={i}>
                    <TableCell>
                      <Skeleton className="h-4 w-32" />
                    </TableCell>
                    <TableCell>
                      <Skeleton className="h-4 w-28" />
                    </TableCell>
                    <TableCell>
                      <Skeleton className="h-4 w-16" />
                    </TableCell>
                    <TableCell>
                      <Skeleton className="h-4 w-24" />
                    </TableCell>
                    <TableCell className="text-right">
                      <Skeleton className="h-4 w-14 ml-auto" />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </PagePanel>
        ) : fields.length === 0 ? (
          <EmptyState
            icon={SlidersHorizontal}
            title="No custom attributes configured"
            description="The standard customer profile remains available. You can add custom fields such as preferred fabric, measurements, or member tier."
            action={canManage && <CreateCustomFieldDialog onFieldCreated={() => void load()} />}
          />
        ) : (
          <PagePanel className="p-0 overflow-hidden">
            <Table density="compact" stickyHeader containerClassName="w-full">
              <TableHeader>
                <TableRow>
                  <TableHead>Attribute Label</TableHead>
                  <TableHead>Key Identifier</TableHead>
                  <TableHead>Data Type</TableHead>
                  <TableHead>Rules & Flags</TableHead>
                  <TableHead className="text-right">Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {fields.map((field) => (
                  <TableRow key={field.id} className="hover:bg-muted/40 transition-colors">
                    <TableCell className="font-semibold text-foreground">{field.label}</TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground">
                      {field.key} · v{field.schemaVersion}
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={field.valueType} tone="info" />
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {field.isRequired && (
                          <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-medium text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
                            Required
                          </span>
                        )}
                        {field.isSearchable && (
                          <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium text-blue-700 dark:bg-blue-950/50 dark:text-blue-300">
                            Searchable
                          </span>
                        )}
                        {!field.isRequired && !field.isSearchable && (
                          <span className="text-muted-foreground/60">—</span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-right">
                      <StatusBadge status={field.status} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </PagePanel>
        )}
      </PageSection>
    </AdminPage>
  );
}
