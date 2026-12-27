import type { IntegrityFindingListItemDto } from '@maevelle/contracts';

export * from '@maevelle/contracts';
export * from './entity-link';

export function canPreviewIntegrityRepair(
  finding: Pick<IntegrityFindingListItemDto, 'repairability' | 'status'>,
) {
  return (
    finding.repairability === 'REBUILDABLE_PROJECTION' &&
    (finding.status === 'OPEN' ||
      finding.status === 'INVESTIGATING' ||
      finding.status === 'REPAIR_PENDING')
  );
}

export type IntegrityTab =
  'overview' | 'findings' | 'checks' | 'scans' | 'recovery' | 'operations' | 'settings';
