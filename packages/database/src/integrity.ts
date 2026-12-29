import { createHash } from 'node:crypto';

import { sql, type Kysely, type Transaction } from 'kysely';
import type {
  IntegrityFindingEventDto,
  IntegrityFindingListItemDto,
  IntegrityRepairKeyDto,
  IntegrityRepairOutcomeDto,
  IntegrityRepairPreviewDto,
  IntegrityRepairReceiptDto,
  IntegrityRepairRunDto,
} from '@maevelle/contracts';

import type { DatabaseSchema } from './index.js';
import { verifyAnalyticsIntegrity, rebuildAnalyticsProjections } from './analytics.js';
import { verifyCostingIntegrity } from './costing.js';
import { verifyFinanceIntegrity } from './finance.js';
import { scanFinancePostingEvidence } from './finance/safety-status.js';
import { verifyInventoryIntegrity } from './inventory.js';
import { verifyNotificationIntegrationIntegrity } from './notifications.js';
import { verifyPaymentIntegrity } from './payments.js';
import { verifyReturnIntegrity } from './returns.js';
import { rebuildRatingSummary } from './reviews.js';
import { appendAuditEvent } from './platform.js';
import { enqueueDueIntegrityScans } from './integrity/schedule.js';
import {
  summarizeIntegrityCheckCoverage,
  type IntegrityCoverageResult,
} from './integrity/coverage.js';
import {
  claimIntegrityRun,
  completeIntegrityRun,
  IntegrityRunLeaseLost,
  interruptExpiredIntegrityRuns,
  lockIntegrityRunLease,
  recordIntegrityRunProgress,
} from './integrity/run-lease.js';

export type IntegritySeverity = 'INFO' | 'WARNING' | 'ERROR' | 'CRITICAL';
export type IntegrityCategory =
  | 'DATA'
  | 'BUSINESS'
  | 'FINANCIAL'
  | 'OPERATIONAL'
  | 'PROJECTION'
  | 'STORAGE'
  | 'SECURITY_CONFIGURATION';
export type IntegrityFindingStatus =
  'OPEN' | 'INVESTIGATING' | 'REPAIR_PENDING' | 'REPAIRING' | 'RESOLVED' | 'ACCEPTED';

export class IntegrityDomainError extends Error {
  public constructor(
    public readonly code: 'NOT_FOUND' | 'CONFLICT' | 'VALIDATION_FAILED' | 'STALE_VERSION',
    message: string,
  ) {
    super(message);
  }
}

export interface IntegrityEvidence {
  readonly code: string;
  readonly summary: string;
  readonly entityType?: string;
  readonly entityId?: string;
  readonly severity?: IntegritySeverity;
  readonly confidence?: 'LOW' | 'MEDIUM' | 'HIGH';
  readonly expected?: string;
  readonly observed?: string;
  readonly metadata?: Readonly<Record<string, string | number | boolean | null>>;
}

export interface IntegrityCheckDefinition {
  readonly id: string;
  readonly version: number;
  readonly name: string;
  readonly description: string;
  readonly module: string;
  readonly invariant: string;
  readonly category: IntegrityCategory;
  readonly defaultSeverity: IntegritySeverity;
  readonly cost: 'LIGHT' | 'MODERATE' | 'HEAVY';
  readonly supportedScopes: readonly ('ORGANIZATION' | 'MODULE' | 'ENTITY')[];
  readonly schedule: 'FREQUENT' | 'NIGHTLY' | 'MANUAL_ONLY';
  readonly repairKeys: readonly string[];
  readonly requiredCapability: 'admin.integrity.view' | 'admin.integrity.repair';
  readonly run: (
    db: Kysely<DatabaseSchema>,
    organizationId: string,
  ) => Promise<{
    readonly findings: readonly IntegrityEvidence[];
    readonly recordsInspected: number;
  }>;
}

const descriptions: Record<string, string> = {
  FINANCIAL_GUARDS_MISSING:
    'Financial database protections are missing or disabled. Restore the guarded schema before recording new money.',
  FINANCIAL_TRANSACTION_INCOMPLETE:
    'A financial transaction has missing or unexpected account entries or a missing source document. Review the authoritative records; do not add a balancing entry blindly.',
  RETURN_RECEIVED_EXCEEDS_AUTHORIZATION: 'Received Return quantity exceeds its authorization.',
  RETURN_RECEIPT_MISSING_INVENTORY:
    'A Return Receipt is missing its authoritative Inventory posting.',
  RETURN_RECEIPT_MISSING_COST_PROVENANCE: 'Returned stock is missing Costing provenance.',
  COGS_RECOVERY_WITHOUT_ORIGINAL_COGS: 'A COGS recovery has no original COGS recognition.',
  ACCOUNT_ENTRY_CURRENCY_MISMATCH: 'A Finance entry currency differs from its Account currency.',
  TRANSFER_ENTRY_MISMATCH:
    'Transfer entries do not match the exact source, destination, amount, or currency of the transfer.',
  EXPENSE_OVERPAID: 'Expense payments exceed the authoritative Expense obligation.',
  COD_SETTLEMENT_ENTRY_MISMATCH:
    'A COD Settlement does not reconcile to its allocations and Finance entries.',
  COD_PAYMENT_OVER_SETTLED: 'COD Settlement allocations exceed the collected Payment.',
  PAYMENT_ALLOCATION_EXCEEDS_PAYMENT:
    'Payment allocations exceed the authoritative Payment amount.',
  REFUND_ALLOCATION_MISMATCH: 'Refund allocations do not equal the authoritative Refund amount.',
};

const fromCodes = (codes: readonly string[], entityType?: string): readonly IntegrityEvidence[] =>
  codes.map((code) => ({
    code,
    summary: descriptions[code] ?? code.replaceAll('_', ' '),
    ...(entityType ? { entityType } : {}),
  }));

async function scanReviews(db: Kysely<DatabaseSchema>, organizationId: string) {
  const rows = await sql<{
    code: string;
    entity_id: string;
    summary: string;
    expected: string | null;
    observed: string | null;
  }>`
    with published as (
      select review.product_id,count(*)::int as rating_count,sum(revision.rating)::int as rating_sum
      from reviews.reviews review join reviews.review_revisions revision on revision.id=review.published_revision_id
      where review.organization_id=${organizationId} and review.lifecycle_status='ACTIVE'
        and review.visibility_status='VISIBLE' and revision.moderation_status='APPROVED'
      group by review.product_id
    )
    select 'ACTIVE_DUPLICATE_REVIEW' code, (array_agg(id order by id))[1]::text entity_id,
      'A Customer has more than one active Review for the same Product.' summary,
      'At most one active review per customer and product' as expected,
      concat(count(*),' active reviews for the same customer and product') as observed
    from reviews.reviews where organization_id=${organizationId} and lifecycle_status='ACTIVE'
    group by customer_id,product_id having count(*)>1
    union all
    select 'RATING_SUMMARY_DRIFT', product.id::text,
      'The product rating summary differs from approved visible reviews.',
      concat('Rating count ',coalesce(published.rating_count,0),' · Total stars ',coalesce(published.rating_sum,0)),
      concat('Rating count ',coalesce(summary.rating_count,0),' · Total stars ',coalesce(summary.rating_sum,0))
    from catalog.products product
    left join published on published.product_id=product.id
    left join reviews.product_rating_summary summary
      on summary.organization_id=product.organization_id and summary.product_id=product.id
    where product.organization_id=${organizationId} and (
      coalesce(summary.rating_count,0)<>coalesce(published.rating_count,0)
      or coalesce(summary.rating_sum,0)<>coalesce(published.rating_sum,0)
    )
  `.execute(db);
  return {
    recordsInspected: rows.rows.length,
    findings: rows.rows.map((row) => ({
      code: row.code,
      summary: row.summary,
      entityType: row.code === 'RATING_SUMMARY_DRIFT' ? 'catalog.product' : 'reviews.review',
      entityId: row.entity_id,
      ...(row.expected ? { expected: row.expected } : {}),
      ...(row.observed ? { observed: row.observed } : {}),
    })),
  };
}

