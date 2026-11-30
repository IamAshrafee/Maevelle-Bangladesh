import assert from 'node:assert/strict';
import { sql } from 'kysely';

import { getCatalogProductWorkspace } from './catalog.js';
import type { UpgradeCase } from './upgrade-cases.js';

export const sizingGuideUpgradeCase: UpgradeCase = {
  async before(db, organizationId) {
    // The baseline files now create the newer schema. Recreate the shape of
    // 0300 that the existing database actually recorded.
    await sql`
      drop table sizing.size_guide_revision_columns;
      alter table sizing.size_guides drop column kind, drop column measurement_basis;
      alter table sizing.product_size_configurations
        drop constraint product_size_configurations_organization_id_product_id_key,
        drop column guide_outcome, drop column no_guide_reason, drop column assignment_origin,
        drop column source_purchase_id, drop column assigned_by_actor_id, drop column assigned_at,
        drop column version, drop column updated_at;
    `.execute(db);

    await sql`
      with domain as (
        insert into sizing.sizing_domains (organization_id, code, name, subject_type)
        values (${organizationId}, 'guide-repair', 'Legacy shoes', 'PRODUCT') returning id
      ), system as (
        insert into sizing.size_systems (organization_id, sizing_domain_id, code, name)
        select ${organizationId}, id, 'guide-repair', 'Legacy shoe sizes' from domain returning id
      ), guide as (
        insert into sizing.size_guides (organization_id, sizing_domain_id, size_system_id, name)
        select ${organizationId}, domain.id, system.id, 'Legacy shoe guide'
        from domain cross join system returning id
      ), revision as (
        insert into sizing.size_guide_revisions (organization_id, size_guide_id, revision_number)
        select ${organizationId}, id, 1 from guide returning id
      ), guide_row as (
        insert into sizing.size_guide_rows (organization_id, revision_id, display_label)
        select ${organizationId}, id, '38' from revision returning id
      ), definition as (
        insert into sizing.measurement_definitions
          (organization_id, sizing_domain_id, code, name, subject_type, default_unit)
        select ${organizationId}, id, 'footbed', 'Footbed', 'PRODUCT', 'cm' from domain returning id
      )
      insert into sizing.size_guide_measurements
        (organization_id, row_id, measurement_definition_id, value_type, value_exact, unit_code)
      select ${organizationId}, guide_row.id, definition.id, 'EXACT', 24, 'cm'
      from guide_row cross join definition;
    `.execute(db);

    await sql`
      with product_type as (
        insert into catalog.product_types (organization_id, code, name)
        values (${organizationId}, 'guide-repair', 'Legacy footwear') returning id
      ), products as (
        insert into catalog.products (organization_id, product_type_id, handle, title)
        select ${organizationId}, id, handle, title from product_type cross join
          (values ('legacy-guide-direct', 'Direct guide'), ('legacy-guide-inherit', 'Inherited guide')) valueset(handle, title)
        returning id, handle
      )
      insert into sizing.product_size_configurations
        (organization_id, product_id, size_system_id, size_guide_id)
      select ${organizationId}, products.id, guide.size_system_id,
        case when products.handle = 'legacy-guide-direct' then guide.id end
      from products cross join sizing.size_guides guide
      where guide.organization_id = ${organizationId} and guide.name = 'Legacy shoe guide'
    `.execute(db);
  },

  async after(db, organizationId) {
    const { rows: assignments } = await sql<{
      productId: string;
      assignmentOrigin: string | null;
    }>`
      select product.id as "productId", config.assignment_origin as "assignmentOrigin"
      from catalog.products product
      join sizing.product_size_configurations config
        on config.product_id = product.id and config.organization_id = product.organization_id
      where product.organization_id = ${organizationId} and product.handle like 'legacy-guide-%'
      order by product.handle
    `.execute(db);
    const [direct, inherited] = assignments;
    assert.equal(assignments.length, 2);
    assert.equal(direct!.assignmentOrigin, 'MANUAL');
    assert.equal(inherited!.assignmentOrigin, null);
    const directWorkspace = await getCatalogProductWorkspace(db, organizationId, direct!.productId);
    assert.equal(directWorkspace?.sizingGuideSource, 'DIRECT');
    assert.ok(directWorkspace.sizeGuideId);
    const inheritedWorkspace = await getCatalogProductWorkspace(
      db,
      organizationId,
      inherited!.productId,
    );
    assert.equal(inheritedWorkspace?.sizingGuideSource, 'CATEGORY');
    assert.equal(inheritedWorkspace.sizeGuideId, null);

    const {
      rows: [column],
    } = await sql`
      select guide.measurement_basis, guide_column.display_name, guide_column.position,
        measurement.value_exact::text
      from sizing.size_guides guide
      join sizing.size_guide_revisions revision on revision.size_guide_id = guide.id
      join sizing.size_guide_revision_columns guide_column on guide_column.revision_id = revision.id
      join sizing.size_guide_rows guide_row on guide_row.revision_id = revision.id
      join sizing.size_guide_measurements measurement on measurement.row_id = guide_row.id
        and measurement.measurement_definition_id = guide_column.measurement_definition_id
      where guide.organization_id = ${organizationId} and guide.name = 'Legacy shoe guide'
    `.execute(db);
    assert.deepEqual(column, {
      measurement_basis: 'PRODUCT',
      display_name: 'Footbed',
      position: 0,
      value_exact: '24.000',
    });
  },
};
