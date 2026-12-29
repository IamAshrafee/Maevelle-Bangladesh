import { sql, type Kysely } from 'kysely';

import type { DatabaseSchema } from '../index.js';

/**
 * Retires legacy Sizing V1 tables and columns automatically once Sizing V2
 * (`3274_sizing_v2_redesign`) is in place. All previous Sizing V1 rows were
 * test data and are intentionally dropped in dependency order.
 *
 * Preserves Sizing V2 (`sizing.guides`, `sizing.guide_versions`, immutability
 * trigger, and additive V2 columns on `catalog.categories` / `catalog.products`).
 */
export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    -- 1. Drop legacy Sizing V1 columns on catalog tables.
    alter table if exists catalog.categories
      drop column if exists default_size_guide_id cascade;

    alter table if exists catalog.product_option_values
      drop column if exists size_definition_id cascade;

    -- 2. Drop legacy Sizing V1 tables (including any leftover test rows)
    --    in reverse foreign-key dependency order.
    drop table if exists sizing.supply_purchase_fit_evidence cascade;
    drop table if exists sizing.product_size_configurations cascade;
    drop table if exists sizing.size_guide_measurements cascade;
    drop table if exists sizing.size_guide_rows cascade;
    drop table if exists sizing.size_guide_revision_columns cascade;
    drop table if exists sizing.size_guide_revisions cascade;
    drop table if exists sizing.size_guides cascade;
    drop table if exists sizing.measurement_definitions cascade;
    drop table if exists sizing.size_definitions cascade;
    drop table if exists sizing.size_systems cascade;
    drop table if exists sizing.sizing_domains cascade;
  `.execute(db);
}

export async function down(): Promise<void> {
  throw new Error('Legacy sizing retirement is forward-only; Sizing V2 replaces these tables.');
}
