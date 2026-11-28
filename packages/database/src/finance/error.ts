export class FinanceDomainError extends Error {
  public constructor(
    public readonly code: 'NOT_FOUND' | 'CONFLICT' | 'VALIDATION_FAILED',
    message: string,
  ) {
    super(message);
  }
}

/** Only named database guards qualify; never expose raw SQL or parameters. */
export function isFinanceWriteGuardError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === '23514' &&
    'constraint' in error &&
    typeof error.constraint === 'string' &&
    error.constraint.startsWith('finance_')
  );
}
