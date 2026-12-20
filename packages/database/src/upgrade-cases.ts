import { merchandisingUpgradeCase } from './merchandising/upgrade-case.js';
import { shopperUpgradeCases } from './shopper-upgrade-cases.js';
import { announcementsUpgradeCase } from './announcements-upgrade-case.js';
import { sizingGuideUpgradeCase } from './sizing-guide-upgrade-case.js';
import { pendingInventoryCostUpgradeCase } from './inventory-valuation-upgrade-case.js';
import {
  historicalCostUpgradeCase,
  historicalCostAuthorizationUpgradeCase,
} from './historical-cost-upgrade-case.js';
import { financeUpgradeCases } from './finance/upgrade-cases.js';
import { commerceMeasurementUpgradeCase } from './analytics/commerce/upgrade-case.js';
import { retailMoneyUpgradeCase } from './commerce/retail-money-upgrade-case.js';
import { privacyPreferencesUpgradeCase } from './analytics/commerce/privacy-upgrade-case.js';
import { checkoutQuoteUpgradeCase } from './checkout/quote-upgrade-case.js';
import { checkoutPlacementUpgradeCase } from './checkout/placement-upgrade-case.js';
import { manualPaymentUpgradeCase } from './payments/manual-payment-upgrade-case.js';
import { checkoutDeliveryUpgradeCase } from './checkout/delivery-upgrade-case.js';
import { checkoutUpgradeCases } from './checkout/upgrade-cases.js';
import { cartUpgradeCases } from './cart/upgrade-cases.js';
import { wishlistUpgradeCases } from './wishlist/upgrade-cases.js';
import assert from 'node:assert/strict';
import { checkoutDeliveryAreas } from '@maevelle/contracts';
import { randomUUID } from 'node:crypto';
import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from './index.js';

/**
 * Every post-baseline migration needs a case that seeds its pre-upgrade state
 * and proves its intended post-upgrade behavior. CI rejects uncovered names.
 */
export interface UpgradeCase {
  before(db: Kysely<DatabaseSchema>, organizationId: string): Promise<void>;
  after(db: Kysely<DatabaseSchema>, organizationId: string): Promise<void>;
}

let purgingAssetId = '';
let profileAssetId = '';
let customerId = '';
let archivedUrlAssetId = '';
let archivedObjectId = '';
let repairAssetId = '';

