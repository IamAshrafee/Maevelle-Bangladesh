import { sql, type Kysely } from 'kysely';

import type { DatabaseSchema } from '../index.js';
import { appendAuditEvent, claimIdempotencyRecord, IdempotencyKeyReuseError } from '../platform.js';
import { PaymentDomainError, reviseOpenPaymentIntentForOrder } from '../payments.js';
import { ensureAddress } from './checkout.js';
import { resolveDeliveryQuote } from './delivery-pricing.js';
import { normalizeBanglaDigits, normalizeManualOrderPhone } from './manual-queries.js';
import { orderView } from './queries.js';
import {
  decimal4Minor,
  decimal4Text,
  decimalPattern,
  OrderDomainError,
  type CheckoutAddressInput,
  type OrderDeliveryMethodCode,
  type OrderView,
} from './types.js';

export interface ConvertOrderDeliveryMethodInput {
  readonly organizationId: string;
  readonly actorId: string;
  readonly orderId: string;
  readonly expectedVersion: number;
  readonly targetMethod: OrderDeliveryMethodCode;
  readonly reason: string;
  readonly pickupLocationId?: string | undefined;
  readonly pickupDetails?:
    | {
        readonly addressOverride?: string | null | undefined;
        readonly instructions?: string | null | undefined;
        readonly recipientName?: string | null | undefined;
        readonly recipientPhone?: string | null | undefined;
      }
    | undefined;
  readonly paidDeliveryHandling?: 'REFUND_DELIVERY_FEE' | 'KEEP_CHARGED' | undefined;
  readonly deliveryAddress?: CheckoutAddressInput | undefined;
  readonly deliveryAmount?: string | undefined;
  readonly idempotencyKey: string;
}

export interface UpdateOrderPickupDetailsInput {
  readonly organizationId: string;
  readonly actorId: string;
  readonly orderId: string;
  readonly expectedVersion: number;
  readonly pickupLocationId?: string | undefined;
  readonly addressOverride?: string | null | undefined;
  readonly instructions?: string | null | undefined;
  readonly recipientName?: string | null | undefined;
  readonly recipientPhone?: string | null | undefined;
}

/**
 * Safely converts an order between HOME_DELIVERY and CUSTOMER_PICKUP before
 * courier booking/handover or physical dispatch, reconciling totals, payment
 * intents, optional delivery-fee refunds, and pre-handover delivery records.
 */
