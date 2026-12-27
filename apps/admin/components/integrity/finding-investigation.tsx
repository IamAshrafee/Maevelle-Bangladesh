import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { PagePanel } from '@/components/ui/page-shell';
import {
  canPreviewIntegrityRepair,
  resolveEntityLink,
  type IntegrityFindingDetailDto,
} from '@/lib/integrity/types';

export function FindingInvestigation({
  finding,
  canRepair,
  canViewCosting,
  onPreviewRepair,
}: {
  finding: IntegrityFindingDetailDto;
  canRepair: boolean;
  canViewCosting: boolean;
  onPreviewRepair: () => void;
}) {
  const restricted =
    finding.details.restricted || (finding.domain === 'Costing' && !canViewCosting);
  const entity = resolveEntityLink(finding.entity_type, finding.entity_id, {
    code: finding.code,
    canViewCosting,
  });
  const record =
    entity ??
    (finding.check_id === 'analytics.projection'
      ? { label: 'Organization Analytics', href: '/analytics' }
      : null);
  const rebuildable = finding.repairability === 'REBUILDABLE_PROJECTION';
  const canPreview = canRepair && canPreviewIntegrityRepair(finding);

  return (
    <div className="space-y-4">
      <PagePanel className="space-y-3 p-4">
        <h3 className="text-sm font-semibold">Affected record</h3>
        {record?.href && !restricted ? (
          <Button
            variant="outline"
            className="h-auto min-h-9 max-w-full whitespace-normal py-2 text-left"
            render={<Link href={record.href}>{record.label}</Link>}
          />
        ) : (
          <p className="break-words text-sm text-muted-foreground">
            {record?.label ?? `${finding.domain} check across this organization`}
          </p>
        )}
        {finding.entity_id && !restricted ? (
          <p className="break-all font-mono text-xs text-muted-foreground">{finding.entity_id}</p>
        ) : null}
      </PagePanel>

      <PagePanel className="space-y-3 p-4">
        <h3 className="text-sm font-semibold">Next action</h3>
        {canPreview ? (
          <Button onClick={onPreviewRepair}>Preview projection rebuild</Button>
        ) : (
          <p className="text-sm text-muted-foreground">
            {finding.status === 'REPAIRING'
              ? 'A rebuild is in progress. Check recovery history for its result.'
              : rebuildable && !canRepair
                ? 'A staff member with Integrity repair access can review this rebuild.'
                : finding.status === 'RESOLVED' || finding.status === 'ACCEPTED'
                  ? 'Review the activity and recovery history.'
                  : 'Investigate the discrepancy in its owning workspace and update the finding status as you work.'}
          </p>
        )}
      </PagePanel>

      <PagePanel className="space-y-3 p-4">
        <h3 className="text-sm font-semibold">Check evidence</h3>
        {restricted ? (
          <p className="text-sm text-muted-foreground">
            Detailed evidence requires access to the owning domain.
          </p>
        ) : (
          <dl className="grid gap-3 sm:grid-cols-2">
            <div className="min-w-0 space-y-1">
              <dt className="text-xs font-medium text-muted-foreground">Expected</dt>
              <dd className="break-words text-sm">
                {finding.details.expected ?? 'No expected value recorded'}
              </dd>
            </div>
            <div className="min-w-0 space-y-1">
              <dt className="text-xs font-medium text-muted-foreground">Observed</dt>
              <dd className="break-words text-sm">
                {finding.details.observed ?? 'No observed value recorded'}
              </dd>
            </div>
          </dl>
        )}
      </PagePanel>
    </div>
  );
}
