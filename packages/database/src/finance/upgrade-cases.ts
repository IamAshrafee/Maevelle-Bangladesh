import assert from 'node:assert/strict';
import { sql } from 'kysely';
import type { UpgradeCase } from '../upgrade-cases.js';
import { getFinanceDatabaseGuards } from './safety-status.js';

function newRelation(name: string): UpgradeCase {
  async function check(db: Parameters<UpgradeCase['before']>[0], expected: boolean) {
    const result = await sql<{
      exists: boolean;
    }>`select to_regclass(${name}) is not null as exists`.execute(db);
    assert.equal(result.rows[0]?.exists, expected, name);
  }
  return { before: (db) => check(db, false), after: (db) => check(db, true) };
}

export const financeUpgradeCases: Record<string, UpgradeCase> = {
  '3237_finance_write_guards': {
    async before(db) {
      assert.equal((await getFinanceDatabaseGuards(db)).installed, 0);
    },
    async after(db) {
      assert.equal((await getFinanceDatabaseGuards(db)).installed, 29);
    },
  },
  '3240_statement_date': {
    async before(db) {
      const result = await sql<{ count: number }>`
        select count(*)::int as count from information_schema.columns
        where table_schema='finance' and table_name='reconciliation_sessions'
          and column_name in ('statement_date','cutoff_exclusive')
      `.execute(db);
      assert.equal(result.rows[0]?.count, 0);
    },
    async after(db) {
      const result = await sql<{ count: number }>`
        select count(*)::int as count from information_schema.columns
        where table_schema='finance' and table_name='reconciliation_sessions'
          and column_name in ('statement_date','cutoff_exclusive') and is_nullable='YES'
      `.execute(db);
      assert.equal(result.rows[0]?.count, 2);
    },
  },
  '3241_transfer_reversal': newRelation('finance.finance_transfer_reversed_once'),
  '3242_bank_statements': newRelation('finance.bank_statement_lines'),
  '3243_adjustment_reversal': newRelation('finance.finance_adjustment_reversed_once'),
  '3244_general_ledger': newRelation('accounting.journals'),
  '3245_financial_evidence': {
    async before(db) {
      assert.equal((await getFinanceDatabaseGuards(db)).enforced, false);
    },
    async after(db) {
      assert.equal((await getFinanceDatabaseGuards(db)).enforced, true);
    },
  },
  '3246_pending_finance_commands': newRelation('finance.pending_admin_commands'),
  '3247_finance_recovery_review': {
    async before(db) {
      const result =
        await sql`select 1 from iam.capability_definitions where capability_code='finance.recovery.review'`.execute(
          db,
        );
      assert.equal(result.rows.length, 0);
    },
    async after(db) {
      const result =
        await sql`select 1 from iam.capability_definitions where capability_code='finance.recovery.review'`.execute(
          db,
        );
      assert.equal(result.rows.length, 1);
    },
  },
};
