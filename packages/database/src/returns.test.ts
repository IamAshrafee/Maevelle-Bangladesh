import { afterAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';

import { addGuestCartLine, createGuestCart } from './cart.js';
import { rebuildSalesFacts } from './analytics.js';
import {
  addLandedCostComponent,
  createLandedCostWorksheet,
  finalizeLandedCostWorksheet,
  listCogsRecognitions,
  verifyCostingIntegrity,
} from './costing.js';
import { createDatabase } from './index.js';
import {
  createDelivery,
  dispatchDelivery,
  markDelivered,
  markDeliveryFailed,
  recordManualCourierBooking,
} from './delivery.js';
import { createFulfillment, dispatchFulfillment, transitionFulfillment } from './fulfillment.js';
import { adjustInventory, moveInventoryCondition } from './inventory.js';
import {
  allocateUnitsToFulfillment,
  convertStockToSerialized,
  getInventoryUnit,
  listUnitEvents,
  receiveReturnedUnit,
  reconcileSerializedInventory,
} from './inventory-units.js';
import {
  createCheckout,
  placeOrder,
  updateCheckoutAddress,
  updateCheckoutContact,
} from './orders.js';
import { createOrganization } from './platform.js';
import { createPriceDefinition } from './pricing.js';
import {
  addPurchaseLine,
  createPurchase,
  createShipment,
  createSupplier,
  markShipmentArrived,
  placePurchase,
  postInboundReceipt,
} from './procurement.js';
import {
  authorizeReturnCase,
  createReturnCase,
  getReturnCase,
  initiateRto,
  inspectReturnReceiptLine,
  listReturnCasePage,
  postReturnReceipt,
  verifyReturnIntegrity,
} from './returns.js';
import { createLocation } from './warehouse.js';

const database = createDatabase({
  connectionString: process.env.TEST_DATABASE_URL!,
  maxConnections: 8,
});
afterAll(async () => database.close());

async function returnFixture(quantity = '10') {
  const organization = await createOrganization(database.db, {
    code: `return-${crypto.randomUUID().slice(0, 10)}`,
    displayName: 'Returns test',
    timezone: 'UTC',
    defaultLocale: 'en',
    defaultCurrency: 'CNY',
  });
  const actorId = crypto.randomUUID();
  const actorEmail = `returns-${actorId}@example.test`;
  await sql`
    insert into iam.users (id, name, email, email_normalized)
    values (${actorId}, 'Returns Operator', ${actorEmail}, ${actorEmail})
  `.execute(database.db);
  await sql`
    insert into iam.organization_memberships (
      organization_id, user_id, membership_type, status, display_name
    ) values (${organization.id}, ${actorId}, 'OWNER', 'ACTIVE', 'Returns Operator')
  `.execute(database.db);
  const type = await sql<{
    id: string;
  }>`insert into catalog.product_types (organization_id, code, name) values (${organization.id}, ${`return-${crypto.randomUUID().slice(0, 8)}`}, 'Return product') returning id`.execute(
    database.db,
  );
  const product = await sql<{
    id: string;
  }>`insert into catalog.products (organization_id, product_type_id, handle, title, status, publication_status, published_at) values (${organization.id}, ${type.rows[0]!.id}, ${`return-${crypto.randomUUID().slice(0, 8)}`}, 'Return product', 'ACTIVE', 'PUBLISHED', now()) returning id`.execute(
    database.db,
  );
  const sku = `RET-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const variant = await sql<{
    id: string;
  }>`insert into catalog.product_variants (organization_id, product_id, sku, sku_normalized, option_signature) values (${organization.id}, ${product.rows[0]!.id}, ${sku}, ${sku}, 'default') returning id`.execute(
    database.db,
  );
  const location = await createLocation(database.db, {
    organizationId: organization.id,
    actorId,
    code: `RET-${crypto.randomUUID().slice(0, 6)}`,
    name: 'Returns warehouse',
    locationType: 'WAREHOUSE',
    capabilities: ['STOCK_HOLDING', 'PURCHASE_RECEIVING', 'RETURN_RECEIVING'],
  });
  await createPriceDefinition(database.db, {
    organizationId: organization.id,
    actorId,
    variantId: variant.rows[0]!.id,
    currency: 'CNY',
    amount: '129.0000',
  });
  const supplier = await createSupplier(database.db, {
    organizationId: organization.id,
    actorId,
    code: `SUP-${crypto.randomUUID().slice(0, 6)}`,
    name: 'Return supplier',
  });
  const purchase = await createPurchase(database.db, {
    organizationId: organization.id,
    actorId,
    supplierId: supplier.id,
    currencyCode: 'CNY',
  });
  const purchaseLine = await addPurchaseLine(database.db, {
    organizationId: organization.id,
    actorId,
    purchaseId: purchase.id,
    variantId: variant.rows[0]!.id,
    quantity,
    unitPrice: '40.0000',
  });
  const placed = await placePurchase(database.db, {
    organizationId: organization.id,
    actorId,
    purchaseId: purchase.id,
    expectedVersion: purchaseLine.version,
  });
  const shipment = await createShipment(database.db, {
    organizationId: organization.id,
    actorId,
    receivingLocationId: location.id,
    transportMode: 'SEA',
    allocations: [{ purchaseLineId: placed.lines[0]!.id, quantity }],
  });
  const arrived = await markShipmentArrived(database.db, {
    organizationId: organization.id,
    actorId,
    shipmentId: shipment.id,
    expectedVersion: shipment.version,
    idempotencyKey: crypto.randomUUID(),
  });
  await postInboundReceipt(database.db, {
    organizationId: organization.id,
    actorId,
    shipmentId: shipment.id,
    lines: [{ shipmentAllocationId: arrived.allocations[0]!.id, condition: 'SELLABLE', quantity }],
    idempotencyKey: crypto.randomUUID(),
  });
  const worksheet = await createLandedCostWorksheet(database.db, {
    organizationId: organization.id,
    actorId,
    shipmentId: shipment.id,
    baseCurrencyCode: 'CNY',
  });
  await addLandedCostComponent(database.db, {
    organizationId: organization.id,
    revisionId: worksheet.revisionId,
    costType: 'INTERNATIONAL_FREIGHT',
    scope: 'GLOBAL',
    originalAmount: '100.0000',
    originalCurrencyCode: 'CNY',
    valueStatus: 'ACTUAL',
    allocationMethod: 'QUANTITY',
  });
  await finalizeLandedCostWorksheet(database.db, {
    organizationId: organization.id,
    actorId,
    revisionId: worksheet.revisionId,
  });
  return {
    organizationId: organization.id,
    actorId,
    locationId: location.id,
    variantId: variant.rows[0]!.id,
  };
}

async function deliveredOrder(
  input: Awaited<ReturnType<typeof returnFixture>>,
  outcome: 'DELIVERED' | 'FAILED' = 'DELIVERED',
  unitId?: string,
  quantity = '1',
) {
  const cart = await createGuestCart(database.db, {
    organizationId: input.organizationId,
    currency: 'CNY',
  });
  await addGuestCartLine(database.db, {
    token: cart.token,
    variantId: input.variantId,
    quantity,
    expectedVersion: cart.cart.version,
    idempotencyKey: crypto.randomUUID(),
  });
  const checkout = await createCheckout(database.db, { cartToken: cart.token });
  const contact = await updateCheckoutContact(database.db, {
    checkoutToken: checkout.token,
    cartToken: cart.token,
    expectedVersion: checkout.checkout.version,
    contact: { name: 'Return customer', phone: '01700000000' },
  });
  const addressed = await updateCheckoutAddress(database.db, {
    checkoutToken: checkout.token,
    cartToken: cart.token,
    expectedVersion: contact.version,
    address: {
      recipientName: 'Return customer',
      phone: '01700000000',
      addressLine1: '1 Return Road',
      countryCode: 'BD',
    },
  });
  const placed = await placeOrder(database.db, {
    checkoutToken: checkout.token,
    cartToken: cart.token,
    acceptedCalculationVersion: addressed.calculationVersion,
    acceptedCalculationFingerprint: addressed.calculationFingerprint,
    idempotencyKey: crypto.randomUUID(),
  });
  if (placed.kind !== 'PLACED') throw new Error('Expected a placed order.');
  const orderLine = await sql<{
    id: string;
  }>`select id from orders.order_lines where order_id=${placed.order.id}`.execute(database.db);
  const fulfillment = await createFulfillment(database.db, {
    organizationId: input.organizationId,
    actorId: input.actorId,
    orderId: placed.order.id,
    locationId: input.locationId,
    lines: [{ orderLineId: orderLine.rows[0]!.id, quantity }],
    idempotencyKey: crypto.randomUUID(),
  });
  if (unitId) {
    await allocateUnitsToFulfillment(database.db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      fulfillmentId: fulfillment.id,
      allocations: [{ fulfillmentLineId: fulfillment.lines[0]!.id, unitId }],
    });
  }
  const ready = await transitionFulfillment(database.db, {
    organizationId: input.organizationId,
    actorId: input.actorId,
    fulfillmentId: fulfillment.id,
    expectedVersion: fulfillment.version,
    nextStatus: 'READY',
  });
  const picking = await transitionFulfillment(database.db, {
    organizationId: input.organizationId,
    actorId: input.actorId,
    fulfillmentId: ready.id,
    expectedVersion: ready.version,
    nextStatus: 'PICKING',
  });
  const packed = await transitionFulfillment(database.db, {
    organizationId: input.organizationId,
    actorId: input.actorId,
    fulfillmentId: picking.id,
    expectedVersion: picking.version,
    nextStatus: 'PACKED',
  });
  const dispatched = await dispatchFulfillment(database.db, {
    organizationId: input.organizationId,
    actorId: input.actorId,
    fulfillmentId: packed.id,
    expectedVersion: packed.version,
    idempotencyKey: crypto.randomUUID(),
  });
  const delivery = await createDelivery(database.db, {
    organizationId: input.organizationId,
    actorId: input.actorId,
    fulfillmentId: dispatched.id,
    idempotencyKey: crypto.randomUUID(),
  });
  const booked = await recordManualCourierBooking(database.db, {
    organizationId: input.organizationId,
    actorId: input.actorId,
    deliveryId: delivery.id,
    expectedVersion: delivery.version,
    carrierName: 'Manual',
    trackingReference: crypto.randomUUID(),
    idempotencyKey: crypto.randomUUID(),
  });
  const inTransit = await dispatchDelivery(database.db, {
    organizationId: input.organizationId,
    actorId: input.actorId,
    deliveryId: booked.id,
    expectedVersion: booked.version,
    idempotencyKey: crypto.randomUUID(),
  });
  if (outcome === 'DELIVERED') {
    await markDelivered(database.db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      deliveryId: inTransit.id,
      expectedVersion: inTransit.version,
      idempotencyKey: crypto.randomUUID(),
    });
  } else {
    await markDeliveryFailed(database.db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      deliveryId: inTransit.id,
      expectedVersion: inTransit.version,
      reasonCode: 'UNREACHABLE',
      idempotencyKey: crypto.randomUUID(),
    });
  }
  const deliveryLine = await sql<{
    id: string;
  }>`select id from delivery.delivery_lines where delivery_id=${delivery.id}`.execute(database.db);
  return {
    orderId: placed.order.id,
    orderLineId: orderLine.rows[0]!.id,
    deliveryLineId: deliveryLine.rows[0]!.id,
    deliveryId: delivery.id,
  };
}

describe('reverse logistics', () => {
  it('ships and returns both priced and pending units without inventing costs or complete margin', async () => {
    const input = await returnFixture('2');
    const addition = await adjustInventory(database.db, {
      ...input,
      condition: 'SELLABLE',
      quantityDelta: '3',
      reasonCode: 'OPENING_BALANCE',
      idempotencyKey: crypto.randomUUID(),
    });
    const order = await deliveredOrder(input, 'DELIVERED', undefined, '4');
    expect(await listCogsRecognitions(database.db, input.organizationId)).toMatchObject([
      { delivery_id: order.deliveryId, pending_quantity: '2.000000', total_cost: '180.00000000' },
    ]);
    expect(await listCogsRecognitions(database.db, input.organizationId, [])).toEqual([]);
    await rebuildSalesFacts(database.db, input.organizationId);
    const margin =
      await sql`select acquisition_cost_amount, gross_margin_amount from analytics.sales_facts
      where source_order_line_id = ${order.orderLineId}`.execute(database.db);
    expect(margin.rows).toEqual([{ acquisition_cost_amount: null, gross_margin_amount: null }]);
    const created = await createReturnCase(database.db, {
      ...input,
      orderId: order.orderId,
      reasonCode: 'WRONG_SIZE',
      idempotencyKey: crypto.randomUUID(),
      lines: [
        { orderLineId: order.orderLineId, deliveryLineId: order.deliveryLineId, quantity: '4' },
      ],
    });
    const number = await sql<{ return_number: string }>`select return_number from returns.return_cases where id=${created.id}`.execute(database.db);
    const page = await listReturnCasePage(database.db, input.organizationId, {
      caseType: 'CUSTOMER_RETURN',
      search: number.rows[0]!.return_number,
    });
    expect(page.items).toEqual([expect.objectContaining({ id: created.id })]);
    expect(page.pagination.totalItems).toBe(1);
    await expect(getReturnCase(database.db, { organizationId: input.organizationId, returnCaseId: created.id }))
      .resolves.toMatchObject({ id: created.id });
    await authorizeReturnCase(database.db, {
      ...input,
      returnCaseId: created.id,
      expectedVersion: 1,
      idempotencyKey: crypto.randomUUID(),
    });
    const {
      rows: [line],
    } = await sql<{
      id: string;
    }>`select id from returns.return_lines where return_case_id=${created.id}`.execute(database.db);
    const command = {
      ...input,
      returnCaseId: created.id,
      idempotencyKey: crypto.randomUUID(),
      lines: [{ returnLineId: line!.id, quantity: '3', condition: 'INSPECTION' as const }],
    };
    const first = await postReturnReceipt(database.db, command);
    await expect(postReturnReceipt(database.db, command)).resolves.toEqual(first);
    await postReturnReceipt(database.db, {
      ...command,
      idempotencyKey: crypto.randomUUID(),
      lines: [{ ...command.lines[0]!, quantity: '1' }],
    });
    await expect(
      postReturnReceipt(database.db, {
        ...command,
        idempotencyKey: crypto.randomUUID(),
        lines: [{ ...command.lines[0]!, quantity: '1' }],
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    const facts = await sql`
      select (select sum(quantity)::text from costing.return_cost_layers where organization_id=${input.organizationId}) as priced,
        (select count(*)::int from costing.cogs_recoveries where organization_id=${input.organizationId}) as recoveries,
        (select sum(returned.quantity)::text from costing.pending_return_costs returned
          join costing.unvalued_inventory_additions source on source.id=returned.unvalued_addition_id
          where returned.organization_id=${input.organizationId} and source.inventory_transaction_id=${addition.transactionId}) as pending,
        (select remaining_quantity::text from costing.pending_cost_positions where organization_id=${input.organizationId}
          and condition_code='INSPECTION') as inspection`.execute(database.db);
    expect(facts.rows[0]).toEqual({
      priced: '2.000000',
      recoveries: 1,
      pending: '2.000000',
      inspection: '2.000000',
    });
    expect(await verifyReturnIntegrity(database.db, input.organizationId)).toEqual([]);
    expect(
      (await verifyCostingIntegrity(database.db, input.organizationId)).map((issue) => issue.code),
    ).toEqual(['UNCOSTED_INVENTORY', 'UNCOSTED_INVENTORY']);
  });

  it('shows a delivered pending-only fulfillment without recognizing a monetary amount', async () => {
    const input = await returnFixture('2');
    await moveInventoryCondition(database.db, {
      ...input,
      fromCondition: 'SELLABLE',
      toCondition: 'DAMAGED',
      quantity: '2',
      idempotencyKey: crypto.randomUUID(),
    });
    await adjustInventory(database.db, {
      ...input,
      condition: 'SELLABLE',
      quantityDelta: '1',
      reasonCode: 'OPENING_BALANCE',
      idempotencyKey: crypto.randomUUID(),
    });
    const order = await deliveredOrder(input);
    expect(await listCogsRecognitions(database.db, input.organizationId)).toMatchObject([
      {
        delivery_id: order.deliveryId,
        pending_quantity: '1.000000',
        total_cost: null,
        currency_code: null,
      },
    ]);
    const { rows } =
      await sql`select 1 from costing.cogs_recognitions where organization_id=${input.organizationId}`.execute(
        database.db,
      );
    expect(rows).toEqual([]);
    expect(await verifyCostingIntegrity(database.db, input.organizationId)).toEqual([
      expect.objectContaining({ code: 'HISTORICAL_COST_PENDING' }),
    ]);
  });
  it('keeps return intent commercial, then restores stock and recovers COGS only on the immutable receipt', async () => {
    const input = await returnFixture();
    const order = await deliveredOrder(input);
    const created = await createReturnCase(database.db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      orderId: order.orderId,
      reasonCode: 'WRONG_SIZE',
      lines: [
        { orderLineId: order.orderLineId, deliveryLineId: order.deliveryLineId, quantity: '1' },
      ],
      idempotencyKey: crypto.randomUUID(),
    });
    expect(
      (
        await sql<{
          quantity: string;
        }>`select sum(sellable_quantity)::text as quantity from inventory.inventory_levels where organization_id=${input.organizationId}`.execute(
          database.db,
        )
      ).rows[0]!.quantity,
    ).toBe('9.000000');
    await authorizeReturnCase(database.db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      returnCaseId: created.id,
      expectedVersion: 1,
      idempotencyKey: crypto.randomUUID(),
    });
    const line = await sql<{
      id: string;
    }>`select id from returns.return_lines where return_case_id=${created.id}`.execute(database.db);
    await postReturnReceipt(database.db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      returnCaseId: created.id,
      locationId: input.locationId,
      lines: [{ returnLineId: line.rows[0]!.id, condition: 'SELLABLE', quantity: '1' }],
      idempotencyKey: crypto.randomUUID(),
    });
    const receiptLine = await sql<{
      id: string;
      version: string;
    }>`select id,version::text from returns.return_receipt_lines where return_line_id=${line.rows[0]!.id}`.execute(
      database.db,
    );
    await inspectReturnReceiptLine(database.db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      returnReceiptLineId: receiptLine.rows[0]!.id,
      expectedVersion: Number(receiptLine.rows[0]!.version),
      quantity: '1',
      outcome: 'SELLABLE',
      idempotencyKey: crypto.randomUUID(),
    });
    const facts = await sql<{
      stock: string;
      return_layers: string;
      recoveries: string;
      status: string;
    }>`select (select sum(sellable_quantity)::text from inventory.inventory_levels where organization_id=${input.organizationId}) as stock, (select count(*)::text from costing.return_cost_layers where organization_id=${input.organizationId}) as return_layers, (select count(*)::text from costing.cogs_recoveries where organization_id=${input.organizationId}) as recoveries, (select case_status from returns.return_cases where id=${created.id}) as status`.execute(
      database.db,
    );
    expect(facts.rows[0]).toEqual({
      stock: '10.000000',
      return_layers: '1',
      recoveries: '1',
      status: 'OPEN',
    });
    expect(await verifyReturnIntegrity(database.db, input.organizationId)).toEqual([]);
    expect(await verifyCostingIntegrity(database.db, input.organizationId)).toEqual([]);
  });

  it('reconnects the exact dispatched Unit ID through a posted customer-return receipt', async () => {
    const input = await returnFixture('1');
    const item = await sql<{ version: string }>`
      select version::text from inventory.inventory_items
      where organization_id=${input.organizationId} and variant_id=${input.variantId}
    `.execute(database.db);
    const conversion = await convertStockToSerialized(database.db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      variantId: input.variantId,
      locationId: input.locationId,
      expectedVersion: Number(item.rows[0]!.version),
    });
    const unit = conversion.units[0]!;
    const order = await deliveredOrder(input, 'DELIVERED', unit.id);
    const dispatched = await getInventoryUnit(database.db, {
      organizationId: input.organizationId,
      unitId: unit.id,
    });
    expect(dispatched).toMatchObject({
      status: 'DISPATCHED',
      currentOrderId: order.orderId,
    });

    const returnCase = await createReturnCase(database.db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      orderId: order.orderId,
      reasonCode: 'WRONG_SIZE',
      lines: [
        {
          orderLineId: order.orderLineId,
          deliveryLineId: order.deliveryLineId,
          quantity: '1',
        },
      ],
      idempotencyKey: crypto.randomUUID(),
    });
    await authorizeReturnCase(database.db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      returnCaseId: returnCase.id,
      expectedVersion: 1,
      idempotencyKey: crypto.randomUUID(),
    });
    const returnLine = await sql<{ id: string }>`
      select id from returns.return_lines
      where organization_id=${input.organizationId} and return_case_id=${returnCase.id}
    `.execute(database.db);
    const receipt = await postReturnReceipt(database.db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      returnCaseId: returnCase.id,
      locationId: input.locationId,
      lines: [{ returnLineId: returnLine.rows[0]!.id, quantity: '1' }],
      idempotencyKey: crypto.randomUUID(),
    });
    const returned = await receiveReturnedUnit(database.db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      unitId: unit.id,
      expectedVersion: dispatched.version,
      receivingLocationId: input.locationId,
      sourceReturnReceiptId: receipt.id,
      conditionResult: 'GRADE_B',
      notes: 'Exact returned garment scanned at the returns desk.',
    });

    expect(returned).toMatchObject({
      status: 'RETURNED',
      inventoryCondition: 'INSPECTION',
      currentCondition: 'GRADE_B',
      locationId: input.locationId,
      sourceReturnReceiptId: null,
      currentFulfillmentId: null,
      currentOrderId: null,
    });
    const receiptAllocation = await sql<{
      return_receipt_id: string;
      unit_id: string;
    }>`
      select return_receipt_id, unit_id
      from inventory.unit_return_receipt_allocations
      where organization_id=${input.organizationId} and unit_id=${unit.id}
    `.execute(database.db);
    expect(receiptAllocation.rows[0]).toEqual({
      return_receipt_id: receipt.id,
      unit_id: unit.id,
    });
    const events = await listUnitEvents(database.db, {
      organizationId: input.organizationId,
      unitId: unit.id,
    });
    expect(events[0]).toMatchObject({
      eventType: 'RETURNED',
      referenceType: 'returns.return_receipt',
      referenceId: receipt.id,
    });
    expect(
      (
        await reconcileSerializedInventory(database.db, {
          organizationId: input.organizationId,
          variantId: input.variantId,
          locationId: input.locationId,
        })
      ).isConsistent,
    ).toBe(true);
    expect(await verifyReturnIntegrity(database.db, input.organizationId)).toEqual([]);
    expect(await verifyCostingIntegrity(database.db, input.organizationId)).toEqual([]);
  });

  it('can sell returned sellable stock again without losing its cost provenance', async () => {
    const input = await returnFixture('1');
    const original = await deliveredOrder(input);
    const created = await createReturnCase(database.db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      orderId: original.orderId,
      reasonCode: 'WRONG_SIZE',
      lines: [
        {
          orderLineId: original.orderLineId,
          deliveryLineId: original.deliveryLineId,
          quantity: '1',
        },
      ],
      idempotencyKey: crypto.randomUUID(),
    });
    await authorizeReturnCase(database.db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      returnCaseId: created.id,
      expectedVersion: 1,
      idempotencyKey: crypto.randomUUID(),
    });
    const line = await sql<{
      id: string;
    }>`select id from returns.return_lines where return_case_id=${created.id}`.execute(database.db);
    await postReturnReceipt(database.db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      returnCaseId: created.id,
      locationId: input.locationId,
      lines: [{ returnLineId: line.rows[0]!.id, condition: 'SELLABLE', quantity: '1' }],
      idempotencyKey: crypto.randomUUID(),
    });
    const receiptLine = await sql<{
      id: string;
      version: string;
    }>`select id,version::text from returns.return_receipt_lines where return_line_id=${line.rows[0]!.id}`.execute(
      database.db,
    );
    await inspectReturnReceiptLine(database.db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      returnReceiptLineId: receiptLine.rows[0]!.id,
      expectedVersion: Number(receiptLine.rows[0]!.version),
      quantity: '1',
      outcome: 'SELLABLE',
      idempotencyKey: crypto.randomUUID(),
    });

    await expect(deliveredOrder(input)).resolves.toBeDefined();
    const facts = await sql<{ assignments: string; returned_remaining: string }>`select
      (select count(*)::text from costing.outbound_cost_assignments where organization_id=${input.organizationId}) as assignments,
      (select sum(remaining_quantity)::text from costing.return_cost_layer_positions where organization_id=${input.organizationId}) as returned_remaining`.execute(
      database.db,
    );
    expect(facts.rows[0]).toEqual({ assignments: '2', returned_remaining: '0.000000' });
    expect(await verifyCostingIntegrity(database.db, input.organizationId)).toEqual([]);
  });

  it('rolls back reverse inventory and cost facts together and does not reveal another tenant case', async () => {
    const input = await returnFixture();
    const order = await deliveredOrder(input);
    const created = await createReturnCase(database.db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      orderId: order.orderId,
      reasonCode: 'OTHER',
      lines: [{ orderLineId: order.orderLineId, quantity: '1' }],
      idempotencyKey: crypto.randomUUID(),
    });
    await authorizeReturnCase(database.db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      returnCaseId: created.id,
      expectedVersion: 1,
      idempotencyKey: crypto.randomUUID(),
    });
    const line = await sql<{
      id: string;
    }>`select id from returns.return_lines where return_case_id=${created.id}`.execute(database.db);
    await expect(
      postReturnReceipt(database.db, {
        organizationId: input.organizationId,
        actorId: input.actorId,
        returnCaseId: created.id,
        locationId: input.locationId,
        lines: [{ returnLineId: line.rows[0]!.id, condition: 'SELLABLE', quantity: '1' }],
        idempotencyKey: crypto.randomUUID(),
        fault: () => {
          throw new Error('return fault');
        },
      }),
    ).rejects.toThrow('return fault');
    const rollback = await sql<{
      receipts: string;
      layers: string;
      stock: string;
    }>`select (select count(*)::text from returns.return_receipts where return_case_id=${created.id}) as receipts, (select count(*)::text from costing.return_cost_layers where organization_id=${input.organizationId}) as layers, (select sum(sellable_quantity)::text from inventory.inventory_levels where organization_id=${input.organizationId}) as stock`.execute(
      database.db,
    );
    expect(rollback.rows[0]).toEqual({ receipts: '0', layers: '0', stock: '9.000000' });
    const other = await createOrganization(database.db, {
      code: `other-${crypto.randomUUID().slice(0, 8)}`,
      displayName: 'Other',
      timezone: 'UTC',
      defaultLocale: 'en',
      defaultCurrency: 'CNY',
    });
    await expect(
      authorizeReturnCase(database.db, {
        organizationId: other.id,
        actorId: input.actorId,
        returnCaseId: created.id,
        expectedVersion: 1,
        idempotencyKey: crypto.randomUUID(),
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('treats RTO as a failed-delivery reverse receipt and never fabricates COGS recovery', async () => {
    const input = await returnFixture();
    const order = await deliveredOrder(input, 'FAILED');
    const rto = await initiateRto(database.db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      deliveryId: order.deliveryId,
      idempotencyKey: crypto.randomUUID(),
    });
    const line = await sql<{
      id: string;
    }>`select id from returns.return_lines where return_case_id=${rto.id}`.execute(database.db);
    await postReturnReceipt(database.db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      returnCaseId: rto.id,
      locationId: input.locationId,
      lines: [{ returnLineId: line.rows[0]!.id, condition: 'INSPECTION', quantity: '1' }],
      idempotencyKey: crypto.randomUUID(),
    });
    const facts = await sql<{ layers: string; recoveries: string; inspection: string }>`select
      (select count(*)::text from costing.return_cost_layers where organization_id=${input.organizationId}) as layers,
      (select count(*)::text from costing.cogs_recoveries where organization_id=${input.organizationId}) as recoveries,
      (select quantity::text from inventory.inventory_level_conditions where organization_id=${input.organizationId} and condition_code='INSPECTION') as inspection`.execute(
      database.db,
    );
    expect(facts.rows[0]).toEqual({ layers: '1', recoveries: '0', inspection: '1.000000' });
  });

  it('serializes concurrent reverse receipts so physical stock and COGS recovery are posted once', async () => {
    const input = await returnFixture();
    const order = await deliveredOrder(input);
    const created = await createReturnCase(database.db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      orderId: order.orderId,
      reasonCode: 'OTHER',
      lines: [{ orderLineId: order.orderLineId, quantity: '1' }],
      idempotencyKey: crypto.randomUUID(),
    });
    await authorizeReturnCase(database.db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      returnCaseId: created.id,
      expectedVersion: 1,
      idempotencyKey: crypto.randomUUID(),
    });
    const line = await sql<{
      id: string;
    }>`select id from returns.return_lines where return_case_id=${created.id}`.execute(database.db);
    const first = createDatabase({
      connectionString: process.env.TEST_DATABASE_URL!,
      maxConnections: 1,
    });
    const second = createDatabase({
      connectionString: process.env.TEST_DATABASE_URL!,
      maxConnections: 1,
    });
    try {
      const attempts = await Promise.allSettled(
        [first, second].map((client) =>
          postReturnReceipt(client.db, {
            organizationId: input.organizationId,
            actorId: input.actorId,
            returnCaseId: created.id,
            locationId: input.locationId,
            lines: [{ returnLineId: line.rows[0]!.id, condition: 'SELLABLE', quantity: '1' }],
            idempotencyKey: crypto.randomUUID(),
          }),
        ),
      );
      expect(attempts.filter((attempt) => attempt.status === 'fulfilled')).toHaveLength(1);
      expect(attempts.filter((attempt) => attempt.status === 'rejected')).toHaveLength(1);
    } finally {
      await Promise.all([first.close(), second.close()]);
    }
    const facts = await sql<{
      stock: string;
      receipts: string;
      layers: string;
      recoveries: string;
    }>`select
      (select sum(sellable_quantity)::text from inventory.inventory_levels where organization_id=${input.organizationId}) as stock,
      (select count(*)::text from returns.return_receipts where return_case_id=${created.id}) as receipts,
      (select count(*)::text from costing.return_cost_layers where organization_id=${input.organizationId}) as layers,
      (select count(*)::text from costing.cogs_recoveries where organization_id=${input.organizationId}) as recoveries`.execute(
      database.db,
    );
    expect(facts.rows[0]).toEqual({
      stock: '9.000000',
      receipts: '1',
      layers: '1',
      recoveries: '1',
    });
  });
});