async function scanOperationalRecovery(db: Kysely<DatabaseSchema>, organizationId: string) {
  const rows = await sql<{
    code: string;
    count: string;
    summary: string;
    severity: IntegritySeverity;
  }>`
    select 'DEAD_LETTER_JOB' code,count(*)::text count,
      'Durable Worker jobs require operator investigation.' summary,'ERROR' severity
    from platform.jobs where organization_id=${organizationId} and status='DEAD_LETTER' having count(*)>0
    union all
    select 'DEAD_LETTER_OUTBOX_CONSUMER',count(*)::text,
      'Outbox consumer receipts exhausted automatic recovery.','ERROR'
    from platform.event_consumer_receipts receipt join platform.outbox_events event on event.id=receipt.outbox_event_id
    where event.organization_id=${organizationId} and receipt.status='DEAD_LETTER' having count(*)>0
    union all
    select 'UNKNOWN_INTEGRATION_OUTCOME',count(*)::text,
      'External operations have an unknown outcome and must not be blindly replayed.','CRITICAL'
    from integrations.integration_operations where organization_id=${organizationId} and status='UNKNOWN_OUTCOME' having count(*)>0
  `.execute(db);
  return {
    recordsInspected: rows.rows.reduce((sum, row) => sum + Number(row.count), 0),
    findings: rows.rows.map((row) => ({
      code: row.code,
      summary: row.summary,
      severity: row.severity,
      expected: '0 unresolved records',
      observed: `${row.count} unresolved records`,
    })),
  };
}

async function scanCommerceRelationships(db: Kysely<DatabaseSchema>, organizationId: string) {
  const rows = await sql<{
    code: string;
    entity_id: string;
    summary: string;
    severity: IntegritySeverity;
  }>`
    select 'ORDER_CUSTOMER_TENANT_MISMATCH' code,order_row.id::text entity_id,
      'Order and Customer cross an Organization boundary.' summary,'CRITICAL' severity
    from orders.orders order_row join customers.customers customer on customer.id=order_row.customer_id
    where order_row.organization_id=${organizationId} and customer.organization_id<>order_row.organization_id
    union all
    select 'FULFILLMENT_QUANTITY_EXCEEDS_ORDER',line.order_line_id::text,
      'Non-cancelled Fulfillment quantity exceeds the Order Line quantity.','ERROR'
    from fulfillment.fulfillment_lines line
    join fulfillment.fulfillments fulfillment on fulfillment.id=line.fulfillment_id
    join orders.order_lines order_line on order_line.id=line.order_line_id
    where line.organization_id=${organizationId} and fulfillment.status<>'CANCELLED'
    group by line.order_line_id,order_line.quantity having sum(line.quantity)>order_line.quantity
    union all
    select 'DELIVERY_FULFILLMENT_ORDER_MISMATCH',delivery.id::text,
      'Delivery and Fulfillment refer to different Orders.','CRITICAL'
    from delivery.deliveries delivery join fulfillment.fulfillments fulfillment on fulfillment.id=delivery.fulfillment_id
    where delivery.organization_id=${organizationId} and delivery.order_id<>fulfillment.order_id
    union all
    select 'ORDER_DISCOUNT_APPLICATIONS_MISMATCH',order_row.id::text,
      'Order discount total differs from the sum of its discount applications.','ERROR'
    from orders.orders order_row
    left join lateral (
      select coalesce(sum(application.discount_amount), 0) as total_applied
      from orders.order_discount_applications application
      where application.organization_id = order_row.organization_id
        and application.order_id = order_row.id
    ) apps on true
    where order_row.organization_id=${organizationId}
      and order_row.order_status<>'CANCELLED'
      and order_row.discount_amount <> apps.total_applied
    union all
    select 'ORDER_SUBTOTAL_LINES_MISMATCH',order_row.id::text,
      'Order subtotal differs from the sum of its active Order Lines.','ERROR'
    from orders.orders order_row
    left join lateral (
      select coalesce(sum(line.gross_amount), 0) as active_gross
      from orders.order_lines line
      where line.organization_id = order_row.organization_id
        and line.order_id = order_row.id
        and line.line_status = 'ACTIVE'
    ) lines on true
    where order_row.organization_id=${organizationId}
      and order_row.order_status<>'CANCELLED'
      and order_row.subtotal_amount <> lines.active_gross
    union all
    select 'CANCELLED_ORDER_READY_PAYMENT_INTENT',intent.id::text,
      'A cancelled Order still has an active READY payment intent.','ERROR'
    from payments.payment_intents intent
    join orders.orders order_row
      on order_row.organization_id = intent.organization_id
      and order_row.id = intent.order_id
    where intent.organization_id=${organizationId}
      and order_row.order_status='CANCELLED'
      and intent.status='READY'
  `.execute(db);
  return {
    recordsInspected: rows.rows.length,
    findings: rows.rows.map((row) => ({
      code: row.code,
      summary: row.summary,
      entityType: row.code.startsWith('ORDER_')
        ? 'orders.order'
        : row.code.startsWith('DELIVERY_')
          ? 'delivery.delivery'
          : 'orders.order_line',
      entityId: row.entity_id,
      severity: row.severity,
    })),
  };
}

async function scanCustomerIdentityIntegrity(db: Kysely<DatabaseSchema>, organizationId: string) {
  const rows = await sql<{
    code: string;
    entity_id: string;
    summary: string;
    severity: IntegritySeverity;
  }>`
    select 'CUSTOMER_IDENTITY_PROJECTION_MISMATCH' code,link.id::text entity_id,
      'An active identity link disagrees with the messaging contact customer projection.' summary,'CRITICAL' severity
    from customers.customer_identity_links link
    join messaging.contacts contact on contact.organization_id=link.organization_id and contact.id=link.contact_id
    where link.organization_id=${organizationId} and link.status='LINKED'
      and contact.customer_id is distinct from link.customer_id
    union all
    select 'CUSTOMER_IDENTITY_POINTS_TO_READ_ONLY_PROFILE',link.id::text,
      'An active channel identity points to a merged or anonymized customer.','ERROR'
    from customers.customer_identity_links link
    join customers.customers customer on customer.organization_id=link.organization_id and customer.id=link.customer_id
    where link.organization_id=${organizationId} and link.status='LINKED' and customer.status in ('MERGED','ANONYMIZED')
    union all
    select 'CUSTOMER_OWNER_NOT_ACTIVE',customer.id::text,
      'The assigned relationship owner is not an active organization member.','ERROR'
    from customers.customers customer
    join iam.organization_memberships membership on membership.organization_id=customer.organization_id and membership.id=customer.relationship_owner_membership_id
    where customer.organization_id=${organizationId} and membership.status<>'ACTIVE'
    union all
    select 'CUSTOMER_CUSTOM_FIELD_SCHEMA_DRIFT',value.customer_id::text || ':' || value.field_definition_id::text,
      'A customer custom-field value uses a different schema version than its active definition.','WARNING'
    from customers.customer_custom_field_values value
    join customers.customer_custom_field_definitions definition on definition.organization_id=value.organization_id and definition.id=value.field_definition_id
    where value.organization_id=${organizationId} and definition.status='ACTIVE' and value.schema_version<>definition.schema_version
  `.execute(db);
  return {
    recordsInspected: rows.rows.length,
    findings: rows.rows.map((row) => ({
      code: row.code,
      summary: row.summary,
      entityType: row.code.startsWith('CUSTOMER_IDENTITY')
        ? 'customers.identity_link'
        : 'customers.customer',
      entityId: row.entity_id,
      severity: row.severity,
    })),
  };
}

async function scanSupplyAndAssets(db: Kysely<DatabaseSchema>, organizationId: string) {
  const rows = await sql<{
    code: string;
    entity_id: string;
    summary: string;
    severity: IntegritySeverity;
  }>`
    select 'PURCHASE_LINE_OVER_ALLOCATED' code,line.id::text entity_id,
      'Shipment allocations exceed the purchased quantity.' summary,'ERROR' severity
    from procurement.purchase_lines line
    join inbound_shipment.purchase_line_allocations allocation on allocation.purchase_line_id=line.id
    where line.organization_id=${organizationId}
    group by line.id,line.quantity having sum(allocation.allocated_quantity)>line.quantity
    union all
    select 'SHIPMENT_ALLOCATION_OVER_RECEIVED',allocation.id::text,
      'Posted inbound Receipt quantity exceeds the Shipment allocation.','ERROR'
    from inbound_shipment.purchase_line_allocations allocation
    join receiving.inbound_receipt_lines receipt_line on receipt_line.shipment_allocation_id=allocation.id
    join receiving.inbound_receipts receipt on receipt.id=receipt_line.inbound_receipt_id and receipt.status='POSTED'
    where allocation.organization_id=${organizationId}
    group by allocation.id,allocation.allocated_quantity having sum(receipt_line.quantity)>allocation.allocated_quantity
    union all
    select 'ASSET_PURCHASE_PROVENANCE_MISMATCH',asset.id::text,
      'Asset Purchase provenance does not match its Purchase Line.','ERROR'
    from assets.assets asset join procurement.purchase_lines line on line.id=asset.purchase_line_id
    where asset.organization_id=${organizationId} and asset.purchase_id<>line.purchase_id
  `.execute(db);
  return {
    recordsInspected: rows.rows.length,
    findings: rows.rows.map((row) => ({
      code: row.code,
      summary: row.summary,
      entityType: row.code.startsWith('ASSET_') ? 'assets.asset' : 'supply.record',
      entityId: row.entity_id,
      severity: row.severity,
    })),
  };
}