export const upgradeCases: Record<string, UpgradeCase> = {
  ...shopperUpgradeCases,
  '3252_iam_email_policies': {
    async before(db) {
      await sql`insert into notifications.notification_policies(notification_type,delivery_requirement,category,default_priority,contains_sensitive_data)
        values('IAM_PASSWORD_CHANGED','REQUIRED_OPERATIONAL','SECURITY','HIGH',true) on conflict(notification_type) do nothing`.execute(db);
      await sql`insert into notifications.notification_channel_policies(notification_type,channel,enabled,automatic_enabled,manual_allowed)
        values('IAM_PASSWORD_CHANGED','EMAIL',false,false,false) on conflict(notification_type,channel) do update set enabled=false,automatic_enabled=false`.execute(db);
    },
    async after(db) {
      const row = await sql<{ enabled: boolean; automatic_enabled: boolean }>`select enabled,automatic_enabled from notifications.notification_channel_policies
        where notification_type='IAM_PASSWORD_CHANGED' and channel='EMAIL'`.execute(db);
      assert.deepEqual(row.rows[0], { enabled: false, automatic_enabled: false });
      const created = await sql<{ count: string }>`select count(*)::text count from notifications.notification_channel_policies
        where notification_type in ('IAM_ACCESS_CHANGED','IAM_TWO_FACTOR_ENABLED') and channel in ('EMAIL','IN_APP')`.execute(db);
      assert.equal(created.rows[0]?.count, '4');
    },
  },
  '3253_staff_verification_email': {
    async before(db) {
      const table = await sql<{ present: string | null }>`select to_regclass('notifications.staff_verification_email_payloads')::text present`.execute(db);
      assert.equal(table.rows[0]?.present, null);
    },
    async after(db) {
      const table = await sql<{ present: string | null }>`select to_regclass('notifications.staff_verification_email_payloads')::text present`.execute(db);
      assert.ok(table.rows[0]?.present);
      const policies = await sql<{ count: string }>`select count(*)::text count from notifications.notification_channel_policies
        where notification_type in ('IAM_EMAIL_VERIFICATION_CODE','IAM_EMAIL_CHANGE_CODE') and channel='EMAIL'`.execute(db);
      assert.equal(policies.rows[0]?.count, '2');
    },
  },
  '3254_invitation_sender': {
    async before(db) {
      const columns = await sql<{ count: string }>`select count(*)::text count from information_schema.columns
        where table_schema='iam' and table_name='membership_invitations' and column_name in ('delivery_sender_from','delivery_reply_to')`.execute(db);
      assert.equal(columns.rows[0]?.count, '0');
    },
    async after(db) {
      const columns = await sql<{ count: string }>`select count(*)::text count from information_schema.columns
        where table_schema='iam' and table_name='membership_invitations' and column_name in ('delivery_sender_from','delivery_reply_to') and is_nullable='YES'`.execute(db);
      assert.equal(columns.rows[0]?.count, '2');
    },
  },
  '3255_email_template_versions': {
    async before(db, organizationId) {
      const customer = await sql<{ id: string }>`insert into customers.customers(organization_id,customer_number,display_name)
        values(${organizationId}::uuid,'UPGRADE-EMAIL-CUSTOMER','Upgrade customer') returning id`.execute(db);
      await sql`insert into notifications.notifications(organization_id,notification_type,recipient_type,customer_id,channel,template_key,template_version,rendered_subject,rendered_body,rendered_html,status,source_domain,source_id)
        values(${organizationId}::uuid,'ORDER_PLACED','CUSTOMER',${customer.rows[0]!.id}::uuid,'EMAIL','order-received',1,'Earlier subject','Earlier body','<p>Earlier body</p>','DELIVERED','upgrade.fixture',${randomUUID()}::uuid)`.execute(db);
    },
    async after(db, organizationId) {
      const existing = await sql<{ rendered_body: string; template_version: number; email_template_version_id: string | null }>`select rendered_body,template_version,email_template_version_id from notifications.notifications
        where organization_id=${organizationId}::uuid and source_domain='upgrade.fixture'`.execute(db);
      assert.deepEqual(existing.rows[0], { rendered_body: 'Earlier body', template_version: 1, email_template_version_id: null });
      const table = await sql<{ present: string | null }>`select to_regclass('notifications.email_template_versions')::text present`.execute(db);
      assert.ok(table.rows[0]?.present);
    },
  },
  '3256_review_invitation_delivery': {
    async before(db) {
      const table = await sql<{ present: string | null }>`select to_regclass('reviews.invitation_delivery_payloads')::text present`.execute(db);
      assert.equal(table.rows[0]?.present, null);
    },
    async after(db, organizationId) {
      const table = await sql<{ present: string | null }>`select to_regclass('reviews.invitation_delivery_payloads')::text present`.execute(db);
      assert.ok(table.rows[0]?.present);
      const existing = await sql<{ rendered_body: string }>`select rendered_body from notifications.notifications where organization_id=${organizationId}::uuid and source_domain='upgrade.fixture'`.execute(db);
      assert.equal(existing.rows[0]?.rendered_body, 'Earlier body');
    },
  },
  '3248_storefront_announcements': announcementsUpgradeCase,
  '3239_reviewed_cost_posting_authorization': historicalCostAuthorizationUpgradeCase,
  '3238_historical_cost_posting': historicalCostUpgradeCase,
  ...financeUpgradeCases,
  '3236_exact_return_cost': {
    async before(db) {
      const {
        rows: [row],
      } = await sql<{ present: boolean }>`select exists (select 1 from information_schema.columns
        where table_schema='costing' and table_name='return_cost_layers' and column_name='exact_total_cost') as present`.execute(
        db,
      );
      assert.equal(row?.present, false);
    },
    async after(db) {
      const {
        rows: [row],
      } = await sql<{ numeric_scale: number }>`select numeric_scale from information_schema.columns
        where table_schema='costing' and table_name='return_cost_layers' and column_name='exact_total_cost'`.execute(
        db,
      );
      assert.equal(row?.numeric_scale, 8);
    },
  },
  '3235_historical_stock_cost_review': {
    async before(db) {
      const {
        rows: [row],
      } = await sql<{
        count: number;
      }>`select count(*)::int as count from costing.existing_stock_valuation_corrections`.execute(
        db,
      );
      assert.equal(row?.count, 0);
    },
    async after(db) {
      const {
        rows: [row],
      } = await sql<{
        count: number;
      }>`select count(*)::int as count from costing.historical_stock_cost_reviews`.execute(db);
      assert.equal(row?.count, 0);
    },
  },
  '3234_existing_stock_valuation_correction': {
    async before(db) {
      const {
        rows: [row],
      } = await sql<{
        count: number;
      }>`select count(*)::int as count from costing.existing_stock_valuations`.execute(db);
      assert.equal(row?.count, 0);
    },
    async after(db) {
      const {
        rows: [row],
      } = await sql<{
        count: number;
      }>`select count(*)::int as count from costing.existing_stock_valuation_corrections`.execute(
        db,
      );
      assert.equal(row?.count, 0);
    },
  },
  '3233_existing_stock_valuation': {
    async before(db, organizationId) {
      const {
        rows: [row],
      } = await sql<{
        quantity: string;
      }>`select sum(remaining_quantity)::text as quantity from costing.pending_cost_positions where organization_id=${organizationId}`.execute(
        db,
      );
      assert.equal(row?.quantity, '7.000000');
    },
    async after(db, organizationId) {
      const {
        rows: [row],
      } = await sql<{ quantity: string; posted: number }>`select
        (select sum(remaining_quantity)::text from costing.pending_cost_positions where organization_id=${organizationId}) as quantity,
        (select count(*)::int from costing.existing_stock_valuations where organization_id=${organizationId}) as posted`.execute(
        db,
      );
      assert.deepEqual(row, { quantity: '7.000000', posted: 0 });
    },
  },
  '3232_sizing_guide_schema_repair': sizingGuideUpgradeCase,
  '3231_pending_return_cost': {
    async before(db, organizationId) {
      const {
        rows: [row],
      } = await sql<{ quantity: string }>`select sum(remaining_quantity)::text as quantity
        from costing.pending_cost_positions where organization_id=${organizationId}`.execute(db);
      assert.equal(row?.quantity, '7.000000');
    },
    async after(db, organizationId) {
      const {
        rows: [row],
      } = await sql<{ quantity: string; returned: number }>`select
        (select sum(remaining_quantity)::text from costing.pending_cost_positions where organization_id=${organizationId}) as quantity,
        (select count(*)::int from costing.pending_return_costs where organization_id=${organizationId}) as returned`.execute(
        db,
      );
      assert.deepEqual(row, { quantity: '7.000000', returned: 0 });
    },
  },
  '3230_pending_inventory_cost': pendingInventoryCostUpgradeCase,
  '3229_catalog_merchandising': merchandisingUpgradeCase,
  '3228_catalog_category_paths': {
    async before(db, organizationId) {
      await sql`
        with parent as (
          insert into catalog.categories(organization_id, handle, name)
          values (${organizationId}, 'upgrade-parent', 'Upgrade parent') returning id
        )
        insert into catalog.categories(organization_id, handle, name, parent_category_id)
        select ${organizationId}, 'upgrade-child', 'Upgrade child', id from parent
      `.execute(db);
    },
    async after(db, organizationId) {
      await sql`update catalog.categories set handle = 'renamed-parent'
        where organization_id = ${organizationId} and handle = 'upgrade-parent'`.execute(db);
      const { rows } = await sql<{ old_path: string; handle: string }>`
        select history.old_path, category.handle
        from catalog.category_path_history history join catalog.categories category
          on category.organization_id = history.organization_id and category.id = history.category_id
        where history.organization_id = ${organizationId}
        order by history.old_path
      `.execute(db);
      assert.deepEqual(rows, [
        { old_path: 'upgrade-parent', handle: 'renamed-parent' },
        { old_path: 'upgrade-parent/upgrade-child', handle: 'upgrade-child' },
      ]);
    },
  },
  '3227_checkout_delivery_areas': {
    async before(db) {
      await sql`insert into geography.nodes(node_type,canonical_name,source_code,country_code)
        values('COUNTRY','Bangladesh','BD','BD') on conflict do nothing`.execute(db);
    },
    async after(db) {
      const { rows } = await sql<{ id: string; canonical_name: string }>`
        select id,canonical_name from geography.nodes
        where id in (${checkoutDeliveryAreas.dhaka.id},${checkoutDeliveryAreas.nationwide.id})
        order by id`.execute(db);
      assert.deepEqual(
        rows.map(({ id, canonical_name }) => [id, canonical_name]),
        [
          [checkoutDeliveryAreas.dhaka.id, checkoutDeliveryAreas.dhaka.label],
          [checkoutDeliveryAreas.nationwide.id, checkoutDeliveryAreas.nationwide.label],
        ],
      );
      const existing = await sql`select id from geography.nodes
        where node_type='COUNTRY' and country_code='BD' and source_code='BD'`.execute(db);
      assert.ok(existing.rows.length > 0);
    },
  },
  '3226_retail_money_settlement': retailMoneyUpgradeCase,
  '3221_checkout_quotes': checkoutQuoteUpgradeCase,
  '3222_manual_payment_integrity': manualPaymentUpgradeCase,
  '3223_checkout_placement': checkoutPlacementUpgradeCase,
  '3225_privacy_preferences': privacyPreferencesUpgradeCase,
  '3224_commerce_measurement': commerceMeasurementUpgradeCase,
  ...wishlistUpgradeCases,
  ...cartUpgradeCases,
  ...checkoutUpgradeCases,
  '3220_checkout_delivery': checkoutDeliveryUpgradeCase,
  '3212_wishlist_analytics': {
    async before(db, organizationId) {
      await sql`insert into wishlist.shares(id,organization_id,view_token_digest,manage_token_digest,expires_at)
        values ('00000000-0000-4000-8000-000000003212',${organizationId},${Buffer.alloc(32, 21)},${Buffer.alloc(32, 22)},now()+interval '30 days')`.execute(
        db,
      );
    },
    async after(db, organizationId) {
      const share = await sql<{
        creation_scope: string;
        expiration_reported_at: Date | null;
        view_token_digest: Buffer;
      }>`
        select creation_scope,expiration_reported_at,view_token_digest from wishlist.shares
        where organization_id=${organizationId} and id='00000000-0000-4000-8000-000000003212'::uuid`.execute(
        db,
      );
      assert.equal(share.rows.length, 1);
      assert.equal(share.rows[0]?.creation_scope, 'UNKNOWN');
      assert.equal(share.rows[0]?.expiration_reported_at, null);
      assert.deepEqual(share.rows[0]?.view_token_digest, Buffer.alloc(32, 21));
      const facts = await sql<{
        count: string;
      }>`select count(*)::text count from analytics.wishlist_outcomes where organization_id=${organizationId}`.execute(
        db,
      );
      assert.equal(facts.rows[0]?.count, '0');
      const indexes = await sql<{
        count: string;
      }>`select count(*)::text count from pg_indexes where indexname in ('wishlist_interest_product','wishlist_expiration_pending','wishlist_outcomes_period','wishlist_failures_organization')`.execute(
        db,
      );
      assert.equal(indexes.rows[0]?.count, '4');
    },
  },

  '3203_media_purge_recovery': {
    async before(db, organizationId) {
      purgingAssetId = randomUUID();
      await sql`
        insert into media.media_assets
          (id, organization_id, asset_type, visibility_class, status, original_filename, normalized_extension, trashed_at)
        values
          (${purgingAssetId}, ${organizationId}, 'IMAGE', 'PUBLIC', 'PURGING', 'legacy-purging.jpg', 'jpg', now())
      `.execute(db);
    },
    async after(db, organizationId) {
      const rows = await sql<{
        purge_retry_after: Date | null;
        purge_attempts: number;
        purge_claim_token: string | null;
        purge_lease_until: Date | null;
      }>`
        select purge_retry_after, purge_attempts, purge_claim_token, purge_lease_until
        from media.media_assets
        where id = ${purgingAssetId} and organization_id = ${organizationId}
      `.execute(db);

      assert.equal(rows.rows.length, 1);
      const row = rows.rows[0];
      assert.ok(row);
      assert.ok(
        row.purge_retry_after != null,
        'purge_retry_after should be set for legacy PURGING assets',
      );
      assert.equal(Number(row.purge_attempts), 0);
      assert.equal(row.purge_claim_token, null);
      assert.equal(row.purge_lease_until, null);

      await assert.rejects(
        () =>
          sql`
            update media.media_assets
            set purge_claim_token = ${randomUUID()}
            where id = ${purgingAssetId}
          `.execute(db),
        /media_purge_lease_pair/u,
      );

      const indexCheck = await sql<{ count: string }>`
        select count(*)::text as count from pg_indexes
        where schemaname = 'media' and indexname = 'media_assets_purge_due'
      `.execute(db);
      assert.equal(indexCheck.rows[0]?.count, '1');
    },
  },

  '3204_media_purge_reference_indexes': {
    async before(db, organizationId) {
      profileAssetId = randomUUID();
      customerId = randomUUID();
      await sql`
        insert into media.media_assets
          (id, organization_id, asset_type, visibility_class, status, original_filename, normalized_extension)
        values
          (${profileAssetId}, ${organizationId}, 'IMAGE', 'PUBLIC', 'READY', 'avatar.jpg', 'jpg')
      `.execute(db);

      await sql`
        insert into customers.customers
          (id, organization_id, customer_number, display_name, status, profile_image_asset_id)
        values
          (${customerId}, ${organizationId}, 'CUST-UPG-001', 'Upgrade Customer', 'ACTIVE', ${profileAssetId})
      `.execute(db);
    },
    async after(db, organizationId) {
      const indexes = await sql<{ indexname: string }>`
        select indexname from pg_indexes
        where indexname in ('assets_media_links_media_asset', 'customers_profile_image_asset')
      `.execute(db);
      assert.equal(indexes.rows.length, 2);

      const foundCustomer = await sql<{ id: string }>`
        select id from customers.customers
        where organization_id = ${organizationId} and profile_image_asset_id = ${profileAssetId}
      `.execute(db);
      assert.equal(foundCustomer.rows[0]?.id, customerId);

      const links = await sql<{ count: string }>`
        select count(*)::text as count from assets.media_links
        where organization_id = ${organizationId} and media_asset_id = ${profileAssetId}
      `.execute(db);
      assert.equal(links.rows[0]?.count, '0');
    },
  },

  '3205_external_media_imports': {
    async before(db, organizationId) {
      archivedUrlAssetId = randomUUID();
      archivedObjectId = randomUUID();
      await sql`
        insert into media.media_assets
          (id, organization_id, asset_type, visibility_class, status, original_filename, normalized_extension, archived_at, version)
        values
          (${archivedUrlAssetId}, ${organizationId}, 'IMAGE', 'PUBLIC', 'ARCHIVED', 'external-archived.jpg', 'jpg', now(), 1)
      `.execute(db);

      await sql`
        insert into media.media_objects
          (id, organization_id, asset_id, object_role, storage_provider, bucket_name, object_key, mime_type, byte_size)
        values
          (${archivedObjectId}, ${organizationId}, ${archivedUrlAssetId}, 'ORIGINAL', 'url', 'external', 'https://example.com/images/product.jpg', 'image/jpeg', 2048)
      `.execute(db);

      await sql`
        update media.media_assets
        set current_object_id = ${archivedObjectId}
        where id = ${archivedUrlAssetId}
      `.execute(db);
    },
    async after(db, organizationId) {
      const importRows = await sql<{
        asset_id: string;
        source_url: string;
        old_object_id: string;
        restore_archived: boolean;
        status: string;
      }>`
        select asset_id, source_url, old_object_id, restore_archived, status
        from media.external_image_imports
        where asset_id = ${archivedUrlAssetId} and organization_id = ${organizationId}
      `.execute(db);

      assert.equal(importRows.rows.length, 1);
      const importRow = importRows.rows[0];
      assert.ok(importRow);
      assert.equal(importRow.source_url, 'https://example.com/images/product.jpg');
      assert.equal(importRow.old_object_id, archivedObjectId);
      assert.equal(importRow.restore_archived, true);
      assert.equal(importRow.status, 'PENDING');

      const assetRows = await sql<{
        status: string;
        archived_at: Date | null;
        version: string | number;
      }>`
        select status, archived_at, version
        from media.media_assets
        where id = ${archivedUrlAssetId}
      `.execute(db);

      assert.equal(assetRows.rows.length, 1);
      const assetRow = assetRows.rows[0];
      assert.ok(assetRow);
      assert.equal(assetRow.status, 'PENDING_UPLOAD');
      assert.equal(assetRow.archived_at, null);
      assert.equal(Number(assetRow.version), 2);

      const claimIndex = await sql<{ count: string }>`
        select count(*)::text as count from pg_indexes
        where schemaname = 'media' and indexname = 'external_image_imports_claim'
      `.execute(db);
      assert.equal(claimIndex.rows[0]?.count, '1');
    },
  },

  '3206_media_rendition_repair': {
    async before(db, organizationId) {
      repairAssetId = randomUUID();
      await sql`
        insert into media.media_assets
          (id, organization_id, asset_type, visibility_class, status, original_filename, normalized_extension)
        values
          (${repairAssetId}, ${organizationId}, 'IMAGE', 'PUBLIC', 'READY', 'rendition-repair.jpg', 'jpg')
      `.execute(db);
    },
    async after(db, organizationId) {
      const rows = await sql<{ restore_archived_after_processing: boolean }>`
        select restore_archived_after_processing
        from media.media_assets
        where id = ${repairAssetId} and organization_id = ${organizationId}
      `.execute(db);

      assert.equal(rows.rows.length, 1);
      const row = rows.rows[0];
      assert.ok(row);
      assert.equal(row.restore_archived_after_processing, false);

      await sql`
        update media.media_assets
        set restore_archived_after_processing = true
        where id = ${repairAssetId}
      `.execute(db);

      const updatedRows = await sql<{ restore_archived_after_processing: boolean }>`
        select restore_archived_after_processing
        from media.media_assets
        where id = ${repairAssetId} and organization_id = ${organizationId}
      `.execute(db);
      assert.equal(updatedRows.rows.length, 1);
      assert.equal(updatedRows.rows[0]?.restore_archived_after_processing, true);
    },
  },
};
