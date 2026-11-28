import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';
import type { FinanceSafetyStatusDto } from '@maevelle/contracts';

export async function getFinanceDatabaseGuards(db: Kysely<DatabaseSchema>) {
  const result = await sql<{
    installed: string;
  }>`select count(*)::text as installed from pg_trigger trigger
      join pg_class relation on relation.oid=trigger.tgrelid join pg_namespace namespace on namespace.oid=relation.relnamespace
      where trigger.tgenabled in ('O','A') and not trigger.tgisinternal
      and ((namespace.nspname='finance' and ((relation.relname='finance_transactions' and trigger.tgname in ('finance_transaction_identity','finance_transaction_conservation','finance_transfer_reversal_check','finance_adjustment_reversal_check'))
        or (relation.relname='financial_accounts' and trigger.tgname='finance_account_identity')
        or (relation.relname='financial_account_entries' and trigger.tgname='finance_entry_compatible')
        or (relation.relname in ('finance_transactions','financial_account_entries','internal_transfers','cod_settlements','cod_settlement_allocations','expense_payments','expense_adjustments','expense_settlements','capital_events') and trigger.tgname in ('finance_evidence_immutable','finance_evidence_no_truncate'))
        or (relation.relname in ('internal_transfers','cod_settlements','cod_settlement_allocations','expense_payments','expense_adjustments','expense_settlements','capital_events') and trigger.tgname='finance_source_atomic')
        or (relation.relname='bank_statements' and trigger.tgname in ('finance_statement_header_guard','finance_statement_no_delete','finance_statement_no_truncate'))
        or (relation.relname='bank_statement_lines' and trigger.tgname in ('finance_statement_match','finance_statement_lines_no_delete','finance_statement_lines_no_truncate'))))
      or (namespace.nspname='accounting' and (
        (relation.relname='accounts' and trigger.tgname in ('accounting_account_history','accounting_no_truncate'))
        or (relation.relname='periods' and trigger.tgname in ('accounting_period_history','accounting_period_guard','accounting_no_truncate'))
        or (relation.relname='journals' and trigger.tgname in ('accounting_journal_history','accounting_journal_guard','accounting_journal_balanced','accounting_reversal_guard','accounting_no_truncate'))
        or (relation.relname='lines' and trigger.tgname in ('accounting_line_history','accounting_line_insert','accounting_no_truncate'))
      )))`.execute(db);
  const installed = Number(result.rows[0]?.installed ?? 0);
  return { enforced: installed === 50, expected: 50, installed };
}

export async function getFinanceSafetyStatus(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
): Promise<FinanceSafetyStatusDto> {
  const [guards, assessment, issues] = await Promise.all([
    getFinanceDatabaseGuards(db),
    sql<{
      status: 'SUCCEEDED' | 'FAILED' | 'RUNNING' | 'QUEUED' | 'NOT_RUN';
      completed_at: string | null;
      stale: boolean;
    }>`select
      case when run.status in ('QUEUED','RUNNING') then run.status when assessment.status='SUCCEEDED' then 'SUCCEEDED' when run.status in ('FAILED','PARTIAL','INTERRUPTED') then 'FAILED' when assessment.check_id is null then 'NOT_RUN' else 'FAILED' end as status,
      assessment.completed_at::text, coalesce(assessment.completed_at < now()-interval '2 hours',true) as stale
      from platform.integrity_runs run
      left join platform.integrity_run_checks assessment on assessment.run_id=run.id and assessment.check_id='finance.core' and assessment.check_version>=4
      where run.organization_id=${organizationId} and 'finance.core'=any(run.selected_check_ids)
      order by run.created_at desc,run.id desc limit 1`.execute(db),
    sql<{ count: string }>`select count(*)::text as count from platform.integrity_issues
      where organization_id=${organizationId} and check_id='finance.core' and severity='CRITICAL' and status<>'RESOLVED'`.execute(
      db,
    ),
  ]);
  return {
    checkedAt: new Date().toISOString(),
    databaseGuards: guards,
    lastCheck: assessment.rows[0]
      ? {
          status: assessment.rows[0].status,
          completedAt: assessment.rows[0].completed_at,
          stale: assessment.rows[0].stale,
        }
      : { status: 'NOT_RUN', completedAt: null, stale: true },
    unresolvedCriticalFindings: Number(issues.rows[0]?.count ?? 0),
  };
}

export async function scanFinancePostingEvidence(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
) {
  const { rows } = await sql<{
    code: string;
    entity_id: string;
    summary: string;
    entity_type: string;
  }>`
    select 'ACCOUNTING_JOURNAL_OUT_OF_BALANCE' as code,j.id as entity_id,
      'The journal is unposted, unbalanced, missing accounts, or outside its period.' as summary,
      'accounting.journal' as entity_type
    from accounting.journals j
    join accounting.periods p on p.organization_id=j.organization_id and p.id=j.period_id
    left join accounting.lines l on l.organization_id=j.organization_id and l.journal_id=j.id
    where j.organization_id=${organizationId}
    group by j.id,p.starts_on,p.ends_on
    having j.posted_at is null or count(distinct l.account_id)<2 or coalesce(sum(l.amount),0)<>0
      or j.accounting_date not between p.starts_on and p.ends_on
    union all
    select 'CLOSED_BANK_STATEMENT_DRIFT', s.id,
      'A closed bank statement differs from the ledger for account ' || s.account_id::text || '. Review the period movements.',
      'finance.bank_statement'
    from finance.bank_statements s
    cross join lateral (
      select
        coalesce(sum(e.amount_delta) filter (where t.occurred_at <
          (s.period_from::timestamp at time zone s.timezone)),0) as opening,
        coalesce(sum(e.amount_delta),0) as closing,
        count(*) filter (where t.occurred_at >= (s.period_from::timestamp at time zone s.timezone)
          and m.id is null) as unmatched_count
      from finance.financial_account_entries e
      join finance.finance_transactions t on t.organization_id=e.organization_id and t.id=e.finance_transaction_id
      left join finance.bank_statement_lines m on m.organization_id=e.organization_id and m.entry_id=e.id and m.statement_id=s.id
      where e.organization_id=s.organization_id and e.financial_account_id=s.account_id
        and t.occurred_at < ((s.period_to+1)::timestamp at time zone s.timezone)
    ) evidence
    where s.organization_id=${organizationId} and s.closed_at is not null and
      (evidence.opening<>s.opening or evidence.closing<>s.closing or evidence.unmatched_count<>0
        or exists (select 1 from finance.bank_statement_lines m where m.statement_id=s.id and m.entry_id is null))
  `.execute(db);
  return rows.map((row) => ({
    code: row.code,
    summary: row.summary,
    entityId: row.entity_id,
    entityType: row.entity_type,
  }));
}