async function scanMediaMetadata(db: Kysely<DatabaseSchema>, organizationId: string) {
  const rows = await sql<{ code: string; entity_id: string; summary: string }>`
    select 'READY_MEDIA_WITHOUT_OBJECT' code,asset.id::text entity_id,
      'A READY Media Asset has no current storage object.' summary
    from media.media_assets asset where asset.organization_id=${organizationId} and asset.status='READY' and asset.current_object_id is null
    union all
    select 'STALE_MEDIA_PROCESSING',asset.id::text,
      'A Media Asset has remained in processing beyond the recovery grace period.'
    from media.media_assets asset where asset.organization_id=${organizationId} and asset.status='PROCESSING' and asset.updated_at<now()-interval '30 minutes'
  `.execute(db);
  return {
    recordsInspected: rows.rows.length,
    findings: rows.rows.map((row) => ({
      code: row.code,
      summary: row.summary,
      entityType: 'media.asset',
      entityId: row.entity_id,
    })),
  };
}

export const integrityCheckRegistry: readonly IntegrityCheckDefinition[] = [
  {
    id: 'inventory.core',
    version: 2,
    name: 'Inventory consistency',
    module: 'Inventory',
    category: 'BUSINESS',
    description:
      'Cross-checks condition balances, immutable movements, reservations, Transfers, and Stocktakes.',
    invariant:
      'Inventory projections and lifecycle owners agree with immutable movement and allocation facts.',
    defaultSeverity: 'ERROR',
    cost: 'MODERATE',
    supportedScopes: ['ORGANIZATION', 'MODULE'],
    schedule: 'NIGHTLY',
    repairKeys: [],
    requiredCapability: 'admin.integrity.view',
    run: async (db, organizationId) => {
      const rows = await verifyInventoryIntegrity(db, organizationId);
      return {
        recordsInspected: rows.length,
        findings: rows.map((row) => ({
          code: row.code,
          summary: row.summary,
          entityType: 'inventory.record',
          ...(row.entityId ? { entityId: row.entityId } : {}),
        })),
      };
    },
  },
  {
    id: 'costing.core',
    version: 6,
    name: 'Costing consistency',
    module: 'Costing',
    category: 'FINANCIAL',
    description:
      'Cross-checks Cost layers, positions, allocations, landed cost, and COGS provenance.',
    invariant:
      'Physical stock and outbound movement retain complete, non-negative Costing provenance.',
    defaultSeverity: 'CRITICAL',
    cost: 'HEAVY',
    supportedScopes: ['ORGANIZATION', 'MODULE'],
    schedule: 'NIGHTLY',
    repairKeys: [],
    requiredCapability: 'admin.integrity.view',
    run: async (db, organizationId) => {
      const rows = await verifyCostingIntegrity(db, organizationId);
      return {
        recordsInspected: rows.length,
        findings: rows.map((row) => ({
          code: row.code,
          summary: row.summary,
          entityType: 'costing.record',
          ...(row.code === 'HISTORICAL_COST_PENDING' ? { severity: 'ERROR' as const } : {}),
          ...(row.entityId ? { entityId: row.entityId } : {}),
          ...(row.expected ? { expected: row.expected } : {}),
          ...(row.observed ? { observed: row.observed } : {}),
        })),
      };
    },
  },
  {
    id: 'returns.core',
    version: 2,
    name: 'Returns consistency',
    module: 'Returns',
    category: 'BUSINESS',
    description:
      'Checks authorized/received quantities, Inventory posting, and COGS recovery provenance.',
    invariant:
      'Return receipt and recovery facts remain within authorization and preserve provenance.',
    defaultSeverity: 'ERROR',
    cost: 'LIGHT',
    supportedScopes: ['ORGANIZATION', 'MODULE'],
    schedule: 'NIGHTLY',
    repairKeys: [],
    requiredCapability: 'admin.integrity.view',
    run: async (db, organizationId) => {
      const rows = await verifyReturnIntegrity(db, organizationId);
      return { recordsInspected: rows.length, findings: fromCodes(rows, 'returns.record') };
    },
  },
  {
    id: 'finance.core',
    version: 4,
    name: 'Finance consistency',
    module: 'Finance',
    category: 'FINANCIAL',
    description: 'Checks treasury, bank statements, and general-ledger journal consistency.',
    invariant:
      'Immutable Finance facts balance and agree with their authoritative source documents.',
    defaultSeverity: 'CRITICAL',
    cost: 'MODERATE',
    supportedScopes: ['ORGANIZATION', 'MODULE'],
    schedule: 'FREQUENT',
    repairKeys: [],
    requiredCapability: 'admin.integrity.view',
    run: async (db, organizationId) => {
      const rows = await verifyFinanceIntegrity(db, organizationId);
      const evidence = await scanFinancePostingEvidence(db, organizationId);
      const count = await sql<{
        count: string;
      }>`select ((select count(*) from finance.finance_transactions where organization_id=${organizationId}) + (select count(*) from accounting.journals where organization_id=${organizationId}) + (select count(*) from finance.bank_statements where organization_id=${organizationId} and closed_at is not null))::text as count`.execute(
        db,
      );
      return {
        recordsInspected: Number(count.rows[0]?.count ?? 0),
        findings: [...fromCodes(rows, 'finance.record'), ...evidence],
      };
    },
  },
  {
    id: 'payments.core',
    version: 1,
    name: 'Payments consistency',
    module: 'Payments',
    category: 'FINANCIAL',
    description: 'Checks Payment and Refund allocation totals.',
    invariant: 'Allocations never exceed or contradict immutable Payment and Refund facts.',
    defaultSeverity: 'CRITICAL',
    cost: 'LIGHT',
    supportedScopes: ['ORGANIZATION', 'MODULE'],
    schedule: 'FREQUENT',
    repairKeys: [],
    requiredCapability: 'admin.integrity.view',
    run: async (db, organizationId) => {
      const result = await verifyPaymentIntegrity(db, organizationId);
      return {
        recordsInspected: result.issues.length,
        findings: fromCodes(result.issues, 'payments.record'),
      };
    },
  },
  {
    id: 'commerce.relationships',
    version: 1,
    name: 'Commerce relationships',
    module: 'Orders',
    category: 'BUSINESS',
    description:
      'Checks cross-tenant Order relationships and quantity/lifecycle consistency through Fulfillment and Delivery.',
    invariant:
      'Commerce relationships remain tenant-safe and quantities do not exceed authoritative Order intent.',
    defaultSeverity: 'ERROR',
    cost: 'MODERATE',
    supportedScopes: ['ORGANIZATION', 'MODULE'],
    schedule: 'NIGHTLY',
    repairKeys: [],
    requiredCapability: 'admin.integrity.view',
    run: scanCommerceRelationships,
  },
  {
    id: 'customers.identity',
    version: 1,
    name: 'Customer identity and CRM consistency',
    module: 'Customers',
    category: 'DATA',
    description:
      'Checks identity-link projections, read-only customer targets, relationship ownership, and custom-field schema versions.',
    invariant:
      'Canonical customer identity links and CRM metadata remain tenant-safe, internally consistent, and assigned only to active owners.',
    defaultSeverity: 'ERROR',
    cost: 'LIGHT',
    supportedScopes: ['ORGANIZATION', 'MODULE'],
    schedule: 'FREQUENT',
    repairKeys: [],
    requiredCapability: 'admin.integrity.view',
    run: scanCustomerIdentityIntegrity,
  },
  {
    id: 'reviews.projection',
    version: 3,
    name: 'Review and rating consistency',
    module: 'Reviews',
    category: 'PROJECTION',
    description: 'Checks duplicate active Reviews and Product rating projection drift.',
    invariant:
      'Published Review uniqueness and rating summaries agree with approved visible Reviews.',
    defaultSeverity: 'WARNING',
    cost: 'MODERATE',
    supportedScopes: ['ORGANIZATION', 'MODULE', 'ENTITY'],
    schedule: 'NIGHTLY',
    repairKeys: ['REVIEW_RATINGS'],
    requiredCapability: 'admin.integrity.view',
    run: scanReviews,
  },
  {
    id: 'notifications.integrations',
    version: 2,
    name: 'Notification and integration consistency',
    module: 'Notifications',
    category: 'OPERATIONAL',
    description:
      'Checks templates, duplicate success, webhook evidence, provider events, and tenant mappings.',
    invariant:
      'Notification and integration delivery evidence is complete, unique, and tenant-safe.',
    defaultSeverity: 'ERROR',
    cost: 'MODERATE',
    supportedScopes: ['ORGANIZATION', 'MODULE'],
    schedule: 'FREQUENT',
    repairKeys: [],
    requiredCapability: 'admin.integrity.view',
    run: async (db, organizationId) => {
      const rows = await verifyNotificationIntegrationIntegrity(db, organizationId);
      return {
        recordsInspected: rows.length,
        findings: rows.map((row) => ({
          code: row.code,
          summary:
            row.code === 'NOTIFICATION_TEMPLATE_REVISION_MISSING'
              ? 'The notification is missing its template key and revision.'
              : row.code.replaceAll('_', ' '),
          ...(row.code === 'NOTIFICATION_TEMPLATE_REVISION_MISSING'
            ? {
                expected: 'Template-backed notifications record a template key or revision.',
                observed: 'Neither template reference was recorded.',
              }
            : {}),
          entityType: 'notifications.record',
          ...(row.entity_id ? { entityId: row.entity_id } : {}),
        })),
      };
    },
  },
  {
    id: 'analytics.projection',
    version: 1,
    name: 'Analytics projection consistency',
    module: 'Analytics',
    category: 'PROJECTION',
    description:
      'Checks reporting facts against authoritative Orders, Refunds, Customers, and Costing.',
    invariant: 'Rebuildable Analytics facts agree with authoritative transactional domains.',
    defaultSeverity: 'WARNING',
    cost: 'HEAVY',
    supportedScopes: ['ORGANIZATION', 'MODULE'],
    schedule: 'NIGHTLY',
    repairKeys: ['ANALYTICS'],
    requiredCapability: 'admin.integrity.view',
    run: async (db, organizationId) => {
      const rows = await verifyAnalyticsIntegrity(db, organizationId);
      return {
        recordsInspected: rows.length,
        findings: rows.map((row) => ({ code: row.code, summary: row.detail })),
      };
    },
  },
  {
    id: 'platform.recovery',
    version: 1,
    name: 'Worker and external-operation recovery',
    module: 'Platform',
    category: 'OPERATIONAL',
    description:
      'Detects durable work that exhausted recovery and external operations with unknown outcomes.',
    invariant:
      'Failed durable work remains actionable and ambiguous external effects are never silently replayed.',
    defaultSeverity: 'ERROR',
    cost: 'LIGHT',
    supportedScopes: ['ORGANIZATION', 'MODULE'],
    schedule: 'FREQUENT',
    repairKeys: [],
    requiredCapability: 'admin.integrity.view',
    run: scanOperationalRecovery,
  },
  {
    id: 'supply.assets.provenance',
    version: 1,
    name: 'Supply and Asset provenance',
    module: 'Supply',
    category: 'BUSINESS',
    description:
      'Checks purchased, shipped, received, and Asset acquisition provenance without treating legitimate partial receiving as corruption.',
    invariant:
      'Allocated and received quantities remain bounded and Asset purchase references remain coherent.',
    defaultSeverity: 'ERROR',
    cost: 'MODERATE',
    supportedScopes: ['ORGANIZATION', 'MODULE'],
    schedule: 'NIGHTLY',
    repairKeys: [],
    requiredCapability: 'admin.integrity.view',
    run: scanSupplyAndAssets,
  },
  {
    id: 'media.metadata',
    version: 1,
    name: 'Media metadata consistency',
    module: 'Media',
    category: 'STORAGE',
    description:
      'Checks database-side Media object ownership and stuck processing state; physical storage existence remains a storage-adapter check.',
    invariant: 'Ready Media has an owned current object and processing leases do not remain stuck.',
    defaultSeverity: 'WARNING',
    cost: 'LIGHT',
    supportedScopes: ['ORGANIZATION', 'MODULE'],
    schedule: 'NIGHTLY',
    repairKeys: [],
    requiredCapability: 'admin.integrity.view',
    run: scanMediaMetadata,
  },
] as const;

