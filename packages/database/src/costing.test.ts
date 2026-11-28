import { afterAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';

import { rebuildAnalyticsProjections, verifyAnalyticsIntegrity } from './analytics.js';
import { postSyntheticOpeningStockCost } from './post-inventory-valuation.js';
import { addGuestCartLine, createGuestCart } from './cart.js';
import {
  addLandedCostComponent,
  allocateDeterministically,
  CostingDomainError,
  createLandedCostRevision,
  createLandedCostWorksheet,
  discardLandedCostDraftRevision,
  finalizeLandedCostWorksheet,
  getInventoryValuation,
  getInventoryValuationDetail,
  getLandedCostWorksheet,
  listCostLayers,
  listCostingJournal,
  retryHistoricalCostVerification,
  listCogsRecognitions,
  listInventoryValuationQueue,
  listLandedCostWorksheets,
  listOutboundCostAssignments,
  postExistingStockValuation,
  postHistoricalCost,
  previewHistoricalCostPosting,
  postExistingStockCorrection,
  previewExistingStockCorrection,
  previewExistingStockValuation,
  recoverStockValuationPosting,
  retryStockValuationVerification,
  submitHistoricalStockCostReview,
  decideHistoricalStockCostReview,
  previewLandedCostWorksheet,
  verifyCostingIntegrity,
} from './costing.js';
import { createDatabase } from './index.js';
import {
  adjustInventory,
  approveWarehouseTransfer,
  closeWarehouseTransferDiscrepancy,
  createWarehouseTransfer,
  dispatchWarehouseTransfer,
  listInventoryPositions,
  moveInventoryCondition,
  receiveWarehouseTransfer,
} from './inventory.js';
import {
  createDelivery,
  dispatchDelivery,
  markDelivered,
  markDeliveryFailed,
  recordManualCourierBooking,
} from './delivery.js';
import { createFulfillment, dispatchFulfillment, transitionFulfillment } from './fulfillment.js';
import { createExpense, createExpenseCategory } from './finance.js';
import {
  createCheckout,
  placeOrder,
  updateCheckoutAddress,
  updateCheckoutContact,
} from './orders.js';
import { executeIntegrityRun, requestIntegrityRun } from './integrity.js';
import { createOrganization, createOwnerMembership } from './platform.js';
import { authorizeReturnCase, createReturnCase, postReturnReceipt } from './returns.js';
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
import { createLocation } from './warehouse.js';

const database = createDatabase({
  connectionString: process.env.TEST_DATABASE_URL!,
  maxConnections: 8,
});
afterAll(async () => database.close());

async function receivedShipment({ skipReceiving = false }: { skipReceiving?: boolean } = {}) {
  const organization = await createOrganization(database.db, {
    code: `costing-${crypto.randomUUID().slice(0, 10)}`,
    displayName: 'Costing test',
    timezone: 'UTC',
    defaultLocale: 'en',
    defaultCurrency: 'CNY',
  });
  const actorId = crypto.randomUUID();
  const type = await sql<{
    id: string;
  }>`insert into catalog.product_types (organization_id, code, name) values (${organization.id}, ${`cost-${crypto.randomUUID().slice(0, 8)}`}, 'Cost product') returning id`.execute(
    database.db,
  );
  const product = await sql<{
    id: string;
  }>`insert into catalog.products (organization_id, product_type_id, handle, title, status, publication_status, published_at) values (${organization.id}, ${type.rows[0]!.id}, ${`cost-${crypto.randomUUID().slice(0, 8)}`}, 'Cost product', 'ACTIVE', 'PUBLISHED', now()) returning id`.execute(
    database.db,
  );
  const skuString = `COST-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const variant = await sql<{
    id: string;
  }>`insert into catalog.product_variants (organization_id, product_id, sku, sku_normalized, option_signature) values (${organization.id}, ${product.rows[0]!.id}, ${skuString}, ${skuString}, 'default') returning id`.execute(
    database.db,
  );
  const location = await createLocation(database.db, {
    organizationId: organization.id,
    actorId,
    code: `COST-${crypto.randomUUID().slice(0, 6)}`,
    name: 'Cost warehouse',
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
    code: `COST-${crypto.randomUUID().slice(0, 6)}`,
    name: 'Cost supplier',
  });
  const purchase = await createPurchase(database.db, {
    organizationId: organization.id,
    actorId,
    supplierId: supplier.id,
    currencyCode: 'CNY',
  });
  const lined = await addPurchaseLine(database.db, {
    organizationId: organization.id,
    actorId,
    purchaseId: purchase.id,
    variantId: variant.rows[0]!.id,
    quantity: '10',
    unitPrice: '40.0000',
  });
  const placed = await placePurchase(database.db, {
    organizationId: organization.id,
    actorId,
    purchaseId: purchase.id,
    expectedVersion: lined.version,
  });
  const shipment = await createShipment(database.db, {
    organizationId: organization.id,
    actorId,
    receivingLocationId: location.id,
    transportMode: 'SEA',
    allocations: [{ purchaseLineId: placed.lines[0]!.id, quantity: '10' }],
  });
  const arrived = await markShipmentArrived(database.db, {
    organizationId: organization.id,
    actorId,
    shipmentId: shipment.id,
    expectedVersion: shipment.version,
    idempotencyKey: crypto.randomUUID(),
  });
  const allocationId = arrived.allocations[0]!.id;
  if (!skipReceiving) {
    for (const quantity of ['6', '4']) {
      await postInboundReceipt(database.db, {
        organizationId: organization.id,
        actorId,
        shipmentId: shipment.id,
        lines: [{ shipmentAllocationId: allocationId, condition: 'SELLABLE', quantity }],
        idempotencyKey: crypto.randomUUID(),
      });
    }
  }
  return {
    organizationId: organization.id,
    actorId,
    shipmentId: shipment.id,
    locationId: location.id,
    variantId: variant.rows[0]!.id,
  };
}

async function createPackedFulfillment(
  input: Awaited<ReturnType<typeof receivedShipment>>,
  quantity: string,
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
    contact: { name: 'Cost Buyer', phone: '01700000000' },
  });
  const addressed = await updateCheckoutAddress(database.db, {
    checkoutToken: checkout.token,
    cartToken: cart.token,
    expectedVersion: contact.version,
    address: {
      recipientName: 'Cost Buyer',
      phone: '01700000000',
      addressLine1: '1 Cost Road',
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
  if (placed.kind !== 'PLACED') throw new Error('Expected an Order to be placed.');
  const orderLine = await sql<{
    id: string;
  }>`select id from orders.order_lines where order_id = ${placed.order.id}`.execute(database.db);
  const created = await createFulfillment(database.db, {
    organizationId: input.organizationId,
    actorId: input.actorId,
    orderId: placed.order.id,
    locationId: input.locationId,
    lines: [{ orderLineId: orderLine.rows[0]!.id, quantity }],
    idempotencyKey: crypto.randomUUID(),
  });
  const ready = await transitionFulfillment(database.db, {
    organizationId: input.organizationId,
    actorId: input.actorId,
    fulfillmentId: created.id,
    expectedVersion: created.version,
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
  return packed;
}

async function createDispatchedDelivery(
  input: Awaited<ReturnType<typeof receivedShipment>>,
  quantity: string,
) {
  const packed = await createPackedFulfillment(input, quantity);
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
  return {
    dispatched,
    inTransit: await dispatchDelivery(database.db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      deliveryId: booked.id,
      expectedVersion: booked.version,
      idempotencyKey: crypto.randomUUID(),
    }),
  };
}

async function finalizeFreight(
  input: Awaited<ReturnType<typeof receivedShipment>>,
  amount: string,
) {
  const worksheet = await createLandedCostWorksheet(database.db, {
    ...input,
    baseCurrencyCode: 'CNY',
  });
  await addLandedCostComponent(database.db, {
    organizationId: input.organizationId,
    revisionId: worksheet.revisionId,
    costType: 'INTERNATIONAL_FREIGHT',
    scope: 'GLOBAL',
    originalAmount: amount,
    originalCurrencyCode: 'CNY',
    valueStatus: amount.startsWith('-') ? 'CREDIT' : 'ACTUAL',
    allocationMethod: 'QUANTITY',
  });
  await finalizeLandedCostWorksheet(database.db, {
    organizationId: input.organizationId,
    actorId: input.actorId,
    revisionId: worksheet.revisionId,
  });
  return worksheet;
}

describe('landed-cost deterministic allocation', () => {
  it('values three and four traced units, resolves the finding, then carries posted cost through dispatch and return', async () => {
    const input = await receivedShipment({ skipReceiving: true });
    const email = `${input.actorId}@example.test`;
    await sql`insert into iam.users (id, name, email, email_normalized) values (${input.actorId}, 'Test owner', ${email}, ${email})`.execute(
      database.db,
    );
    await createOwnerMembership(database.db, input.organizationId, input.actorId, 'Test owner');
    await adjustInventory(database.db, {
      ...input,
      condition: 'SELLABLE',
      quantityDelta: '7',
      reasonCode: 'OPENING_BALANCE',
      idempotencyKey: crypto.randomUUID(),
    });
    const queue = await listInventoryValuationQueue(database.db, {
      ...input,
      page: 1,
      pageSize: 1,
    });
    const positionId = queue.items[0]!.positionId;
    const detail = (await getInventoryValuationDetail(database.db, { ...input, positionId }))!;
    const initial = await requestIntegrityRun(database.db, {
      ...input,
      triggerType: 'MANUAL',
      checkIds: ['costing.core'],
    });
    expect((await executeIntegrityRun(database.db, initial.id))?.status).toBe('SUCCEEDED');
    const valuation = {
      sourceId: detail.sources[0]!.id,
      quantity: '3',
      amount: '30',
      amountKind: 'UNIT' as const,
      evidenceType: 'OPENING_STOCK_SCHEDULE' as const,
      evidenceReference: 'Synthetic opening schedule',
      evidenceDate: '2020-01-01',
    };
    const request = { ...input, positionId, valuation };
    await expect(
      previewExistingStockValuation(database.db, { ...request, actorId: crypto.randomUUID() }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const preview = await previewExistingStockValuation(database.db, request);
    expect(preview).toMatchObject({
      totalCost: '90.00000000',
      onHandQuantity: '7.000000',
      remainingUnvaluedQuantity: '4.000000',
    });
    const command = { ...request, revision: preview.revision, idempotencyKey: crypto.randomUUID() };
    const stopped = { ...command, idempotencyKey: crypto.randomUUID() };
    expect(await recoverStockValuationPosting(database.db, stopped)).toEqual({ status: 'UNKNOWN' });
    expect(await recoverStockValuationPosting(database.db, stopped, true)).toEqual({
      status: 'ABANDONED',
    });
    await expect(postExistingStockValuation(database.db, stopped)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    const [first, retry] = await Promise.all([
      postExistingStockValuation(database.db, command),
      postExistingStockValuation(database.db, command),
    ]);
    expect(retry.id).toBe(first.id);
    expect(await recoverStockValuationPosting(database.db, command, true)).toMatchObject({
      status: 'POSTED',
      valuation: { id: first.id },
    });
    await expect(
      postExistingStockValuation(database.db, { ...command, idempotencyKey: crypto.randomUUID() }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    const verifyPost = async (id: string) => {
      const run = await retryStockValuationVerification(database.db, { ...input, valuationId: id });
      expect((await executeIntegrityRun(database.db, run.id))?.status).toBe('SUCCEEDED');
      const {
        rows: [issue],
      } = await sql<{
        status: string;
      }>`select status from platform.integrity_issues where organization_id=${input.organizationId} and entity_id=${positionId} and issue_type='UNCOSTED_INVENTORY'`.execute(
        database.db,
      );
      return issue?.status;
    };
    const check = { ...input, valuationId: first.id };
    const failedRun = await retryStockValuationVerification(database.db, check);
    await sql`update platform.integrity_runs set status='FAILED', completed_at=now() where id=${failedRun.id}`.execute(
      database.db,
    );
    const [recheck, duplicate] = await Promise.all([
      retryStockValuationVerification(database.db, check),
      retryStockValuationVerification(database.db, check),
    ]);
    expect(recheck.id).not.toBe(failedRun.id);
    expect(duplicate.id).toBe(recheck.id);
    expect(await verifyPost(first.id)).toBe('OPEN');
    expect(await recoverStockValuationPosting(database.db, command)).toMatchObject({
      status: 'POSTED',
      valuation: { verificationStatus: 'SUCCEEDED' },
    });
    const last = { ...request, valuation: { ...valuation, quantity: '4', amount: '40' } };
    const next = await previewExistingStockValuation(database.db, last);
    const second = await postExistingStockValuation(database.db, {
      ...last,
      revision: next.revision,
      idempotencyKey: crypto.randomUUID(),
    });
    expect(await verifyPost(second.id)).toBe('RESOLVED');
    expect(
      (await getInventoryValuationDetail(database.db, { ...input, positionId }))?.position,
    ).toMatchObject({
      onHandQuantity: '7.000000',
      valuedQuantity: '7.000000',
      unvaluedQuantity: '0.000000',
    });
    expect(
      (
        await sql`select id from inventory.inventory_movement_lines where organization_id=${input.organizationId}`.execute(
          database.db,
        )
      ).rows,
    ).toHaveLength(1);
    const correction = {
      ...input,
      valuationId: first.id,
      correction: {
        correctedTotal: '100',
        evidenceReference: 'Corrected schedule',
        reason: 'Updated supplier evidence',
      },
    };
    const correctionPreview = await previewExistingStockCorrection(database.db, correction);
    expect(correctionPreview).toMatchObject({
      previousTotal: '90.00000000',
      correctedTotal: '100.00000000',
    });
    const correctionCommand = {
      ...correction,
      revision: correctionPreview.revision,
      idempotencyKey: crypto.randomUUID(),
    };
    const corrected = await postExistingStockCorrection(database.db, correctionCommand);
    await expect(postExistingStockCorrection(database.db, correctionCommand)).resolves.toEqual(
      corrected,
    );
    const { items: history } = await listInventoryValuationQueue(database.db, {
      ...input,
      page: 1,
      pageSize: 10,
      historical: true,
    });
    expect(history.map((item) => item.positionId)).toContain(positionId);
    const flow = await createDispatchedDelivery(input, '1');
    const rest = await createPackedFulfillment(input, '2');
    await dispatchFulfillment(database.db, {
      ...input,
      fulfillmentId: rest.id,
      expectedVersion: rest.version,
      idempotencyKey: crypto.randomUUID(),
    });
    const {
      rows: [apportioned],
    } = await sql<{ total: string }>`select sum(line.total_cost)::text as total
      from costing.outbound_cost_assignment_lines line join costing.cost_layers layer on layer.id=line.cost_layer_id
      where layer.existing_stock_valuation_id=${first.id}`.execute(database.db);
    expect(apportioned?.total).toBe('100.00000000');
    await markDelivered(database.db, {
      ...input,
      deliveryId: flow.inTransit.id,
      expectedVersion: flow.inTransit.version,
      idempotencyKey: crypto.randomUUID(),
    });
    const {
      rows: [deliveryLine],
    } = await sql<{ id: string; orderLineId: string; orderId: string }>`
      select line.id, line.order_line_id as "orderLineId", delivery.order_id as "orderId" from delivery.delivery_lines line
      join delivery.deliveries delivery on delivery.id=line.delivery_id where delivery.id=${flow.inTransit.id}`.execute(
      database.db,
    );
    const returned = await createReturnCase(database.db, {
      ...input,
      orderId: deliveryLine!.orderId,
      reasonCode: 'WRONG_SIZE',
      idempotencyKey: crypto.randomUUID(),
      lines: [
        { orderLineId: deliveryLine!.orderLineId, deliveryLineId: deliveryLine!.id, quantity: '1' },
      ],
    });
    await authorizeReturnCase(database.db, {
      ...input,
      returnCaseId: returned.id,
      expectedVersion: 1,
      idempotencyKey: crypto.randomUUID(),
    });
    const {
      rows: [line],
    } = await sql<{
      id: string;
    }>`select id from returns.return_lines where return_case_id=${returned.id}`.execute(
      database.db,
    );
    await postReturnReceipt(database.db, {
      ...input,
      returnCaseId: returned.id,
      idempotencyKey: crypto.randomUUID(),
      lines: [{ returnLineId: line!.id, condition: 'INSPECTION', quantity: '1' }],
    });
    const {
      rows: [priced],
    } = await sql<{
      unit_cost: string;
      source: string;
    }>`select returned.unit_cost::text, layer.existing_stock_valuation_id as source
      from costing.return_cost_layers returned join costing.outbound_cost_assignment_lines outbound on outbound.id=returned.original_outbound_assignment_line_id
      join costing.cost_layers layer on layer.id=outbound.cost_layer_id where returned.organization_id=${input.organizationId}`.execute(
      database.db,
    );
    expect(priced).toEqual({ unit_cost: '33.33333333', source: first.id });
    await expect(previewExistingStockCorrection(database.db, correction)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    const reviewRequest = {
      ...input,
      positionId,
      valuationId: first.id,
      proposedTotal: '95',
      evidenceReference: 'Finance review schedule',
      reason: 'Units already dispatched',
      requestKey: crypto.randomUUID(),
    };
    const review = await submitHistoricalStockCostReview(database.db, reviewRequest);
    expect(review.status).toBe('OPEN');
    const reviewQueue = {
      ...input,
      page: 1,
      pageSize: 10,
      historical: true,
      awaitingFinanceReview: true,
    };
    expect((await listInventoryValuationQueue(database.db, reviewQueue)).totalCount).toBe(1);
    await expect(submitHistoricalStockCostReview(database.db, reviewRequest)).resolves.toEqual(
      review,
    );
    const decision = {
      ...input,
      reviewId: review.id,
      decision: 'ACCOUNTING_RECORDED' as const,
      accountingReference: 'SYNTHETIC-JOURNAL-01',
      accountingPeriod: 'Synthetic reporting period',
      decisionNote: 'Recorded by the Finance reviewer.',
    };
    await expect(
      decideHistoricalStockCostReview(database.db, { ...decision, accountingPeriod: '' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await expect(
      decideHistoricalStockCostReview(database.db, { ...decision, actorId: crypto.randomUUID() }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((await decideHistoricalStockCostReview(database.db, decision)).status).toBe(
      'ACCOUNTING_RECORDED',
    );
    expect((await listInventoryValuationQueue(database.db, reviewQueue)).totalCount).toBe(0);
    expect(
      (await getInventoryValuationDetail(database.db, { ...input, positionId }))?.historicalReviews,
    ).toMatchObject([{ id: review.id, accountingReference: 'SYNTHETIC-JOURNAL-01' }]);
    const {
      rows: [facts],
    } = await sql<{
      adjustments: number;
    }>`select count(*)::int as adjustments from costing.cost_layer_adjustments where organization_id=${input.organizationId}`.execute(
      database.db,
    );
    expect(facts?.adjustments).toBe(1);
    expect(await verifyCostingIntegrity(database.db, input.organizationId)).toEqual([]);
  });

  it('keeps an entirely written-off source discoverable for Finance review without creating a cost layer', async () => {
    const input = await receivedShipment({ skipReceiving: true });
    const email = `${input.actorId}@example.test`;
    await sql`insert into iam.users (id, name, email, email_normalized) values (${input.actorId}, 'Test owner', ${email}, ${email})`.execute(
      database.db,
    );
    await createOwnerMembership(database.db, input.organizationId, input.actorId, 'Test owner');
    await adjustInventory(database.db, {
      ...input,
      condition: 'SELLABLE',
      quantityDelta: '2',
      reasonCode: 'OPENING_BALANCE',
      idempotencyKey: crypto.randomUUID(),
    });
    await adjustInventory(database.db, {
      ...input,
      condition: 'SELLABLE',
      quantityDelta: '-2',
      reasonCode: 'DAMAGE',
      idempotencyKey: crypto.randomUUID(),
    });
    expect(
      (await listInventoryValuationQueue(database.db, { ...input, page: 1, pageSize: 10 }))
        .totalCount,
    ).toBe(0);
    const {
      items: [position],
    } = await listInventoryValuationQueue(database.db, {
      ...input,
      page: 1,
      pageSize: 10,
      historical: true,
    });
    const detail = await getInventoryValuationDetail(database.db, {
      ...input,
      positionId: position!.positionId,
    });
    const source = detail!.historicalSources[0]!;
    expect(source.writtenOffQuantity).toBe('2.000000');
    const review = await submitHistoricalStockCostReview(database.db, {
      ...input,
      positionId: position!.positionId,
      sourceId: source.sourceId,
      proposedTotal: '25',
      evidenceReference: 'Synthetic damage report',
      reason: 'Written-off stock cost evidence',
      requestKey: crypto.randomUUID(),
    });
    expect(review.status).toBe('OPEN');
    expect(
      (
        await sql`select id from costing.cost_layers where organization_id=${input.organizationId}`.execute(
          database.db,
        )
      ).rows,
    ).toEqual([]);
  });
  it('posts historical source costs across sales, returned stock, pending dispatch and losses with replay protection', async () => {
    const input = await receivedShipment({ skipReceiving: true });
    const email = `${input.actorId}@example.test`;
    await sql`insert into iam.users(id,name,email,email_normalized) values(${input.actorId},'Owner',${email},${email})`.execute(
      database.db,
    );
    await createOwnerMembership(database.db, input.organizationId, input.actorId, 'Owner');
    await adjustInventory(database.db, {
      ...input,
      condition: 'SELLABLE',
      quantityDelta: '7',
      reasonCode: 'OPENING_BALANCE',
      idempotencyKey: crypto.randomUUID(),
    });
    const {
      items: [position],
    } = await listInventoryValuationQueue(database.db, { ...input, page: 1, pageSize: 20 });
    const detail = (await getInventoryValuationDetail(database.db, {
      ...input,
      positionId: position!.positionId,
    }))!;
    const sourceId = detail.sources[0]!.id;
    const flow = await createDispatchedDelivery(input, '2');
    await markDelivered(database.db, {
      ...input,
      deliveryId: flow.inTransit.id,
      expectedVersion: flow.inTransit.version,
      idempotencyKey: crypto.randomUUID(),
    });
    const {
      rows: [dl],
    } = await sql<{
      id: string;
      orderLineId: string;
      orderId: string;
    }>`select l.id,l.order_line_id as "orderLineId",d.order_id as "orderId" from delivery.delivery_lines l join delivery.deliveries d on d.id=l.delivery_id where d.id=${flow.inTransit.id}`.execute(
      database.db,
    );
    const returned = await createReturnCase(database.db, {
      ...input,
      orderId: dl!.orderId,
      reasonCode: 'WRONG_SIZE',
      idempotencyKey: crypto.randomUUID(),
      lines: [{ orderLineId: dl!.orderLineId, deliveryLineId: dl!.id, quantity: '1' }],
    });
    await authorizeReturnCase(database.db, {
      ...input,
      returnCaseId: returned.id,
      expectedVersion: 1,
      idempotencyKey: crypto.randomUUID(),
    });
    const {
      rows: [rl],
    } = await sql<{
      id: string;
    }>`select id from returns.return_lines where return_case_id=${returned.id}`.execute(
      database.db,
    );
    await postReturnReceipt(database.db, {
      ...input,
      returnCaseId: returned.id,
      idempotencyKey: crypto.randomUUID(),
      lines: [{ returnLineId: rl!.id, condition: 'INSPECTION', quantity: '1' }],
    });
    const pending = await createPackedFulfillment(input, '1');
    await dispatchFulfillment(database.db, {
      ...input,
      fulfillmentId: pending.id,
      expectedVersion: pending.version,
      idempotencyKey: crypto.randomUUID(),
    });
    await adjustInventory(database.db, {
      ...input,
      condition: 'SELLABLE',
      quantityDelta: '-1',
      reasonCode: 'DAMAGE',
      idempotencyKey: crypto.randomUUID(),
    });
    const review = await submitHistoricalStockCostReview(database.db, {
      ...input,
      positionId: position!.positionId,
      sourceId,
      proposedTotal: '70',
      evidenceReference: 'Synthetic invoice',
      reason: 'Late evidence for source',
      requestKey: crypto.randomUUID(),
    });
    const posting = {
      reportingPeriod: '2026-11',
      treatment: 'CURRENT_PERIOD_EVIDENCE' as const,
      decisionNote: 'Verified the source and reporting month.',
    };
    const request = { ...input, reviewId: review.id, posting };
    const preview = await previewHistoricalCostPosting(database.db, request);
    expect(preview.effects).toEqual(
      expect.arrayContaining([
        { category: 'ON_HAND', quantity: '4.000000', amount: '40.00000000' },
        { category: 'DELIVERED', quantity: '1.000000', amount: '10.00000000' },
        { category: 'DISPATCHED', quantity: '1.000000', amount: '10.00000000' },
        { category: 'WRITTEN_OFF', quantity: '1.000000', amount: '10.00000000' },
      ]),
    );
    const command = { ...request, revision: preview.revision };
    await expect(
      postHistoricalCost(database.db, { ...command, actorId: crypto.randomUUID() }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const reviewerId = crypto.randomUUID();
    const reviewerEmail = `${reviewerId}@example.test`;
    await sql`insert into iam.users(id,name,email,email_normalized) values(${reviewerId},'Finance reviewer',${reviewerEmail},${reviewerEmail})`.execute(
      database.db,
    );
    const {
      rows: [membership],
    } = await sql<{
      id: string;
    }>`insert into iam.organization_memberships(organization_id,user_id,membership_type,status)
      values(${input.organizationId},${reviewerId},'STANDARD','ACTIVE') returning id`.execute(
      database.db,
    );
    await sql`insert into iam.membership_capability_grants(membership_id,capability_code)
      values(${membership!.id},'costing.view'),(${membership!.id},'costing.valuation.review')`.execute(
      database.db,
    );
    await expect(
      previewHistoricalCostPosting(database.db, { ...request, actorId: reviewerId }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await sql`insert into iam.membership_capability_grants(membership_id,capability_code) values(${membership!.id},'costing.valuation.review.post')`.execute(
      database.db,
    );
    const other = await createLocation(database.db, {
      ...input,
      code: 'REVIEW-OUTSIDE',
      name: 'Other review scope',
      locationType: 'WAREHOUSE',
      capabilities: ['STOCK_HOLDING'],
    });
    await sql`insert into iam.membership_scopes(organization_id,membership_id,capability_code,scope_type,scope_id)
      values(${input.organizationId},${membership!.id},'costing.valuation.review','LOCATION',${input.locationId}),
        (${input.organizationId},${membership!.id},'costing.valuation.review.post','LOCATION',${other.id})`.execute(
      database.db,
    );
    await expect(
      previewHistoricalCostPosting(database.db, { ...request, actorId: reviewerId }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await sql`update iam.membership_scopes set scope_id=${input.locationId} where membership_id=${membership!.id} and capability_code='costing.valuation.review.post'`.execute(
      database.db,
    );
    expect(
      (await previewHistoricalCostPosting(database.db, { ...request, actorId: reviewerId }))
        .revision,
    ).toBe(preview.revision);
    await sql`delete from iam.membership_capability_grants where membership_id=${membership!.id} and capability_code='costing.valuation.review.post'`.execute(
      database.db,
    );
    await expect(
      postHistoricalCost(database.db, { ...command, actorId: reviewerId }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const [first, replay] = await Promise.all([
      postHistoricalCost(database.db, command),
      postHistoricalCost(database.db, command),
    ]);
    expect(replay.id).toBe(first.id);
    await sql`insert into iam.membership_capability_grants(membership_id,capability_code) values(${membership!.id},'costing.valuation.review.post')`.execute(
      database.db,
    );
    // An unrelated empty position for the same SKU must not block recovering this posting.
    await sql`insert into inventory.inventory_levels(organization_id,inventory_item_id,location_id)
      select organization_id,inventory_item_id,${other.id} from costing.unvalued_inventory_additions where id=${sourceId}`.execute(
      database.db,
    );
    expect((await postHistoricalCost(database.db, { ...command, actorId: reviewerId })).id).toBe(
      first.id,
    );

    expect(
      (
        await listCostingJournal(database.db, {
          organizationId: input.organizationId,
          page: 1,
          kind: 'POSTINGS',
          reportingPeriod: '2026-11',
        })
      ).items[0],
    ).toMatchObject({ id: first.id, amount: '70.00000000' });
    expect(
      (
        await listCostingJournal(database.db, {
          organizationId: input.organizationId,
          page: 1,
          kind: 'POSTINGS',
          allowedLocationIds: [],
        })
      ).items,
    ).toEqual([]);
    await sql`update platform.integrity_runs set status='FAILED',completed_at=now() where id=${first.verificationRunId}`.execute(
      database.db,
    );
    const verify = await retryHistoricalCostVerification(database.db, {
      ...input,
      postingId: first.id,
    });
    expect(verify.id).not.toBe(first.verificationRunId);
    expect(
      (await retryHistoricalCostVerification(database.db, { ...input, postingId: first.id })).id,
    ).toBe(verify.id);
    await expect(
      postHistoricalCost(database.db, {
        ...command,
        posting: { ...posting, reportingPeriod: '2026-12' },
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(await verifyCostingIntegrity(database.db, input.organizationId)).toEqual([]);
    const values = await getInventoryValuation(database.db, input);
    expect(values.map((v) => Number(v.value)).sort((a, b) => a - b)).toEqual([10, 30]);
    expect(
      (await getInventoryValuationDetail(database.db, {
        ...input,
        positionId: position!.positionId,
      }))!.historicalReviews[0]!.postingId,
    ).toBe(first.id);
    expect(
      (
        await sql`select * from costing.inventory_loss_cost_entries where organization_id=${input.organizationId}`.execute(
          database.db,
        )
      ).rows,
    ).toHaveLength(1);
    const correction = await submitHistoricalStockCostReview(database.db, {
      ...input,
      positionId: position!.positionId,
      historicalPostingId: first.id,
      proposedTotal: '140',
      evidenceReference: 'Corrected invoice',
      reason: 'Revised source cost evidence',
      requestKey: crypto.randomUUID(),
    });
    const correctionRequest = { ...input, reviewId: correction.id, posting };
    const correctionPreview = await previewHistoricalCostPosting(database.db, correctionRequest);
    expect(correctionPreview).toMatchObject({
      kind: 'CORRECT_VALUATION',
      previousTotal: '70.00000000',
      change: '70.00000000',
    });
    await postHistoricalCost(database.db, {
      ...correctionRequest,
      revision: correctionPreview.revision,
    });
    expect(
      (await getInventoryValuation(database.db, input))
        .map((v) => Number(v.value))
        .sort((a, b) => a - b),
    ).toEqual([20, 60]);
    expect((await listCogsRecognitions(database.db, input.organizationId))[0]!.total_cost).toBe(
      '20.00000000',
    );
    const nextReturn = await createReturnCase(database.db, {
      ...input,
      orderId: dl!.orderId,
      reasonCode: 'WRONG_SIZE',
      idempotencyKey: crypto.randomUUID(),
      lines: [{ orderLineId: dl!.orderLineId, deliveryLineId: dl!.id, quantity: '1' }],
    });
    await authorizeReturnCase(database.db, {
      ...input,
      returnCaseId: nextReturn.id,
      expectedVersion: 1,
      idempotencyKey: crypto.randomUUID(),
    });
    const {
      rows: [nextLine],
    } = await sql<{
      id: string;
    }>`select id from returns.return_lines where return_case_id=${nextReturn.id}`.execute(
      database.db,
    );
    await postReturnReceipt(database.db, {
      ...input,
      returnCaseId: nextReturn.id,
      idempotencyKey: crypto.randomUUID(),
      lines: [{ returnLineId: nextLine!.id, condition: 'INSPECTION', quantity: '1' }],
    });
    expect(
      (
        await sql<{
          cost: string;
        }>`select total_cost::text as cost from costing.cogs_recoveries where organization_id=${input.organizationId}`.execute(
          database.db,
        )
      ).rows[0]!.cost,
    ).toBe('20.00000000');
    const restored = await getInventoryValuation(database.db, input);
    expect(restored.find((row) => row.condition_code === 'INSPECTION')).toMatchObject({
      quantity: '2.000000',
    });
    expect(restored.filter((row) => row.condition_code === 'INSPECTION')).toHaveLength(1);
    expect(Number(restored.find((row) => row.condition_code === 'INSPECTION')!.value)).toBe(40);
    expect(await verifyCostingIntegrity(database.db, input.organizationId)).toEqual([]);
    await rebuildAnalyticsProjections(database.db, input.organizationId);
    expect(await verifyAnalyticsIntegrity(database.db, input.organizationId)).toEqual([]);
    const {
      rows: [periods],
    } = await sql<{
      correct: boolean;
    }>`select bool_and((fact.occurred_at at time zone 'UTC')::date=posting.reporting_period) as correct
      from analytics.cost_facts fact join (
        select id,historical_posting_id as posting_id from costing.cogs_recognitions where organization_id=${input.organizationId} and historical_posting_id is not null
        union all select id,posting_id from costing.historical_cogs_entries where organization_id=${input.organizationId}
      ) source on source.id=fact.source_id join costing.historical_cost_postings posting on posting.id=source.posting_id
      where fact.organization_id=${input.organizationId}`.execute(database.db);
    expect(periods!.correct).toBe(true);
    const {
      rows: [sales],
    } = await sql<{
      cost: string;
    }>`select acquisition_cost_amount::text as cost from analytics.sales_facts where organization_id=${input.organizationId} and order_id=${dl!.orderId}`.execute(
      database.db,
    );
    expect(Number(sales!.cost)).toBe(0);
  });

  it('preserves exact correction totals through a return and resale chain', async () => {
    const input = await receivedShipment({ skipReceiving: true });
    const email = `${input.actorId}@example.test`;
    await sql`insert into iam.users(id,name,email,email_normalized) values(${input.actorId},'Owner',${email},${email})`.execute(
      database.db,
    );
    await createOwnerMembership(database.db, input.organizationId, input.actorId, 'Owner');
    await adjustInventory(database.db, {
      ...input,
      condition: 'SELLABLE',
      quantityDelta: '3',
      reasonCode: 'OPENING_BALANCE',
      idempotencyKey: crypto.randomUUID(),
    });
    const {
      items: [position],
    } = await listInventoryValuationQueue(database.db, { ...input, page: 1, pageSize: 20 });
    const detail = (await getInventoryValuationDetail(database.db, {
      ...input,
      positionId: position!.positionId,
    }))!;
    const valuation = {
      sourceId: detail.sources[0]!.id,
      quantity: '3',
      amount: '100',
      amountKind: 'TOTAL' as const,
      evidenceType: 'OPENING_STOCK_SCHEDULE' as const,
      evidenceReference: 'Synthetic fractional schedule',
      evidenceDate: '2026-01-01',
    };
    const request = { ...input, positionId: position!.positionId, valuation };
    const preview = await previewExistingStockValuation(database.db, request);
    const original = await postExistingStockValuation(database.db, {
      ...request,
      revision: preview.revision,
      idempotencyKey: crypto.randomUUID(),
    });
    const flows = [];
    for (let i = 0; i < 3; i++) {
      const flow = await createDispatchedDelivery(input, '1');
      flows.push(flow);
      await markDelivered(database.db, {
        ...input,
        deliveryId: flow.inTransit.id,
        expectedVersion: flow.inTransit.version,
        idempotencyKey: crypto.randomUUID(),
      });
    }
    const {
      rows: [dl],
    } = await sql<{
      id: string;
      orderId: string;
      orderLineId: string;
    }>`select l.id,d.order_id as "orderId",l.order_line_id as "orderLineId" from delivery.delivery_lines l join delivery.deliveries d on d.id=l.delivery_id where d.id=${flows[0]!.inTransit.id}`.execute(
      database.db,
    );
    const returned = await createReturnCase(database.db, {
      ...input,
      orderId: dl!.orderId,
      reasonCode: 'WRONG_SIZE',
      idempotencyKey: crypto.randomUUID(),
      lines: [{ orderLineId: dl!.orderLineId, deliveryLineId: dl!.id, quantity: '1' }],
    });
    await authorizeReturnCase(database.db, {
      ...input,
      returnCaseId: returned.id,
      expectedVersion: 1,
      idempotencyKey: crypto.randomUUID(),
    });
    const {
      rows: [line],
    } = await sql<{
      id: string;
    }>`select id from returns.return_lines where return_case_id=${returned.id}`.execute(
      database.db,
    );
    await postReturnReceipt(database.db, {
      ...input,
      returnCaseId: returned.id,
      idempotencyKey: crypto.randomUUID(),
      lines: [{ returnLineId: line!.id, condition: 'INSPECTION', quantity: '1' }],
    });
    await moveInventoryCondition(database.db, {
      ...input,
      fromCondition: 'INSPECTION',
      toCondition: 'SELLABLE',
      quantity: '1',
      idempotencyKey: crypto.randomUUID(),
    });
    const resale = await createDispatchedDelivery(input, '1');
    await markDelivered(database.db, {
      ...input,
      deliveryId: resale.inTransit.id,
      expectedVersion: resale.inTransit.version,
      idempotencyKey: crypto.randomUUID(),
    });
    const review = await submitHistoricalStockCostReview(database.db, {
      ...input,
      positionId: position!.positionId,
      valuationId: original.id,
      proposedTotal: '95',
      evidenceReference: 'Corrected synthetic schedule',
      reason: 'Supplier document correction',
      requestKey: crypto.randomUUID(),
    });
    const posting = {
      reportingPeriod: '2026-11',
      treatment: 'PRIOR_PERIOD_CORRECTION' as const,
      decisionNote: 'Approved source and reporting month.',
    };
    const r = { ...input, reviewId: review.id, posting };
    const impact = await previewHistoricalCostPosting(database.db, r);
    expect(impact.effects).toEqual([
      { category: 'DELIVERED', quantity: '3.000000', amount: '-5.00000000' },
    ]);
    await postHistoricalCost(database.db, { ...r, revision: impact.revision });
    const {
      rows: [cost],
    } = await sql<{
      cost: string;
    }>`select (coalesce((select sum(total_cost) from costing.cogs_recognitions where organization_id=${input.organizationId}),0)
      +coalesce((select sum(total_cost) from costing.historical_cogs_entries where organization_id=${input.organizationId}),0)
      -coalesce((select sum(total_cost) from costing.cogs_recoveries where organization_id=${input.organizationId}),0))::text as cost`.execute(
      database.db,
    );
    expect(Number(cost!.cost)).toBe(95);
    await rebuildAnalyticsProjections(database.db, input.organizationId);
    const {
      rows: [sales],
    } = await sql<{
      cost: string;
    }>`select sum(acquisition_cost_amount)::text as cost from analytics.sales_facts where organization_id=${input.organizationId}`.execute(
      database.db,
    );
    expect(Number(sales!.cost)).toBe(95);
    expect(await verifyCostingIntegrity(database.db, input.organizationId)).toEqual([]);
    expect(await verifyAnalyticsIntegrity(database.db, input.organizationId)).toEqual([]);
  });

  it('values pending transfer stock and continues priced receipts and shortage losses', async () => {
    const fixture = await receivedShipment({ skipReceiving: true });
    const origin = await createLocation(database.db, {
      ...fixture,
      code: 'COST-ORIGIN',
      name: 'Cost origin',
      locationType: 'WAREHOUSE',
      capabilities: ['STOCK_HOLDING', 'TRANSFER_SEND'],
    });
    const input = { ...fixture, locationId: origin.id };
    const email = `${input.actorId}@example.test`;
    await sql`insert into iam.users(id,name,email,email_normalized) values(${input.actorId},'Owner',${email},${email})`.execute(
      database.db,
    );
    await createOwnerMembership(database.db, input.organizationId, input.actorId, 'Owner');
    const destination = await createLocation(database.db, {
      ...input,
      code: 'COST-DEST',
      name: 'Cost destination',
      locationType: 'WAREHOUSE',
      capabilities: ['STOCK_HOLDING', 'TRANSFER_RECEIVE'],
    });
    const addition = await adjustInventory(database.db, {
      ...input,
      condition: 'SELLABLE',
      quantityDelta: '7',
      reasonCode: 'OPENING_BALANCE',
      idempotencyKey: crypto.randomUUID(),
    });
    const transfer = await createWarehouseTransfer(database.db, {
      ...input,
      sourceLocationId: input.locationId,
      destinationLocationId: destination.id,
      lines: [{ variantId: input.variantId, quantity: '5' }],
      idempotencyKey: crypto.randomUUID(),
    });
    const command = { ...input, transferId: transfer.transferId };
    await approveWarehouseTransfer(database.db, { ...command, expectedVersion: transfer.version });
    await dispatchWarehouseTransfer(database.db, {
      ...command,
      idempotencyKey: crypto.randomUUID(),
    });
    const {
      rows: [line],
    } = await sql<{
      id: string;
    }>`select id from warehouse.transfer_lines where transfer_id=${transfer.transferId}`.execute(
      database.db,
    );
    await receiveWarehouseTransfer(database.db, {
      ...command,
      lines: [{ transferLineId: line!.id, sellableQuantity: '2' }],
      idempotencyKey: crypto.randomUUID(),
    });
    await adjustInventory(database.db, {
      ...input,
      condition: 'SELLABLE',
      quantityDelta: '-1',
      reasonCode: 'DAMAGE',
      idempotencyKey: crypto.randomUUID(),
    });
    const {
      rows: [position],
    } = await sql<{
      id: string;
    }>`select id from inventory.inventory_level_conditions where organization_id=${input.organizationId} and inventory_item_id=${addition.inventoryItemId} and location_id=${input.locationId} and condition_code='SELLABLE'`.execute(
      database.db,
    );
    const detail = (await getInventoryValuationDetail(database.db, {
      ...input,
      positionId: position!.id,
    }))!;
    const review = await submitHistoricalStockCostReview(database.db, {
      ...input,
      positionId: position!.id,
      sourceId: detail.sources[0]!.id,
      proposedTotal: '70',
      evidenceReference: 'Synthetic transfer costs',
      reason: 'Source cost evidence verified',
      requestKey: crypto.randomUUID(),
    });
    const r = {
      ...input,
      reviewId: review.id,
      posting: {
        reportingPeriod: '2026-11',
        treatment: 'CURRENT_PERIOD_EVIDENCE' as const,
        decisionNote: 'Verified source including in-transit stock.',
      },
    };
    const preview = await previewHistoricalCostPosting(database.db, r);
    expect(preview.effects).toContainEqual({
      category: 'IN_TRANSIT',
      quantity: '3.000000',
      amount: '30.00000000',
    });
    await postHistoricalCost(database.db, { ...r, revision: preview.revision });
    await receiveWarehouseTransfer(database.db, {
      ...command,
      lines: [{ transferLineId: line!.id, sellableQuantity: '2' }],
      idempotencyKey: crypto.randomUUID(),
    });
    await closeWarehouseTransferDiscrepancy(database.db, {
      ...command,
      lines: [
        {
          transferLineId: line!.id,
          dispositionCode: 'MISSING',
          quantity: '1',
          reasonCode: 'CARRIER_SHORTAGE',
        },
      ],
      idempotencyKey: crypto.randomUUID(),
    });
    const {
      rows: [loss],
    } = await sql<{
      value: string;
    }>`select sum(amount)::text as value from costing.inventory_loss_cost_entries where organization_id=${input.organizationId}`.execute(
      database.db,
    );
    expect(Number(loss!.value)).toBe(20);
    expect(
      (await getInventoryValuation(database.db, { organizationId: input.organizationId })).reduce(
        (sum, row) => sum + Number(row.value),
        0,
      ),
    ).toBe(50);
    expect(await verifyCostingIntegrity(database.db, input.organizationId)).toEqual([]);
  });

  it('requires explicit Finance approval for documented zero value and detects stale review previews', async () => {
    const input = await receivedShipment({ skipReceiving: true });
    const email = `${input.actorId}@example.test`;
    await sql`insert into iam.users(id,name,email,email_normalized) values(${input.actorId},'Owner',${email},${email})`.execute(
      database.db,
    );
    await createOwnerMembership(database.db, input.organizationId, input.actorId, 'Owner');
    await adjustInventory(database.db, {
      ...input,
      condition: 'SELLABLE',
      quantityDelta: '2',
      reasonCode: 'OPENING_BALANCE',
      idempotencyKey: crypto.randomUUID(),
    });
    const {
      items: [position],
    } = await listInventoryValuationQueue(database.db, { ...input, page: 1, pageSize: 20 });
    const source = (await getInventoryValuationDetail(database.db, {
      ...input,
      positionId: position!.positionId,
    }))!.sources[0]!;
    const review = await submitHistoricalStockCostReview(database.db, {
      ...input,
      positionId: position!.positionId,
      sourceId: source.id,
      proposedTotal: '0',
      evidenceReference: 'Synthetic no-charge stock document',
      reason: 'Documented zero acquisition cost',
      requestKey: crypto.randomUUID(),
    });
    const r = {
      ...input,
      reviewId: review.id,
      posting: {
        reportingPeriod: '2026-11',
        treatment: 'CURRENT_PERIOD_EVIDENCE' as const,
        decisionNote: 'Finance verified the zero-value document.',
      },
    };
    await expect(previewHistoricalCostPosting(database.db, r)).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    const confirmed = { ...r, posting: { ...r.posting, confirmZeroValue: true } };
    const preview = await previewHistoricalCostPosting(database.db, confirmed);
    await moveInventoryCondition(database.db, {
      ...input,
      fromCondition: 'SELLABLE',
      toCondition: 'QUARANTINE',
      quantity: '1',
      idempotencyKey: crypto.randomUUID(),
    });
    await expect(
      postHistoricalCost(database.db, { ...confirmed, revision: preview.revision }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    const fresh = await previewHistoricalCostPosting(database.db, confirmed);
    await postHistoricalCost(database.db, { ...confirmed, revision: fresh.revision });
    expect(await verifyCostingIntegrity(database.db, input.organizationId)).toEqual([]);
    expect(
      (await getInventoryValuation(database.db, input)).map((row) => Number(row.value)),
    ).toEqual([0, 0]);
    expect(
      (
        await listCostingJournal(database.db, {
          organizationId: input.organizationId,
          page: 1,
          kind: 'POSTINGS',
        })
      ).items[0]!.amount,
    ).toBe('0.00000000');
  });

  it('posts explicitly priced synthetic opening fixtures once and rejects real opening stock as fixture evidence', async () => {
    const input = await receivedShipment({ skipReceiving: true });
    const addition = await adjustInventory(database.db, {
      ...input,
      condition: 'SELLABLE',
      quantityDelta: '7',
      reasonCode: 'OPENING_BALANCE',
      note: 'Seed inventory for synthetic test fixture',
      idempotencyKey: crypto.randomUUID(),
    });
    const r = {
      ...input,
      transactionId: addition.transactionId,
      unitCost: '10',
      sku: 'SYNTHETIC-TEST',
    };
    const first = await postSyntheticOpeningStockCost(database.db, r);
    expect((await postSyntheticOpeningStockCost(database.db, r)).id).toBe(first.id);
    expect(await verifyCostingIntegrity(database.db, input.organizationId)).toEqual([]);
    expect(
      (
        await sql`select id from inventory.inventory_movement_lines where organization_id=${input.organizationId}`.execute(
          database.db,
        )
      ).rows,
    ).toHaveLength(1);
    expect(
      (
        await sql`select id from costing.cost_layers where organization_id=${input.organizationId}`.execute(
          database.db,
        )
      ).rows,
    ).toHaveLength(1);
    const other = await adjustInventory(database.db, {
      ...input,
      condition: 'SELLABLE',
      quantityDelta: '1',
      reasonCode: 'OPENING_BALANCE',
      note: 'Actual operator opening balance',
      idempotencyKey: crypto.randomUUID(),
    });
    await expect(
      postSyntheticOpeningStockCost(database.db, { ...r, transactionId: other.transactionId }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  const targets = [
    { id: 'a', shipmentAllocationId: 'shipment-a', basis: '1' },
    { id: 'b', shipmentAllocationId: 'shipment-b', basis: '1' },
    { id: 'c', shipmentAllocationId: 'shipment-c', basis: '1' },
  ];

  it('uses stable largest-remainder rounding and preserves the committed component total', () => {
    const first = allocateDeterministically('100.0000', targets);
    const second = allocateDeterministically('100.0000', targets);
    expect(first).toEqual(second);
    expect(first.map((item) => item.amount)).toEqual(['33.3334', '33.3333', '33.3333']);
    expect(first.reduce((total, item) => total + Number(item.amount), 0)).toBeCloseTo(100, 10);
  });

  it('allocates quantity and purchase-value bases exactly without JavaScript float arithmetic', () => {
    expect(
      allocateDeterministically('100.0000', [
        { id: 'a', shipmentAllocationId: 'a', basis: '6.000000' },
        { id: 'b', shipmentAllocationId: 'b', basis: '4.000000' },
      ]),
    ).toMatchObject([{ amount: '60.0000' }, { amount: '40.0000' }]);
    expect(
      allocateDeterministically('100.0000', [
        { id: 'a', shipmentAllocationId: 'a', basis: '300.000000' },
        { id: 'b', shipmentAllocationId: 'b', basis: '100.000000' },
      ]),
    ).toMatchObject([{ amount: '75.0000' }, { amount: '25.0000' }]);
  });

  it('rejects unavailable or zero allocation metadata rather than silently falling back', () => {
    expect(() =>
      allocateDeterministically('10.0000', [{ id: 'a', shipmentAllocationId: 'a', basis: '0' }]),
    ).toThrow(CostingDomainError);
  });

  it('requires finalized freight to reconcile with shipment-reported evidence', async () => {
    const input = await receivedShipment();
    await sql`update inbound_shipment.shipments
      set reported_freight_amount=623.0000, chargeable_weight=0.830000,
        weight_unit='KG', freight_rate=750.0000, freight_rate_unit='PER_KG'
      where organization_id=${input.organizationId} and id=${input.shipmentId}`.execute(
      database.db,
    );
    const worksheet = await createLandedCostWorksheet(database.db, {
      ...input,
      baseCurrencyCode: 'CNY',
    });
    const category = await createExpenseCategory(database.db, {
      organizationId: input.organizationId,
      code: `FREIGHT-${crypto.randomUUID().slice(0, 6)}`,
      name: 'International freight',
      classification: 'COST_OF_GOODS',
    });
    const expense = await createExpense(database.db, {
      organizationId: input.organizationId,
      actorId: undefined as never,
      categoryId: category!.id,
      amount: '623',
      currencyCode: 'CNY',
      description: 'SkyBuy air freight',
      expenseDate: '2026-08-08',
      sourceDomain: 'inbound_shipment.shipment',
      sourceId: input.shipmentId,
      idempotencyKey: crypto.randomUUID(),
    });
    await addLandedCostComponent(database.db, {
      organizationId: input.organizationId,
      revisionId: worksheet.revisionId,
      costType: 'INTERNATIONAL_FREIGHT',
      scope: 'GLOBAL',
      originalAmount: '622.0000',
      originalCurrencyCode: 'CNY',
      valueStatus: 'ACTUAL',
      allocationMethod: 'QUANTITY',
    });
    await expect(
      finalizeLandedCostWorksheet(database.db, {
        organizationId: input.organizationId,
        actorId: input.actorId,
        revisionId: worksheet.revisionId,
      }),
    ).rejects.toThrow('must reconcile to the shipment-reported amount');
    const component = await sql<{ id: string }>`select id from landed_cost.cost_components
      where organization_id=${input.organizationId} and worksheet_revision_id=${worksheet.revisionId}`.execute(
      database.db,
    );
    await sql`delete from landed_cost.cost_components where id=${component.rows[0]!.id}`.execute(
      database.db,
    );
    await addLandedCostComponent(database.db, {
      organizationId: input.organizationId,
      revisionId: worksheet.revisionId,
      costType: 'INTERNATIONAL_FREIGHT',
      scope: 'GLOBAL',
      originalAmount: '623',
      originalCurrencyCode: 'CNY',
      valueStatus: 'ACTUAL',
      allocationMethod: 'QUANTITY',
      financeExpenseId: expense.id,
    });
    await expect(
      finalizeLandedCostWorksheet(database.db, {
        organizationId: input.organizationId,
        actorId: input.actorId,
        revisionId: worksheet.revisionId,
      }),
    ).resolves.toBeUndefined();
    const detail = await getLandedCostWorksheet(database.db, {
      organizationId: input.organizationId,
      worksheetId: worksheet.id,
    });
    expect(detail.components[0]?.finance_expense_id).toBe(expense.id);
    const positions = await listInventoryPositions(database.db, input.organizationId, {
      inventoryItemId: (
        await sql<{ id: string }>`select id from inventory.inventory_items
          where organization_id=${input.organizationId} and variant_id=${input.variantId}`.execute(
          database.db,
        )
      ).rows[0]!.id,
    });
    expect(positions.items[0]).toMatchObject({
      unitAcquisitionCost: '102.30000000',
      costCurrency: 'CNY',
      costState: 'FINALIZED',
    });
  });

  it('preserves finalized evidence through an append-only credit revision and adjusts both receipt layers', async () => {
    const input = await receivedShipment();
    const worksheet = await createLandedCostWorksheet(database.db, {
      ...input,
      baseCurrencyCode: 'CNY',
    });
    await addLandedCostComponent(database.db, {
      organizationId: input.organizationId,
      revisionId: worksheet.revisionId,
      costType: 'INTERNATIONAL_FREIGHT',
      scope: 'GLOBAL',
      originalAmount: '100.0000',
      originalCurrencyCode: 'CNY',
      valueStatus: 'ACTUAL',
      allocationMethod: 'QUANTITY',
    });
    await finalizeLandedCostWorksheet(database.db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      revisionId: worksheet.revisionId,
    });
    const initial = await sql<{
      total: string;
      unit: string;
    }>`select total_acquisition_cost::text as total, unit_acquisition_cost::text as unit from landed_cost.acquisition_cost_results where worksheet_revision_id = ${worksheet.revisionId}`.execute(
      database.db,
    );
    expect(initial.rows[0]).toMatchObject({ total: '500.00000000', unit: '50.00000000' });
    const credit = await createLandedCostRevision(database.db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      worksheetId: worksheet.id,
      kind: 'CREDIT',
    });
    await addLandedCostComponent(database.db, {
      organizationId: input.organizationId,
      revisionId: credit.revisionId,
      costType: 'INTERNATIONAL_FREIGHT',
      scope: 'GLOBAL',
      originalAmount: '-100.0000',
      originalCurrencyCode: 'CNY',
      valueStatus: 'CREDIT',
      allocationMethod: 'QUANTITY',
    });
    await finalizeLandedCostWorksheet(database.db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      revisionId: credit.revisionId,
    });
    const revisions = await sql<{
      revision_number: string;
      status: string;
    }>`select revision_number::text, status from landed_cost.worksheet_revisions where worksheet_id = ${worksheet.id} order by revision_number`.execute(
      database.db,
    );
    expect(revisions.rows).toEqual([
      { revision_number: '1', status: 'SUPERSEDED' },
      { revision_number: '2', status: 'FINALIZED' },
    ]);
    const effects = await sql<{
      delta: string;
      remaining: string;
    }>`select (select coalesce(sum(adjustment.delta_total_cost), 0)::text from costing.cost_layer_adjustments adjustment where adjustment.organization_id = ${input.organizationId}) as delta, (select coalesce(sum(position.remaining_quantity), 0)::text from costing.cost_layer_positions position where position.organization_id = ${input.organizationId}) as remaining`.execute(
      database.db,
    );
    expect(effects.rows[0]).toMatchObject({ delta: '0.00000000', remaining: '10.000000' });
  });

  it('discards an unfinalized draft revision and safely restores the worksheet to the prior finalized revision', async () => {
    const input = await receivedShipment();
    const worksheet = await createLandedCostWorksheet(database.db, {
      ...input,
      baseCurrencyCode: 'CNY',
    });
    await addLandedCostComponent(database.db, {
      organizationId: input.organizationId,
      revisionId: worksheet.revisionId,
      costType: 'INTERNATIONAL_FREIGHT',
      scope: 'GLOBAL',
      originalAmount: '100.0000',
      originalCurrencyCode: 'CNY',
      valueStatus: 'ACTUAL',
      allocationMethod: 'QUANTITY',
    });
    await finalizeLandedCostWorksheet(database.db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      revisionId: worksheet.revisionId,
    });

    // Create an accidental adjustment revision
    const adjustment = await createLandedCostRevision(database.db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      worksheetId: worksheet.id,
      kind: 'ADJUSTMENT',
    });

    // Add a draft component
    await addLandedCostComponent(database.db, {
      organizationId: input.organizationId,
      revisionId: adjustment.revisionId,
      costType: 'HANDLING',
      scope: 'GLOBAL',
      originalAmount: '25.0000',
      originalCurrencyCode: 'CNY',
      valueStatus: 'ACTUAL',
      allocationMethod: 'QUANTITY',
    });

    // Discard the draft revision
    const discarded = await discardLandedCostDraftRevision(database.db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      worksheetId: worksheet.id,
      revisionId: adjustment.revisionId,
    });
    expect(discarded.restoredRevisionId).toBe(worksheet.revisionId);

    // Verify worksheet is back to FINALIZED pointing to revision 1
    const ws = await sql<{
      status: string;
      current_revision_id: string;
    }>`select status, current_revision_id from landed_cost.worksheets where id = ${worksheet.id}`.execute(
      database.db,
    );
    expect(ws.rows[0]?.status).toBe('FINALIZED');
    expect(ws.rows[0]?.current_revision_id).toBe(worksheet.revisionId);

    // Verify only revision 1 remains
    const revisions = await sql<{
      revision_number: string;
      status: string;
    }>`select revision_number::text, status from landed_cost.worksheet_revisions where worksheet_id = ${worksheet.id}`.execute(
      database.db,
    );
    expect(revisions.rows).toEqual([{ revision_number: '1', status: 'FINALIZED' }]);

    // Verify attempting to discard initial revision fails
    await expect(
      discardLandedCostDraftRevision(database.db, {
        organizationId: input.organizationId,
        actorId: input.actorId,
        worksheetId: worksheet.id,
        revisionId: worksheet.revisionId,
      }),
    ).rejects.toThrow('Only a draft revision can be discarded');
  });

  it('consumes receipt-backed FIFO cost at dispatch and recognizes immutable COGS only at successful delivery', async () => {
    const input = await receivedShipment();
    const worksheet = await createLandedCostWorksheet(database.db, {
      ...input,
      baseCurrencyCode: 'CNY',
    });
    await addLandedCostComponent(database.db, {
      organizationId: input.organizationId,
      revisionId: worksheet.revisionId,
      costType: 'INTERNATIONAL_FREIGHT',
      scope: 'GLOBAL',
      originalAmount: '100.0000',
      originalCurrencyCode: 'CNY',
      valueStatus: 'ACTUAL',
      allocationMethod: 'QUANTITY',
    });
    await finalizeLandedCostWorksheet(database.db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      revisionId: worksheet.revisionId,
    });
    const flow = await createDispatchedDelivery(input, '3');
    const before = await sql<{
      remaining: string;
      assigned: string;
      cogs: string;
    }>`select (select sum(remaining_quantity)::text from costing.cost_layer_positions where organization_id = ${input.organizationId}) as remaining, (select total_cost::text from costing.outbound_cost_assignments where fulfillment_id = ${flow.dispatched.id}) as assigned, (select count(*)::text from costing.cogs_recognitions where organization_id = ${input.organizationId}) as cogs`.execute(
      database.db,
    );
    expect(before.rows[0]).toEqual({ remaining: '7.000000', assigned: '150.00000000', cogs: '0' });
    const deliveryKey = crypto.randomUUID();
    await markDelivered(database.db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      deliveryId: flow.inTransit.id,
      expectedVersion: flow.inTransit.version,
      idempotencyKey: deliveryKey,
    });
    await markDelivered(database.db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      deliveryId: flow.inTransit.id,
      expectedVersion: flow.inTransit.version,
      idempotencyKey: deliveryKey,
    });
    const after = await sql<{
      total: string;
      count: string;
    }>`select coalesce(sum(total_cost), 0)::text as total, count(*)::text as count from costing.cogs_recognitions where organization_id = ${input.organizationId}`.execute(
      database.db,
    );
    expect(after.rows[0]).toEqual({ total: '150.00000000', count: '1' });
  });

  it('rolls back delivery and COGS together, then permits only one concurrent recognition', async () => {
    const input = await receivedShipment();
    const flow = await createDispatchedDelivery(input, '1');
    await expect(
      markDelivered(database.db, {
        organizationId: input.organizationId,
        actorId: input.actorId,
        deliveryId: flow.inTransit.id,
        expectedVersion: flow.inTransit.version,
        idempotencyKey: crypto.randomUUID(),
        fault: () => {
          throw new Error('delivery fault');
        },
      }),
    ).rejects.toThrow('delivery fault');
    const rolledBack = await sql<{
      status: string;
      cogs: string;
    }>`select (select operational_status from delivery.deliveries where id = ${flow.inTransit.id}) as status, (select count(*)::text from costing.cogs_recognitions where organization_id = ${input.organizationId}) as cogs`.execute(
      database.db,
    );
    expect(rolledBack.rows[0]).toEqual({ status: 'IN_TRANSIT', cogs: '0' });
    const results = await Promise.allSettled([
      markDelivered(database.db, {
        organizationId: input.organizationId,
        actorId: input.actorId,
        deliveryId: flow.inTransit.id,
        expectedVersion: flow.inTransit.version,
        idempotencyKey: crypto.randomUUID(),
      }),
      markDelivered(database.db, {
        organizationId: input.organizationId,
        actorId: input.actorId,
        deliveryId: flow.inTransit.id,
        expectedVersion: flow.inTransit.version,
        idempotencyKey: crypto.randomUUID(),
      }),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const cogs = await sql<{
      count: string;
    }>`select count(*)::text as count from costing.cogs_recognitions where organization_id = ${input.organizationId}`.execute(
      database.db,
    );
    expect(cogs.rows[0]!.count).toBe('1');
  });

  it('keeps failed-delivery stock and its outbound assignment consumed without fabricated COGS', async () => {
    const input = await receivedShipment();
    const flow = await createDispatchedDelivery(input, '2');
    await markDeliveryFailed(database.db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      deliveryId: flow.inTransit.id,
      expectedVersion: flow.inTransit.version,
      reasonCode: 'UNREACHABLE',
      idempotencyKey: crypto.randomUUID(),
    });
    const facts = await sql<{
      remaining: string;
      assignments: string;
      cogs: string;
      refunds: string;
    }>`select (select sum(remaining_quantity)::text from costing.cost_layer_positions where organization_id = ${input.organizationId}) as remaining, (select count(*)::text from costing.outbound_cost_assignments where organization_id = ${input.organizationId}) as assignments, (select count(*)::text from costing.cogs_recognitions where organization_id = ${input.organizationId}) as cogs, (select count(*)::text from payments.refunds where organization_id = ${input.organizationId}) as refunds`.execute(
      database.db,
    );
    expect(facts.rows[0]).toEqual({
      remaining: '8.000000',
      assignments: '1',
      cogs: '0',
      refunds: '0',
    });
  });

  it('allows exactly one independent PostgreSQL FIFO consumer to claim the final costed unit', async () => {
    const input = await receivedShipment();
    const positions = await sql<{ id: string }>`
      select position.id
      from costing.cost_layer_positions position
      join costing.cost_layers layer on layer.id = position.cost_layer_id
      where position.organization_id = ${input.organizationId}
      order by layer.received_at, layer.id
    `.execute(database.db);
    await sql`update costing.cost_layer_positions set remaining_quantity = case when id = ${positions.rows[0]!.id}::uuid then 1 else 0 end where organization_id = ${input.organizationId}`.execute(
      database.db,
    );
    const [first, second] = await Promise.all([
      createPackedFulfillment(input, '1'),
      createPackedFulfillment(input, '1'),
    ]);
    const firstPool = createDatabase({
      connectionString: process.env.TEST_DATABASE_URL!,
      maxConnections: 1,
    });
    const secondPool = createDatabase({
      connectionString: process.env.TEST_DATABASE_URL!,
      maxConnections: 1,
    });
    try {
      const attempts = await Promise.allSettled([
        dispatchFulfillment(firstPool.db, {
          organizationId: input.organizationId,
          actorId: input.actorId,
          fulfillmentId: first.id,
          expectedVersion: first.version,
          idempotencyKey: crypto.randomUUID(),
        }),
        dispatchFulfillment(secondPool.db, {
          organizationId: input.organizationId,
          actorId: input.actorId,
          fulfillmentId: second.id,
          expectedVersion: second.version,
          idempotencyKey: crypto.randomUUID(),
        }),
      ]);
      expect(attempts.filter((attempt) => attempt.status === 'fulfilled')).toHaveLength(1);
      expect(attempts.filter((attempt) => attempt.status === 'rejected')).toHaveLength(1);
    } finally {
      await Promise.all([firstPool.close(), secondPool.close()]);
    }
    const facts = await sql<{ remaining: string; assignments: string; lines: string }>`
      select
        (select sum(remaining_quantity)::text from costing.cost_layer_positions where organization_id = ${input.organizationId}) as remaining,
        (select count(*)::text from costing.outbound_cost_assignments where organization_id = ${input.organizationId}) as assignments,
        (select count(*)::text from costing.outbound_cost_assignment_lines where organization_id = ${input.organizationId}) as lines
    `.execute(database.db);
    expect(facts.rows[0]).toEqual({ remaining: '0.000000', assignments: '1', lines: '1' });
  });

  it('uses independent PostgreSQL locks to consume two FIFO layers once each', async () => {
    const input = await receivedShipment();
    const positions = await sql<{ id: string }>`
      select position.id
      from costing.cost_layer_positions position
      join costing.cost_layers layer on layer.id = position.cost_layer_id
      where position.organization_id = ${input.organizationId}
      order by layer.received_at, layer.id
    `.execute(database.db);
    expect(positions.rows).toHaveLength(2);
    await sql`update costing.cost_layer_positions set remaining_quantity = 1 where id in (${positions.rows[0]!.id}::uuid, ${positions.rows[1]!.id}::uuid)`.execute(
      database.db,
    );
    const [first, second] = await Promise.all([
      createPackedFulfillment(input, '1'),
      createPackedFulfillment(input, '1'),
    ]);
    const firstPool = createDatabase({
      connectionString: process.env.TEST_DATABASE_URL!,
      maxConnections: 1,
    });
    const secondPool = createDatabase({
      connectionString: process.env.TEST_DATABASE_URL!,
      maxConnections: 1,
    });
    try {
      await Promise.all([
        dispatchFulfillment(firstPool.db, {
          organizationId: input.organizationId,
          actorId: input.actorId,
          fulfillmentId: first.id,
          expectedVersion: first.version,
          idempotencyKey: crypto.randomUUID(),
        }),
        dispatchFulfillment(secondPool.db, {
          organizationId: input.organizationId,
          actorId: input.actorId,
          fulfillmentId: second.id,
          expectedVersion: second.version,
          idempotencyKey: crypto.randomUUID(),
        }),
      ]);
    } finally {
      await Promise.all([firstPool.close(), secondPool.close()]);
    }
    const facts = await sql<{ remaining: string; assignments: string; distinct_layers: string }>`
      select
        (select sum(remaining_quantity)::text from costing.cost_layer_positions where organization_id = ${input.organizationId}) as remaining,
        (select count(*)::text from costing.outbound_cost_assignments where organization_id = ${input.organizationId}) as assignments,
        (select count(distinct cost_layer_id)::text from costing.outbound_cost_assignment_lines where organization_id = ${input.organizationId}) as distinct_layers
    `.execute(database.db);
    expect(facts.rows[0]).toEqual({
      remaining: '0.000000',
      assignments: '2',
      distinct_layers: '2',
    });
  });

  it('makes duplicate cost-layer-backed dispatch and injected failure atomic', async () => {
    const input = await receivedShipment();
    const packed = await createPackedFulfillment(input, '1');
    await expect(
      dispatchFulfillment(database.db, {
        organizationId: input.organizationId,
        actorId: input.actorId,
        fulfillmentId: packed.id,
        expectedVersion: packed.version,
        idempotencyKey: crypto.randomUUID(),
        fault: () => {
          throw new Error('dispatch fault');
        },
      }),
    ).rejects.toThrow('dispatch fault');
    const rollback = await sql<{
      status: string;
      on_hand: string;
      reserved: string;
      remaining: string;
      assignments: string;
      audit: string;
      outbox: string;
    }>`
      select
        (select status from fulfillment.fulfillments where id = ${packed.id}) as status,
        (select sellable_quantity::text from inventory.inventory_levels where organization_id = ${input.organizationId}) as on_hand,
        (select reserved_quantity::text from inventory.inventory_levels where organization_id = ${input.organizationId}) as reserved,
        (select sum(remaining_quantity)::text from costing.cost_layer_positions where organization_id = ${input.organizationId}) as remaining,
        (select count(*)::text from costing.outbound_cost_assignments where organization_id = ${input.organizationId}) as assignments,
        (select count(*)::text from audit.audit_events where target_id = ${packed.id} and action = 'fulfillment.fulfillment.dispatched') as audit,
        (select count(*)::text from platform.outbox_events where aggregate_id = ${packed.id} and event_type = 'fulfillment.dispatched') as outbox
    `.execute(database.db);
    expect(rollback.rows[0]).toEqual({
      status: 'PACKED',
      on_hand: '10.000000',
      reserved: '1.000000',
      remaining: '10.000000',
      assignments: '0',
      audit: '0',
      outbox: '0',
    });
    const firstPool = createDatabase({
      connectionString: process.env.TEST_DATABASE_URL!,
      maxConnections: 1,
    });
    const secondPool = createDatabase({
      connectionString: process.env.TEST_DATABASE_URL!,
      maxConnections: 1,
    });
    try {
      const attempts = await Promise.allSettled([
        dispatchFulfillment(firstPool.db, {
          organizationId: input.organizationId,
          actorId: input.actorId,
          fulfillmentId: packed.id,
          expectedVersion: packed.version,
          idempotencyKey: crypto.randomUUID(),
        }),
        dispatchFulfillment(secondPool.db, {
          organizationId: input.organizationId,
          actorId: input.actorId,
          fulfillmentId: packed.id,
          expectedVersion: packed.version,
          idempotencyKey: crypto.randomUUID(),
        }),
      ]);
      expect(attempts.filter((attempt) => attempt.status === 'fulfilled')).toHaveLength(1);
    } finally {
      await Promise.all([firstPool.close(), secondPool.close()]);
    }
    const committed = await sql<{
      status: string;
      on_hand: string;
      reserved: string;
      remaining: string;
      assignments: string;
      lines: string;
      audit: string;
      outbox: string;
    }>`
      select
        (select status from fulfillment.fulfillments where id = ${packed.id}) as status,
        (select sellable_quantity::text from inventory.inventory_levels where organization_id = ${input.organizationId}) as on_hand,
        (select reserved_quantity::text from inventory.inventory_levels where organization_id = ${input.organizationId}) as reserved,
        (select sum(remaining_quantity)::text from costing.cost_layer_positions where organization_id = ${input.organizationId}) as remaining,
        (select count(*)::text from costing.outbound_cost_assignments where organization_id = ${input.organizationId}) as assignments,
        (select count(*)::text from costing.outbound_cost_assignment_lines where organization_id = ${input.organizationId}) as lines,
        (select count(*)::text from audit.audit_events where target_id = ${packed.id} and action = 'fulfillment.fulfillment.dispatched') as audit,
        (select count(*)::text from platform.outbox_events where aggregate_id = ${packed.id} and event_type = 'fulfillment.dispatched') as outbox
    `.execute(database.db);
    expect(committed.rows[0]).toEqual({
      status: 'DISPATCHED',
      on_hand: '9.000000',
      reserved: '0.000000',
      remaining: '9.000000',
      assignments: '1',
      lines: '1',
      audit: '1',
      outbox: '1',
    });
  });

  it('distributes a positive late acquisition adjustment exactly across on-hand, pending outbound, and recognized COGS', async () => {
    const input = await receivedShipment();
    const worksheet = await finalizeFreight(input, '600.0000');
    const delivered = await createDispatchedDelivery(input, '3');
    await markDelivered(database.db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      deliveryId: delivered.inTransit.id,
      expectedVersion: delivered.inTransit.version,
      idempotencyKey: crypto.randomUUID(),
    });
    await createDispatchedDelivery(input, '3');
    const original = await sql<{ layers: string; assignment: string; cogs: string }>`
      select
        (select sum(base_purchase_cost)::text from costing.cost_layers where organization_id = ${input.organizationId}) as layers,
        (select sum(total_cost)::text from costing.outbound_cost_assignments where organization_id = ${input.organizationId}) as assignment,
        (select sum(total_cost)::text from costing.cogs_recognitions where organization_id = ${input.organizationId}) as cogs
    `.execute(database.db);
    const adjustment = await createLandedCostRevision(database.db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      worksheetId: worksheet.id,
      kind: 'ADJUSTMENT',
    });
    await addLandedCostComponent(database.db, {
      organizationId: input.organizationId,
      revisionId: adjustment.revisionId,
      costType: 'CUSTOMS_DUTY',
      scope: 'GLOBAL',
      originalAmount: '100.0000',
      originalCurrencyCode: 'CNY',
      valueStatus: 'ACTUAL',
      allocationMethod: 'QUANTITY',
    });
    await finalizeLandedCostWorksheet(database.db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      revisionId: adjustment.revisionId,
    });
    const effects = await sql<{ source: string; pending: string; cogs: string }>`
      select
        (select sum(delta_total_cost)::text from costing.cost_layer_adjustments where worksheet_revision_id = ${adjustment.revisionId}) as source,
        (select sum(effect.amount)::text from costing.outbound_cost_assignment_adjustments effect join costing.cost_layer_adjustments source on source.id = effect.cost_layer_adjustment_id where source.worksheet_revision_id = ${adjustment.revisionId}) as pending,
        (select sum(effect.amount)::text from costing.cogs_adjustments effect join costing.cost_layer_adjustments source on source.id = effect.cost_layer_adjustment_id where source.worksheet_revision_id = ${adjustment.revisionId}) as cogs
    `.execute(database.db);
    expect(effects.rows[0]).toEqual({
      source: '100.00000000',
      pending: '30.00000000',
      cogs: '30.00000000',
    });
    expect(
      Number(effects.rows[0]!.source) -
        Number(effects.rows[0]!.pending) -
        Number(effects.rows[0]!.cogs),
    ).toBeCloseTo(40, 10);
    const after = await sql<{ layers: string; assignment: string; cogs: string }>`
      select
        (select sum(base_purchase_cost)::text from costing.cost_layers where organization_id = ${input.organizationId}) as layers,
        (select sum(total_cost)::text from costing.outbound_cost_assignments where organization_id = ${input.organizationId}) as assignment,
        (select sum(total_cost)::text from costing.cogs_recognitions where organization_id = ${input.organizationId}) as cogs
    `.execute(database.db);
    expect(after.rows[0]).toEqual(original.rows[0]);
  });

  it('records a negative credit through the same three append-only buckets without rewriting history', async () => {
    const input = await receivedShipment();
    const worksheet = await finalizeFreight(input, '600.0000');
    const delivered = await createDispatchedDelivery(input, '3');
    await markDelivered(database.db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      deliveryId: delivered.inTransit.id,
      expectedVersion: delivered.inTransit.version,
      idempotencyKey: crypto.randomUUID(),
    });
    await createDispatchedDelivery(input, '3');
    const credit = await createLandedCostRevision(database.db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      worksheetId: worksheet.id,
      kind: 'CREDIT',
    });
    await addLandedCostComponent(database.db, {
      organizationId: input.organizationId,
      revisionId: credit.revisionId,
      costType: 'OTHER_ACQUISITION_COST',
      scope: 'GLOBAL',
      originalAmount: '-50.0000',
      originalCurrencyCode: 'CNY',
      valueStatus: 'CREDIT',
      allocationMethod: 'QUANTITY',
    });
    await finalizeLandedCostWorksheet(database.db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      revisionId: credit.revisionId,
    });
    const effects = await sql<{ source: string; pending: string; cogs: string; originals: string }>`
      select
        (select sum(delta_total_cost)::text from costing.cost_layer_adjustments where worksheet_revision_id = ${credit.revisionId}) as source,
        (select sum(effect.amount)::text from costing.outbound_cost_assignment_adjustments effect join costing.cost_layer_adjustments source on source.id = effect.cost_layer_adjustment_id where source.worksheet_revision_id = ${credit.revisionId}) as pending,
        (select sum(effect.amount)::text from costing.cogs_adjustments effect join costing.cost_layer_adjustments source on source.id = effect.cost_layer_adjustment_id where source.worksheet_revision_id = ${credit.revisionId}) as cogs,
        (select count(*)::text from costing.cogs_recognitions where organization_id = ${input.organizationId} and recognition_kind = 'ORIGINAL') as originals
    `.execute(database.db);
    expect(effects.rows[0]).toEqual({
      source: '-50.00000000',
      pending: '-15.00000000',
      cogs: '-15.00000000',
      originals: '1',
    });
    expect(
      Number(effects.rows[0]!.source) -
        Number(effects.rows[0]!.pending) -
        Number(effects.rows[0]!.cogs),
    ).toBeCloseTo(-20, 10);
  });

  it('detects controlled integrity corruption while a healthy finalized fixture remains clean', async () => {
    const input = await receivedShipment();
    const worksheet = await finalizeFreight(input, '100.0000');
    expect(await verifyCostingIntegrity(database.db, input.organizationId)).toEqual([]);
    const allocation = await sql<{ id: string }>`
      select allocation.id
      from landed_cost.component_allocations allocation
      join landed_cost.cost_components component on component.id = allocation.cost_component_id
      where component.worksheet_revision_id = ${worksheet.revisionId}
      order by allocation.id
      limit 1
    `.execute(database.db);
    await sql`update landed_cost.component_allocations set allocated_amount = allocated_amount + 1 where id = ${allocation.rows[0]!.id}`.execute(
      database.db,
    );
    expect(await verifyCostingIntegrity(database.db, input.organizationId)).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'ALLOCATION_MISMATCH' })]),
    );
  });

  it('detects missing outbound provenance and adjustment-effect corruption without repairing either', async () => {
    const input = await receivedShipment();
    const worksheet = await finalizeFreight(input, '600.0000');
    const flow = await createDispatchedDelivery(input, '3');
    const revision = await createLandedCostRevision(database.db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      worksheetId: worksheet.id,
      kind: 'ADJUSTMENT',
    });
    await addLandedCostComponent(database.db, {
      organizationId: input.organizationId,
      revisionId: revision.revisionId,
      costType: 'CUSTOMS_DUTY',
      scope: 'GLOBAL',
      originalAmount: '100.0000',
      originalCurrencyCode: 'CNY',
      valueStatus: 'ACTUAL',
      allocationMethod: 'QUANTITY',
    });
    await finalizeLandedCostWorksheet(database.db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      revisionId: revision.revisionId,
    });
    const adjustment = await sql<{ id: string }>`
      select id from costing.cost_layer_adjustments where worksheet_revision_id = ${revision.revisionId} order by id limit 1
    `.execute(database.db);
    await sql`update costing.cost_layer_adjustments set delta_total_cost = 1 where id = ${adjustment.rows[0]!.id}`.execute(
      database.db,
    );
    expect(await verifyCostingIntegrity(database.db, input.organizationId)).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'ADJUSTMENT_EFFECT_MISMATCH' })]),
    );
    const assignment = await sql<{ id: string }>`
      select id from costing.outbound_cost_assignments where fulfillment_id = ${flow.dispatched.id}
    `.execute(database.db);
    await sql`delete from costing.outbound_cost_assignment_adjustments where outbound_cost_assignment_line_id in (select id from costing.outbound_cost_assignment_lines where outbound_cost_assignment_id = ${assignment.rows[0]!.id})`.execute(
      database.db,
    );
    await sql`delete from costing.outbound_cost_assignment_lines where outbound_cost_assignment_id = ${assignment.rows[0]!.id}`.execute(
      database.db,
    );
    await sql`delete from costing.outbound_cost_assignments where id = ${assignment.rows[0]!.id}`.execute(
      database.db,
    );
    const issues = await verifyCostingIntegrity(database.db, input.organizationId);
    expect(issues).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'OUTBOUND_ASSIGNMENT_MISSING' })]),
    );
  });

  it('keeps every costing and landed-cost service query organization-scoped', async () => {
    const organizationA = await receivedShipment();
    const organizationB = await receivedShipment();
    const worksheet = await createLandedCostWorksheet(database.db, {
      ...organizationA,
      baseCurrencyCode: 'CNY',
    });
    await expect(
      previewLandedCostWorksheet(database.db, {
        organizationId: organizationB.organizationId,
        revisionId: worksheet.revisionId,
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      addLandedCostComponent(database.db, {
        organizationId: organizationB.organizationId,
        revisionId: worksheet.revisionId,
        costType: 'INTERNATIONAL_FREIGHT',
        scope: 'GLOBAL',
        originalAmount: '100.0000',
        originalCurrencyCode: 'CNY',
        valueStatus: 'ACTUAL',
        allocationMethod: 'QUANTITY',
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      finalizeLandedCostWorksheet(database.db, {
        organizationId: organizationB.organizationId,
        actorId: organizationB.actorId,
        revisionId: worksheet.revisionId,
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      createLandedCostRevision(database.db, {
        organizationId: organizationB.organizationId,
        actorId: organizationB.actorId,
        worksheetId: worksheet.id,
        kind: 'ADJUSTMENT',
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await listCostLayers(database.db, organizationB.organizationId)).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ location_id: organizationA.locationId })]),
    );
    expect(
      await getInventoryValuation(database.db, { organizationId: organizationB.organizationId }),
    ).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ location_id: organizationA.locationId })]),
    );
    expect(await listOutboundCostAssignments(database.db, organizationB.organizationId)).toEqual(
      [],
    );
  });

  it('surfaces legacy physical inventory without inventing a zero-cost layer', async () => {
    const input = await receivedShipment();
    const issues = await verifyCostingIntegrity(database.db, input.organizationId);
    expect(issues).toEqual([]);
    await sql`delete from costing.cost_layer_positions where organization_id = ${input.organizationId}`.execute(
      database.db,
    );
    await sql`delete from costing.cost_layers where organization_id = ${input.organizationId}`.execute(
      database.db,
    );
    expect(await verifyCostingIntegrity(database.db, input.organizationId)).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'UNCOSTED_INVENTORY' })]),
    );
  });

  it('shows partial coverage, original unvalued additions, and tenant-scoped valuation evidence', async () => {
    const input = await receivedShipment();
    const tenant = await createOrganization(database.db, {
      code: `valuation-${crypto.randomUUID().slice(0, 10)}`,
      displayName: 'Other valuation tenant',
      timezone: 'UTC',
      defaultLocale: 'en',
      defaultCurrency: 'CNY',
    });
    const query = { organizationId: input.organizationId, page: 1, pageSize: 1 };
    expect(await listInventoryValuationQueue(database.db, query)).toMatchObject({ totalCount: 0 });
    const added = await adjustInventory(database.db, {
      ...input,
      condition: 'SELLABLE',
      quantityDelta: '7',
      reasonCode: 'OPENING_BALANCE',
      idempotencyKey: crypto.randomUUID(),
    });
    const queue = await listInventoryValuationQueue(database.db, query);
    expect(queue.totalCount).toBe(1);
    const position = queue.items[0]!;
    expect(position).toMatchObject({
      inventoryItemId: added.inventoryItemId,
      onHandQuantity: '17.000000',
      valuedQuantity: '10.000000',
      unvaluedQuantity: '7.000000',
    });
    expect(await verifyCostingIntegrity(database.db, input.organizationId)).toContainEqual({
      code: 'UNCOSTED_INVENTORY',
      entityId: position.positionId,
      summary: 'Physical inventory is missing cost-layer coverage.',
      expected: '17.000000 on hand with matching cost-layer coverage',
      observed: '10.000000 covered · 7.000000 unvalued',
    });
    expect(await listInventoryValuationQueue(database.db, { ...query, page: 2 })).toMatchObject({
      items: [],
      totalCount: 1,
    });
    expect(
      await listInventoryValuationQueue(database.db, { ...query, search: 'absent' }),
    ).toMatchObject({
      items: [],
      totalCount: 0,
    });
    const key = { organizationId: input.organizationId, positionId: position.positionId };
    expect(await getInventoryValuationDetail(database.db, key)).toMatchObject({
      position,
      sourceCount: 1,
      sources: [
        {
          transactionId: added.transactionId,
          reasonCode: 'OPENING_BALANCE',
          originalQuantity: '7.000000',
        },
      ],
    });
    expect(
      await getInventoryValuationDetail(database.db, { ...key, organizationId: tenant.id }),
    ).toBeUndefined();
    expect(
      await getInventoryValuationDetail(database.db, {
        ...key,
        allowedLocationIds: [crypto.randomUUID()],
      }),
    ).toBeUndefined();
    expect(
      await listInventoryValuationQueue(database.db, { ...query, allowedLocationIds: [] }),
    ).toMatchObject({
      items: [],
      totalCount: 0,
    });
    expect(
      await listInventoryValuationQueue(database.db, { ...query, organizationId: tenant.id }),
    ).toMatchObject({
      items: [],
      totalCount: 0,
    });
  });

  it('conserves pending cost through a transfer, shortage, condition change, and removal', async () => {
    const input = await receivedShipment();
    const actor = { organizationId: input.organizationId, actorId: input.actorId };
    const origin = await createLocation(database.db, {
      ...actor,
      code: 'PENDING-ORIGIN',
      name: 'Pending origin',
      locationType: 'WAREHOUSE',
      capabilities: ['STOCK_HOLDING', 'TRANSFER_SEND'],
    });
    const destination = await createLocation(database.db, {
      ...actor,
      code: 'PENDING-DEST',
      name: 'Pending destination',
      locationType: 'WAREHOUSE',
      capabilities: ['STOCK_HOLDING', 'TRANSFER_RECEIVE'],
    });
    const addition = await adjustInventory(database.db, {
      ...actor,
      variantId: input.variantId,
      locationId: origin.id,
      condition: 'SELLABLE',
      reasonCode: 'OPENING_BALANCE',
      quantityDelta: '7',
      idempotencyKey: crypto.randomUUID(),
    });
    const transfer = await createWarehouseTransfer(database.db, {
      ...actor,
      sourceLocationId: origin.id,
      destinationLocationId: destination.id,
      lines: [{ variantId: input.variantId, quantity: '5' }],
      idempotencyKey: crypto.randomUUID(),
    });
    const transferInput = { ...actor, transferId: transfer.transferId };
    await approveWarehouseTransfer(database.db, {
      ...transferInput,
      expectedVersion: transfer.version,
    });
    await dispatchWarehouseTransfer(database.db, {
      ...transferInput,
      idempotencyKey: crypto.randomUUID(),
    });
    const {
      rows: [line],
    } = await sql<{
      id: string;
    }>`select id from warehouse.transfer_lines where transfer_id = ${transfer.transferId}`.execute(
      database.db,
    );
    await receiveWarehouseTransfer(database.db, {
      ...transferInput,
      lines: [{ transferLineId: line!.id, sellableQuantity: '4' }],
      idempotencyKey: crypto.randomUUID(),
    });
    await closeWarehouseTransferDiscrepancy(database.db, {
      ...transferInput,
      lines: [
        {
          transferLineId: line!.id,
          dispositionCode: 'MISSING',
          quantity: '1',
          reasonCode: 'CARRIER_SHORTAGE',
        },
      ],
      idempotencyKey: crypto.randomUUID(),
    });
    const atDestination = { ...actor, variantId: input.variantId, locationId: destination.id };
    await moveInventoryCondition(database.db, {
      ...atDestination,
      fromCondition: 'SELLABLE',
      toCondition: 'DAMAGED',
      quantity: '2',
      idempotencyKey: crypto.randomUUID(),
    });
    await adjustInventory(database.db, {
      ...atDestination,
      condition: 'DAMAGED',
      quantityDelta: '-1',
      reasonCode: 'DAMAGE',
      idempotencyKey: crypto.randomUUID(),
    });
    const queue = await listInventoryValuationQueue(database.db, {
      ...actor,
      page: 1,
      pageSize: 10,
    });
    expect(
      queue.items.map(({ locationName, condition, unvaluedQuantity }) => [
        locationName,
        condition,
        unvaluedQuantity,
      ]),
    ).toEqual([
      ['Pending destination', 'DAMAGED', '1.000000'],
      ['Pending destination', 'SELLABLE', '2.000000'],
      ['Pending origin', 'SELLABLE', '2.000000'],
    ]);
    const key = { organizationId: input.organizationId, positionId: queue.items[0]!.positionId };
    expect(await getInventoryValuationDetail(database.db, key)).toMatchObject({
      tracedPendingQuantity: '1.000000',
      unattributedPendingQuantity: '0.000000',
      sources: [
        {
          transactionId: addition.transactionId,
          originalLocationName: 'Pending origin',
          originalQuantity: '7.000000',
          tracedOnHandQuantity: '1.000000',
        },
      ],
    });
    expect(
      await getInventoryValuationDetail(database.db, {
        ...key,
        allowedLocationIds: [destination.id],
      }),
    ).toMatchObject({
      tracedPendingQuantity: '1.000000',
      sources: [],
      sourceCount: 0,
    });
    expect(
      (await verifyCostingIntegrity(database.db, input.organizationId)).map((issue) => issue.code),
    ).toEqual([
      'UNCOSTED_INVENTORY',
      'UNCOSTED_INVENTORY',
      'UNCOSTED_INVENTORY',
      'HISTORICAL_COST_PENDING',
    ]);
  });

  it('keeps pending fulfillment quantity atomic and records no zero-cost assignment', async () => {
    const input = await receivedShipment({ skipReceiving: true });
    await adjustInventory(database.db, {
      ...input,
      condition: 'SELLABLE',
      quantityDelta: '7',
      reasonCode: 'OPENING_BALANCE',
      idempotencyKey: crypto.randomUUID(),
    });
    const packed = await createPackedFulfillment(input, '3');
    const command = {
      ...input,
      fulfillmentId: packed.id,
      expectedVersion: packed.version,
      idempotencyKey: crypto.randomUUID(),
    };
    await expect(
      dispatchFulfillment(database.db, {
        ...command,
        fault: () => {
          throw new Error('Simulated dispatch failure');
        },
      }),
    ).rejects.toThrow('Simulated dispatch failure');
    const dispatched = await dispatchFulfillment(database.db, command);
    await expect(dispatchFulfillment(database.db, command)).resolves.toEqual(dispatched);
    const { rows } = await sql<{ quantity: string }>`
      select quantity::text from costing.pending_fulfillment_costs where organization_id = ${input.organizationId}
    `.execute(database.db);
    expect(rows).toEqual([{ quantity: '3.000000' }]);
    expect(await listOutboundCostAssignments(database.db, input.organizationId)).toMatchObject([
      {
        status: 'COST_PENDING',
        total_cost: null,
        currency_code: null,
        quantity: '3.000000',
        pending_quantity: '3.000000',
      },
    ]);
    const {
      items: [position],
    } = await listInventoryValuationQueue(database.db, { ...input, page: 1, pageSize: 5 });
    expect(
      await getInventoryValuationDetail(database.db, {
        ...input,
        positionId: position!.positionId,
      }),
    ).toMatchObject({
      tracedPendingQuantity: '4.000000',
      unattributedPendingQuantity: '0.000000',
    });
    expect(
      (await verifyCostingIntegrity(database.db, input.organizationId)).map((issue) => issue.code),
    ).toEqual(['UNCOSTED_INVENTORY']);
  });

  it('retrieves landed cost worksheet with shipment and warehouse location details', async () => {
    const input = await receivedShipment();
    const created = await createLandedCostWorksheet(database.db, {
      ...input,
      baseCurrencyCode: 'CNY',
    });
    const worksheet = await getLandedCostWorksheet(database.db, {
      organizationId: input.organizationId,
      worksheetId: created.id,
    });
    expect(worksheet.id).toBe(created.id);
    expect(worksheet.shipment_id).toBe(input.shipmentId);
    expect(worksheet.receiving_location_name).toBeTruthy();
    expect(worksheet.revisions.length).toBe(1);
    expect(worksheet.revisions[0]!.id).toBe(created.revisionId);

    const list = await listLandedCostWorksheets(database.db, input.organizationId, {
      shipmentId: input.shipmentId,
    });
    expect(list.length).toBe(1);
    expect(list[0]!.id).toBe(created.id);
    expect(list[0]!.receiving_location_name).toBe(worksheet.receiving_location_name);
  });
});
