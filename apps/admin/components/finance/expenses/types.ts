import type {
  CapitalContributorDto,
  FinanceExpenseDto,
  FinanceExpensesSummaryDto,
  FinancialAccountDto,
  PaginationDto,
} from '@maevelle/contracts';
import type { ExpenseCategoryDto } from '@/lib/finance/types';

export type ExpenseFilterStatus = 'ALL' | 'RECORDED' | 'CANCELLED';
export type ExpenseFilterPaymentState = 'ALL' | 'OUTSTANDING' | 'PAID';

export interface ExpenseFilters {
  query: string;
  status: ExpenseFilterStatus;
  paymentState: ExpenseFilterPaymentState;
  categoryId: string;
  accountId: string;
  from: string;
  to: string;
  page: number;
  pageSize: number;
}

export type ExpenseDialogState =
  | { readonly kind: 'record-expense' }
  | { readonly kind: 'pay-expense'; readonly expense: FinanceExpenseDto }
  | { readonly kind: 'batch-settlement'; readonly expenses: readonly FinanceExpenseDto[] }
  | { readonly kind: 'manage-categories' }
  | { readonly kind: 'adjust-expense'; readonly expense: FinanceExpenseDto }
  | { readonly kind: 'cancel-expense'; readonly expense: FinanceExpenseDto }
  | { readonly kind: 'edit-expense'; readonly expense: FinanceExpenseDto };

export interface ExpensesWorkspaceData {
  expenses: readonly FinanceExpenseDto[];
  pagination: PaginationDto;
  summary: FinanceExpensesSummaryDto | null;
  categories: readonly ExpenseCategoryDto[];
  accounts: readonly FinancialAccountDto[];
  contributors: readonly CapitalContributorDto[];
}