const definitionsById = new Map(
  integrityCheckRegistry.map((definition) => [definition.id, definition]),
);
const fingerprint = (checkId: string, finding: IntegrityEvidence) =>
  createHash('sha256')
    .update(`${checkId}|${finding.code}|${finding.entityType ?? ''}|${finding.entityId ?? ''}`)
    .digest('hex');
const safeError = (error: unknown) =>
  error instanceof Error ? error.message.slice(0, 500) : 'Integrity check failed.';

export function listIntegrityChecks() {
  return integrityCheckRegistry.map((definition) => {
    const { run, ...metadata } = definition;
    void run;
    return metadata;
  });
}

export async function requestIntegrityRun(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId?: string;
    triggerType: 'MANUAL' | 'TARGETED' | 'VERIFICATION';
    module?: string;
    checkIds?: readonly string[];
    executionKey?: string;
  },
) {
  const requested = input.checkIds?.length
    ? [...new Set(input.checkIds)]
    : input.module
      ? integrityCheckRegistry
          .filter((check) => check.module.toLowerCase() === input.module!.toLowerCase())
          .map((check) => check.id)
      : integrityCheckRegistry.map((check) => check.id);
  if (!requested.length || requested.some((id) => !definitionsById.has(id)))
    throw new IntegrityDomainError(
      'VALIDATION_FAILED',
      'One or more Integrity checks are unsupported for this scope.',
    );
  const executionKey =
    input.executionKey ?? `${input.module ?? 'organization'}:${[...requested].sort().join(',')}`;
  try {
    const row = await sql<{ id: string; status: string }>`insert into platform.integrity_runs
      (organization_id,trigger_type,scope_type,scope_module,selected_check_ids,execution_key,status,requested_by,checks_total)
      values (${input.organizationId},${input.triggerType},${input.module ? 'MODULE' : 'ORGANIZATION'},${input.module ?? null},${requested}::text[],${executionKey},'QUEUED',${input.actorId ?? null}::uuid,${requested.length})
      returning id::text,status`.execute(db);
    return row.rows[0]!;
  } catch (error) {
    if (String(error).includes('integrity_runs_active_scope'))
      throw new IntegrityDomainError(
        'CONFLICT',
        'An equivalent Integrity scan is already queued or running.',
      );
    throw error;
  }
}

async function persistFindings(
  db: Transaction<DatabaseSchema>,
  input: {
    runId: string;
    organizationId: string;
    definition: IntegrityCheckDefinition;
    findings: readonly IntegrityEvidence[];
  },
) {
  const seen: string[] = [];
  for (const finding of input.findings) {
    const key = fingerprint(input.definition.id, finding);
    seen.push(key);
    const previous = await sql<{
      status: string;
    }>`select status from platform.integrity_issues where organization_id=${input.organizationId} and fingerprint=${key}`.execute(
      db,
    );
    const evidence = {
      expected: finding.expected ?? null,
      observed: finding.observed ?? null,
      metadata: finding.metadata ?? {},
    };
    const upsert = await sql<{ id: string; inserted: boolean; previous_status: string }>`
      insert into platform.integrity_issues
        (organization_id,check_id,check_version,fingerprint,domain,category,issue_type,severity,confidence,entity_type,entity_id,status,summary,details,last_seen_run_id)
      values (${input.organizationId},${input.definition.id},${input.definition.version},${key},${input.definition.module},${input.definition.category},${finding.code},${finding.severity ?? input.definition.defaultSeverity},${finding.confidence ?? 'HIGH'},${finding.entityType ?? null},${finding.entityId ?? null}::uuid,'OPEN',${finding.summary},${JSON.stringify(evidence)}::jsonb,${input.runId}::uuid)
      on conflict (organization_id,fingerprint) do update set
        check_version=excluded.check_version,severity=excluded.severity,confidence=excluded.confidence,summary=excluded.summary,details=excluded.details,
        last_detected_at=now(),last_seen_run_id=excluded.last_seen_run_id,occurrence_count=platform.integrity_issues.occurrence_count+1,
        status=case when platform.integrity_issues.status='RESOLVED' then 'OPEN' else platform.integrity_issues.status end,
        resolved_at=case when platform.integrity_issues.status='RESOLVED' then null else platform.integrity_issues.resolved_at end,
        resolved_by=case when platform.integrity_issues.status='RESOLVED' then null else platform.integrity_issues.resolved_by end,
        version=platform.integrity_issues.version+1
      returning id::text,(xmax=0) inserted
    `.execute(db);
    const row = upsert.rows[0]!;
    const eventType = row.inserted
      ? 'DETECTED'
      : previous.rows[0]?.status === 'RESOLVED'
        ? 'REOPENED'
        : 'RECURRED';
    await sql`insert into platform.integrity_finding_events(organization_id,finding_id,run_id,event_type,metadata)
      values(${input.organizationId},${row.id}::uuid,${input.runId}::uuid,${eventType},${JSON.stringify({ checkId: input.definition.id, checkVersion: input.definition.version })}::jsonb)`.execute(
      db,
    );
    if (row.inserted && (finding.severity ?? input.definition.defaultSeverity) === 'CRITICAL') {
      await sql`insert into platform.outbox_events(organization_id,event_type,event_version,aggregate_type,aggregate_id,payload,occurred_at)
        values(${input.organizationId},'integrity.critical_finding.detected',1,'platform.integrity_issue',${row.id}::uuid,${JSON.stringify({ findingId: row.id, domain: input.definition.module, severity: 'CRITICAL' })}::jsonb,now())`.execute(
        db,
      );
    }
  }
  await sql`with resolved as (
      update platform.integrity_issues set status='RESOLVED',resolved_at=now(),version=version+1
      where organization_id=${input.organizationId} and check_id=${input.definition.id}
        and status in ('OPEN','INVESTIGATING','REPAIR_PENDING') and not (fingerprint=any(${seen}::text[]))
      returning id
    ) insert into platform.integrity_finding_events(organization_id,finding_id,run_id,event_type,to_status)
      select ${input.organizationId},id,${input.runId}::uuid,'VERIFIED_RESOLVED','RESOLVED' from resolved`.execute(
    db,
  );
}