export async function convertOrderDeliveryMethod(
  db: Kysely<DatabaseSchema>,
  input: ConvertOrderDeliveryMethodInput,
): Promise<{ order: OrderView; refundId: string | null }> {
  const reason = input.reason.trim();
  if (!reason) {
    throw new OrderDomainError(
      'VALIDATION_FAILED',
      'A reason is required to convert the delivery method.',
    );
  }
  const deliveryAmountRaw = input.deliveryAmount?.trim();
  if (deliveryAmountRaw && !decimalPattern.test(deliveryAmountRaw)) {
    throw new OrderDomainError(
      'VALIDATION_FAILED',
      'Delivery amount must be a non-negative decimal.',
    );
  }
  if (input.targetMethod === 'HOME_DELIVERY') {
    if (!input.deliveryAddress) {
      throw new OrderDomainError(
        'VALIDATION_FAILED',
        'A delivery address is required when converting to Home Delivery.',
      );
    }
    ensureAddress(input.deliveryAddress);
  }

  return db.transaction().execute(async (transaction) => {
    let recordId: string;
    try {
      const claim = await claimIdempotencyRecord(transaction, {
        organizationId: input.organizationId,
        principalType: 'USER',
        principalId: input.actorId,
        operationType: 'orders.convert-delivery-method',
        idempotencyKey: input.idempotencyKey,
        requestFingerprint: JSON.stringify({
          orderId: input.orderId,
          expectedVersion: input.expectedVersion,
          targetMethod: input.targetMethod,
          pickupLocationId: input.pickupLocationId ?? null,
          paidDeliveryHandling: input.paidDeliveryHandling ?? null,
          deliveryAmount: deliveryAmountRaw ?? null,
          reason,
        }),
      });
      if (!claim.created) {
        if (claim.status === 'SUCCEEDED') {
          const safe = (
            await sql<{ safe_response: { refundId?: string | null } | null }>`
              select safe_response from platform.idempotency_records where id = ${claim.id}
            `.execute(transaction)
          ).rows[0]?.safe_response;
          return {
            order: await orderView(transaction, input.orderId),
            refundId: safe?.refundId ?? null,
          };
        }
        throw new OrderDomainError(
          'IDEMPOTENCY_CONFLICT',
          'This delivery method conversion is already in progress.',
        );
      }
      recordId = claim.id;
    } catch (error) {
      if (error instanceof IdempotencyKeyReuseError) {
        throw new OrderDomainError('IDEMPOTENCY_CONFLICT', error.message);
      }
      throw error;
    }

    const orderRow = (
      await sql<{
        id: string;
        order_number: string;
        order_status: string;
        delivery_method_code: OrderDeliveryMethodCode;
        pickup_location_id: string | null;
        payment_method: string;
        currency_code: string;
        subtotal_amount: string;
        discount_amount: string;
        delivery_amount: string;
        tax_amount: string;
        payment_fee_amount: string;
        rounding_adjustment: string;
        total_amount: string;
        version: string;
      }>`
        select id, order_number, order_status, delivery_method_code, pickup_location_id::text,
          payment_method, currency_code,
          subtotal_amount::text, discount_amount::text, delivery_amount::text,
          tax_amount::text, payment_fee_amount::text, rounding_adjustment::text,
          total_amount::text, version::text
        from orders.orders
        where organization_id = ${input.organizationId} and id = ${input.orderId}
        for update
      `.execute(transaction)
    ).rows[0];
    if (!orderRow) throw new OrderDomainError('NOT_FOUND', 'Order was not found.');
    if (Number(orderRow.version) !== input.expectedVersion) {
      throw new OrderDomainError(
        'STALE_VERSION',
        'Order has changed; reload before converting its delivery method.',
      );
    }
    if (!['PENDING', 'CONFIRMED', 'ON_HOLD'].includes(orderRow.order_status)) {
      throw new OrderDomainError(
        'INVALID_TRANSITION',
        'Delivery method can only be changed while the order is Pending, Confirmed, or On Hold.',
      );
    }
    if (orderRow.delivery_method_code === input.targetMethod) {
      throw new OrderDomainError(
        'VALIDATION_FAILED',
        `Order is already configured as ${input.targetMethod === 'CUSTOMER_PICKUP' ? 'Customer Pickup' : 'Home Delivery'}.`,
      );
    }

    const blockingDelivery = (
      await sql<{ id: string; operational_status: string }>`
        select id, operational_status
        from delivery.deliveries
        where organization_id = ${input.organizationId}
          and order_id = ${input.orderId}
          and operational_status in ('BOOKING', 'BOOKED', 'HANDED_OVER', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED')
        limit 1
        for update
      `.execute(transaction)
    ).rows[0];
    if (blockingDelivery) {
      throw new OrderDomainError(
        'INVALID_TRANSITION',
        'Cancel any active courier booking before changing the delivery method. Dispatched or delivered orders cannot be converted.',
      );
    }

    const payments = (
      await sql<{
        payment_id: string;
        payment_method_id: string;
        currency_code: string;
        allocated_amount: string;
      }>`
        select p.id as payment_id, p.payment_method_id, p.currency_code, a.amount::text as allocated_amount
        from payments.payment_allocations a
        join payments.payments p
          on p.organization_id = a.organization_id and p.id = a.payment_id
        where a.organization_id = ${input.organizationId}
          and a.order_id = ${input.orderId}
          and p.status = 'CONFIRMED'
        order by p.created_at desc, p.id desc
        for update of p
      `.execute(transaction)
    ).rows;
    const collectedMinor = payments.reduce((sum, p) => sum + decimal4Minor(p.allocated_amount), 0n);

    const pendingAttempt = (
      await sql<{ exists: boolean }>`
        select exists (
          select 1 from payments.payment_attempts attempt
          join payments.payment_intents intent
            on intent.organization_id = attempt.organization_id
            and intent.id = attempt.payment_intent_id
          where intent.organization_id = ${input.organizationId}
            and intent.order_id = ${input.orderId}
            and attempt.status = 'PENDING_VERIFICATION'
        ) as exists
      `.execute(transaction)
    ).rows[0]?.exists;

    const previousDeliveryMinor = decimal4Minor(orderRow.delivery_amount);
    let nextDeliveryMinor = previousDeliveryMinor;
    let nextPricingSnapshot: {
      ruleId: string | null;
      ruleName: string;
      countryCode: string;
      geographyNodeId: string | null;
      pricingSource: 'RULE' | 'MANUAL_OVERRIDE';
      overrideReason: string | null;
    } | null = null;
    let nextDeliveryAddressSnapshot: {
      recipientName: string;
      phone: string;
      addressSnapshot: Record<string, unknown>;
    } | null = null;
    let pickupLocationId: string | null = null;
    let pickupAddressOverride: string | null = null;
    let pickupInstructions: string | null = null;
    let pickupRecipientName: string | null = null;
    let pickupRecipientPhone: string | null = null;
    let paymentHandling: 'NONE' | 'INTENT_REVISED' | 'REFUND_DELIVERY_FEE' | 'KEEP_CHARGED' =
      'NONE';
    let refundId: string | null = null;

    if (input.targetMethod === 'CUSTOMER_PICKUP') {
      // Infer location from existing fulfillment or reservation if caller didn't pass one.
      let resolvedLocationId = input.pickupLocationId?.trim() || null;
      if (!resolvedLocationId) {
        const inferred = (
          await sql<{ location_id: string }>`
            select coalesce(
              (select f.location_id from fulfillment.fulfillments f
                where f.organization_id = ${input.organizationId} and f.order_id = ${input.orderId} and f.status <> 'CANCELLED'
                order by f.created_at desc limit 1),
              (select a.location_id from orders.order_inventory_reservations bridge
                join inventory.inventory_reservation_allocations a on a.reservation_id = bridge.reservation_id
                where bridge.organization_id = ${input.organizationId} and bridge.order_id = ${input.orderId}
                limit 1)
            ) as location_id
          `.execute(transaction)
        ).rows[0]?.location_id;
        resolvedLocationId = inferred ?? null;
      }
      if (!resolvedLocationId) {
        throw new OrderDomainError(
          'VALIDATION_FAILED',
          'A pickup location must be selected when converting to Customer Pickup.',
        );
      }
      const validLoc = (
        await sql<{ id: string; name: string; address_json: unknown }>`
          select loc.id, loc.name, loc.address_json from warehouse.locations loc
          join warehouse.location_capabilities cap
            on cap.location_id = loc.id and cap.organization_id = loc.organization_id
            and cap.capability_code = 'CUSTOMER_PICKUP'
          where loc.organization_id = ${input.organizationId}
            and loc.id = ${resolvedLocationId}::uuid
            and loc.status = 'ACTIVE'
        `.execute(transaction)
      ).rows[0];
      if (!validLoc) {
        throw new OrderDomainError(
          'VALIDATION_FAILED',
          'Selected pickup location is not active or does not have CUSTOMER_PICKUP capability enabled.',
        );
      }
      pickupLocationId = validLoc.id;
      pickupAddressOverride = input.pickupDetails?.addressOverride?.trim() || null;
      pickupInstructions = input.pickupDetails?.instructions?.trim() || null;
      pickupRecipientName = input.pickupDetails?.recipientName?.trim() || null;
      pickupRecipientPhone = input.pickupDetails?.recipientPhone?.trim()
        ? normalizeBanglaDigits(input.pickupDetails.recipientPhone.trim())
        : null;
      const locAddress =
        validLoc.address_json && typeof validLoc.address_json === 'object'
          ? (validLoc.address_json as Record<string, unknown>)
          : null;
      const fallbackLocLine = [
        locAddress?.addressLine1 ?? locAddress?.address_line_1,
        locAddress?.area,
        locAddress?.city,
      ]
        .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
        .join(', ');
      nextDeliveryAddressSnapshot = {
        recipientName: pickupRecipientName || 'Customer pickup',
        phone: pickupRecipientPhone || '',
        addressSnapshot: {
          addressLine1: pickupAddressOverride || fallbackLocLine || validLoc.name,
          countryCode: 'BD',
        },
      };
      nextPricingSnapshot = {
        ruleId: null,
        ruleName: 'Customer pickup',
        countryCode: 'BD',
        geographyNodeId: null,
        pricingSource: 'RULE',
        overrideReason: null,
      };
      if (pickupRecipientPhone) {
        try {
          normalizeManualOrderPhone(pickupRecipientPhone);
        } catch {
          throw new OrderDomainError(
            'VALIDATION_FAILED',
            'Pickup recipient phone number is not valid.',
          );
        }
      }

      if (collectedMinor > 0n && previousDeliveryMinor > 0n) {
        if (!input.paidDeliveryHandling) {
          throw new OrderDomainError(
            'VALIDATION_FAILED',
            'Choose how to handle the already-paid delivery fee (refund delivery fee or keep charged).',
          );
        }
        if (input.paidDeliveryHandling === 'REFUND_DELIVERY_FEE') {
          nextDeliveryMinor = 0n;
          const primaryPayment = payments[0]!;
          const committed = (
            await sql<{ amount: string }>`
              select coalesce(sum(ra.amount), 0)::text as amount
              from payments.refunds r
              join payments.refund_allocations ra
                on ra.organization_id = r.organization_id and ra.refund_id = r.id
                and ra.component_type <> 'UNALLOCATED_RECEIPT'
              where r.organization_id = ${input.organizationId}
                and r.payment_id = ${primaryPayment.payment_id}
                and r.status in ('REQUESTED', 'PROCESSING', 'UNKNOWN_EXTERNAL_OUTCOME', 'COMPLETED')
            `.execute(transaction)
          ).rows[0]?.amount ?? '0';
          const refundableMinor =
            decimal4Minor(primaryPayment.allocated_amount) - decimal4Minor(committed);
          const refundMinor =
            refundableMinor >= previousDeliveryMinor ? previousDeliveryMinor : refundableMinor;
          if (refundMinor <= 0n) {
            throw new OrderDomainError(
              'INVALID_TRANSITION',
              'No refundable balance remains on the payment to refund the delivery fee.',
            );
          }
          const createdRefund = (
            await sql<{ id: string }>`
              insert into payments.refunds (
                organization_id, refund_number, order_id, payment_id, payment_method_id,
                currency_code, amount, reason_code, reason_text, requested_by_actor_id
              ) values (
                ${input.organizationId}, 'RFD-' || upper(replace(uuidv7()::text, '-', '')),
                ${input.orderId}, ${primaryPayment.payment_id}, ${primaryPayment.payment_method_id},
                ${primaryPayment.currency_code}, ${decimal4Text(refundMinor)}::numeric,
                'DELIVERY_FEE_WAIVED', ${`Converted to Customer Pickup: ${reason}`}, ${input.actorId}
              ) returning id
            `.execute(transaction)
          ).rows[0]!;
          refundId = createdRefund.id;
          await sql`
            insert into payments.refund_allocations (organization_id, refund_id, component_type, amount)
            values (${input.organizationId}, ${refundId}::uuid, 'ORDER_DELIVERY_FEE', ${decimal4Text(refundMinor)}::numeric)
          `.execute(transaction);
          await appendAuditEvent(transaction, {
            organizationId: input.organizationId,
            actorType: 'USER',
            actorId: input.actorId,
            action: 'payments.refund.created_for_pickup_conversion',
            targetType: 'payments.refund',
            targetId: refundId,
            reason,
            metadata: {
              orderId: input.orderId,
              paymentId: primaryPayment.payment_id,
              amount: decimal4Text(refundMinor),
            },
          });
          await sql`
            insert into platform.outbox_events (
              organization_id, event_type, event_version, aggregate_type, aggregate_id, aggregate_version, payload, occurred_at
            ) values (
              ${input.organizationId}, 'payments.refund.created', 1, 'payments.refund', ${refundId}, 1,
              ${JSON.stringify({ refundId, paymentId: primaryPayment.payment_id, orderId: input.orderId, source: 'PICKUP_CONVERSION' })}::jsonb, now()
            )
          `.execute(transaction);
          paymentHandling = 'REFUND_DELIVERY_FEE';
        } else {
          // Keep the already-paid delivery charge intact so financial totals stay honest.
          nextDeliveryMinor = previousDeliveryMinor;
          paymentHandling = 'KEEP_CHARGED';
          nextPricingSnapshot = null;
        }
      } else {
        if (pendingAttempt && previousDeliveryMinor > 0n) {
          throw new OrderDomainError(
            'INVALID_TRANSITION',
            'Cannot reduce delivery fee while a manual payment verification is pending review.',
          );
        }
        nextDeliveryMinor = 0n;
      }
    } else {
      // Converting CUSTOMER_PICKUP -> HOME_DELIVERY
      const addr = input.deliveryAddress!;
      const normalizedPhone = normalizeBanglaDigits(addr.phone.trim());
      normalizeManualOrderPhone(normalizedPhone);
      if (deliveryAmountRaw !== undefined && deliveryAmountRaw !== '') {
        nextDeliveryMinor = decimal4Minor(deliveryAmountRaw);
        nextPricingSnapshot = {
          ruleId: null,
          ruleName: 'Manual delivery charge',
          countryCode: addr.countryCode,
          geographyNodeId: addr.geographyNodeId ?? null,
          pricingSource: 'MANUAL_OVERRIDE',
          overrideReason: reason,
        };
      } else {
        const quote = await resolveDeliveryQuote(transaction, {
          organizationId: input.organizationId,
          currency: orderRow.currency_code,
          countryCode: addr.countryCode,
          ...(addr.geographyNodeId ? { geographyNodeId: addr.geographyNodeId } : {}),
        });
        nextDeliveryMinor = decimal4Minor(quote.amount);
        nextPricingSnapshot = {
          ruleId: quote.ruleId,
          ruleName: quote.ruleName,
          countryCode: addr.countryCode,
          geographyNodeId: addr.geographyNodeId ?? null,
          pricingSource: 'RULE',
          overrideReason: null,
        };
      }

      if (collectedMinor > 0n && nextDeliveryMinor > previousDeliveryMinor) {
        throw new OrderDomainError(
          'INVALID_TRANSITION',
          'Cannot add a delivery charge to an already-paid pickup order. Set delivery charge to 0 or handle the extra shipping payment separately.',
        );
      }

      nextDeliveryAddressSnapshot = {
        recipientName: addr.recipientName.trim(),
        phone: normalizedPhone,
        addressSnapshot: {
          addressLine1: addr.addressLine1.trim(),
          addressLine2: addr.addressLine2?.trim() || null,
          area: addr.area?.trim() || null,
          city: addr.city?.trim() || null,
          district: addr.district?.trim() || null,
          postalCode: addr.postalCode?.trim() || null,
          countryCode: addr.countryCode,
        },
      };

      if (pendingAttempt && nextDeliveryMinor !== previousDeliveryMinor) {
        throw new OrderDomainError(
          'INVALID_TRANSITION',
          'Cannot change delivery fee while a manual payment verification is pending review.',
        );
      }

      const existingAddr = (
        await sql<{ id: string }>`
          select id from orders.order_addresses
          where organization_id = ${input.organizationId}
            and order_id = ${input.orderId}
            and address_type = 'DELIVERY'
          limit 1
        `.execute(transaction)
      ).rows[0];
      if (existingAddr) {
        await sql`
          update orders.order_addresses
          set recipient_name = ${addr.recipientName.trim()},
              phone = ${normalizedPhone},
              address_line_1 = ${addr.addressLine1.trim()},
              address_line_2 = ${addr.addressLine2?.trim() || null},
              geography_node_id = ${addr.geographyNodeId ?? null},
              area = ${addr.area?.trim() || null},
              city = ${addr.city?.trim() || null},
              district = ${addr.district?.trim() || null},
              postal_code = ${addr.postalCode?.trim() || null},
              country_code = ${addr.countryCode}
          where id = ${existingAddr.id}
        `.execute(transaction);
      } else {
        await sql`
          insert into orders.order_addresses (
            organization_id, order_id, address_type, geography_node_id,
            recipient_name, phone, address_line_1, address_line_2,
            area, city, district, postal_code, country_code
          ) values (
            ${input.organizationId}, ${input.orderId}, 'DELIVERY', ${addr.geographyNodeId ?? null},
            ${addr.recipientName.trim()}, ${normalizedPhone}, ${addr.addressLine1.trim()},
            ${addr.addressLine2?.trim() || null}, ${addr.area?.trim() || null},
            ${addr.city?.trim() || null}, ${addr.district?.trim() || null},
            ${addr.postalCode?.trim() || null}, ${addr.countryCode}
          )
        `.execute(transaction);
      }
    }

    const nextTotalMinor =
      decimal4Minor(orderRow.subtotal_amount) -
      decimal4Minor(orderRow.discount_amount) +
      nextDeliveryMinor +
      decimal4Minor(orderRow.tax_amount) +
      decimal4Minor(orderRow.payment_fee_amount) +
      decimal4Minor(orderRow.rounding_adjustment);

    if (collectedMinor === 0n && !pendingAttempt && nextDeliveryMinor !== previousDeliveryMinor) {
      try {
        await reviseOpenPaymentIntentForOrder(transaction, {
          organizationId: input.organizationId,
          orderId: input.orderId,
          expectedAmount: decimal4Text(nextTotalMinor),
        });
        paymentHandling = 'INTENT_REVISED';
      } catch (error) {
        if (error instanceof PaymentDomainError) {
          throw new OrderDomainError('INVALID_TRANSITION', error.message);
        }
        throw error;
      }
    }

    await sql`
      update orders.orders
      set delivery_method_code = ${input.targetMethod},
          pickup_location_id = ${pickupLocationId}::uuid,
          pickup_address_override = ${pickupAddressOverride},
          pickup_instructions = ${pickupInstructions},
          pickup_recipient_name = ${pickupRecipientName},
          pickup_recipient_phone = ${pickupRecipientPhone},
          delivery_amount = ${decimal4Text(nextDeliveryMinor)}::numeric,
          total_amount = ${decimal4Text(nextTotalMinor)}::numeric,
          version = version + 1,
          updated_at = now()
      where organization_id = ${input.organizationId} and id = ${input.orderId}
    `.execute(transaction);

    if (nextPricingSnapshot) {
      await sql`
        insert into orders.order_delivery_pricing_snapshots (
          order_id, organization_id, delivery_pricing_rule_id, rule_name_snapshot,
          country_code_snapshot, geography_node_id, amount, currency_code, pricing_source, override_reason
        ) values (
          ${input.orderId}, ${input.organizationId},
          ${nextPricingSnapshot.ruleId}, ${nextPricingSnapshot.ruleName},
          ${nextPricingSnapshot.countryCode}, ${nextPricingSnapshot.geographyNodeId},
          ${decimal4Text(nextDeliveryMinor)}::numeric, ${orderRow.currency_code},
          ${nextPricingSnapshot.pricingSource}, ${nextPricingSnapshot.overrideReason}
        )
        on conflict (order_id) do update set
          delivery_pricing_rule_id = excluded.delivery_pricing_rule_id,
          rule_name_snapshot = excluded.rule_name_snapshot,
          country_code_snapshot = excluded.country_code_snapshot,
          geography_node_id = excluded.geography_node_id,
          amount = excluded.amount,
          currency_code = excluded.currency_code,
          pricing_source = excluded.pricing_source,
          override_reason = excluded.override_reason
      `.execute(transaction);
    }

    // Update any pre-handover delivery row, address snapshot, and COD instruction atomically.
    if (input.targetMethod === 'CUSTOMER_PICKUP') {
      await sql`
        insert into delivery.delivery_methods (
          organization_id, code, name, method_type, status, customer_visibility
        ) values (
          ${input.organizationId}, 'CUSTOMER_PICKUP', 'Customer pickup', 'CUSTOMER_PICKUP', 'ACTIVE', false
        )
        on conflict (organization_id, code) do nothing
      `.execute(transaction);
    }
    const targetDeliveryMethod = (
      await sql<{ id: string }>`
        select id from delivery.delivery_methods
        where organization_id = ${input.organizationId}
          and code = ${input.targetMethod}
          and status = 'ACTIVE'
        limit 1
      `.execute(transaction)
    ).rows[0];
    if (targetDeliveryMethod) {
      const nextStatus = input.targetMethod === 'CUSTOMER_PICKUP' ? 'READY_FOR_PICKUP' : 'READY';
      const updatedDeliveries = await sql<{ id: string }>`
        update delivery.deliveries
        set delivery_method_id = ${targetDeliveryMethod.id},
            operational_status = ${nextStatus},
            pickup_ready_at = case when ${input.targetMethod === 'CUSTOMER_PICKUP'} then coalesce(pickup_ready_at, now()) else null end,
            address_snapshot = coalesce(${nextDeliveryAddressSnapshot ? JSON.stringify(nextDeliveryAddressSnapshot.addressSnapshot) : null}::jsonb, address_snapshot),
            recipient_name = coalesce(nullif(${nextDeliveryAddressSnapshot?.recipientName ?? ''}, ''), recipient_name),
            recipient_phone = coalesce(nullif(${nextDeliveryAddressSnapshot?.phone ?? ''}, ''), recipient_phone),
            cod_expected_amount = case when cod_required then greatest(${decimal4Text(nextTotalMinor)}::numeric - ${decimal4Text(collectedMinor)}::numeric, 0) else 0 end,
            cod_required = case when ${orderRow.payment_method === 'COD'} and greatest(${decimal4Text(nextTotalMinor)}::numeric - ${decimal4Text(collectedMinor)}::numeric, 0) > 0 then true else false end,
            version = version + 1,
            updated_at = now()
        where organization_id = ${input.organizationId}
          and order_id = ${input.orderId}
          and operational_status in ('READY', 'READY_FOR_PICKUP')
        returning id
      `.execute(transaction);
      for (const del of updatedDeliveries.rows) {
        if (orderRow.payment_method === 'COD') {
          const outstandingMinor =
            nextTotalMinor > collectedMinor ? nextTotalMinor - collectedMinor : 0n;
          await sql`
            update delivery.cod_collection_instructions
            set expected_amount = ${decimal4Text(outstandingMinor)}::numeric,
                status = case when ${outstandingMinor === 0n} then 'CANCELLED' else 'ACTIVE' end
            where organization_id = ${input.organizationId}
              and delivery_id = ${del.id}
              and status = 'ACTIVE'
          `.execute(transaction);
        }
      }
    }

    await sql`
      insert into orders.order_delivery_method_changes (
        organization_id, order_id, from_method, to_method,
        previous_delivery_amount, next_delivery_amount,
        payment_handling, refund_id, pickup_location_id, reason, created_by_actor_id
      ) values (
        ${input.organizationId}, ${input.orderId}, ${orderRow.delivery_method_code}, ${input.targetMethod},
        ${decimal4Text(previousDeliveryMinor)}::numeric, ${decimal4Text(nextDeliveryMinor)}::numeric,
        ${paymentHandling}, ${refundId}::uuid, ${pickupLocationId}::uuid, ${reason}, ${input.actorId}
      )
    `.execute(transaction);

    await appendAuditEvent(transaction, {
      organizationId: input.organizationId,
      actorType: 'USER',
      actorId: input.actorId,
      action: 'orders.order.delivery_method_converted',
      targetType: 'orders.order',
      targetId: input.orderId,
      reason,
      beforeDiff: {
        deliveryMethod: orderRow.delivery_method_code,
        deliveryAmount: decimal4Text(previousDeliveryMinor),
        totalAmount: orderRow.total_amount,
      },
      afterDiff: {
        deliveryMethod: input.targetMethod,
        deliveryAmount: decimal4Text(nextDeliveryMinor),
        totalAmount: decimal4Text(nextTotalMinor),
        pickupLocationId,
        paymentHandling,
        refundId,
      },
    });
    await sql`
      insert into platform.outbox_events (
        organization_id, event_type, event_version, aggregate_type, aggregate_id, aggregate_version, payload, occurred_at
      ) values (
        ${input.organizationId}, 'orders.order.delivery_method_converted', 1, 'orders.order',
        ${input.orderId}, ${Number(orderRow.version) + 1},
        ${JSON.stringify({ orderId: input.orderId, fromMethod: orderRow.delivery_method_code, toMethod: input.targetMethod, paymentHandling, refundId })}::jsonb,
        now()
      )
    `.execute(transaction);
    await sql`
      update platform.idempotency_records
      set status = 'SUCCEEDED', result_entity_type = 'orders.order',
          result_entity_id = ${input.orderId}::uuid,
          safe_response = ${JSON.stringify({ orderId: input.orderId, refundId })}::jsonb,
          completed_at = now()
      where id = ${recordId}
    `.execute(transaction);

    return {
      order: await orderView(transaction, input.orderId),
      refundId,
    };
  });
}

