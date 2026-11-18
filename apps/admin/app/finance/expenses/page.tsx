import { Suspense } from 'react';
import { ExpensesConsole } from '@/components/finance/expenses-console';
import { PageSkeleton } from '@/components/ui/page-shell';

export default function FinanceExpensesPage() {
  return (
    <Suspense fallback={<PageSkeleton variant="table" widthVariant="wide" />}>
      <ExpensesConsole />
    </Suspense>
  );
}