export async function executeIntegrityRun(
  db: Kysely<DatabaseSchema>,
  runId: string,
  leaseOwner = 'inline',
) {
  const lease = await claimIntegrityRun(db, runId, leaseOwner);
  if (!lease) return undefined;

  try {
    for (const checkId of lease.selected_check_ids) {
      const definition = definitionsById.get(checkId);
      if (!definition) {
        await db
          .transaction()
          .execute((tx) =>
            recordIntegrityRunProgress(tx, lease, { error: `${checkId}: definition unavailable` }),
          );
        continue;
      }

      const started = Date.now();
      await db.transaction().execute(async (tx) => {
        await lockIntegrityRunLease(tx, lease);
        await sql`insert into platform.integrity_run_checks(organization_id,run_id,check_id,check_version,status,started_at)
          values(${lease.organization_id},${runId}::uuid,${checkId},${definition.version},'RUNNING',clock_timestamp())`.execute(
          tx,
        );
      });

      try {
        await db.transaction().execute(async (tx) => {
          if (checkId === 'costing.core' || checkId === 'finance.core') {
            // Serialize scan evidence with its persistence so an older snapshot cannot overwrite a newer verification.
            await sql`select pg_advisory_xact_lock(hashtextextended(${`${lease.organization_id}:${checkId}`}, 0))`.execute(
              tx,
            );
          }
          const result = await definition.run(tx, lease.organization_id);

          // Leave the run unlocked during detection so lease recovery can interrupt a blocked check.
          await lockIntegrityRunLease(tx, lease);
          await persistFindings(tx, {
            runId,
            organizationId: lease.organization_id,
            definition,
            findings: result.findings,
          });
          await sql`update platform.integrity_run_checks set status='SUCCEEDED',records_inspected=${result.recordsInspected},
            findings_detected=${result.findings.length},completed_at=clock_timestamp(),duration_ms=${Date.now() - started}
            where run_id=${runId}::uuid and check_id=${checkId}`.execute(tx);
          await recordIntegrityRunProgress(tx, lease, {
            recordsInspected: result.recordsInspected,
            findingsDetected: result.findings.length,
          });
        });
      } catch (error) {
        if (error instanceof IntegrityRunLeaseLost) throw error;
        const summary = safeError(error);
        await db.transaction().execute(async (tx) => {
          await lockIntegrityRunLease(tx, lease);
          await sql`update platform.integrity_run_checks set status='FAILED',completed_at=clock_timestamp(),
            duration_ms=${Date.now() - started},error_code='CHECK_EXECUTION_FAILED',error_summary=${summary}
            where run_id=${runId}::uuid and check_id=${checkId}`.execute(tx);
          await recordIntegrityRunProgress(tx, lease, { error: `${checkId}: ${summary}` });
        });
      }
    }
    return await completeIntegrityRun(db, lease);
  } catch (error) {
    if (error instanceof IntegrityRunLeaseLost) return undefined;
    throw error;
  }
}

export async function processIntegrityRuns(
  db: Kysely<DatabaseSchema>,
  leaseOwner: string,
  limit = 1,
) {
  await interruptExpiredIntegrityRuns(db);
  const candidates = await sql<{
    id: string;
  }>`select id::text from platform.integrity_runs where status='QUEUED' order by created_at,id limit ${Math.min(5, Math.max(1, limit))}`.execute(
    db,
  );
  let processed = 0;
  for (const row of candidates.rows)
    if (await executeIntegrityRun(db, row.id, leaseOwner)) processed += 1;
  return processed;
}

export async function scheduleDueIntegrityRuns(db: Kysely<DatabaseSchema>, asOf?: Date) {
  return enqueueDueIntegrityScans(
    db,
    {
      hourly: integrityCheckRegistry
        .filter((check) => check.schedule === 'FREQUENT')
        .map((check) => check.id),
      nightly: integrityCheckRegistry
        .filter((check) => check.schedule === 'NIGHTLY')
        .map((check) => check.id),
    },
    asOf,
  );
}

export async function listIntegrityRuns(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  page: number,
  pageSize: number,
) {
  const offset = (page - 1) * pageSize;
  const [rows, count] = await Promise.all([
    sql`select id::text,trigger_type,scope_type,scope_module,selected_check_ids,status,started_at::text,completed_at::text,checks_total,checks_completed,checks_failed,records_inspected::text,findings_detected,error_summary,created_at::text from platform.integrity_runs where organization_id=${organizationId} order by created_at desc,id desc limit ${pageSize} offset ${offset}`.execute(
      db,
    ),
    sql<{
      count: string;
    }>`select count(*)::text count from platform.integrity_runs where organization_id=${organizationId}`.execute(
      db,
    ),
  ]);
  const totalItems = Number(count.rows[0]?.count ?? 0);
  return {
    items: rows.rows,
    pagination: { page, pageSize, totalItems, totalPages: Math.ceil(totalItems / pageSize) },
  };
}

export async function getIntegrityRun(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  runId: string,
) {
  const run =
    await sql`select id::text,trigger_type,scope_type,scope_module,selected_check_ids,status,started_at::text,completed_at::text,checks_total,checks_completed,checks_failed,records_inspected::text,findings_detected,error_summary,created_at::text from platform.integrity_runs where organization_id=${organizationId} and id=${runId}::uuid`.execute(
      db,
    );
  if (!run.rows[0]) throw new IntegrityDomainError('NOT_FOUND', 'Integrity run was not found.');
  const checks =
    await sql`select check_id,check_version,status,records_inspected::text,findings_detected,started_at::text,completed_at::text,duration_ms::text,error_code,error_summary from platform.integrity_run_checks where organization_id=${organizationId} and run_id=${runId}::uuid order by id`.execute(
      db,
    );
  return { ...run.rows[0], checks: checks.rows };
}

export async function cancelIntegrityRun(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  runId: string,
) {
  const row = await sql<{ id: string; status: string }>`update platform.integrity_runs
    set status='INTERRUPTED',completed_at=now(),error_summary='Scan was cancelled by operator.'
    where organization_id=${organizationId} and id=${runId}::uuid and status='QUEUED'
    returning id::text,status`.execute(db);
  if (!row.rows[0])
    throw new IntegrityDomainError(
      'NOT_FOUND',
      'Queued run was not found or is already executing.',
    );
  return row.rows[0];
}

