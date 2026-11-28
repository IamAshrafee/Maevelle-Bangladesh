import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import type { UpgradeCase } from './upgrade-cases.js';
import { createLocation } from './warehouse.js';
import { adjustInventory } from './inventory.js';
import { createOwnerMembership } from './platform.js';
import {
  postExistingStockValuation,
  previewExistingStockValuation,
} from './post-inventory-valuation.js';
import { postHistoricalCost, previewHistoricalCostPosting } from './historical-cost-posting.js';
import { submitHistoricalStockCostReview } from './historical-stock-cost.js';

let fixture:
  | {
      organizationId: string;
      actorId: string;
      positionId: string;
      sourceId: string;
      valuationId: string;
    }
  | undefined;

/** Populated upgrade: preserve a partially valued opening balance, then finish it through Finance. */
export const historicalCostUpgradeCase: UpgradeCase = {
  async before(db, organizationId) {
    const actorId = randomUUID();
    const code = randomUUID().slice(0, 8);
    const email = `${actorId}@upgrade.test`;
    await sql`insert into iam.users(id,name,email,email_normalized) values(${actorId},'Upgrade Owner',${email},${email})`.execute(
      db,
    );
    await createOwnerMembership(db, organizationId, actorId, 'Upgrade Owner');
    const {
      rows: [type],
    } = await sql<{
      id: string;
    }>`insert into catalog.product_types(organization_id,code,name) values(${organizationId},${code},'Upgrade fixture') returning id`.execute(
      db,
    );
    const {
      rows: [product],
    } = await sql<{
      id: string;
    }>`insert into catalog.products(organization_id,product_type_id,handle,title,status,publication_status,published_at)
      values(${organizationId},${type!.id},${'cost-upgrade-' + code},'Synthetic cost upgrade','ACTIVE','PUBLISHED',now()) returning id`.execute(
      db,
    );
    const {
      rows: [variant],
    } = await sql<{
      id: string;
    }>`insert into catalog.product_variants(organization_id,product_id,sku,sku_normalized,option_signature)
      values(${organizationId},${product!.id},${code},${code.toUpperCase()},'default') returning id`.execute(
      db,
    );
    const location = await createLocation(db, {
      organizationId,
      actorId,
      code: 'COST-UPGRADE-' + code,
      name: 'Cost upgrade',
      locationType: 'WAREHOUSE',
      capabilities: ['STOCK_HOLDING'],
    });
    const addition = await adjustInventory(db, {
      organizationId,
      actorId,
      variantId: variant!.id,
      locationId: location.id,
      condition: 'SELLABLE',
      quantityDelta: '7',
      reasonCode: 'OPENING_BALANCE',
      note: 'Synthetic upgrade fixture',
      idempotencyKey: randomUUID(),
    });
    const {
      rows: [source],
    } = await sql<{
      positionId: string;
      sourceId: string;
    }>`select level.id as "positionId",addition.id as "sourceId"
      from costing.unvalued_inventory_additions addition join inventory.inventory_level_conditions level
        on level.organization_id=addition.organization_id and level.inventory_item_id=addition.inventory_item_id and level.location_id=addition.location_id and level.condition_code=addition.condition_code
      where addition.organization_id=${organizationId} and addition.inventory_transaction_id=${addition.transactionId}`.execute(
      db,
    );
    const request = {
      organizationId,
      actorId,
      positionId: source!.positionId,
      valuation: {
        sourceId: source!.sourceId,
        quantity: '3',
        amount: '10',
        amountKind: 'UNIT' as const,
        evidenceType: 'OPENING_STOCK_SCHEDULE' as const,
        evidenceReference: 'Synthetic populated upgrade',
        evidenceDate: '2026-01-01',
      },
    };
    const preview = await previewExistingStockValuation(db, request);
    const posted = await postExistingStockValuation(db, {
      ...request,
      revision: preview.revision,
      idempotencyKey: randomUUID(),
    });
    fixture = {
      organizationId,
      actorId,
      positionId: source!.positionId,
      sourceId: source!.sourceId,
      valuationId: posted.id,
    };
  },
  async after(db) {
    assert.ok(fixture);
    const {
      rows: [preserved],
    } = await sql<{ quantity: string; pending: string; cost: string }>`select v.quantity::text,
      (select sum(remaining_quantity)::text from costing.pending_cost_positions where organization_id=v.organization_id and unvalued_addition_id=v.unvalued_addition_id) as pending,
      v.total_cost::text as cost from costing.existing_stock_valuations v where v.id=${fixture.valuationId}`.execute(
      db,
    );
    assert.deepEqual(preserved, { quantity: '3.000000', pending: '4.000000', cost: '30.00000000' });
    const {
      rows: [unposted],
    } = await sql<{
      count: number;
    }>`select count(*)::int as count from costing.historical_cost_postings where organization_id=${fixture.organizationId}`.execute(
      db,
    );
    assert.equal(unposted?.count, 0);
  },
};

export const historicalCostAuthorizationUpgradeCase: UpgradeCase = {
  async before(db) {
    const {
      rows: [present],
    } = await sql<{
      count: number;
    }>`select count(*)::int as count from iam.capability_definitions where capability_code='costing.valuation.review.post'`.execute(
      db,
    );
    assert.equal(present?.count, 0);
  },
  async after(db) {
    assert.ok(fixture);
    const review = await submitHistoricalStockCostReview(db, {
      organizationId: fixture.organizationId,
      actorId: fixture.actorId,
      positionId: fixture.positionId,
      sourceId: fixture.sourceId,
      proposedTotal: '40',
      evidenceReference: 'Synthetic upgrade remainder',
      reason: 'Verified remaining source units',
      requestKey: randomUUID(),
    });
    const request = {
      ...fixture,
      reviewId: review.id,
      posting: {
        reportingPeriod: '2026-11',
        treatment: 'CURRENT_PERIOD_EVIDENCE' as const,
        decisionNote: 'Approved the synthetic upgrade evidence.',
      },
    };
    const preview = await previewHistoricalCostPosting(db, request);
    assert.equal(preview.quantity, '4.000000');
    await postHistoricalCost(db, { ...request, revision: preview.revision });
    const {
      rows: [physical],
    } = await sql<{ quantity: string; movements: number }>`select level.quantity::text,
      (select count(*)::int from inventory.inventory_movement_lines where organization_id=level.organization_id and inventory_item_id=level.inventory_item_id) as movements
      from inventory.inventory_level_conditions level where id=${fixture.positionId}`.execute(db);
    assert.deepEqual(physical, { quantity: '7.000000', movements: 1 });
  },
};
