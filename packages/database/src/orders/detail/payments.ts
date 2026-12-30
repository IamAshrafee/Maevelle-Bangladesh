import { sql, type Kysely } from 'kysely';

import type {
  OrderWorkspacePaymentMethod,
  OrderWorkspacePayments,
  OrderWorkspacePaymentStatus,
} from '@maevelle/contracts';

import type { DatabaseSchema } from '../../index.js';
import { decimal4Minor, decimal4Text } from '../types.js';

export async function loadOrderPayments(
  db: Kysely<DatabaseSchema>,
  input: {
    readonly organizationId: string;
    readonly orderId: string;
    readonly paymentMethod: OrderWorkspacePaymentMethod;
    readonly expectedAmount: string;
    readonly includeSettlements: boolean;
  },
): Promise<OrderWorkspacePayments> {
  const [intentsRes, attemptsRes, confirmedRes, refundsRes, shortfallsRes, settlementsRes] =
    await Promise.all([
      sql<{
        id: string;
        status: string;
        expected_amount: string;
        expires_at: Date | null;
        version: string;
      }>`
        select id, status, expected_amount::text, expires_at, version::text
        from payments.payment_intents
        where organization_id = ${input.organizationId} and order_id = ${input.orderId}
        order by created_at desc, id desc
        limit 5
      `.execute(db),
      sql<{
        id: string;
        payment_intent_id: string;
        method_code: string;
        method_name: string;
        customer_reference: string;
        payer_reference: string | null;
        claimed_amount: string;
        status: string;
        review_state: string | null;
        rejection_reason_code: string | null;
        reviewer_note: string | null;
        submitted_at: Date;
        resolved_at: Date | null;
        version: string;
      }>`
        select
          a.id, a.payment_intent_id,
          coalesce(pm.code, 'MANUAL') as method_code,
          coalesce(pm.name, pm.code, 'Payment') as method_name,
          a.customer_reference, a.payer_reference, a.claimed_amount::text,
          a.status, a.review_state, a.rejection_reason_code, a.reviewer_note,
          a.submitted_at, a.resolved_at, a.version::text
        from payments.payment_attempts a
        join payments.payment_intents pi
          on pi.organization_id = a.organization_id and pi.id = a.payment_intent_id
        left join payments.payment_methods pm
          on pm.organization_id = pi.organization_id and pm.id = pi.payment_method_id
        where a.organization_id = ${input.organizationId} and pi.order_id = ${input.orderId}
        order by a.submitted_at desc, a.id desc
        limit 30
      `.execute(db),
      sql<{
        id: string;
        payment_number: string;
        display_reference: string | null;
        method_name: string;
        allocated_amount: string;
        total_amount: string;
        external_reference: string | null;
        status: string;
        source_delivery_id: string | null;
        confirmed_at: Date | null;
        created_at: Date;
      }>`
        select
          p.id, p.payment_number, p.display_reference,
          coalesce(pm.name, pm.code, 'Payment') as method_name,
          alloc.amount::text as allocated_amount,
          p.amount::text as total_amount,
          p.external_reference, p.status, p.source_delivery_id::text,
          p.confirmed_at, p.created_at
        from payments.payment_allocations alloc
        join payments.payments p
          on p.organization_id = alloc.organization_id and p.id = alloc.payment_id
        left join payments.payment_methods pm
          on pm.organization_id = p.organization_id and pm.id = p.payment_method_id
        where alloc.organization_id = ${input.organizationId} and alloc.order_id = ${input.orderId}
        order by p.created_at desc, p.id desc
      `.execute(db),
      sql<{
        id: string;
        refund_number: string;
        display_reference: string | null;
        amount: string;
        status: string;
        reason_code: string;
        reason_text: string | null;
        external_reference: string | null;
        created_at: Date;
        completed_at: Date | null;
      }>`
        select id, refund_number, display_reference, amount::text, status,
               reason_code, reason_text, external_reference, created_at, completed_at
        from payments.refunds
        where organization_id = ${input.organizationId} and order_id = ${input.orderId}
        order by created_at desc, id desc
      `.execute(db),
      sql<{ id: string; amount: string; reason: string; created_at: Date }>`
        select id, amount::text, reason, created_at
        from payments.cash_shortfall_requests
        where organization_id = ${input.organizationId} and order_id = ${input.orderId}
        order by created_at desc
      `.execute(db),
      input.includeSettlements
        ? sql<{
            settlement_id: string;
            settlement_number: string;
            carrier_name: string;
            remittance_reference: string;
            allocated_amount: string;
            settled_at: Date;
          }>`
            select
              s.id as settlement_id, s.settlement_number, s.carrier_name,
              s.remittance_reference, sa.amount::text as allocated_amount, s.settled_at
            from finance.cod_settlement_allocations sa
            join finance.cod_settlements s
              on s.organization_id = sa.organization_id and s.id = sa.settlement_id
            where sa.organization_id = ${input.organizationId}
              and sa.payment_id in (
                select alloc.payment_id
                from payments.payment_allocations alloc
                where alloc.organization_id = ${input.organizationId}
                  and alloc.order_id = ${input.orderId}
              )
            order by s.settled_at desc
          `.execute(db)
        : Promise.resolve({ rows: [] }),
    ]);

  const expectedMinor = decimal4Minor(input.expectedAmount);
  const collectedMinor = confirmedRes.rows
    .filter((p) => p.status === 'CONFIRMED')
    .reduce((sum, p) => sum + decimal4Minor(p.allocated_amount), 0n);
  const refundedMinor = refundsRes.rows
    .filter((r) => r.status === 'COMPLETED')
    .reduce((sum, r) => sum + decimal4Minor(r.amount), 0n);
  const pendingMinor = attemptsRes.rows
    .filter((a) => a.status === 'PENDING_VERIFICATION')
    .reduce((sum, a) => sum + decimal4Minor(a.claimed_amount), 0n);
  const netCollectedMinor = collectedMinor - refundedMinor;
  const outstandingMinor = expectedMinor > collectedMinor ? expectedMinor - collectedMinor : 0n;
  const latestIntent = intentsRes.rows[0] ?? null;
  const hasPendingVerification = attemptsRes.rows.some((a) => a.status === 'PENDING_VERIFICATION');

  let status: OrderWorkspacePaymentStatus = 'UNPAID';
  if (refundedMinor > 0n && netCollectedMinor <= 0n) status = 'REFUNDED';
  else if (refundedMinor > 0n) status = 'PARTIALLY_REFUNDED';
  else if (collectedMinor >= expectedMinor && expectedMinor > 0n) status = 'PAID';
  else if (collectedMinor > 0n) status = 'PARTIALLY_PAID';
  else if (latestIntent?.status === 'CANCELLED') status = 'CANCELLED';
  else if (hasPendingVerification) status = 'PAYMENT_PENDING';
  else if (latestIntent?.status === 'EXPIRED') status = 'EXPIRED';
  else status = 'UNPAID';

  return {
    method: input.paymentMethod,
    status,
    expectedAmount: input.expectedAmount,
    collectedAmount: decimal4Text(collectedMinor),
    refundedAmount: decimal4Text(refundedMinor),
    netCollectedAmount: decimal4Text(netCollectedMinor > 0n ? netCollectedMinor : 0n),
    pendingVerificationAmount: decimal4Text(pendingMinor),
    outstandingAmount: decimal4Text(outstandingMinor),
    isFullyPaid: collectedMinor >= expectedMinor && expectedMinor > 0n,
    hasPendingVerification,
    activeIntent: latestIntent
      ? {
          id: latestIntent.id,
          status: latestIntent.status,
          expectedAmount: latestIntent.expected_amount,
          expiresAt: latestIntent.expires_at ? latestIntent.expires_at.toISOString() : null,
          version: Number(latestIntent.version),
        }
      : null,
    attempts: attemptsRes.rows.map((a) => ({
      id: a.id,
      intentId: a.payment_intent_id,
      paymentMethodCode: a.method_code,
      paymentMethodName: a.method_name,
      customerReference: a.customer_reference,
      payerReference: a.payer_reference,
      claimedAmount: a.claimed_amount,
      status: a.status,
      reviewState: a.review_state,
      rejectionReasonCode: a.rejection_reason_code,
      reviewerNote: a.reviewer_note,
      submittedAt: a.submitted_at.toISOString(),
      resolvedAt: a.resolved_at ? a.resolved_at.toISOString() : null,
      version: Number(a.version),
    })),
    confirmedPayments: confirmedRes.rows.map((p) => ({
      id: p.id,
      paymentNumber: p.payment_number,
      displayReference: p.display_reference,
      paymentMethodName: p.method_name,
      allocatedAmount: p.allocated_amount,
      totalPaymentAmount: p.total_amount,
      externalReference: p.external_reference,
      status: p.status,
      sourceDeliveryId: p.source_delivery_id,
      confirmedAt: p.confirmed_at ? p.confirmed_at.toISOString() : null,
      createdAt: p.created_at.toISOString(),
    })),
    refunds: refundsRes.rows.map((r) => ({
      id: r.id,
      refundNumber: r.refund_number,
      displayReference: r.display_reference,
      amount: r.amount,
      status: r.status,
      reasonCode: r.reason_code,
      reasonText: r.reason_text,
      externalReference: r.external_reference,
      createdAt: r.created_at.toISOString(),
      completedAt: r.completed_at ? r.completed_at.toISOString() : null,
    })),
    cashShortfalls: shortfallsRes.rows.map((s) => ({
      id: s.id,
      amount: s.amount,
      reason: s.reason,
      createdAt: s.created_at.toISOString(),
    })),
    codSettlements: settlementsRes.rows.map((s) => ({
      settlementId: s.settlement_id,
      settlementNumber: s.settlement_number,
      carrierName: s.carrier_name,
      remittanceReference: s.remittance_reference,
      allocatedAmount: s.allocated_amount,
      settledAt: s.settled_at.toISOString(),
    })),
  };
}