export async function getIntegrityOverview(db: Kysely<DatabaseSchema>, organizationId: string) {
  const [
    countsResult,
    latestRunResult,
    activeRunResult,
    moduleRows,
    recentRows,
    queueRows,
    coverageRows,
  ] = await Promise.all([
    sql<{
      open_count: string;
      critical_count: string;
      error_count: string;
      warning_count: string;
      info_count: string;
      resolved_count: string;
      accepted_count: string;
    }>`select
        count(*) filter (where status in ('OPEN','INVESTIGATING','REPAIR_PENDING','REPAIRING'))::text as open_count,
        count(*) filter (where status in ('OPEN','INVESTIGATING','REPAIR_PENDING','REPAIRING') and severity = 'CRITICAL')::text as critical_count,
        count(*) filter (where status in ('OPEN','INVESTIGATING','REPAIR_PENDING','REPAIRING') and severity = 'ERROR')::text as error_count,
        count(*) filter (where status in ('OPEN','INVESTIGATING','REPAIR_PENDING','REPAIRING') and severity = 'WARNING')::text as warning_count,
        count(*) filter (where status in ('OPEN','INVESTIGATING','REPAIR_PENDING','REPAIRING') and severity = 'INFO')::text as info_count,
        count(*) filter (where status = 'RESOLVED')::text as resolved_count,
        count(*) filter (where status = 'ACCEPTED')::text as accepted_count
      from platform.integrity_issues
      where organization_id = ${organizationId}`.execute(db),

    sql<
      Record<string, unknown> & { status: string }
    >`select id::text,trigger_type,scope_type,scope_module,selected_check_ids,status,started_at::text,completed_at::text,checks_total,checks_completed,checks_failed,records_inspected::text,findings_detected,error_summary,created_at::text
        from platform.integrity_runs
        where organization_id=${organizationId} and status in ('SUCCEEDED', 'PARTIAL', 'FAILED', 'INTERRUPTED')
        order by completed_at desc nulls last, id desc limit 1`.execute(db),

    sql<
      Record<string, unknown> & { status: string }
    >`select id::text,trigger_type,scope_type,scope_module,selected_check_ids,status,started_at::text,completed_at::text,checks_total,checks_completed,checks_failed,records_inspected::text,findings_detected,error_summary,lease_expires_at::text,created_at::text
        from platform.integrity_runs
        where organization_id=${organizationId} and status in ('QUEUED', 'RUNNING')
        order by (status='RUNNING') desc, created_at desc, id desc limit 1`.execute(db),

    sql<{
      domain: string;
      open_count: string;
      critical_count: string;
      last_detected_at: string | null;
    }>`select domain,
        count(*) filter (where status in ('OPEN','INVESTIGATING','REPAIR_PENDING','REPAIRING'))::text as open_count,
        count(*) filter (where status in ('OPEN','INVESTIGATING','REPAIR_PENDING','REPAIRING') and severity = 'CRITICAL')::text as critical_count,
        max(last_detected_at)::text as last_detected_at
      from platform.integrity_issues
      where organization_id = ${organizationId}
      group by domain`.execute(db),

    sql<IntegrityFindingListItemDto>`select id::text,check_id,check_version,domain,category,issue_type code,severity,confidence,entity_type,entity_id::text,status,summary,summary description,details,first_detected_at::text,first_detected_at::text detected_at,last_detected_at::text,occurrence_count,repair_reference,case when check_id='analytics.projection' or (check_id='reviews.projection' and issue_type='RATING_SUMMARY_DRIFT' and entity_id is not null) then 'REBUILDABLE_PROJECTION' else 'DIAGNOSIS_ONLY' end repairability,version::text
        from platform.integrity_issues
        where organization_id=${organizationId} and status in ('OPEN','INVESTIGATING','REPAIR_PENDING','REPAIRING')
        order by case severity when 'CRITICAL' then 0 when 'ERROR' then 1 when 'WARNING' then 2 else 3 end, last_detected_at desc, id desc
        limit 5`.execute(db),

    sql<{
      queued_runs: string;
      running_runs: string;
      failed_runs: string;
    }>`select
        count(*) filter (where status = 'QUEUED')::text as queued_runs,
        count(*) filter (where status = 'RUNNING')::text as running_runs,
        count(*) filter (where status in ('FAILED', 'INTERRUPTED'))::text as failed_runs
      from platform.integrity_runs
      where organization_id = ${organizationId}`.execute(db),

    sql<IntegrityCoverageResult>`
        select distinct on (check_id) check_id, check_version, status,
          (max(completed_at) filter (where status='SUCCEEDED') over (partition by check_id))::text as last_successful_at
        from platform.integrity_run_checks
        where organization_id=${organizationId} and status in ('SUCCEEDED','FAILED','SKIPPED')
          and check_id=any(${integrityCheckRegistry.map((check) => check.id)}::text[])
        order by check_id, completed_at desc nulls last, id desc`.execute(db),
  ]);

  const counts = countsResult.rows[0];
  const totalOpen = Number(counts?.open_count ?? 0);
  const critical = Number(counts?.critical_count ?? 0);
  const error = Number(counts?.error_count ?? 0);
  const warning = Number(counts?.warning_count ?? 0);
  const info = Number(counts?.info_count ?? 0);
  const resolved = Number(counts?.resolved_count ?? 0);
  const accepted = Number(counts?.accepted_count ?? 0);

  const latestRun = latestRunResult.rows[0] ?? null;
  const activeRun = activeRunResult.rows[0] ?? null;
  const checkCoverage = summarizeIntegrityCheckCoverage(
    integrityCheckRegistry,
    coverageRows.rows,
    Date.now(),
  );
  const coverageComplete = checkCoverage.every((check) => check.status === 'CURRENT');

  let overallStatus:
    | 'HEALTHY_IN_COMPLETED_CHECKS'
    | 'CRITICAL_ISSUES_DETECTED'
    | 'ATTENTION_REQUIRED'
    | 'CHECKS_INCOMPLETE'
    | 'NOT_ASSESSED'
    | 'SCAN_IN_PROGRESS';

  if (critical > 0) {
    overallStatus = 'CRITICAL_ISSUES_DETECTED';
  } else if (totalOpen > 0) {
    overallStatus = 'ATTENTION_REQUIRED';
  } else if (!latestRun && checkCoverage.every((check) => check.status === 'NOT_RUN')) {
    overallStatus = activeRun?.status === 'RUNNING' ? 'SCAN_IN_PROGRESS' : 'NOT_ASSESSED';
  } else if (!coverageComplete) {
    overallStatus = 'CHECKS_INCOMPLETE';
  } else {
    overallStatus = 'HEALTHY_IN_COMPLETED_CHECKS';
  }

  const moduleMap = new Map<
    string,
    {
      checkCount: number;
      openFindingsCount: number;
      criticalCount: number;
      lastDetectedAt: string | null;
    }
  >();
  for (const check of integrityCheckRegistry) {
    const existing = moduleMap.get(check.module) ?? {
      checkCount: 0,
      openFindingsCount: 0,
      criticalCount: 0,
      lastDetectedAt: null,
    };
    existing.checkCount += 1;
    moduleMap.set(check.module, existing);
  }
  for (const row of moduleRows.rows) {
    const existing = moduleMap.get(row.domain) ?? {
      checkCount: 0,
      openFindingsCount: 0,
      criticalCount: 0,
      lastDetectedAt: null,
    };
    existing.openFindingsCount = Number(row.open_count);
    existing.criticalCount = Number(row.critical_count);
    existing.lastDetectedAt = row.last_detected_at;
    moduleMap.set(row.domain, existing);
  }

  const modules = [...moduleMap.entries()].map(([mod, data]) => {
    const checks = checkCoverage.filter((check) => check.module === mod);
    const assessed = checks.some((check) => check.status !== 'NOT_RUN');
    const completed = checks.length > 0 && checks.every((check) => check.status === 'CURRENT');
    return {
      module: mod,
      checkCount: data.checkCount,
      openFindingsCount: data.openFindingsCount,
      criticalCount: data.criticalCount,
      lastDetectedAt: data.lastDetectedAt,
      status: (data.criticalCount > 0
        ? 'CRITICAL_ISSUES'
        : data.openFindingsCount > 0
          ? 'ATTENTION_REQUIRED'
          : completed
            ? 'HEALTHY'
            : assessed
              ? 'ATTENTION_REQUIRED'
              : 'NOT_RUN') as 'HEALTHY' | 'CRITICAL_ISSUES' | 'ATTENTION_REQUIRED' | 'NOT_RUN',
    };
  });

  const queueHealth = {
    queuedRuns: Number(queueRows.rows[0]?.queued_runs ?? 0),
    runningRuns: Number(queueRows.rows[0]?.running_runs ?? 0),
    failedRuns: Number(queueRows.rows[0]?.failed_runs ?? 0),
  };

  const checksSummary = {
    total: integrityCheckRegistry.length,
    frequentCount: integrityCheckRegistry.filter((c) => c.schedule === 'FREQUENT').length,
    nightlyCount: integrityCheckRegistry.filter((c) => c.schedule === 'NIGHTLY').length,
    repairableCount: integrityCheckRegistry.filter((c) => c.repairKeys.length > 0).length,
  };

  return {
    overallStatus,
    latestRun,
    activeRun,
    checkCoverage,
    checksSummary,
    findingsCounts: {
      totalOpen,
      critical,
      error,
      warning,
      info,
      resolved,
      accepted,
    },
    modules,
    recentFindings: recentRows.rows,
    queueHealth,
  };
}

