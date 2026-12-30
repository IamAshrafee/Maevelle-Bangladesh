import { sql, type Kysely } from 'kysely';

import { hashToken } from '@maevelle/security';

import type { DatabaseSchema } from '../index.js';
import {
  CustomerDomainError,
  resolveOrCreateOrderCustomerInTransaction,
  type CustomerSource,
} from '../customers.js';
import {
  createInventoryReservationInTransaction,
  InventoryDomainError,
} from '../inventory.js';
import {
  appendAuditEvent,
  claimIdempotencyRecord,
  IdempotencyKeyReuseError,
} from '../platform.js';
import { createPaymentIntentForOrder } from '../payments.js';
import { ensureAddress } from './checkout.js';
import { resolveDeliveryQuote } from './delivery-pricing.js';
import { normalizeBanglaDigits, normalizeManualOrderPhone } from './manual-queries.js';
import { nextOrderNumber } from './placement.js';
import { orderView } from './queries.js';
import {
  decimal4Minor,
  decimal4Text,
  decimalPattern,
  multiplyDecimal4,
  OrderDomainError,
  type CreateManualOrderInput,
  type ManualOrderDiscountInput,
  type OrderView,
} from './types.js';

const positiveWholeQuantityPattern = /^[1-9]\d*(?:\.0{1,4})?$/;
const DEFAULT_PRICE_OVERRIDE_REASON = 'Manual order price adjustment';
const DEFAULT_DELIVERY_OVERRIDE_REASON = 'Manual delivery charge';

interface ResolvedDiscount {
  readonly label: string;
  readonly couponCode: string | null;
  readonly type: 'FIXED_AMOUNT' | 'PERCENTAGE';
  readonly value: string;
  readonly computedAmountMinor: bigint;
  readonly computedAmount: string;
}

function computePercentageDiscountMinor(subtotalMinor: bigint, percentText: string): bigint {
  const percentMinor = decimal4Minor(percentText); // e.g. 10% => 100_000n
  if (percentMinor < 0n || percentMinor > 100n * 10_000n) {
    throw new OrderDomainError(
      'VALIDATION_FAILED',
      'Percentage discount must be between 0 and 100.',
    );
  }
  // subtotalMinor * (percentMinor / 1_000_000), rounded half-up to decimal4.
  return (subtotalMinor * percentMinor + 500_000n) / 1_000_000n;
}

function resolveManualDiscounts(
  subtotalMinor: bigint,
  discountsInput: readonly ManualOrderDiscountInput[] | undefined,
  legacyDiscountAmount: string | undefined,
  legacyDiscountReason: string | undefined,
): { resolved: readonly ResolvedDiscount[]; totalMinor: bigint } {
  if (discountsInput && discountsInput.length > 0) {
    const resolved: ResolvedDiscount[] = [];
    for (const item of discountsInput) {
      const value = item.value.trim();
      if (!decimalPattern.test(value)) {
        throw new OrderDomainError(
          'VALIDATION_FAILED',
          `Discount "${item.label || 'Manual discount'}" has an invalid amount.`,
        );
      }
      const rawValueMinor = decimal4Minor(value);
      if (rawValueMinor <= 0n) continue;
      const computedAmountMinor =
        item.type === 'PERCENTAGE'
          ? computePercentageDiscountMinor(subtotalMinor, value)
          : rawValueMinor;
      if (computedAmountMinor <= 0n) continue;
      const label = item.label.trim() || 'Manual discount';
      const couponCode = item.couponCode?.trim() || null;
      resolved.push({
        label: label.slice(0, 160),
        couponCode: couponCode ? couponCode.slice(0, 80) : null,
        type: item.type,
        value: decimal4Text(rawValueMinor),
        computedAmountMinor,
        computedAmount: decimal4Text(computedAmountMinor),
      });
    }
    const totalMinor = resolved.reduce((sum, item) => sum + item.computedAmountMinor, 0n);
    if (totalMinor > subtotalMinor) {
      throw new OrderDomainError(
        'VALIDATION_FAILED',
        'Total discounts cannot exceed the order subtotal.',
      );
    }
    return { resolved, totalMinor };
  }

  const raw = legacyDiscountAmount?.trim();
  if (!raw) return { resolved: [], totalMinor: 0n };
  if (!decimalPattern.test(raw)) {
    throw new OrderDomainError(
      'VALIDATION_FAILED',
      'Discount amount must be a non-negative decimal.',
    );
  }
  const minor = decimal4Minor(raw);
  if (minor <= 0n) return { resolved: [], totalMinor: 0n };
  if (minor > subtotalMinor) {
    throw new OrderDomainError(
      'VALIDATION_FAILED',
      'Discount amount cannot exceed the order subtotal.',
    );
  }
  const text = decimal4Text(minor);
  return {
    resolved: [
      {
        label: legacyDiscountReason?.trim().slice(0, 160) || 'Manual Order Discount',
        couponCode: null,
        type: 'FIXED_AMOUNT',
        value: text,
        computedAmountMinor: minor,
        computedAmount: text,
      },
    ],
    totalMinor: minor,
  };
}

/**
 * Creates an order initiated by an admin operator, bypassing the storefront
 * checkout flow. Unlike placeOrder:
 *
 * - Catalog prices are authoritative and pre-filled; operators may adjust unit
 *   prices directly without being blocked for a reason (a default audit label
 *   is recorded automatically when none is supplied).
 * - Customer must be ACTIVE (not INACTIVE, BLOCKED, MERGED, or ANONYMIZED),
 *   or resolved/created inline.
 * - Admin selects the active STOCK_HOLDING warehouse location explicitly.
 * - Delivery is calculated from the same configured rule as Storefront;
 *   operators may explicitly supply a custom delivery amount with an optional
 *   reason/label.
 * - Multiple labeled order-level discounts (fixed BDT or percentage) are
 *   persisted individually in `orders.order_discount_applications`.
 * - Line item images, gift options, delivery instructions, and initial notes
 *   are persisted atomically inside the order transaction.
 *
 * All inventory reservation logic uses the same primitive as placeOrder so
 * the two paths cannot diverge independently.
 */
