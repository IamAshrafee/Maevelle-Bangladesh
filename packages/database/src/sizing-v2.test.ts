import { afterAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';

import { createCatalogCategory, createCatalogProduct } from './catalog.js';
import {
  createManagedCategory,
  listCatalogCategories,
  updateManagedCategory,
} from './catalog-classification.js';
import { createDatabase } from './index.js';
import { createOrganization } from './platform.js';
import {
  createGuideV2,
  discardGuideDraftV2,
  getGuideArchiveImpactV2,
  getGuideDetailV2,
  getProductSizeGuideSummaryV2,
  getPublicSizeGuideForProductV2,
  listCategorySizingDefaultsV2,
  listSizingAttentionV2,
  previewGuidePublishV2,
  publishGuideV2,
  setGuideStatusV2,
  SizingV2Error,
  updateCategorySizingDefaultV2,
  updateGuideV2,
  updateProductSizeGuideV2,
} from './sizing-v2.js';

const connectionString = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
const database = createDatabase({
  connectionString: connectionString!,
  maxConnections: 4,
});

afterAll(async () => database.close());

async function createTestOrg(prefix: string) {
  const organization = await createOrganization(database.db, {
    code: `${prefix}-${crypto.randomUUID().slice(0, 8)}`,
    displayName: prefix,
    timezone: 'Asia/Dhaka',
    defaultLocale: 'en',
    defaultCurrency: 'BDT',
  });
  const email = `${prefix}-${crypto.randomUUID()}@test.local`;
  const user = await sql<{ id: string }>`
    insert into iam.users (name, email, email_normalized)
    values (${`${prefix} Owner`}, ${email}, ${email})
    returning id::text
  `.execute(database.db);
  return { organizationId: organization.id, actorId: user.rows[0]!.id };
}

async function createProductWithSizes(
  organizationId: string,
  actorId: string,
  title: string,
  sizes: readonly string[],
  primaryCategoryId?: string,
) {
  const type = await sql<{ id: string }>`
    insert into catalog.product_types (organization_id, code, name)
    values (${organizationId}, ${`pt-${crypto.randomUUID().slice(0, 8)}`}, ${`${title} Type`})
    returning id::text
  `.execute(database.db);

  const product = await createCatalogProduct(database.db, {
    organizationId,
    actorId,
    productTypeId: type.rows[0]!.id,
    title,
    handle: `p-${crypto.randomUUID().slice(0, 10)}`,
  });

  if (primaryCategoryId) {
    await sql`
      update catalog.products
      set primary_category_id = ${primaryCategoryId}::uuid
      where organization_id = ${organizationId} and id = ${product.id}::uuid
    `.execute(database.db);
  }

  if (sizes.length > 0) {
    const axis = await sql<{ id: string }>`
      insert into catalog.product_option_axes (organization_id, product_id, code, name, position)
      values (${organizationId}, ${product.id}::uuid, 'size', 'Size', 0)
      returning id::text
    `.execute(database.db);

    for (let i = 0; i < sizes.length; i += 1) {
      const label = sizes[i]!;
      await sql`
        insert into catalog.product_option_values (
          organization_id, product_id, option_axis_id, code, display_value, position, status
        ) values (
          ${organizationId},
          ${product.id}::uuid,
          ${axis.rows[0]!.id}::uuid,
          ${`s-${i}`},
          ${label},
          ${i},
          'ACTIVE'
        )
      `.execute(database.db);
    }
  }

  return product;
}

describe('sizing-v2 database repository', () => {
  it('supports create, multi-section edit, optimistic locking, immutable publish, and draft isolation', async () => {
    const { organizationId, actorId } = await createTestOrg('szv2-lifecycle');

    const created = await createGuideV2(database.db, {
      organizationId,
      actorId,
      name: '3-Piece Lawn Set',
      measurementBasis: 'GARMENT',
      defaultUnit: 'inch',
      templateId: 'three-piece-set',
    });

    const initial = await getGuideDetailV2(database.db, organizationId, created.id);
    expect(initial?.publicationState).toBe('DRAFT');
    expect(initial?.draftVersion?.content.sections).toHaveLength(3);

    // Fill one cell in each section so it becomes publishable
    const filledSections = initial!.draftVersion!.content.sections.map((section) => ({
      ...section,
      rows: section.rows.map((row) => ({
        ...row,
        cells: Object.fromEntries(section.columns.map((col) => [col.id, { exact: '40' }])),
      })),
    }));

    const updated = await updateGuideV2(database.db, {
      organizationId,
      guideId: created.id,
      actorId,
      expectedHeadVersion: initial!.version,
      expectedDraftLockVersion: initial!.draftVersion!.lockVersion,
      fitNotes: 'True to size.',
      content: { sections: filledSections },
    });
    expect(updated.draftVersion!.lockVersion).toBe(initial!.draftVersion!.lockVersion + 1);

    // Stale lockVersion must reject
    await expect(
      updateGuideV2(database.db, {
        organizationId,
        guideId: created.id,
        actorId,
        expectedDraftLockVersion: initial!.draftVersion!.lockVersion,
        fitNotes: 'Stale overwrite',
      }),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' } satisfies Partial<SizingV2Error>);

    const preview = await previewGuidePublishV2(database.db, organizationId, created.id);
    expect(preview.validationErrors).toEqual([]);

    const published = await publishGuideV2(database.db, {
      organizationId,
      guideId: created.id,
      expectedDraftLockVersion: preview.draftLockVersion,
      actorId,
    });
    expect(published.publicationState).toBe('PUBLISHED');
    expect(published.draftVersion).toBeNull();
    expect(published.currentPublishedVersion?.versionNumber).toBe(1);

    // Trigger enforces immutability on PUBLISHED version
    await expect(
      sql`
        update sizing.guide_versions
        set fit_notes = 'Tampered'
        where id = ${published.currentPublishedVersion!.id}::uuid
      `.execute(database.db),
    ).rejects.toThrow(/immutable/i);

    // Editing a live guide forks a working draft while published stays unchanged
    const forked = await updateGuideV2(database.db, {
      organizationId,
      guideId: created.id,
      actorId,
      fitNotes: 'Updated draft note',
    });
    expect(forked.publicationState).toBe('UNPUBLISHED_CHANGES');
    expect(forked.currentPublishedVersion?.fitNotes).toBe('True to size.');
    expect(forked.draftVersion?.fitNotes).toBe('Updated draft note');

    const reverted = await discardGuideDraftV2(database.db, {
      organizationId,
      guideId: created.id,
      actorId,
    });
    expect(reverted.publicationState).toBe('PUBLISHED');
  });

  it('walks parent categories, matches messy imported labels, respects expects_size_guide, and isolates orgs', async () => {
    const orgA = await createTestOrg('szv2-orga');
    const orgB = await createTestOrg('szv2-orgb');

    const parentCat = await createCatalogCategory(database.db, {
      organizationId: orgA.organizationId,
      actorId: orgA.actorId,
      name: 'Tops',
      handle: `tops-${crypto.randomUUID().slice(0, 6)}`,
    });
    const childCat = await createCatalogCategory(database.db, {
      organizationId: orgA.organizationId,
      actorId: orgA.actorId,
      name: 'Shirts',
      handle: `shirts-${crypto.randomUUID().slice(0, 6)}`,
      parentCategoryId: parentCat.id,
    });
    const hairpinCat = await createCatalogCategory(database.db, {
      organizationId: orgA.organizationId,
      actorId: orgA.actorId,
      name: 'Hairpins',
      handle: `hairpins-${crypto.randomUUID().slice(0, 6)}`,
    });

    // Create & publish shirt guide
    const created = await createGuideV2(database.db, {
      organizationId: orgA.organizationId,
      actorId: orgA.actorId,
      name: 'Shirt Standard',
      measurementBasis: 'GARMENT',
      defaultUnit: 'inch',
      content: {
        sections: [
          {
            id: 'sec-main',
            title: 'Size Chart',
            mode: 'PER_SIZE',
            columns: [{ id: 'col-bust', name: 'Bust', type: 'MEASURE', unit: 'inch' }],
            rows: [
              { id: 'r-m', label: 'M', cells: { 'col-bust': { exact: '38' } } },
              { id: 'r-xxl', label: 'XXL', cells: { 'col-bust': { exact: '44' } } },
              { id: 'r-free', label: 'Free Size', cells: { 'col-bust': { min: '34', max: '42' } } },
            ],
          },
        ],
      },
    });
    await publishGuideV2(database.db, {
      organizationId: orgA.organizationId,
      guideId: created.id,
      expectedDraftLockVersion: 1,
      actorId: orgA.actorId,
    });

    await updateCategorySizingDefaultV2(database.db, {
      organizationId: orgA.organizationId,
      categoryId: parentCat.id,
      actorId: orgA.actorId,
      expectsSizeGuide: true,
      defaultSizeGuideId: created.id,
    });

    const catDefaults = await listCategorySizingDefaultsV2(database.db, orgA.organizationId);
    const shirtsRow = catDefaults.find((c) => c.id === childCat.id);
    expect(shirtsRow?.inheritedFromCategoryId).toBe(parentCat.id);
    expect(shirtsRow?.effectiveGuideId).toBe(created.id);

    const shirtProduct = await createProductWithSizes(
      orgA.organizationId,
      orgA.actorId,
      'Cotton Shirt',
      ['M（56-58cm）', '2XL', 'One size fits all'],
      childCat.id,
    );
    const hairpinProduct = await createProductWithSizes(
      orgA.organizationId,
      orgA.actorId,
      'Tulip Hairpin',
      [],
      hairpinCat.id,
    );

    await updateProductSizeGuideV2(database.db, {
      organizationId: orgA.organizationId,
      productId: shirtProduct.id,
      actorId: orgA.actorId,
      sizeGuideMode: 'INHERIT',
      fitFeedback: 'TRUE_TO_SIZE',
      modelNote: "Model is 5'5\", wearing M",
    });

    const summary = await getProductSizeGuideSummaryV2(database.db, orgA.organizationId, shirtProduct.id);
    expect(summary.effectiveSource).toBe('CATEGORY');
    expect(summary.matchedSizes).toBe(3);
    expect(summary.totalSizes).toBe(3);
    expect(summary.availableAxes.length).toBe(1);
    expect(summary.availableAxes[0]?.valueCount).toBe(3);

    // expectsSizeGuide round-trips through catalog-classification module too
    const catListBefore = await listCatalogCategories(database.db, {
      organizationId: orgA.organizationId,
      pageSize: 20,
    });
    const topsEntry = catListBefore.items.find((c) => c.id === parentCat.id);
    expect(topsEntry?.expectsSizeGuide).toBe(true);
    expect(topsEntry?.defaultSizeGuideId).toBe(created.id);

    const managed = await createManagedCategory(database.db, {
      organizationId: orgA.organizationId,
      actorId: orgA.actorId,
      name: 'Kurtis',
      handle: `kurtis-${crypto.randomUUID().slice(0, 6)}`,
      expectsSizeGuide: true,
    });
    await updateManagedCategory(database.db, {
      organizationId: orgA.organizationId,
      actorId: orgA.actorId,
      categoryId: managed.id,
      expectedVersion: 1,
      expectsSizeGuide: false,
    });
    const catListAfter = await listCatalogCategories(database.db, {
      organizationId: orgA.organizationId,
      pageSize: 20,
    });
    expect(catListAfter.items.find((c) => c.id === managed.id)?.expectsSizeGuide).toBe(false);

    // Draft products fail closed on storefront
    expect(
      await getPublicSizeGuideForProductV2(database.db, orgA.organizationId, shirtProduct.id),
    ).toBeNull();

    // Activate product and verify public guide resolves cleanly
    await sql`
      update catalog.products set status = 'ACTIVE'
      where organization_id = ${orgA.organizationId} and id = ${shirtProduct.id}::uuid
    `.execute(database.db);

    const publicGuide = await getPublicSizeGuideForProductV2(
      database.db,
      orgA.organizationId,
      shirtProduct.id,
    );
    expect(publicGuide?.productFitFeedback).toBe('TRUE_TO_SIZE');
    expect(publicGuide?.sections[0]?.rows.every((r) => r.matchStatus === 'MATCHED')).toBe(true);

    // Hairpin category has expects_size_guide = false -> must NOT show in Attention!
    const attention = await listSizingAttentionV2(database.db, {
      organizationId: orgA.organizationId,
    });
    expect(attention.items.some((i) => i.resourceId === hairpinProduct.id)).toBe(false);

    // Org B cannot see Org A's guide
    expect(await getGuideDetailV2(database.db, orgB.organizationId, created.id)).toBeNull();

    // Archive impact counts inherited product and fails closed on storefront
    const impact = await getGuideArchiveImpactV2(database.db, orgA.organizationId, created.id);
    expect(impact.categoryCount).toBe(1);
    expect(impact.inheritedProductCount).toBe(1);

    await setGuideStatusV2(database.db, {
      organizationId: orgA.organizationId,
      guideId: created.id,
      status: 'ARCHIVED',
      actorId: orgA.actorId,
    });
    expect(
      await getPublicSizeGuideForProductV2(database.db, orgA.organizationId, shirtProduct.id),
    ).toBeNull();
  });
});
