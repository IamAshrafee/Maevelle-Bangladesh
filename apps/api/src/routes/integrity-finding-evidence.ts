import type { IntegrityFindingListItemDto } from '@maevelle/contracts';
import type { AdminContextRecord } from '@maevelle/database/platform';
import { locationScopeIds } from '../authorization/location-scope.js';

function financeEvidenceCapability(finding: IntegrityFindingListItemDto) {
  if (finding.entity_type === 'accounting.journal') return 'finance.accounting.view';
  if (finding.code.startsWith('EXPENSE_')) return 'finance.expenses.view';
  if (finding.code.startsWith('COD_')) return 'finance.cod_settlements.view';
  return 'finance.accounts.view';
}

export function presentIntegrityFinding<T extends IntegrityFindingListItemDto>(
  finding: T,
  active: AdminContextRecord,
) {
  const capability =
    finding.domain === 'Finance'
      ? financeEvidenceCapability(finding)
      : finding.domain === 'Costing'
        ? 'costing.view'
        : null;
  const hasScopedCostingAccess =
    capability === 'costing.view' && locationScopeIds(active, capability) !== undefined;
  if (!capability || (active.capabilities.includes(capability) && !hasScopedCostingAccess))
    return finding;
  return { ...finding, details: { restricted: true } };
}
