export interface FinanceSafetyStatusDto {
  readonly checkedAt: string;
  readonly databaseGuards: {
    readonly enforced: boolean;
    readonly expected: number;
    readonly installed: number;
  };
  readonly lastCheck: {
    readonly status: 'SUCCEEDED' | 'FAILED' | 'RUNNING' | 'QUEUED' | 'NOT_RUN';
    readonly completedAt: string | null;
    readonly stale: boolean;
  };
  readonly unresolvedCriticalFindings: number;
}