export async function updateOrderPickupDetails(
  db: Kysely<DatabaseSchema>,
  input: UpdateOrderPickupDetailsInput,
): Promise<OrderView> {
  return db.transaction().execute(async (transaction) => {
    const orderRow = (
      await sql<{
        delivery_method_code: OrderDeliveryMethodCode;
        order_status: string;
        version: string;
        pickup_location_id: string | null;
      }>`
        select delivery_method_code, order_status, version::text, pickup_location_id::text
        from orders.orders
        where organization_id = ${input.organizationId} and id = ${input.orderId}
        for update
      `.execute(transaction)
    ).rows[0];
    if (!orderRow) throw new OrderDomainError('NOT_FOUND', 'Order was not found.');
    if (orderRow.delivery_method_code !== 'CUSTOMER_PICKUP') {
      throw new OrderDomainError(
        'VALIDATION_FAILED',
        'Pickup details can only be updated on Customer Pickup orders.',
      );
    }
    if (Number(orderRow.version) !== input.expectedVersion) {
      throw new OrderDomainError('STALE_VERSION', 'Order has changed; reload before updating.');
    }
    if (['COMPLETED', 'CANCELLED'].includes(orderRow.order_status)) {
      throw new OrderDomainError(
        'INVALID_TRANSITION',
        'Pickup details cannot be changed on a completed or cancelled order.',
      );
    }

    let nextLocationId = orderRow.pickup_location_id!;
    if (input.pickupLocationId && input.pickupLocationId !== nextLocationId) {
      const validLoc = (
        await sql<{ id: string }>`
          select loc.id from warehouse.locations loc
          join warehouse.location_capabilities cap
            on cap.location_id = loc.id and cap.organization_id = loc.organization_id
            and cap.capability_code = 'CUSTOMER_PICKUP'
          where loc.organization_id = ${input.organizationId}
            and loc.id = ${input.pickupLocationId}::uuid
            and loc.status = 'ACTIVE'
        `.execute(transaction)
      ).rows[0];
      if (!validLoc) {
        throw new OrderDomainError(
          'VALIDATION_FAILED',
          'Selected pickup location is not active or does not have CUSTOMER_PICKUP enabled.',
        );
      }
      const otherFulfillment = (
        await sql<{ count: string }>`
          select count(*)::text as count
          from fulfillment.fulfillments
          where organization_id = ${input.organizationId}
            and order_id = ${input.orderId}
            and status <> 'CANCELLED'
            and location_id <> ${input.pickupLocationId}::uuid
        `.execute(transaction)
      ).rows[0];
      if (Number(otherFulfillment?.count ?? 0) > 0) {
        throw new OrderDomainError(
          'INVALID_TRANSITION',
          'Pickup location cannot be changed while a fulfillment exists at a different warehouse location. Cancel the fulfillment first.',
        );
      }
      const otherReservation = (
        await sql<{ count: string }>`
          select count(*)::text as count
          from orders.order_lines ol
          join orders.order_inventory_reservations bridge
            on bridge.organization_id = ol.organization_id and bridge.order_line_id = ol.id
          join inventory.inventory_reservation_allocations alloc
            on alloc.organization_id = bridge.organization_id and alloc.reservation_id = bridge.reservation_id
          where ol.organization_id = ${input.organizationId}
            and ol.order_id = ${input.orderId}
            and ol.line_status = 'ACTIVE'
            and alloc.location_id <> ${input.pickupLocationId}::uuid
        `.execute(transaction)
      ).rows[0];
      if (Number(otherReservation?.count ?? 0) > 0) {
        throw new OrderDomainError(
          'INVALID_TRANSITION',
          'Pickup location cannot be changed because inventory is reserved at a different warehouse location.',
        );
      }
      nextLocationId = validLoc.id;
    }

    const recipientPhone = input.recipientPhone?.trim()
      ? normalizeBanglaDigits(input.recipientPhone.trim())
      : input.recipientPhone === null
        ? null
        : undefined;
    if (recipientPhone) {
      try {
        normalizeManualOrderPhone(recipientPhone);
      } catch {
        throw new OrderDomainError(
          'VALIDATION_FAILED',
          'Pickup recipient phone number is not valid.',
        );
      }
    }

    await sql`
      update orders.orders
      set pickup_location_id = ${nextLocationId}::uuid,
          pickup_address_override = case when ${input.addressOverride !== undefined} then ${input.addressOverride?.trim() || null} else pickup_address_override end,
          pickup_instructions = case when ${input.instructions !== undefined} then ${input.instructions?.trim() || null} else pickup_instructions end,
          pickup_recipient_name = case when ${input.recipientName !== undefined} then ${input.recipientName?.trim() || null} else pickup_recipient_name end,
          pickup_recipient_phone = case when ${recipientPhone !== undefined} then ${recipientPhone ?? null} else pickup_recipient_phone end,
          version = version + 1,
          updated_at = now()
      where organization_id = ${input.organizationId} and id = ${input.orderId}
    `.execute(transaction);

    await appendAuditEvent(transaction, {
      organizationId: input.organizationId,
      actorType: 'USER',
      actorId: input.actorId,
      action: 'orders.order.pickup_details_updated',
      targetType: 'orders.order',
      targetId: input.orderId,
      metadata: { pickupLocationId: nextLocationId },
    });

    return orderView(transaction, input.orderId);
  });
}