export async function listIntegrityFindings(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    page: number;
    pageSize: number;
    status?: string;
    severity?: string;
    module?: string;
    checkId?: string;
    repairableOnly?: boolean;
    query?: string;
  },
) {
  const offset = (input.page - 1) * input.pageSize;
  const searchTerm = input.query
    ? `%${input.query.trim().replaceAll('%', '\\%').replaceAll('_', '\\_')}%`
    : null;
  const statusFilter =
    input.status === 'ACTIVE'
      ? sql`status in ('OPEN','INVESTIGATING','REPAIR_PENDING','REPAIRING')`
      : sql`(${input.status ?? null}::text is null or status=${input.status ?? null})`;

  const [rows, count] = await Promise.all([
    sql<IntegrityFindingListItemDto>`select id::text,check_id,check_version,domain,category,issue_type code,severity,confidence,entity_type,entity_id::text,status,summary,summary description,details,first_detected_at::text,first_detected_at::text detected_at,last_detected_at::text,occurrence_count,repair_reference,case when check_id='analytics.projection' or (check_id='reviews.projection' and issue_type='RATING_SUMMARY_DRIFT' and entity_id is not null) then 'REBUILDABLE_PROJECTION' else 'DIAGNOSIS_ONLY' end repairability,version::text
      from platform.integrity_issues
      where organization_id=${input.organizationId}
        and ${statusFilter}
        and (${input.severity ?? null}::text is null or severity=${input.severity ?? null})
        and (${input.module ?? null}::text is null or domain=${input.module ?? null})
        and (${input.checkId ?? null}::text is null or check_id=${input.checkId ?? null})
        and (${input.repairableOnly ? true : null}::boolean is null or (
          check_id='analytics.projection' or (check_id='reviews.projection' and issue_type='RATING_SUMMARY_DRIFT' and entity_id is not null)
        ))
        and (${searchTerm ? true : null}::boolean is null or (
          summary ilike ${searchTerm} or issue_type ilike ${searchTerm} or check_id ilike ${searchTerm} or entity_type ilike ${searchTerm} or entity_id::text ilike ${searchTerm}
        ))
      order by case severity when 'CRITICAL' then 0 when 'ERROR' then 1 when 'WARNING' then 2 else 3 end,last_detected_at desc,id desc
      limit ${input.pageSize} offset ${offset}`.execute(db),
    sql<{
      count: string;
    }>`select count(*)::text count
      from platform.integrity_issues
      where organization_id=${input.organizationId}
        and ${statusFilter}
        and (${input.severity ?? null}::text is null or severity=${input.severity ?? null})
        and (${input.module ?? null}::text is null or domain=${input.module ?? null})
        and (${input.checkId ?? null}::text is null or check_id=${input.checkId ?? null})
        and (${input.repairableOnly ? true : null}::boolean is null or (
          check_id='analytics.projection' or (check_id='reviews.projection' and issue_type='RATING_SUMMARY_DRIFT' and entity_id is not null)
        ))
        and (${searchTerm ? true : null}::boolean is null or (
          summary ilike ${searchTerm} or issue_type ilike ${searchTerm} or check_id ilike ${searchTerm} or entity_type ilike ${searchTerm} or entity_id::text ilike ${searchTerm}
        ))`.execute(db),
  ]);
  const totalItems = Number(count.rows[0]?.count ?? 0);
  return {
    items: rows.rows,
    pagination: {
      page: input.page,
      pageSize: input.pageSize,
      totalItems,
      totalPages: Math.ceil(totalItems / input.pageSize),
    },
  };
}

export async function getIntegrityFinding(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  findingId: string,
) {
  const finding =
    await sql<IntegrityFindingListItemDto>`select id::text,check_id,check_version,domain,category,issue_type code,
      severity,confidence,entity_type,entity_id::text,status,summary,summary description,details,
      first_detected_at::text,first_detected_at::text detected_at,last_detected_at::text,occurrence_count,
      repair_reference,version::text,
      case when check_id='analytics.projection' or (check_id='reviews.projection' and issue_type='RATING_SUMMARY_DRIFT' and entity_id is not null)
        then 'REBUILDABLE_PROJECTION' else 'DIAGNOSIS_ONLY' end repairability
      from platform.integrity_issues where organization_id=${organizationId} and id=${findingId}::uuid`.execute(
      db,
    );
  if (!finding.rows[0])
    throw new IntegrityDomainError('NOT_FOUND', 'Integrity finding was not found.');
  const [events, repairs] = await Promise.all([
    sql<IntegrityFindingEventDto>`select id::text,event_type,actor_id::text,from_status,to_status,metadata,created_at::text from platform.integrity_finding_events where organization_id=${organizationId} and finding_id=${findingId}::uuid order by created_at,id`.execute(
      db,
    ),
    sql<IntegrityRepairRunDto>`select id::text,repair_key,status,preview,result,verification_run_id::text,created_at::text,started_at::text,completed_at::text from platform.integrity_repair_runs where organization_id=${organizationId} and finding_id=${findingId}::uuid order by created_at desc,id desc`.execute(
      db,
    ),
  ]);
  return { ...finding.rows[0], events: events.rows, repairs: repairs.rows };
}

export async function updateFindingStatus(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    findingId: string;
    version: number;
    status: 'OPEN' | 'INVESTIGATING' | 'ACCEPTED';
    reason?: string;
  },
) {
  if (input.status === 'ACCEPTED' && (!input.reason || input.reason.trim().length < 8))
    throw new IntegrityDomainError(
      'VALIDATION_FAILED',
      'Accepted findings require an explicit reason.',
    );
  return db.transaction().execute(async (tx) => {
    const current = await sql<{
      status: string;
    }>`select status from platform.integrity_issues where organization_id=${input.organizationId} and id=${input.findingId}::uuid for update`.execute(
      tx,
    );
    if (!current.rows[0])
      throw new IntegrityDomainError('NOT_FOUND', 'Integrity finding was not found.');
    if (current.rows[0].status === 'REPAIRING')
      throw new IntegrityDomainError(
        'CONFLICT',
        'Wait for the current rebuild before changing this finding.',
      );
    const changed = await sql<{
      version: string;
    }>`update platform.integrity_issues set status=${input.status},accepted_reason=${input.status === 'ACCEPTED' ? input.reason!.trim() : null},version=version+1 where id=${input.findingId}::uuid and organization_id=${input.organizationId} and version=${input.version} returning version::text`.execute(
      tx,
    );
    if (!changed.rows[0])
      throw new IntegrityDomainError(
        'STALE_VERSION',
        'Integrity finding changed; reload before updating it.',
      );
    await sql`insert into platform.integrity_finding_events(organization_id,finding_id,event_type,actor_id,from_status,to_status,metadata) values(${input.organizationId},${input.findingId}::uuid,'STATUS_CHANGED',${input.actorId}::uuid,${current.rows[0].status},${input.status},${JSON.stringify({ reason: input.reason ?? null })}::jsonb)`.execute(
      tx,
    );
    await appendAuditEvent(tx, {
      organizationId: input.organizationId,
      actorType: 'USER',
      actorId: input.actorId,
      action: 'integrity.finding.status_changed',
      targetType: 'platform.integrity_issue',
      targetId: input.findingId,
      ...(input.reason ? { reason: input.reason } : {}),
      afterDiff: { status: input.status },
    });
    return { version: Number(changed.rows[0].version), status: input.status };
  });
}

interface RepairFinding {
  id: string;
  check_id: string;
  code: string;
  entity_id: string | null;
  status: string;
  version: string;
}

const repairableStatuses = ['OPEN', 'INVESTIGATING', 'REPAIR_PENDING'];

