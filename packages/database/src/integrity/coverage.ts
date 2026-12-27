import type { IntegrityCheckCoverageDto, IntegrityCheckDto } from '@maevelle/contracts';

export interface IntegrityCoverageResult {
  check_id: string;
  check_version: number;
  status: 'SUCCEEDED' | 'FAILED' | 'SKIPPED';
  last_successful_at: string | null;
}

export function summarizeIntegrityCheckCoverage(
  checks: readonly Pick<IntegrityCheckDto, 'id' | 'version' | 'name' | 'module' | 'schedule'>[],
  results: readonly IntegrityCoverageResult[],
  now: number,
): IntegrityCheckCoverageDto[] {
  const latest = new Map(results.map((result) => [result.check_id, result]));
  return checks.map((check) => {
    const result = latest.get(check.id);
    const lastSuccessfulAt = result?.last_successful_at ?? null;
    const maximumAge =
      { FREQUENT: 2, NIGHTLY: 26, MANUAL_ONLY: Infinity }[check.schedule] * 3_600_000;
    let status: IntegrityCheckCoverageDto['status'];
    if (!result) status = 'NOT_RUN';
    else if (result.check_version !== check.version) status = 'OUTDATED';
    else if (result.status === 'FAILED') status = 'FAILED';
    else if (result.status === 'SKIPPED') status = 'INTERRUPTED';
    else if (!lastSuccessfulAt || now - Date.parse(lastSuccessfulAt) > maximumAge) status = 'STALE';
    else status = 'CURRENT';
    return { checkId: check.id, name: check.name, module: check.module, status, lastSuccessfulAt };
  });
}