/**
 * Returns every warehouse location currently tied to an order (pickup location,
 * non-cancelled fulfillments, and active inventory reservation allocations) so
 * API routes can enforce location-scoped operator capabilities accurately.
 */
export async function getOrderScopedLocationIds(
  db: Kysely<DatabaseSchema>,
  input: { readonly organizationId: string; readonly orderId: string },
): Promise<readonly string[]> {
  const result = await sql<{ location_id: string }>`
    select distinct location_id::text as location_id
    from (
      select o.pickup_location_id as location_id
      from orders.orders o
      where o.organization_id = ${input.organizationId}
        and o.id = ${input.orderId}
        and o.pickup_location_id is not null
      union
      select f.location_id
      from fulfillment.fulfillments f
      where f.organization_id = ${input.organizationId}
        and f.order_id = ${input.orderId}
        and f.status <> 'CANCELLED'
      union
      select alloc.location_id
      from orders.order_lines ol
      join orders.order_inventory_reservations bridge
        on bridge.organization_id = ol.organization_id and bridge.order_line_id = ol.id
      join inventory.inventory_reservation_allocations alloc
        on alloc.organization_id = bridge.organization_id and alloc.reservation_id = bridge.reservation_id
      where ol.organization_id = ${input.organizationId}
        and ol.order_id = ${input.orderId}
        and ol.line_status = 'ACTIVE'
    ) scoped
    where location_id is not null
  `.execute(db);
  return result.rows.map((row) => row.location_id);
}
