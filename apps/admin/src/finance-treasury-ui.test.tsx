import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { FinancialAccountDto } from '@maevelle/contracts';
import { AccountsTable } from '../components/finance/accounts-table';
import { formatMoney } from '../lib/finance/types';
import { financeAmount, financeUnits } from '../lib/finance/money';

describe('Treasury money presentation', () => {
  it('preserves sub-cent values and amounts above floating point precision', () => {
    expect(formatMoney('9007199254740991.0001')).toBe('৳9,007,199,254,740,991.0001');
    expect(formatMoney('-0.0001')).toBe('৳−0.0001');
    expect(
      financeAmount(financeUnits('9007199254740991.0001') - financeUnits('9007199254740991')),
    ).toBe('0.0001');
  });

  it('shows separate currency totals instead of adding USD to BDT', () => {
    const accounts = ['BDT', 'USD'].map(
      (currency, index) =>
        ({
          id: `account-${currency}`,
          account_number: currency,
          name: `${currency} bank`,
          currency_code: currency,
          ledger_balance: index ? '20.0000' : '10.0001',
          account_type: 'BANK',
          status: 'ACTIVE',
          reference_label: null,
          version: '1',
          last_movement_at: null,
        }) satisfies FinancialAccountDto,
    );
    const html = renderToStaticMarkup(
      <AccountsTable
        initialData={{
          items: accounts,
          pagination: { page: 1, pageSize: 25, totalItems: 2, totalPages: 1 },
          summary: {
            activeCount: 2,
            totalCount: 2,
            balances: accounts.map((account) => ({
              currency: account.currency_code,
              total: account.ledger_balance,
              bank: account.ledger_balance,
              cash_and_wallet: '0',
            })),
          },
        }}
      />,
    );
    expect(html).toContain('৳10.0001');
    expect(html).toContain('USD 20');
    expect(html).not.toContain('৳30');
    expect(html).toContain('Active account balances');
  });
});