function repairFor(finding: RepairFinding): IntegrityRepairPreviewDto {
  const common = {
    risk: 'LOW',
    findingId: finding.id,
    findingVersion: Number(finding.version),
    preconditions: ['The finding is still active and its version matches this preview.'],
    verification:
      'The owning check runs after the rebuild and records whether it detected this finding again.',
  } as const;
  if (finding.check_id === 'analytics.projection') {
    return {
      ...common,
      key: 'ANALYTICS',
      target: { scope: 'ORGANIZATION', entityId: null },
      description: 'Rebuild this organization’s Analytics projections from source records.',
      effects: ['Recalculates the reporting facts used in Analytics.'],
    };
  }
  if (
    finding.check_id === 'reviews.projection' &&
    finding.code === 'RATING_SUMMARY_DRIFT' &&
    finding.entity_id
  ) {
    return {
      ...common,
      key: 'REVIEW_RATINGS',
      target: { scope: 'PRODUCT', entityId: finding.entity_id },
      description:
        'Recalculate this product’s published rating summary from approved visible reviews.',
      effects: ['Updates the derived rating summary for this product.'],
    };
  }
  throw new IntegrityDomainError(
    'VALIDATION_FAILED',
    'This finding has no available projection rebuild.',
  );
}

async function getRepairFinding(
  db: Kysely<DatabaseSchema>,
  input: { organizationId: string; findingId: string },
) {
  const result =
    await sql<RepairFinding>`select id::text,check_id,issue_type as code,entity_id::text,status,version::text
    from platform.integrity_issues where organization_id=${input.organizationId} and id=${input.findingId}::uuid`.execute(
      db,
    );
  const finding = result.rows[0];
  if (!finding) throw new IntegrityDomainError('NOT_FOUND', 'Integrity finding was not found.');
  if (!repairableStatuses.includes(finding.status)) {
    throw new IntegrityDomainError(
      'CONFLICT',
      'This finding must be active and available before you can rebuild its projection.',
    );
  }
  return finding;
}

export async function previewIntegrityRepair(
  db: Kysely<DatabaseSchema>,
  input: { organizationId: string; actorId: string; findingId: string },
): Promise<IntegrityRepairPreviewDto> {
  return repairFor(await getRepairFinding(db, input));
}

export async function executeIntegrityRepair(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    findingId: string;
    findingVersion: number;
    repairKey: IntegrityRepairKeyDto;
    idempotencyKey: string;
  },
): Promise<IntegrityRepairReceiptDto> {
  const requestFingerprint = createHash('sha256')
    .update(`${input.findingId}|${input.findingVersion}|${input.repairKey}`)
    .digest('hex');
  const claim = await db.transaction().execute(async (tx) => {
    // Serialize retries of the same command even if the first request is still claiming the finding.
    await sql`select pg_advisory_xact_lock(hashtextextended(${`${input.organizationId}:integrity-repair:${input.idempotencyKey}`},0))`.execute(
      tx,
    );
    const existing = await sql<IntegrityRepairReceiptDto & { request_fingerprint: string }>`
      select id::text,status,request_fingerprint,verification_run_id::text as "verificationRunId",
        result->>'verificationOutcome' as "verificationOutcome"
      from platform.integrity_repair_runs where organization_id=${input.organizationId} and idempotency_key=${input.idempotencyKey}`.execute(
      tx,
    );
    const prior = existing.rows[0];
    if (prior) {
      if (prior.request_fingerprint !== requestFingerprint)
        throw new IntegrityDomainError(
          'VALIDATION_FAILED',
          'Idempotency key was reused with a different repair request.',
        );
      return {
        receipt: {
          id: prior.id,
          status: prior.status,
          verificationRunId: prior.verificationRunId,
          verificationOutcome: prior.verificationOutcome,
        },
      };
    }

    const finding = await getRepairFinding(tx, input);
    const preview = repairFor(finding);
    if (preview.key !== input.repairKey)
      throw new IntegrityDomainError('VALIDATION_FAILED', 'Repair key does not match the finding.');
    const claimed =
      await sql`update platform.integrity_issues set status='REPAIRING',version=version+1
      where organization_id=${input.organizationId} and id=${input.findingId}::uuid
        and version=${input.findingVersion} and status in ('OPEN','INVESTIGATING','REPAIR_PENDING')
      returning id`.execute(tx);
    if (!claimed.rows.length)
      throw new IntegrityDomainError(
        'STALE_VERSION',
        'Finding changed. Reload the repair preview before continuing.',
      );

    const run = await sql<{ id: string }>`insert into platform.integrity_repair_runs
      (organization_id,finding_id,repair_key,idempotency_key,request_fingerprint,requested_by,status,preview,started_at)
      values (${input.organizationId},${input.findingId}::uuid,${input.repairKey},${input.idempotencyKey},${requestFingerprint},${input.actorId}::uuid,'RUNNING',${JSON.stringify(preview)}::jsonb,now())
      returning id::text`.execute(tx);
    const repairRunId = run.rows[0]!.id;
    await sql`insert into platform.integrity_finding_events (organization_id,finding_id,event_type,actor_id,from_status,to_status,metadata)
      values (${input.organizationId},${input.findingId}::uuid,'REPAIR_STARTED',${input.actorId}::uuid,${finding.status},'REPAIRING',${JSON.stringify({ repairRunId, repairKey: input.repairKey })}::jsonb)`.execute(
      tx,
    );
    return { repairRunId, finding };
  });
  if (claim.receipt) return claim.receipt;

  let verificationRunId: string | null = null;
  let verificationOutcome: IntegrityRepairOutcomeDto | null = null;
  let verificationStatus: string | null = null;
  let status: 'SUCCEEDED' | 'VERIFICATION_FAILED' | 'FAILED' = 'FAILED';
  try {
    if (input.repairKey === 'ANALYTICS') {
      await rebuildAnalyticsProjections(db, input.organizationId);
    } else {
      await rebuildRatingSummary(db, input.organizationId, claim.finding.entity_id!);
    }

    status = 'VERIFICATION_FAILED';
    verificationOutcome = 'CHECK_INCOMPLETE';
    const verification = await requestIntegrityRun(db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      triggerType: 'VERIFICATION',
      checkIds: [claim.finding.check_id],
      executionKey: `verification:${claim.repairRunId}`,
    });
    verificationRunId = verification.id;
    await executeIntegrityRun(db, verification.id, `repair:${claim.repairRunId}`);
    const result = await sql<{ status: string; finding_detected: boolean }>`
      select run.status, exists (
        select 1 from platform.integrity_finding_events event
        where event.organization_id=run.organization_id and event.finding_id=${input.findingId}::uuid
          and event.run_id=run.id and event.event_type in ('DETECTED','RECURRED','REOPENED')
      ) as finding_detected
      from platform.integrity_runs run where run.organization_id=${input.organizationId} and run.id=${verification.id}::uuid`.execute(
      db,
    );
    verificationStatus = result.rows[0]?.status ?? null;
    if (verificationStatus === 'SUCCEEDED') {
      verificationOutcome = result.rows[0]?.finding_detected ? 'STILL_DETECTED' : 'CLEARED';
      if (verificationOutcome === 'CLEARED') status = 'SUCCEEDED';
    }
  } catch {
    // Record a durable failed rebuild or incomplete verification without exposing provider or SQL errors.
  }

  const verified = status === 'SUCCEEDED';
  const finalFindingStatus = verified ? 'RESOLVED' : claim.finding.status;
  const receipt = { id: claim.repairRunId, status, verificationRunId, verificationOutcome };
  await db.transaction().execute(async (tx) => {
    const details = { verificationStatus, verificationOutcome };
    await sql`update platform.integrity_repair_runs set status=${status},verification_run_id=${verificationRunId}::uuid,
      result=${JSON.stringify(details)}::jsonb,completed_at=now()
      where organization_id=${input.organizationId} and id=${claim.repairRunId}::uuid`.execute(tx);
    await sql`update platform.integrity_issues set status=${finalFindingStatus},resolved_at=${verified ? new Date() : null},
      resolved_by=${verified ? input.actorId : null}::uuid,version=version+1
      where organization_id=${input.organizationId} and id=${input.findingId}::uuid and status='REPAIRING'`.execute(
      tx,
    );
    const metadata = {
      repairRunId: claim.repairRunId,
      repairKey: input.repairKey,
      status,
      verificationRunId,
      verificationOutcome,
    };
    await sql`insert into platform.integrity_finding_events
      (organization_id,finding_id,run_id,event_type,actor_id,from_status,to_status,metadata)
      values (${input.organizationId},${input.findingId}::uuid,${verificationRunId}::uuid,${verified ? 'REPAIR_SUCCEEDED' : 'REPAIR_FAILED'},
        ${input.actorId}::uuid,'REPAIRING',${finalFindingStatus},${JSON.stringify(metadata)}::jsonb)`.execute(
      tx,
    );
    await appendAuditEvent(tx, {
      organizationId: input.organizationId,
      actorType: 'USER',
      actorId: input.actorId,
      action: 'integrity.repair.completed',
      targetType: 'platform.integrity_issue',
      targetId: input.findingId,
      metadata,
    });
  });
  return receipt;
}
