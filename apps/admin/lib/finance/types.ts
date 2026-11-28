import type {
  FinanceCodSettlementDto,
  FinanceExpenseDto,
  FinanceLedgerEntryDto,
  FinanceOverviewDto,
  FinanceReconciliationDto,
  FinanceReconciliationPageDto,
  FinanceTrendsDto,
  FinancialAccountDto,
  OutstandingCodSettlementPaymentDto,
  OutstandingCodSettlementPageDto,
  PaginatedResultDto,
} from '@maevelle/contracts';
import { presentMoney } from '@maevelle/contracts';

export type FinanceSection =
  | 'overview'
  | 'accounts'
  | 'expenses'
  | 'movements'
  | 'transfers'
  | 'cod-settlements'
  | 'reconciliation';

export interface ExpenseCategoryDto {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly classification: string;
  readonly status: string;
}

export interface FinanceWorkspaceData {
  readonly accounts: readonly FinancialAccountDto[];
  readonly expenses: readonly FinanceExpenseDto[];
  readonly expensePagination: PaginatedResultDto<FinanceExpenseDto>['pagination'];
  readonly ledger: readonly FinanceLedgerEntryDto[];
  readonly ledgerPagination: PaginatedResultDto<FinanceLedgerEntryDto>['pagination'];
  readonly categories: readonly ExpenseCategoryDto[];
  readonly reconciliations: readonly FinanceReconciliationDto[];
  readonly reconciliationPagination: FinanceReconciliationPageDto['pagination'];
  readonly outstandingCodPayments: readonly OutstandingCodSettlementPaymentDto[];
  readonly outstandingCodPage: OutstandingCodSettlementPageDto;
  readonly codSettlements: PaginatedResultDto<FinanceCodSettlementDto>;
  readonly overview: FinanceOverviewDto | null;
  readonly trends: FinanceTrendsDto | null;
}

export const emptyFinanceWorkspace: FinanceWorkspaceData = {
  accounts: [],
  expenses: [],
  expensePagination: { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 },
  ledger: [],
  ledgerPagination: { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 },
  categories: [],
  reconciliations: [],
  reconciliationPagination: { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 },
  outstandingCodPayments: [],
  outstandingCodPage: {
    items: [],
    pagination: { page: 1, pageSize: 100, totalItems: 0, totalPages: 0 },
    totals: [],
    readyCount: 0,
    blockedCount: 0,
  },
  codSettlements: {
    items: [],
    pagination: { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 },
  },
  overview: null,
  trends: null,
};

export function formatMoney(amount: string | number, currency = 'BDT'): string {
  return presentMoney(String(amount), { currency }).text;
}

export function formatFinanceDate(value: string, withTime = false): string {
  return new Intl.DateTimeFormat('en-BD', {
    dateStyle: 'medium',
    ...(withTime ? { timeStyle: 'short' as const } : {}),
  }).format(new Date(value));
}

export function humanizeFinanceCode(value: string): string {
  return value
    .toLocaleLowerCase()
    .replaceAll('_', ' ')
    .replace(/^\w/, (letter) => letter.toUpperCase());
}