export async function createManualOrder(
  db: Kysely<DatabaseSchema>,
  input: CreateManualOrderInput,
): Promise<OrderView> {
  // ---- Input validation (server-enforced, not UI-only) -------------------

  if (!input.customerId && !input.customer) {
    throw new OrderDomainError(
      'VALIDATION_FAILED',
      'Either an existing customerId or customer details (name and phone) must be provided.',
    );
  }

  const normalizedInlineCustomer = input.customer
    ? {
        name: input.customer.name.trim(),
        phone: normalizeBanglaDigits(input.customer.phone.trim()),
        ...(input.customer.email?.trim() ? { email: input.customer.email.trim() } : {}),
      }
    : undefined;

  if (normalizedInlineCustomer) {
    if (!normalizedInlineCustomer.name) {
      throw new OrderDomainError('VALIDATION_FAILED', 'Customer name is required.');
    }
    if (!normalizedInlineCustomer.phone) {
      throw new OrderDomainError('VALIDATION_FAILED', 'Customer phone number is required.');
    }
    try {
      normalizeManualOrderPhone(normalizedInlineCustomer.phone);
    } catch {
      throw new OrderDomainError('VALIDATION_FAILED', 'Customer phone number is not valid.');
    }
  }

  if (!input.lines.length)
    throw new OrderDomainError('VALIDATION_FAILED', 'At least one line item is required.');

  const deliveryAmountRaw = input.deliveryAmount?.trim();
  const deliveryOverrideReason = input.deliveryOverrideReason?.trim();
  if (deliveryAmountRaw !== undefined && deliveryAmountRaw !== '' && !decimalPattern.test(deliveryAmountRaw))
    throw new OrderDomainError(
      'VALIDATION_FAILED',
      'Delivery amount must be a non-negative decimal.',
    );
  const hasDeliveryOverride = deliveryAmountRaw !== undefined && deliveryAmountRaw !== '';
  if (deliveryOverrideReason && !hasDeliveryOverride)
    throw new OrderDomainError(
      'VALIDATION_FAILED',
      'A delivery override requires a non-negative delivery amount.',
    );

  const deliveryMethod = input.deliveryMethod ?? 'HOME_DELIVERY';
  const isPickup = deliveryMethod === 'CUSTOMER_PICKUP';
  const pickupLocationId = isPickup
    ? (input.pickupLocationId?.trim() || input.locationId)
    : null;
  const pickupAddressOverride = isPickup
    ? input.pickupDetails?.addressOverride?.trim() || null
    : null;
  const pickupInstructions = isPickup
    ? input.pickupDetails?.instructions?.trim() || null
    : null;
  const pickupRecipientName = isPickup
    ? input.pickupDetails?.recipientName?.trim() || null
    : null;
  const pickupRecipientPhone = isPickup
    ? input.pickupDetails?.recipientPhone?.trim()
      ? normalizeBanglaDigits(input.pickupDetails.recipientPhone.trim())
      : null
    : null;

  if (pickupAddressOverride && pickupAddressOverride.length > 500) {
    throw new OrderDomainError(
      'VALIDATION_FAILED',
      'Pickup address override must be 500 characters or fewer.',
    );
  }
  if (pickupInstructions && pickupInstructions.length > 500) {
    throw new OrderDomainError(
      'VALIDATION_FAILED',
      'Pickup instructions must be 500 characters or fewer.',
    );
  }
  if (pickupRecipientPhone) {
    try {
      normalizeManualOrderPhone(pickupRecipientPhone);
    } catch {
      throw new OrderDomainError('VALIDATION_FAILED', 'Pickup recipient phone number is not valid.');
    }
  }

  const normalizedAddress = input.deliveryAddress
    ? {
        ...input.deliveryAddress,
        recipientName: input.deliveryAddress.recipientName.trim(),
        phone: normalizeBanglaDigits(input.deliveryAddress.phone.trim()),
        addressLine1: input.deliveryAddress.addressLine1.trim(),
        ...(input.deliveryAddress.addressLine2 !== undefined
          ? { addressLine2: input.deliveryAddress.addressLine2.trim() }
          : {}),
        ...(input.deliveryAddress.area !== undefined
          ? { area: input.deliveryAddress.area.trim() }
          : {}),
        ...(input.deliveryAddress.city !== undefined
          ? { city: input.deliveryAddress.city.trim() }
          : {}),
        ...(input.deliveryAddress.district !== undefined
          ? { district: input.deliveryAddress.district.trim() }
          : {}),
        ...(input.deliveryAddress.postalCode !== undefined
          ? { postalCode: input.deliveryAddress.postalCode.trim() }
          : {}),
        ...(input.deliveryAddress.instructions !== undefined
          ? { instructions: input.deliveryAddress.instructions.trim() }
          : {}),
      }
    : undefined;

  if (!isPickup && !normalizedAddress) {
    throw new OrderDomainError(
      'VALIDATION_FAILED',
      'A delivery address is required for Home Delivery orders.',
    );
  }

  if (normalizedAddress) {
    ensureAddress(normalizedAddress);
    if (normalizedAddress.instructions && normalizedAddress.instructions.length > 500) {
      throw new OrderDomainError(
        'VALIDATION_FAILED',
        'Delivery instructions must be 500 characters or fewer.',
      );
    }
  }

  const isGift = Boolean(input.isGift);
  const giftMessage = isGift ? input.giftMessage?.trim() || null : null;
  if (giftMessage && giftMessage.length > 300) {
    throw new OrderDomainError(
      'VALIDATION_FAILED',
      'Gift message must be 300 characters or fewer.',
    );
  }
  const hidePricesOnParcel = Boolean(input.hidePricesOnParcel);
  const initialNote = input.initialNote?.trim() || null;
  if (initialNote && initialNote.length > 4000) {
    throw new OrderDomainError(
      'VALIDATION_FAILED',
      'Order note must be 4000 characters or fewer.',
    );
  }

  for (const line of input.lines) {
    const qty = line.quantity.trim();
    const price = line.unitPrice?.trim();
    if (!positiveWholeQuantityPattern.test(qty))
      throw new OrderDomainError(
        'VALIDATION_FAILED',
        'Line quantity must be a positive whole number of units.',
      );
    if (price !== undefined && price !== '' && !decimalPattern.test(price))
      throw new OrderDomainError(
        'VALIDATION_FAILED',
        'Line unit price must be a non-negative decimal.',
      );
  }

  const currency = input.currency ?? 'BDT';
  const salesChannel = input.salesChannel ?? 'ADMIN';

  return db.transaction().execute(async (transaction) => {
    // ---- Idempotency -------------------------------------------------------
    let recordId: string;
    try {
      const record = await claimIdempotencyRecord(transaction, {
        organizationId: input.organizationId,
        principalType: 'USER',
        principalId: input.actorId,
        operationType: 'orders.manual-create',
        idempotencyKey: input.idempotencyKey,
        requestFingerprint: hashToken(
          JSON.stringify({
            customerId: input.customerId ?? null,
            customer: normalizedInlineCustomer ?? null,
            locationId: input.locationId,
            lines: input.lines,
            deliveryAddress: normalizedAddress,
            deliveryAmount: hasDeliveryOverride ? deliveryAmountRaw : null,
            deliveryOverrideReason: deliveryOverrideReason ?? null,
            discountAmount: input.discountAmount?.trim() ?? null,
            discountOverrideReason: input.discountOverrideReason?.trim() ?? null,
            discounts: input.discounts ?? null,
            initialNote,
            isGift,
            giftMessage,
            hidePricesOnParcel,
            paymentMethod: input.paymentMethod,
            salesChannel,
            currency,
          }),
        ),
      });
      if (!record.created) {
        if (record.status === 'SUCCEEDED') {
          const idRecord = await sql<{
            result_entity_id: string | null;
          }>`select result_entity_id::text from platform.idempotency_records where id = ${record.id}`.execute(
            transaction,
          );
          if (idRecord.rows[0]?.result_entity_id) {
            return orderView(transaction, idRecord.rows[0].result_entity_id);
          }
        }
        throw new OrderDomainError(
          'IDEMPOTENCY_CONFLICT',
          'This manual order request is already in progress.',
        );
      }
      recordId = record.id;
    } catch (error) {
      if (error instanceof IdempotencyKeyReuseError)
        throw new OrderDomainError(
          'IDEMPOTENCY_CONFLICT',
          'The idempotency key was reused for different order details.',
        );
      throw error;
    }

    // ---- Customer resolution ----------------------------------------------
    const customerSourceByChannel: Record<
      Exclude<OrderView['salesChannel'], 'STOREFRONT'>,
      CustomerSource
    > = {
      ADMIN: 'MANUAL_ORDER',
      FACEBOOK: 'FACEBOOK',
      INSTAGRAM: 'INSTAGRAM',
      WHATSAPP: 'WHATSAPP',
      PHONE: 'PHONE',
      EXTERNAL_API: 'EXTERNAL_API',
      IMPORT: 'IMPORT',
    };

    let customerId: string;
    let customerDisplayName: string;
    let customerAddressId: string | undefined;

    if (input.customerId) {
      const customerRow = await sql<{ id: string; status: string; display_name: string }>`
        select id, status, display_name
        from customers.customers
        where id = ${input.customerId} and organization_id = ${input.organizationId}
        for update
      `.execute(transaction);
      const customer = customerRow.rows[0];
      if (!customer) throw new OrderDomainError('NOT_FOUND', 'Customer was not found.');
      if (!['ACTIVE'].includes(customer.status))
        throw new OrderDomainError(
          'VALIDATION_FAILED',
          `Manual orders cannot be created for a customer with status ${customer.status}.`,
        );

      const restrictions = await sql<{ restriction_type: string }>`
        select restriction_type from customers.customer_restrictions
        where organization_id = ${input.organizationId}
          and (
            customer_id = ${customer.id}
            or customer_id in (
              select alias_customer_id from customers.customer_aliases
              where organization_id = ${input.organizationId} and canonical_customer_id = ${customer.id}
            )
          )
          and status = 'ACTIVE' and (expires_at is null or expires_at > now())
      `.execute(transaction);
      const activeRestrictions = restrictions.rows.map((r) => r.restriction_type);
      if (activeRestrictions.includes('ORDERING_BLOCKED')) {
        throw new OrderDomainError(
          'VALIDATION_FAILED',
          'This customer is blocked from placing new orders.',
        );
      }
      if (input.paymentMethod === 'COD' && activeRestrictions.includes('COD_RESTRICTED')) {
        throw new OrderDomainError(
          'VALIDATION_FAILED',
          'Cash on delivery is restricted for this customer.',
        );
      }
      customerId = customer.id;
      customerDisplayName = customer.display_name;
    } else {
      try {
        const resolved = await resolveOrCreateOrderCustomerInTransaction(transaction, {
          organizationId: input.organizationId,
          actorId: input.actorId,
          actorType: 'USER',
          displayName: normalizedInlineCustomer!.name,
          phone: normalizedInlineCustomer!.phone,
          ...(normalizedInlineCustomer!.email ? { email: normalizedInlineCustomer!.email } : {}),
          source: customerSourceByChannel[salesChannel],
          ...(normalizedAddress
            ? {
                address: {
                  recipientName: normalizedAddress.recipientName,
                  phone: normalizedAddress.phone,
                  addressLine1: normalizedAddress.addressLine1,
                  addressLine2: normalizedAddress.addressLine2 || undefined,
                  geographyNodeId: normalizedAddress.geographyNodeId,
                  area: normalizedAddress.area || undefined,
                  city: normalizedAddress.city || undefined,
                  district: normalizedAddress.district || undefined,
                  postalCode: normalizedAddress.postalCode || undefined,
                  countryCode: normalizedAddress.countryCode,
                },
              }
            : {}),
        });
        if (resolved.activeRestrictions.includes('ORDERING_BLOCKED')) {
          throw new OrderDomainError(
            'VALIDATION_FAILED',
            'This customer is blocked from placing new orders.',
          );
        }
        if (input.paymentMethod === 'COD' && resolved.activeRestrictions.includes('COD_RESTRICTED')) {
          throw new OrderDomainError(
            'VALIDATION_FAILED',
            'Cash on delivery is restricted for this customer.',
          );
        }
        customerId = resolved.customerId;
        customerAddressId = resolved.customerAddressId;
        customerDisplayName = normalizedInlineCustomer!.name;
      } catch (error) {
        if (error instanceof CustomerDomainError) {
          throw new OrderDomainError('VALIDATION_FAILED', error.message);
        }
        throw error;
      }
    }

    // ---- Location guard ----------------------------------------------------
    if (
      input.allowedLocationIds !== undefined &&
      !input.allowedLocationIds.includes(input.locationId)
    ) {
      throw new OrderDomainError(
        'VALIDATION_FAILED',
        'You do not have permission to create orders from the selected location.',
      );
    }
    const locationRow = await sql<{ id: string; supports_pickup: boolean }>`
      select loc.id,
        exists (
          select 1 from warehouse.location_capabilities pc
          where pc.location_id = loc.id
            and pc.organization_id = loc.organization_id
            and pc.capability_code = 'CUSTOMER_PICKUP'
        ) as supports_pickup
      from warehouse.locations loc
      join warehouse.location_capabilities cap
        on cap.location_id = loc.id and cap.organization_id = loc.organization_id
        and cap.capability_code = 'STOCK_HOLDING'
      where loc.id = ${input.locationId}
        and loc.organization_id = ${input.organizationId}
        and loc.status = 'ACTIVE'
    `.execute(transaction);
    if (!locationRow.rows[0])
      throw new OrderDomainError(
        'VALIDATION_FAILED',
        'Location was not found or is not an active STOCK_HOLDING location.',
      );
    if (isPickup && pickupLocationId === input.locationId && !locationRow.rows[0].supports_pickup) {
      throw new OrderDomainError(
        'VALIDATION_FAILED',
        'The selected location does not have the CUSTOMER_PICKUP capability enabled.',
      );
    }
    if (isPickup && pickupLocationId && pickupLocationId !== input.locationId) {
      if (
        input.allowedLocationIds !== undefined &&
        !input.allowedLocationIds.includes(pickupLocationId)
      ) {
        throw new OrderDomainError(
          'VALIDATION_FAILED',
          'You do not have permission to use the selected pickup location.',
        );
      }
      const pickupLocationRow = await sql<{ id: string }>`
        select loc.id
        from warehouse.locations loc
        join warehouse.location_capabilities cap
          on cap.location_id = loc.id and cap.organization_id = loc.organization_id
          and cap.capability_code = 'CUSTOMER_PICKUP'
        where loc.id = ${pickupLocationId}
          and loc.organization_id = ${input.organizationId}
          and loc.status = 'ACTIVE'
      `.execute(transaction);
      if (!pickupLocationRow.rows[0]) {
        throw new OrderDomainError(
          'VALIDATION_FAILED',
          'Pickup location was not found or does not have CUSTOMER_PICKUP enabled.',
        );
      }
    }

    // Only require an active pricing rule for Home Delivery when no custom delivery amount is set.
    let configuredDeliveryQuote: { ruleId: string | null; ruleName: string; amount: string } | null =
      null;
    if (isPickup) {
      configuredDeliveryQuote = { ruleId: null, ruleName: 'Customer pickup', amount: '0' };
    } else if (!hasDeliveryOverride) {
      configuredDeliveryQuote = await resolveDeliveryQuote(transaction, {
        organizationId: input.organizationId,
        currency,
        countryCode: normalizedAddress!.countryCode,
        ...(normalizedAddress!.geographyNodeId
          ? { geographyNodeId: normalizedAddress!.geographyNodeId }
          : {}),
      });
    } else {
      try {
        configuredDeliveryQuote = await resolveDeliveryQuote(transaction, {
          organizationId: input.organizationId,
          currency,
          countryCode: normalizedAddress!.countryCode,
          ...(normalizedAddress!.geographyNodeId
            ? { geographyNodeId: normalizedAddress!.geographyNodeId }
            : {}),
        });
      } catch {
        configuredDeliveryQuote = null;
      }
    }

    const effectiveDeliveryAmount = hasDeliveryOverride
      ? deliveryAmountRaw!
      : configuredDeliveryQuote!.amount;

    const isDeliveryOverride =
      !isPickup &&
      hasDeliveryOverride &&
      (configuredDeliveryQuote === null ||
        decimal4Minor(effectiveDeliveryAmount) !== decimal4Minor(configuredDeliveryQuote.amount));

    const effectiveDeliveryReason = isDeliveryOverride
      ? deliveryOverrideReason || DEFAULT_DELIVERY_OVERRIDE_REASON
      : null;

    // ---- Variant resolution (batch fetch, duplicate guard, sorted lock order) ----
    // Reject identical (variantId, unitPrice) duplicates while allowing intentional split-price lines.
    const seenVariantPriceKeys = new Set<string>();
    for (const line of input.lines) {
      const priceKey = line.unitPrice?.trim() ? String(decimal4Minor(line.unitPrice.trim())) : 'CATALOG';
      const dedupeKey = `${line.variantId}:${priceKey}`;
      if (seenVariantPriceKeys.has(dedupeKey)) {
        throw new OrderDomainError(
          'VALIDATION_FAILED',
          `Duplicate variant ${line.variantId} in order lines. Combine quantities into a single line item.`,
        );
      }
      seenVariantPriceKeys.add(dedupeKey);
    }

    const sortedLines = [...input.lines].sort((a, b) => a.variantId.localeCompare(b.variantId));
    const variantIds = sortedLines.map((line) => line.variantId);

    const variantRows = await sql<{
      variant_id: string;
      product_id: string;
      inventory_item_id: string;
      sku: string;
      product_title: string;
      variant_title: string | null;
      image_url: string | null;
      option_snapshot: readonly { name: string; value: string }[];
      catalog_unit_price: string | null;
    }>`
      select
        v.id::text as variant_id, p.id::text as product_id, item.id::text as inventory_item_id,
        v.sku, p.title as product_title, v.title as variant_title,
        (select case
           when asset.visibility_class = 'PUBLIC' then '/api/media/public/' || asset.id::text || '?rendition=thumbnail'
           else '/api/admin/media/' || asset.id::text || '/content?rendition=thumbnail'
         end
         from catalog.product_media media
         join media.media_assets asset on asset.id = media.asset_id and asset.organization_id = media.organization_id
         where media.organization_id = ${input.organizationId}
           and media.product_id = p.id
           and asset.status in ('READY', 'ARCHIVED')
           and (media.variant_id = v.id or media.variant_id is null)
         order by case when media.variant_id = v.id then 0 else 1 end, media.position asc
         limit 1
        ) as image_url,
        current_price.amount::text as catalog_unit_price,
        coalesce(
          (select jsonb_agg(jsonb_build_object('name', opt.name, 'value', val.display_value) order by opt.position)
           from catalog.variant_option_values assignment
           join catalog.product_option_values val on val.id = assignment.option_value_id
           join catalog.product_option_axes opt on opt.id = val.option_axis_id
           where assignment.variant_id = v.id), '[]'::jsonb
        ) as option_snapshot
      from catalog.product_variants v
      join catalog.products p on p.id = v.product_id
      join inventory.inventory_items item on item.variant_id = v.id and item.organization_id = ${input.organizationId}
      left join lateral (
        select price.amount
        from pricing.price_definitions price
        where price.organization_id = ${input.organizationId}
          and price.variant_id = v.id and price.currency_code = ${currency}
          and price.status = 'ACTIVE' and price.effective_from <= now()
          and (price.effective_to is null or price.effective_to > now())
        order by price.effective_from desc, price.id desc
        limit 1
      ) current_price on true
      where v.id = any(${variantIds}::uuid[])
        and v.organization_id = ${input.organizationId}
        and v.status = 'ACTIVE'
        and p.status = 'ACTIVE'
        and item.status = 'ACTIVE'
    `.execute(transaction);

    const variantById = new Map(variantRows.rows.map((row) => [row.variant_id, row]));

    const resolvedLines: {
      variantId: string;
      productId: string;
      inventoryItemId: string;
      sku: string;
      productTitle: string;
      variantTitle: string | null;
      imageUrl: string | null;
      optionSnapshot: readonly { name: string; value: string }[];
      quantity: string;
      unitPrice: string;
      gross: string;
      grossMinor: bigint;
      priceSource: 'CATALOG' | 'MANUAL_OVERRIDE';
      priceOverrideReason: string | null;
    }[] = [];

    for (const line of sortedLines) {
      const variant = variantById.get(line.variantId);
      if (!variant)
        throw new OrderDomainError(
          'VALIDATION_FAILED',
          `Variant ${line.variantId} was not found or is not active.`,
        );
      const requestedPrice = line.unitPrice?.trim();
      const unitPrice = requestedPrice || variant.catalog_unit_price;
      if (!unitPrice)
        throw new OrderDomainError(
          'VALIDATION_FAILED',
          `Variant ${variant.sku} does not have an active ${currency} price.`,
        );
      const isOverride =
        variant.catalog_unit_price === null ||
        decimal4Minor(unitPrice) !== decimal4Minor(variant.catalog_unit_price);
      // Preserve DB check constraint without forcing operators to enter a reason.
      const overrideReason = isOverride
        ? line.priceOverrideReason?.trim() || DEFAULT_PRICE_OVERRIDE_REASON
        : null;
      const gross = multiplyDecimal4(line.quantity.trim(), unitPrice);
      resolvedLines.push({
        variantId: variant.variant_id,
        productId: variant.product_id,
        inventoryItemId: variant.inventory_item_id,
        sku: variant.sku,
        productTitle: variant.product_title,
        variantTitle: variant.variant_title,
        imageUrl: variant.image_url,
        optionSnapshot: variant.option_snapshot,
        quantity: line.quantity.trim(),
        unitPrice,
        gross,
        grossMinor: decimal4Minor(gross),
        priceSource: isOverride ? 'MANUAL_OVERRIDE' : 'CATALOG',
        priceOverrideReason: overrideReason,
      });
    }

    // ---- Compute totals ---------------------------------------------------
    const subtotalMinor = resolvedLines.reduce((sum, line) => sum + decimal4Minor(line.gross), 0n);
    const subtotalAmount = decimal4Text(subtotalMinor);
    const { resolved: appliedDiscounts, totalMinor: discountMinor } = resolveManualDiscounts(
      subtotalMinor,
      input.discounts,
      input.discountAmount,
      input.discountOverrideReason,
    );
    const effectiveDiscountAmount = decimal4Text(discountMinor);
    const merchandiseNetMinor = subtotalMinor - discountMinor;
    const totalAmount = decimal4Text(
      merchandiseNetMinor + decimal4Minor(effectiveDeliveryAmount),
    );

    // ---- Order header -----------------------------------------------
    if (isPickup) {
      await sql`
        insert into delivery.delivery_methods (
          organization_id, code, name, method_type, status, customer_visibility
        ) values (
          ${input.organizationId}, 'CUSTOMER_PICKUP', 'Customer pickup', 'CUSTOMER_PICKUP', 'ACTIVE', false
        )
        on conflict (organization_id, code) do nothing
      `.execute(transaction);
    }
    const orderNumber = await nextOrderNumber(transaction, input.organizationId);
    const orderCreated = await sql<{ id: string }>`
      insert into orders.orders (
        organization_id, order_number, customer_id, source, sales_channel, currency_code,
        order_status, payment_method,
        delivery_method_code, pickup_location_id, pickup_address_override,
        pickup_instructions, pickup_recipient_name, pickup_recipient_phone,
        subtotal_amount, discount_amount, delivery_amount, tax_amount, total_amount,
        is_gift, gift_message, hide_prices_on_parcel
      ) values (
        ${input.organizationId}, ${orderNumber}, ${customerId}, 'MANUAL', ${salesChannel},
        ${currency}, 'PENDING', ${input.paymentMethod},
        ${deliveryMethod}, ${pickupLocationId}::uuid, ${pickupAddressOverride},
        ${pickupInstructions}, ${pickupRecipientName}, ${pickupRecipientPhone},
        ${subtotalAmount}::numeric, ${effectiveDiscountAmount}::numeric,
        ${effectiveDeliveryAmount}::numeric, 0::numeric,
        ${totalAmount}::numeric,
        ${isGift}, ${giftMessage}, ${hidePricesOnParcel}
      ) returning id
    `.execute(transaction);
    const orderId = orderCreated.rows[0]?.id;
    if (!orderId) throw new Error('Manual order creation did not return an id.');

    // Allocate discounts proportionally across lines so partial cancellations/refunds prorate accurately.
    const remainingLineCapacity = resolvedLines.map((line) => line.grossMinor);
    const allocatedByLine = resolvedLines.map(() => 0n);
    const discountApplicationAllocations: {
      discount: ResolvedDiscount;
      shares: bigint[];
    }[] = [];

    for (const discount of appliedDiscounts) {
      const shares = resolvedLines.map(() => 0n);
      let remainingToAllocate = discount.computedAmountMinor;
      const totalCapacity = remainingLineCapacity.reduce((sum, cap) => sum + cap, 0n);

      if (totalCapacity > 0n && remainingToAllocate > 0n) {
        for (let i = 0; i < resolvedLines.length; i++) {
          const cap = remainingLineCapacity[i]!;
          if (cap <= 0n) continue;
          const proportional = (discount.computedAmountMinor * cap) / totalCapacity;
          const share = proportional > cap ? cap : proportional;
          shares[i] = share;
          remainingToAllocate -= share;
        }
        // Distribute rounding remainder strictly within remaining line capacities.
        for (let i = 0; i < resolvedLines.length && remainingToAllocate > 0n; i++) {
          const spare = remainingLineCapacity[i]! - shares[i]!;
          if (spare <= 0n) continue;
          const add = remainingToAllocate > spare ? spare : remainingToAllocate;
          shares[i] = shares[i]! + add;
          remainingToAllocate -= add;
        }
        for (let i = 0; i < resolvedLines.length; i++) {
          remainingLineCapacity[i] = remainingLineCapacity[i]! - shares[i]!;
          allocatedByLine[i] = allocatedByLine[i]! + shares[i]!;
        }
      }
      discountApplicationAllocations.push({ discount, shares });
    }

    const discountApplicationIds: string[] = [];
    for (const discount of appliedDiscounts) {
      const appRow = await sql<{ id: string }>`
        insert into orders.order_discount_applications (
          organization_id, order_id, promotion_id, promotion_revision_id, coupon_code_id,
          promotion_name_snapshot, coupon_code_snapshot, benefit_type_snapshot, benefit_value_snapshot,
          discount_amount
        ) values (
          ${input.organizationId}, ${orderId}, null, null, null,
          ${discount.label}, ${discount.couponCode}, ${discount.type},
          ${discount.value}::numeric, ${discount.computedAmount}::numeric
        ) returning id::text
      `.execute(transaction);
      discountApplicationIds.push(appRow.rows[0]!.id);
    }

    await sql`
      update customers.customers
      set latest_source = ${customerSourceByChannel[salesChannel]},
          last_activity_at = greatest(coalesce(last_activity_at, '-infinity'::timestamptz), now()),
          updated_at = now(),
          version = version + 1
      where organization_id = ${input.organizationId} and id = ${customerId}
    `.execute(transaction);

    // ---- Customer and address snapshots -----------------------------------
    const primaryContact = await sql<{ phone: string | null; email: string | null }>`
      select
        (select raw_value from customers.customer_phones where customer_id = ${customerId} and is_primary order by created_at limit 1) as phone,
        (select raw_value from customers.customer_emails where customer_id = ${customerId} and is_primary order by created_at limit 1) as email
    `.execute(transaction);
    const phone =
      primaryContact.rows[0]?.phone ??
      normalizedInlineCustomer?.phone ??
      normalizedAddress?.phone ??
      pickupRecipientPhone;
    if (!phone) {
      throw new OrderDomainError(
        'VALIDATION_FAILED',
        'A customer phone number is required.',
      );
    }
    const email = primaryContact.rows[0]?.email ?? normalizedInlineCustomer?.email ?? null;

    await sql`
      insert into orders.order_customer_snapshots
        (order_id, organization_id, customer_id, display_name, phone, normalized_phone, email)
      values (${orderId}, ${input.organizationId}, ${customerId},
        ${customerDisplayName}, ${phone}, ${normalizeManualOrderPhone(phone)}, ${email})
    `.execute(transaction);
    if (normalizedAddress) {
      await sql`
        insert into orders.order_addresses (
          organization_id, order_id, address_type, source_customer_address_id,
          geography_node_id, recipient_name, phone,
          address_line_1, address_line_2, area, city, district, postal_code, country_code
        ) values (
          ${input.organizationId}, ${orderId}, 'DELIVERY', ${customerAddressId ?? null},
          ${normalizedAddress.geographyNodeId ?? null},
          ${normalizedAddress.recipientName},
          ${normalizedAddress.phone},
          ${normalizedAddress.addressLine1},
          ${normalizedAddress.addressLine2 || null},
          ${normalizedAddress.area || null},
          ${normalizedAddress.city || null},
          ${normalizedAddress.district || null},
          ${normalizedAddress.postalCode || null},
          ${normalizedAddress.countryCode}
        )
      `.execute(transaction);
    }
    await sql`
      insert into orders.order_delivery_pricing_snapshots (
        order_id, organization_id, delivery_pricing_rule_id, rule_name_snapshot,
        country_code_snapshot, geography_node_id, amount, currency_code, pricing_source, override_reason
      ) values (
        ${orderId}, ${input.organizationId},
        ${isPickup || isDeliveryOverride ? null : (configuredDeliveryQuote?.ruleId ?? null)},
        ${isPickup ? 'Customer pickup' : isDeliveryOverride ? 'Manual delivery charge' : (configuredDeliveryQuote?.ruleName ?? 'Manual delivery charge')},
        ${normalizedAddress?.countryCode ?? 'BD'}, ${normalizedAddress?.geographyNodeId ?? null},
        ${effectiveDeliveryAmount}::numeric, ${currency},
        ${isPickup ? 'RULE' : isDeliveryOverride ? 'MANUAL_OVERRIDE' : 'RULE'}, ${effectiveDeliveryReason}
      )
    `.execute(transaction);

    // Avoid duplicating the address already created by resolveOrCreateOrderCustomerInTransaction.
    if (normalizedAddress?.saveToCustomer && !customerAddressId) {
      const existingAddressCount = await sql<{ cnt: string }>`
        select count(*)::text as cnt
        from customers.customer_addresses
        where organization_id = ${input.organizationId} and customer_id = ${customerId}
      `.execute(transaction);
      const makeDefault = Number(existingAddressCount.rows[0]?.cnt ?? 0) === 0;
      await sql`
        insert into customers.customer_addresses (
          organization_id, customer_id, recipient_name, phone,
          address_line_1, address_line_2, geography_node_id,
          area, city, district, postal_code, country_code, delivery_instructions, is_default
        ) values (
          ${input.organizationId}, ${customerId},
          ${normalizedAddress.recipientName},
          ${normalizedAddress.phone},
          ${normalizedAddress.addressLine1},
          ${normalizedAddress.addressLine2 || null},
          ${normalizedAddress.geographyNodeId ?? null},
          ${normalizedAddress.area || null},
          ${normalizedAddress.city || null},
          ${normalizedAddress.district || null},
          ${normalizedAddress.postalCode || null},
          ${normalizedAddress.countryCode},
          ${normalizedAddress.instructions || null},
          ${makeDefault}
        )
      `.execute(transaction);
    }

    // ---- Optional notes (delivery/pickup instructions + operator note) ----
    if (normalizedAddress?.instructions) {
      await sql`
        insert into orders.order_notes (organization_id, order_id, author_actor_id, note_type, body)
        values (${input.organizationId}, ${orderId}, ${input.actorId}, 'CUSTOMER_VISIBLE', ${`Delivery note: ${normalizedAddress.instructions}`})
      `.execute(transaction);
    }
    if (pickupInstructions) {
      await sql`
        insert into orders.order_notes (organization_id, order_id, author_actor_id, note_type, body)
        values (${input.organizationId}, ${orderId}, ${input.actorId}, 'CUSTOMER_VISIBLE', ${`Pickup note: ${pickupInstructions}`})
      `.execute(transaction);
    }
    if (initialNote) {
      await sql`
        insert into orders.order_notes (organization_id, order_id, author_actor_id, note_type, body)
        values (${input.organizationId}, ${orderId}, ${input.actorId}, 'INTERNAL', ${initialNote})
      `.execute(transaction);
    }

    // ---- Order lines + inventory reservations ----------------------------
    const createdLineIds: string[] = [];
    for (let i = 0; i < resolvedLines.length; i++) {
      const line = resolvedLines[i]!;
      const lineDiscountMinor = allocatedByLine[i] ?? 0n;
      const lineNetMinor = line.grossMinor - lineDiscountMinor;
      const created = await sql<{ id: string }>`
        insert into orders.order_lines (
          organization_id, order_id, product_id, variant_id, inventory_item_id,
          quantity, sku_snapshot, product_title_snapshot, variant_title_snapshot, option_snapshot,
          image_url_snapshot,
          unit_price, price_source, price_override_reason, gross_amount, discount_amount, net_amount
        ) values (
          ${input.organizationId}, ${orderId}, ${line.productId}, ${line.variantId},
          ${line.inventoryItemId},
          ${line.quantity}::numeric, ${line.sku}, ${line.productTitle},
          ${line.variantTitle}, ${JSON.stringify(line.optionSnapshot)}::jsonb,
          ${line.imageUrl ?? null},
          ${line.unitPrice}::numeric, ${line.priceSource}, ${line.priceOverrideReason}, ${line.gross}::numeric,
          ${decimal4Text(lineDiscountMinor)}::numeric, ${decimal4Text(lineNetMinor)}::numeric
        ) returning id
      `.execute(transaction);
      const lineId = created.rows[0]?.id;
      if (!lineId) throw new Error('Order line creation did not return an id.');
      createdLineIds.push(lineId);

      try {
        const reservation = await createInventoryReservationInTransaction(transaction, {
          organizationId: input.organizationId,
          actorId: input.actorId,
          variantId: line.variantId,
          locationId: input.locationId,
          quantity: line.quantity,
          sourceType: 'ORDER_LINE',
          sourceReference: lineId,
          idempotencyKey: `manual-order:${orderId}:${lineId}`,
        });
        await sql`
          insert into orders.order_inventory_reservations
            (organization_id, order_id, order_line_id, reservation_id)
          values (${input.organizationId}, ${orderId}, ${lineId}, ${reservation.reservationId})
        `.execute(transaction);
        await sql`
          insert into inventory.inventory_reservation_allocations
            (organization_id, reservation_id, order_line_id, inventory_item_id, location_id, reserved_quantity)
          values (${input.organizationId}, ${reservation.reservationId}, ${lineId},
            ${reservation.inventoryItemId}, ${input.locationId}, ${line.quantity}::numeric)
        `.execute(transaction);
      } catch (error) {
        if (error instanceof InventoryDomainError && error.code === 'INSUFFICIENT_STOCK')
          throw new OrderDomainError(
            'OUT_OF_STOCK',
            `Insufficient stock for variant ${line.productTitle} (${line.sku}) at the selected location.`,
          );
        throw error;
      }
    }

    // Record per-line discount allocations for accurate partial cancellations and refunds.
    for (let d = 0; d < discountApplicationAllocations.length; d++) {
      const appId = discountApplicationIds[d]!;
      const shares = discountApplicationAllocations[d]!.shares;
      for (let i = 0; i < createdLineIds.length; i++) {
        const share = shares[i] ?? 0n;
        if (share <= 0n) continue;
        await sql`
          insert into orders.order_discount_allocations (
            organization_id, discount_application_id, order_line_id, discount_amount
          ) values (
            ${input.organizationId}, ${appId}::uuid, ${createdLineIds[i]!}::uuid, ${decimal4Text(share)}::numeric
          )
        `.execute(transaction);
      }
    }

    // ---- Payment intent ---------------------------------------------------
    await createPaymentIntentForOrder(transaction, {
      organizationId: input.organizationId,
      orderId,
      orderNumber,
      paymentMethod: input.paymentMethod,
      currency,
      expectedAmount: totalAmount,
    });

    // ---- Finalize idempotency record -------------------------------------
    await sql`
      update platform.idempotency_records
      set status = 'SUCCEEDED', result_entity_type = 'orders.order',
          result_entity_id = ${orderId}::uuid,
          safe_response = ${JSON.stringify({ orderId, orderNumber })}::jsonb,
          completed_at = now()
      where id = ${recordId}
    `.execute(transaction);

    await appendAuditEvent(transaction, {
      organizationId: input.organizationId,
      actorType: 'USER',
      actorId: input.actorId,
      action: 'orders.order.placed',
      targetType: 'orders.order',
      targetId: orderId,
      metadata: {
        orderNumber,
        source: 'MANUAL',
        salesChannel,
        paymentMethod: input.paymentMethod,
        deliveryAmount: effectiveDeliveryAmount,
        deliveryPricingSource: isDeliveryOverride ? 'MANUAL_OVERRIDE' : 'RULE',
        ...(effectiveDeliveryReason ? { deliveryOverrideReason: effectiveDeliveryReason } : {}),
        discountCount: appliedDiscounts.length,
        discountTotal: effectiveDiscountAmount,
        priceOverrides: resolvedLines.filter((line) => line.priceSource === 'MANUAL_OVERRIDE')
          .length,
        isGift,
      },
    });
    await sql`
      insert into platform.outbox_events (
        organization_id, event_type, event_version, aggregate_type, aggregate_id, aggregate_version, payload, occurred_at
      ) values (
        ${input.organizationId}, 'orders.order.placed', 1, 'orders.order', ${orderId}, 1,
        ${JSON.stringify({ orderId, orderNumber, source: 'MANUAL', salesChannel })}::jsonb, now()
      )
    `.execute(transaction);

    return orderView(transaction, orderId);
  });
}
