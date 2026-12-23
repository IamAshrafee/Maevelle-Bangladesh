import { sql, type Kysely } from 'kysely';
import type { CheckoutPlacementMethod, SwitchOrderPaymentMethodRequestDto } from '@maevelle/contracts';
import type { DatabaseSchema } from '../index.js';
import { PaymentDomainError } from '../payments.js';

export interface OrderPaymentSwitchEligibility {
  readonly eligible: boolean;
  readonly reason:
    | 'ELIGIBLE'
    | 'ORDER_NOT_FOUND'
    | 'ORDER_NOT_PENDING'
    | 'ALREADY_PAID'
    | 'ALREADY_WALLET_METHOD'
    | 'PAYMENT_METHOD_UNAVAILABLE';
  readonly orderId?: string;
  readonly currentMethod?: CheckoutPlacementMethod;
  readonly outstandingAmount?: string;
}

/**
 * Reserved read-only eligibility boundary for the upcoming Track Order prepaid
 * conversion flow (allowing customers to pay an unpaid COD order via bKash/Nagad).
 * Does NOT mutate Orders or Payment Intents yet — Track Order ownership proof
 * must wrap any future mutating switch endpoint.
 */
export async function checkOrderPaymentSwitchEligibility(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  input: SwitchOrderPaymentMethodRequestDto,
): Promise<OrderPaymentSwitchEligibility> {
  if (!['BKASH_MANUAL', 'NAGAD_MANUAL'].includes(input.targetMethod)) {
    throw new PaymentDomainError('VALIDATION_FAILED', 'Select a supported manual wallet method.');
  }

  const order = (
    await sql<{
      id: string;
      order_status: string;
      payment_method: CheckoutPlacementMethod;
      total_amount: string;
    }>`
      select id, order_status, payment_method, total_amount::text
      from orders.orders
      where organization_id=${organizationId} and order_number=${input.orderNumber.trim()}
    `.execute(db)
  ).rows[0];

  if (!order) return { eligible: false, reason: 'ORDER_NOT_FOUND' };
  if (order.order_status !== 'PENDING') {
    return {
      eligible: false,
      reason: 'ORDER_NOT_PENDING',
      orderId: order.id,
      currentMethod: order.payment_method,
    };
  }
  if (order.payment_method !== 'COD') {
    return {
      eligible: false,
      reason: 'ALREADY_WALLET_METHOD',
      orderId: order.id,
      currentMethod: order.payment_method,
    };
  }

  const paid = (
    await sql<{ collected: string }>`
      select coalesce(sum(a.amount), 0)::numeric(20,4)::text collected
      from payments.payment_allocations a
      join payments.payments p on p.organization_id=a.organization_id and p.id=a.payment_id
      where a.organization_id=${organizationId} and a.order_id=${order.id} and p.status='CONFIRMED'
    `.execute(db)
  ).rows[0]!;

  const outstandingNum = Number(order.total_amount) - Number(paid.collected);
  if (outstandingNum <= 0) {
    return {
      eligible: false,
      reason: 'ALREADY_PAID',
      orderId: order.id,
      currentMethod: order.payment_method,
      outstandingAmount: '0.0000',
    };
  }

  const activeMethod = (
    await sql<{ id: string }>`
      select id from payments.payment_methods
      where organization_id=${organizationId}
        and code=${input.targetMethod}
        and status='ACTIVE'
        and method_type='MOBILE_WALLET'
    `.execute(db)
  ).rows[0];
  if (!activeMethod) {
    return {
      eligible: false,
      reason: 'PAYMENT_METHOD_UNAVAILABLE',
      orderId: order.id,
      currentMethod: order.payment_method,
      outstandingAmount: outstandingNum.toFixed(4),
    };
  }

  return {
    eligible: true,
    reason: 'ELIGIBLE',
    orderId: order.id,
    currentMethod: order.payment_method,
    outstandingAmount: outstandingNum.toFixed(4),
  };
}
