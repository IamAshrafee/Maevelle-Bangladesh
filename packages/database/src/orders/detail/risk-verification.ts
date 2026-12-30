import { sql, type Kysely } from 'kysely';

import type { OrderWorkspaceRisk, OrderWorkspaceVerification } from '@maevelle/contracts';

import type { DatabaseSchema } from '../../index.js';
import { listOrderVerifications } from '../verifications.js';

export async function loadOrderRiskAndVerifications(
  db: Kysely<DatabaseSchema>,
  input: { readonly organizationId: string; readonly orderId: string },
): Promise<{
  readonly risk: OrderWorkspaceRisk | null;
  readonly verifications: readonly OrderWorkspaceVerification[];
}> {
  const [riskRes, verifications] = await Promise.all([
    sql<{
      overall_risk_level: string;
      recommendation: string;
      signals: unknown;
      duplicate_orders: unknown;
      internal_history: unknown;
      provider_history: unknown;
      evaluated_at: Date | null;
    }>`
      select overall_risk_level, recommendation, signals, duplicate_orders,
             internal_history, provider_history, evaluated_at
      from orders.order_delivery_risk_evaluations
      where organization_id = ${input.organizationId} and order_id = ${input.orderId}
      limit 1
    `.execute(db),
    listOrderVerifications(db, input),
  ]);

  const row = riskRes.rows[0];
  const signals = Array.isArray(row?.signals)
    ? (row.signals as Record<string, unknown>[]).map((s) => ({
        code: String(s.code ?? 'SIGNAL'),
        severity: String(s.severity ?? 'INFO'),
        label: String(s.label ?? s.message ?? s.code ?? 'Signal'),
        ...(s.detail || s.description
          ? { detail: String(s.detail ?? s.description) }
          : {}),
      }))
    : [];
  const duplicateOrders = Array.isArray(row?.duplicate_orders)
    ? (row.duplicate_orders as Record<string, unknown>[]).map((d) => ({
        orderId: String(d.orderId ?? d.id ?? ''),
        orderNumber: String(d.orderNumber ?? ''),
        displayReference: d.displayReference ? String(d.displayReference) : null,
        status: String(d.status ?? ''),
        totalAmount: String(d.totalAmount ?? '0'),
        createdAt: String(d.createdAt ?? ''),
      }))
    : [];

  return {
    risk: row
      ? {
          overallRiskLevel: row.overall_risk_level,
          recommendation: row.recommendation,
          signalCount: signals.length,
          evaluatedAt: row.evaluated_at ? row.evaluated_at.toISOString() : null,
          signals,
          duplicateOrders,
          internalHistory:
            row.internal_history && typeof row.internal_history === 'object'
              ? (row.internal_history as Record<string, unknown>)
              : null,
          providerHistory:
            row.provider_history && typeof row.provider_history === 'object'
              ? (row.provider_history as Record<string, unknown>)
              : null,
        }
      : null,
    verifications: verifications.map((v) => ({
      id: v.id,
      actorId: v.actorId,
      actorName: v.actorName ?? null,
      verificationType: v.verificationType,
      outcome: v.outcome,
      notes: v.notes,
      createdAt: v.createdAt,
    })),
  };
}
