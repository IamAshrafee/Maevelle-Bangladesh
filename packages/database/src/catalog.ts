import { normalizeDisplayReference, type SaveCatalogProductWorkspaceDto } from '@maevelle/contracts';
import { hashToken } from '@maevelle/security';
import { sql, type Kysely } from 'kysely';

import type { DatabaseSchema } from './index.js';
import {
  catalogProductHasCoherentActiveVariants,
  catalogVariantIsStructurallyValid,
} from './catalog-variant-integrity.js';
import { assignProductCollections } from './merchandising/collection-membership.js';
import { adjustInventory } from './inventory.js';
import { syncProductMediaPlacements } from './media/product-media.js';
import { appendAuditEvent, claimIdempotencyRecord, IdempotencyKeyReuseError } from './platform.js';
import { SizingV2Error, updateProductSizeGuideV2 } from './sizing-v2.js';

export class CatalogDomainError extends Error {
  public readonly code:
    | 'NOT_FOUND'
    | 'CONFLICT'
    | 'VALIDATION_FAILED'
    | 'STALE_VERSION'
    | 'CATEGORY_CYCLE'
    | 'OPTION_STRUCTURE_IN_USE'
    | 'PUBLISHED_VARIANT_INTEGRITY'
    | 'COLOR_IN_USE';

  public constructor(
    code: CatalogDomainError['code'],
    message: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'CatalogDomainError';
    this.code = code;
  }
}

export interface ProductSummary {
  readonly displayReference?: string | null;
  readonly id: string;
  readonly handle: string;
  readonly title: string;
  readonly status: 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
  readonly publicationStatus: 'UNPUBLISHED' | 'PUBLISHED';
  readonly version: number;
  readonly productTypeName?: string;
  readonly variantCount?: number;
  readonly skuPreview?: string | null;
  readonly updatedAt?: string;
}

function withCatalogTransaction<T>(
  db: Kysely<DatabaseSchema>,
  callback: (trx: Kysely<DatabaseSchema>) => Promise<T>,
): Promise<T> {
  if ('isTransaction' in db && (db as { isTransaction?: boolean }).isTransaction) {
    return callback(db);
  }
  return db.transaction().execute(callback);
}

export interface CatalogProductWorkspace extends ProductSummary {
  readonly sizeSystemId: string | null;
  readonly sizeGuideId: string | null;
  readonly sizingGuideSource: 'CATEGORY' | 'DIRECT' | 'NONE' | null;
  readonly noGuideReason: string | null;
  readonly description: string | null;
  readonly productTypeId: string;
  readonly inventoryPolicy?: 'DENY' | 'CONTINUE';
  readonly shippingProfile?: 'STANDARD' | 'FRAGILE' | 'HEAVY';
  readonly shipping: {
    readonly weight: { value: string; unit: string } | null;
    readonly dimensions: { length: string; width: string; height: string; unit: string } | null;
  } | null;
  readonly options: readonly {
    id: string;
    code: string;
    name: string;
    isVisual: boolean;
    status: 'ACTIVE' | 'ARCHIVED';
    position: number;
    version: number;
    values: readonly {
      id: string;
      code: string;
      label: string;
      isPrimary: boolean;
      status: 'ACTIVE' | 'ARCHIVED';
      position: number;
      version: number;
      color: CatalogColor | null;
      sizeDefinitionId: string | null;
    }[];
  }[];
  readonly variants: readonly {
    id: string;
    title: string | null;
    sku: string;
    barcode: string | null;
    barcodeSymbology?: 'EAN13' | 'CODE128' | 'UPCA' | null;
    inventoryPolicy?: 'DENY' | 'CONTINUE' | null;
    reorderPoint?: number | null;
    status: 'ACTIVE' | 'ARCHIVED';
    version: number;
    optionValueIds: readonly string[];
    primaryColor: CatalogColor | null;
    associatedColors: readonly CatalogColor[];
    weight: { value: string; unit: string } | null;
    dimensions: { length: string; width: string; height: string; unit: string } | null;
    shipping?: {
      weight: { value: string; unit: string } | null;
      dimensions: { length: string; width: string; height: string; unit: string } | null;
    } | null;
    estimatedCostAmount: string | null;
    latestAcquisitionCost: {
      amount: string;
      currency: string;
      state: 'PROVISIONAL' | 'FINALIZED' | 'ADJUSTED';
      receiptNumber: string;
      receivedAt: string;
    } | null;
    currentPrice: { amount: string; compareAtAmount: string | null; currency: string } | null;
    sellableQuantity: string;
    media: readonly CatalogProductMedia[];
  }[];
  readonly media: readonly CatalogProductMedia[];
  readonly readiness: CatalogProductReadiness;
  readonly operationalSignals: CatalogProductOperationalSignals;
  readonly organization: {
    readonly categoryIds: readonly string[];
    readonly primaryCategoryId: string | null;
    readonly tagIds: readonly string[];
    readonly occasionIds: readonly string[];
    readonly collectionIds: readonly string[];
    readonly attributes: readonly CatalogProductAttribute[];
  };
  readonly content: {
    readonly informationGroups: readonly {
      id: string;
      title: string;
      items: readonly { id: string; label: string; value: string }[];
    }[];
    readonly faqs: readonly { id: string; question: string; answer: string }[];
    readonly seoTitle: string | null;
    readonly seoDescription: string | null;
  };
}

export interface CatalogColor {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly hexValue: string | null;
  readonly status: 'ACTIVE' | 'ARCHIVED';
  readonly version: number;
  readonly usageCount?: number;
  readonly variantCount?: number;
  readonly createdAt?: string;
  readonly updatedAt?: string;
}

export interface CatalogProductMedia {
  readonly id: string;
  readonly assetId: string;
  readonly variantId: string | null;
  readonly optionValueId: string | null;
  readonly role: 'GALLERY' | 'THUMBNAIL' | 'COLOR_GALLERY' | 'SIZE_DIAGRAM';
  readonly isPrimary: boolean;
  readonly position: number;
  readonly title: string | null;
  readonly altText: string | null;
  readonly visibility: 'PUBLIC' | 'PRIVATE';
  readonly width: number | null;
  readonly height: number | null;
  readonly pendingImport?: boolean;
}

export interface CatalogProductAttribute {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly valueType: 'TEXT' | 'INTEGER' | 'DECIMAL' | 'BOOLEAN' | 'DATE' | 'REFERENCE';
  readonly required: boolean;
  readonly filterable: boolean;
  readonly searchable: boolean;
  readonly value: string | boolean | null;
  readonly referenceOptions: readonly {
    id: string;
    code: string;
    label: string;
    status: 'ACTIVE' | 'ARCHIVED';
    position: number;
    version: number;
    selectionCount: number;
  }[];
}

export type CatalogReadinessState = 'READY' | 'BLOCKED' | 'PUBLISHED' | 'ATTENTION';

export interface CatalogReadinessCheck {
  readonly code:
    | 'IDENTITY'
    | 'ACTIVE_VARIANT'
    | 'REQUIRED_ATTRIBUTES'
    | 'OPTION_COMBINATIONS'
    | 'CURRENT_PRICE'
    | 'PUBLIC_MEDIA'
    | 'CATEGORY'
    | 'AVAILABLE_INVENTORY'
    | 'DESCRIPTION';
  readonly label: string;
  readonly state: 'PASS' | 'BLOCKER' | 'WARNING';
  readonly message: string;
  readonly actionHref?: string;
}

export interface CatalogProductOperationalSignals {
  readonly defaultCurrency: string;
  readonly activeVariantCount: number;
  readonly pricedVariantCount: number;
  readonly publicMediaCount: number;
  readonly availableVariantCount: number;
  readonly categoryCount: number;
}

export interface CatalogProductReadiness {
  readonly state: CatalogReadinessState;
  readonly canPublish: boolean;
  readonly blockerCount: number;
  readonly warningCount: number;
  readonly checks: readonly CatalogReadinessCheck[];
}

interface CatalogProductFacts {
  readonly title: string;
  readonly description: string | null;
  readonly publicationStatus: ProductSummary['publicationStatus'];
  readonly defaultCurrency: string;
  readonly activeVariantCount: number;
  readonly requiredAttributeMissingCount: number;
  readonly incompleteVariantCount: number;
  readonly pricedVariantCount: number;
  readonly publicMediaCount: number;
  readonly availableVariantCount: number;
  readonly categoryCount: number;
  readonly hasVisualAxis: boolean;
  readonly visualPrimaryValueCount: number;
  readonly visualPrimaryMediaCount: number;
  readonly sharedGalleryMediaCount: number;
}

export interface CatalogProductWorkItem extends ProductSummary {
  readonly readinessState: CatalogReadinessState;
  readonly blockerCount: number;
  readonly warningCount: number;
  readonly attention: CatalogReadinessCheck | null;
  readonly operationalSignals: CatalogProductOperationalSignals;
  readonly primaryMediaId: string | null;
  readonly priceRange: { minimum: string; maximum: string; currency: string } | null;
  readonly availableQuantity: string;
}

type CatalogProductWorklistSort = 'UPDATED_DESC' | 'UPDATED_ASC' | 'ATTENTION_FIRST' | 'TITLE_ASC';

export interface CatalogProductWorklist {
  readonly items: readonly CatalogProductWorkItem[];
  readonly pagination: {
    readonly page: number;
    readonly pageSize: number;
    readonly totalItems: number;
    readonly totalPages: number;
  };
  readonly summary: {
    readonly total: number;
    readonly published: number;
    readonly drafts: number;
    readonly archived: number;
  };
}

export async function createCatalogProductType(
  db: Kysely<DatabaseSchema>,
  input: { organizationId: string; code: string; name: string },
): Promise<{ id: string; code: string; name: string }> {
  const result = await sql<{ id: string; code: string; name: string }>`
    insert into catalog.product_types (organization_id, code, name) values (${input.organizationId}, ${input.code}, ${input.name}) returning id, code, name
  `.execute(db);
  const row = result.rows[0];
  if (!row) throw new Error('Product type creation did not return a product type.');
  return row;
}

export async function listCatalogProductTypes(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
): Promise<readonly { id: string; code: string; name: string }[]> {
  const result = await sql<{
    id: string;
    code: string;
    name: string;
  }>`select id, code, name from catalog.product_types where organization_id = ${organizationId} and status = 'ACTIVE' order by name, id`.execute(
    db,
  );
  return result.rows;
}

export async function listCatalogColors(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
): Promise<readonly CatalogColor[]> {
  const result = await sql<{
    id: string;
    code: string;
    name: string;
    hex_value: string | null;
    status: CatalogColor['status'];
    version: string;
    created_at: string;
    updated_at: string;
    usage_count: string;
    variant_count: string;
  }>`select
      c.id::text,
      c.code,
      c.name,
      c.hex_value,
      c.status,
      c.version::text,
      c.created_at::text,
      c.updated_at::text,
      (count(distinct vc.variant_id) + count(distinct pov.id))::text as usage_count,
      count(distinct vc.variant_id)::text as variant_count
    from catalog.colors c
    left join catalog.variant_colors vc
      on vc.organization_id = c.organization_id and vc.color_id = c.id
    left join catalog.product_option_values pov
      on pov.organization_id = c.organization_id and pov.color_id = c.id
    where c.organization_id = ${organizationId}
    group by c.id, c.code, c.name, c.hex_value, c.status, c.version, c.created_at, c.updated_at
    order by c.status, c.name, c.id`.execute(db);
  return result.rows.map((color) => ({
    id: color.id,
    code: color.code,
    name: color.name,
    hexValue: color.hex_value,
    status: color.status,
    version: Number(color.version),
    createdAt: color.created_at,
    updatedAt: color.updated_at,
    usageCount: Number(color.usage_count || 0),
    variantCount: Number(color.variant_count || 0),
  }));
}

export async function createCatalogColor(
  db: Kysely<DatabaseSchema>,
  input: { organizationId: string; code: string; name: string; hexValue?: string | null },
): Promise<CatalogColor> {
  const code = input.code.trim().toLowerCase();
  const name = input.name.trim();
  const hexValue = input.hexValue?.trim().toUpperCase() || null;
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(code) || !name)
    throw new CatalogDomainError(
      'VALIDATION_FAILED',
      'Color name is required and its code must use lowercase words separated by hyphens.',
    );
  if (hexValue && !/^#[0-9A-F]{6}$/.test(hexValue))
    throw new CatalogDomainError('VALIDATION_FAILED', 'Color HEX must use the format #RRGGBB.');
  const result = await sql<{
    id: string;
    code: string;
    name: string;
    hex_value: string | null;
    status: CatalogColor['status'];
    version: string;
    created_at: string;
    updated_at: string;
  }>`insert into catalog.colors (organization_id,code,name,hex_value)
    values (${input.organizationId},${code},${name},${hexValue})
    returning id::text,code,name,hex_value,status,version::text,created_at::text,updated_at::text`.execute(
    db,
  );
  const color = result.rows[0];
  if (!color) throw new Error('Color creation did not return a Color.');
  return {
    id: color.id,
    code: color.code,
    name: color.name,
    hexValue: color.hex_value,
    status: color.status,
    version: Number(color.version),
    createdAt: color.created_at,
    updatedAt: color.updated_at,
    usageCount: 0,
    variantCount: 0,
  };
}

export async function updateCatalogColor(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    colorId: string;
    expectedVersion: number;
    name?: string;
    code?: string;
    hexValue?: string | null;
    status?: 'ACTIVE' | 'ARCHIVED';
  },
): Promise<CatalogColor> {
  const name = input.name?.trim();
  const code = input.code?.trim().toLowerCase();
  const hexValue = input.hexValue?.trim().toUpperCase() || null;
  if (input.name !== undefined && !name)
    throw new CatalogDomainError('VALIDATION_FAILED', 'Color name is required.');
  if (code !== undefined && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(code))
    throw new CatalogDomainError(
      'VALIDATION_FAILED',
      'Color code must use lowercase words separated by hyphens.',
    );
  if (input.hexValue && !/^#[0-9A-F]{6}$/.test(hexValue ?? ''))
    throw new CatalogDomainError('VALIDATION_FAILED', 'Color HEX must use the format #RRGGBB.');
  const result = await sql<{
    id: string;
    code: string;
    name: string;
    hex_value: string | null;
    status: CatalogColor['status'];
    version: string;
    created_at: string;
    updated_at: string;
  }>`update catalog.colors set
      name=case when ${input.name !== undefined} then ${name ?? ''} else name end,
      code=case when ${code !== undefined} then ${code ?? ''} else code end,
      hex_value=case when ${input.hexValue !== undefined} then ${hexValue} else hex_value end,
      status=coalesce(${input.status ?? null},status),version=version+1,updated_at=now()
    where organization_id=${input.organizationId} and id=${input.colorId}::uuid
      and version=${input.expectedVersion}
    returning id::text,code,name,hex_value,status,version::text,created_at::text,updated_at::text`.execute(
    db,
  );
  const color = result.rows[0];
  if (!color)
    throw new CatalogDomainError('STALE_VERSION', 'Color changed while you were editing it.');
  return {
    id: color.id,
    code: color.code,
    name: color.name,
    hexValue: color.hex_value,
    status: color.status,
    version: Number(color.version),
    createdAt: color.created_at,
    updatedAt: color.updated_at,
  };
}

export async function deleteCatalogColor(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    colorId: string;
  },
): Promise<void> {
  const usage = await sql<{ count: string }>`
    select (
      (select count(*) from catalog.variant_colors where organization_id = ${input.organizationId} and color_id = ${input.colorId}::uuid)
      +
      (select count(*) from catalog.product_option_values where organization_id = ${input.organizationId} and color_id = ${input.colorId}::uuid)
    )::text as count
  `.execute(db);

  const count = Number(usage.rows[0]?.count || 0);
  if (count > 0) {
    throw new CatalogDomainError(
      'COLOR_IN_USE',
      `Cannot delete this color because it is assigned to ${count} product option(s) or variant(s). Archive it instead to hide it from new products without breaking existing items.`,
    );
  }

  const result = await sql`
    delete from catalog.colors
    where organization_id = ${input.organizationId} and id = ${input.colorId}::uuid
  `.execute(db);

  if (Number(result.numAffectedRows ?? 0) === 0) {
    throw new CatalogDomainError('NOT_FOUND', 'Color not found.');
  }
}

export async function createProductOptionAxis(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    productId: string;
    code: string;
    name: string;
    position?: number;
    isVisual?: boolean;
    actorId?: string;
  },
): Promise<{ id: string }> {
  return db.transaction().execute(async (transaction) => {
    const product = await lockCatalogProduct(transaction, input.organizationId, input.productId);
    if (!product || product.status === 'ARCHIVED')
      throw new CatalogDomainError('NOT_FOUND', 'Product was not found or is archived.');
    if (product.publicationStatus === 'PUBLISHED')
      throw new CatalogDomainError(
        'PUBLISHED_VARIANT_INTEGRITY',
        'Unpublish the Product before adding a new option. Every active Variant must be updated with a value for the new option before the Product can be published again.',
        { recoveryAction: 'UNPUBLISH_AND_RECONFIGURE' },
      );
    if (input.isVisual) {
      const existingVisual = await sql<{ id: string }>`
        select id::text from catalog.product_option_axes
        where organization_id=${input.organizationId} and product_id=${input.productId}::uuid
          and is_visual and status='ACTIVE'
      `.execute(transaction);
      if (existingVisual.rows[0]) {
        throw new CatalogDomainError(
          'VALIDATION_FAILED',
          'A product can have at most one visual option axis.',
        );
      }
    }
    const result = await sql<{ id: string }>`
      insert into catalog.product_option_axes (organization_id, product_id, code, name, is_visual, position)
      values (${input.organizationId}, ${input.productId}, ${input.code}, ${input.name}, ${input.isVisual ?? false}, ${input.position ?? 0}) returning id
    `.execute(transaction);
    const row = result.rows[0];
    if (!row) throw new Error('Option axis creation did not return an id.');
    if (input.actorId)
      await emitCatalogEvent(transaction, {
        organizationId: input.organizationId,
        productId: input.productId,
        actorId: input.actorId,
        eventType: 'catalog.product.option_structure_updated',
        auditAction: 'catalog.product.option_axis_created',
        metadata: { optionAxisId: row.id, isVisual: input.isVisual },
      });
    return row;
  });
}

export async function createProductOptionValue(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    optionAxisId: string;
    code: string;
    displayValue: string;
    position?: number;
    isPrimary?: boolean;
    colorId?: string;
    sizeDefinitionId?: string;
    actorId?: string;
  },
): Promise<{ id: string }> {
  return db.transaction().execute(async (transaction) => {
    const axis = await sql<{
      product_id: string;
      is_visual: boolean;
    }>`select product_id::text, is_visual from catalog.product_option_axes
      where organization_id=${input.organizationId} and id=${input.optionAxisId}::uuid`.execute(
      transaction,
    );
    const axisRow = axis.rows[0];
    if (!axisRow) throw new CatalogDomainError('NOT_FOUND', 'Product option was not found.');
    const productId = axisRow.product_id;
    const product = await lockCatalogProduct(transaction, input.organizationId, productId);
    if (!product || product.status === 'ARCHIVED')
      throw new CatalogDomainError('NOT_FOUND', 'Product was not found or is archived.');

    if (input.isPrimary) {
      if (!axisRow.is_visual) {
        throw new CatalogDomainError(
          'VALIDATION_FAILED',
          'Only values on a visual option axis can be designated as primary.',
        );
      }
      await sql`
        update catalog.product_option_values
        set is_primary = false, updated_at = now()
        where organization_id = ${input.organizationId}
          and option_axis_id = ${input.optionAxisId}::uuid
          and is_primary
      `.execute(transaction);
    }

    const result = await sql<{ id: string }>`
      insert into catalog.product_option_values (
        organization_id, product_id, option_axis_id, code, display_value, is_primary, position, color_id, size_definition_id
      ) values (
        ${input.organizationId}, ${productId}::uuid, ${input.optionAxisId}, ${input.code}, ${input.displayValue},
        ${input.isPrimary ?? false}, ${input.position ?? 0}, ${input.colorId ?? null}, ${input.sizeDefinitionId ?? null}
      ) returning id
    `.execute(transaction);
    const row = result.rows[0];
    if (!row) throw new Error('Option value creation did not return an id.');
    if (input.actorId)
      await emitCatalogEvent(transaction, {
        organizationId: input.organizationId,
        productId,
        actorId: input.actorId,
        eventType: 'catalog.product.option_structure_updated',
        auditAction: 'catalog.product.option_value_created',
        metadata: {
          optionAxisId: input.optionAxisId,
          optionValueId: row.id,
          isPrimary: input.isPrimary,
        },
      });
    return row;
  });
}

export async function updateProductOptionAxis(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    productId: string;
    axisId: string;
    expectedVersion: number;
    name?: string;
    code?: string;
    position?: number;
    isVisual?: boolean;
    status?: 'ACTIVE' | 'ARCHIVED';
    actorId?: string;
  },
): Promise<void> {
  const name = input.name?.trim();
  const code = input.code?.trim().toLowerCase();
  if (input.name !== undefined && !name)
    throw new CatalogDomainError('VALIDATION_FAILED', 'Option name is required.');
  if (input.code !== undefined && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(code ?? ''))
    throw new CatalogDomainError(
      'VALIDATION_FAILED',
      'Option code must use lowercase words separated by hyphens.',
    );
  await db.transaction().execute(async (transaction) => {
    const product = await lockCatalogProduct(transaction, input.organizationId, input.productId);
    if (!product) throw new CatalogDomainError('NOT_FOUND', 'Product was not found.');
    const axis = await sql<{
      name: string;
      is_visual: boolean;
      status: 'ACTIVE' | 'ARCHIVED';
      version: string;
    }>`
      select name,is_visual,status,version::text from catalog.product_option_axes
      where organization_id=${input.organizationId} and product_id=${input.productId}::uuid
        and id=${input.axisId}::uuid
    `.execute(transaction);
    const current = axis.rows[0];
    if (!current) throw new CatalogDomainError('NOT_FOUND', 'Product option was not found.');
    if (Number(current.version) !== input.expectedVersion)
      throw new CatalogDomainError(
        'STALE_VERSION',
        'Product option changed while you were editing.',
      );
    if (input.isVisual) {
      const existingVisual = await sql<{ id: string }>`
        select id::text from catalog.product_option_axes
        where organization_id=${input.organizationId} and product_id=${input.productId}::uuid
          and is_visual and status='ACTIVE' and id <> ${input.axisId}::uuid
      `.execute(transaction);
      if (existingVisual.rows[0]) {
        throw new CatalogDomainError(
          'VALIDATION_FAILED',
          'A product can have at most one visual option axis.',
        );
      }
    }
    if (input.isVisual === false && current.is_visual) {
      await sql`
        update catalog.product_option_values
        set is_primary = false, updated_at = now()
        where organization_id=${input.organizationId} and option_axis_id=${input.axisId}::uuid
      `.execute(transaction);
    }
    if (
      input.status === 'ARCHIVED' &&
      current.status === 'ACTIVE' &&
      product.publicationStatus === 'PUBLISHED'
    ) {
      const affected = await listActiveVariantsUsingOptionStructure(transaction, {
        organizationId: input.organizationId,
        productId: input.productId,
        axisId: input.axisId,
      });
      if (affected.total > 0) throw optionStructureInUseError('option', current.name, affected);
    }
    const result = await sql`update catalog.product_option_axes set
        name=coalesce(${name ?? null},name),code=coalesce(${code ?? null},code),
        position=coalesce(${input.position ?? null},position),
        is_visual=coalesce(${input.isVisual ?? null},is_visual),
        status=coalesce(${input.status ?? null},status),
        version=version+1,updated_at=now()
      where organization_id=${input.organizationId} and product_id=${input.productId}::uuid
        and id=${input.axisId}::uuid and version=${input.expectedVersion}`.execute(transaction);
    if (Number(result.numAffectedRows) !== 1)
      throw new CatalogDomainError(
        'STALE_VERSION',
        'Product option changed while you were editing.',
      );
    if (input.status === 'ACTIVE' && current.status === 'ARCHIVED')
      await assertPublishedProductVariantIntegrity(transaction, input.organizationId, product);
    if (input.actorId)
      await emitCatalogEvent(transaction, {
        organizationId: input.organizationId,
        productId: input.productId,
        actorId: input.actorId,
        eventType: 'catalog.product.option_structure_updated',
        auditAction: 'catalog.product.option_axis_updated',
        metadata: { optionAxisId: input.axisId, isVisual: input.isVisual, status: input.status },
      });
  });
}

export async function updateProductOptionValue(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    axisId: string;
    valueId: string;
    expectedVersion: number;
    displayValue?: string;
    code?: string;
    position?: number;
    isPrimary?: boolean;
    status?: 'ACTIVE' | 'ARCHIVED';
    colorId?: string | null;
    sizeDefinitionId?: string | null;
    actorId?: string;
  },
): Promise<void> {
  const displayValue = input.displayValue?.trim();
  const code = input.code?.trim().toLowerCase();
  if (input.displayValue !== undefined && !displayValue)
    throw new CatalogDomainError('VALIDATION_FAILED', 'Option value label is required.');
  if (input.code !== undefined && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(code ?? ''))
    throw new CatalogDomainError(
      'VALIDATION_FAILED',
      'Option value code must use lowercase words separated by hyphens.',
    );
  await db.transaction().execute(async (transaction) => {
    const value = await sql<{
      display_value: string;
      status: 'ACTIVE' | 'ARCHIVED';
      version: string;
      product_id: string;
      is_visual: boolean;
      is_primary: boolean;
    }>`select value.display_value,value.status,value.version::text,axis.product_id::text,
        axis.is_visual,value.is_primary
      from catalog.product_option_values value
      join catalog.product_option_axes axis
        on axis.organization_id=value.organization_id and axis.id=value.option_axis_id
      where value.organization_id=${input.organizationId} and value.option_axis_id=${input.axisId}::uuid
        and value.id=${input.valueId}::uuid`.execute(transaction);
    const current = value.rows[0];
    if (!current) throw new CatalogDomainError('NOT_FOUND', 'Option value was not found.');
    const product = await lockCatalogProduct(transaction, input.organizationId, current.product_id);
    if (!product) throw new CatalogDomainError('NOT_FOUND', 'Product was not found.');
    if (Number(current.version) !== input.expectedVersion)
      throw new CatalogDomainError('STALE_VERSION', 'Option value changed while you were editing.');

    if (input.isPrimary) {
      if (!current.is_visual) {
        throw new CatalogDomainError(
          'VALIDATION_FAILED',
          'Only values on a visual option axis can be designated as primary.',
        );
      }
      await sql`
        update catalog.product_option_values
        set is_primary = false, updated_at = now()
        where organization_id = ${input.organizationId}
          and option_axis_id = ${input.axisId}::uuid
          and id <> ${input.valueId}::uuid
          and is_primary
      `.execute(transaction);
    }

    if (input.colorId) {
      const color = await sql<{ id: string }>`select id::text from catalog.colors
        where organization_id=${input.organizationId} and id=${input.colorId}::uuid
          and status='ACTIVE'`.execute(transaction);
      if (!color.rows[0])
        throw new CatalogDomainError('VALIDATION_FAILED', 'Color is unavailable.');
    }
    if (
      input.status === 'ARCHIVED' &&
      current.status === 'ACTIVE' &&
      product.publicationStatus === 'PUBLISHED'
    ) {
      const affected = await listActiveVariantsUsingOptionStructure(transaction, {
        organizationId: input.organizationId,
        productId: current.product_id,
        axisId: input.axisId,
        valueId: input.valueId,
      });
      if (affected.total > 0)
        throw optionStructureInUseError('option value', current.display_value, affected);
    }
    const result = await sql`update catalog.product_option_values set
        display_value=coalesce(${displayValue ?? null},display_value),
        code=coalesce(${code ?? null},code),position=coalesce(${input.position ?? null},position),
        is_primary=coalesce(${input.isPrimary ?? null},is_primary),
        status=coalesce(${input.status ?? null},status),
        color_id=case when ${input.colorId !== undefined} then ${input.colorId ?? null}::uuid else color_id end,
        size_definition_id=case when ${input.sizeDefinitionId !== undefined}
          then ${input.sizeDefinitionId ?? null}::uuid else size_definition_id end,
        version=version+1,updated_at=now()
      where organization_id=${input.organizationId} and option_axis_id=${input.axisId}::uuid
        and id=${input.valueId}::uuid and version=${input.expectedVersion}`.execute(transaction);
    if (Number(result.numAffectedRows) !== 1)
      throw new CatalogDomainError('STALE_VERSION', 'Option value changed while you were editing.');
    if (input.actorId)
      await emitCatalogEvent(transaction, {
        organizationId: input.organizationId,
        productId: current.product_id,
        actorId: input.actorId,
        eventType: 'catalog.product.option_structure_updated',
        auditAction: 'catalog.product.option_value_updated',
        metadata: {
          optionAxisId: input.axisId,
          optionValueId: input.valueId,
          isPrimary: input.isPrimary,
          status: input.status,
        },
      });
  });
}

function normalizeSku(value: string): string {
  return value.trim().toUpperCase();
}

function optionSignature(optionValueIds: readonly string[]): string {
  return [...optionValueIds].sort().join(':');
}

async function emitCatalogEvent(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    productId: string;
    eventType: string;
    actorId: string;
    auditAction: string;
    metadata?: Record<string, unknown>;
  },
): Promise<void> {
  await appendAuditEvent(db, {
    organizationId: input.organizationId,
    actorType: 'USER',
    actorId: input.actorId,
    action: input.auditAction,
    targetType: 'catalog.product',
    targetId: input.productId,
    metadata: input.metadata,
  });
  await sql`
    insert into platform.outbox_events (
      organization_id, event_type, event_version, aggregate_type, aggregate_id, aggregate_version, payload, occurred_at
    ) values (
      ${input.organizationId}, ${input.eventType}, 1, 'catalog.product', ${input.productId}, 1,
      ${JSON.stringify({ productId: input.productId })}::jsonb, now()
    )
  `.execute(db);
}

interface LockedCatalogProduct {
  readonly id: string;
  readonly status: ProductSummary['status'];
  readonly publicationStatus: ProductSummary['publicationStatus'];
  readonly version: number;
}

interface CatalogVariantIntegrityIssue {
  readonly id: string;
  readonly sku: string;
  readonly title: string | null;
}

interface CatalogProductVariantIntegrity {
  readonly activeVariantCount: number;
  readonly invalidVariantCount: number;
  readonly invalidVariants: readonly CatalogVariantIntegrityIssue[];
}

async function lockCatalogProduct(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  productId: string,
): Promise<LockedCatalogProduct | undefined> {
  const result = await sql<{
    id: string;
    status: ProductSummary['status'];
    publication_status: ProductSummary['publicationStatus'];
    version: string;
  }>`select id::text,status,publication_status,version::text from catalog.products
    where organization_id=${organizationId} and id=${productId}::uuid for update`.execute(db);
  const product = result.rows[0];
  return product
    ? {
        id: product.id,
        status: product.status,
        publicationStatus: product.publication_status,
        version: Number(product.version),
      }
    : undefined;
}

/**
 * Canonical structural rule for active Variants. A valid combination has exactly one link for
 * every active option axis, no link to archived or foreign option structure, and a signature that
 * represents those links. Archived Variants remain untouched as historical records.
 */
async function getCatalogProductVariantIntegrity(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  productId: string,
): Promise<CatalogProductVariantIntegrity> {
  const result = await sql<{
    active_variant_count: string;
    invalid_variant_count: string;
    invalid_variants: CatalogVariantIntegrityIssue[];
  }>`
    with active_variants as (
      select variant.id,variant.sku,variant.title,
        ${catalogVariantIsStructurallyValid({
          organizationId: sql.ref('variant.organization_id'),
          productId: sql.ref('variant.product_id'),
          variantId: sql.ref('variant.id'),
          optionSignature: sql.ref('variant.option_signature'),
        })} as structurally_valid
      from catalog.product_variants variant
      where variant.organization_id=${organizationId} and variant.product_id=${productId}::uuid
        and variant.status='ACTIVE'
    )
    select count(*)::text as active_variant_count,
      count(*) filter(where not structurally_valid)::text as invalid_variant_count,
      coalesce(
        jsonb_agg(jsonb_build_object('id',id,'sku',sku,'title',title) order by sku,id)
          filter(where not structurally_valid),
        '[]'::jsonb
      ) as invalid_variants
    from active_variants
  `.execute(db);
  const integrity = result.rows[0];
  return {
    activeVariantCount: Number(integrity?.active_variant_count ?? 0),
    invalidVariantCount: Number(integrity?.invalid_variant_count ?? 0),
    invalidVariants: integrity?.invalid_variants ?? [],
  };
}

async function assertPublishedProductVariantIntegrity(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  product: LockedCatalogProduct,
): Promise<void> {
  if (product.publicationStatus !== 'PUBLISHED') return;
  const integrity = await getCatalogProductVariantIntegrity(db, organizationId, product.id);
  if (integrity.activeVariantCount > 0 && integrity.invalidVariantCount === 0) return;
  throw new CatalogDomainError(
    'PUBLISHED_VARIANT_INTEGRITY',
    integrity.activeVariantCount === 0
      ? 'A published Product must keep at least one active Variant. Unpublish the Product before archiving its final active Variant.'
      : `${integrity.invalidVariantCount} active Variant${integrity.invalidVariantCount === 1 ? '' : 's'} no longer match the Product's active options. Unpublish the Product, repair or archive the affected Variants, then publish again.`,
    {
      recoveryAction: 'UNPUBLISH_AND_RECONFIGURE',
      activeVariantCount: integrity.activeVariantCount,
      affectedVariantCount: integrity.invalidVariantCount,
      affectedVariants: integrity.invalidVariants.slice(0, 20),
    },
  );
}

async function listActiveVariantsUsingOptionStructure(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    productId: string;
    axisId: string;
    valueId?: string;
  },
): Promise<{ total: number; variants: readonly CatalogVariantIntegrityIssue[] }> {
  const result = await sql<{
    id: string;
    sku: string;
    title: string | null;
    total: string;
  }>`select variant.id::text,variant.sku,variant.title,count(*) over()::text as total
    from catalog.product_variants variant
    join catalog.variant_option_values link
      on link.organization_id=variant.organization_id and link.variant_id=variant.id
    where variant.organization_id=${input.organizationId} and variant.product_id=${input.productId}::uuid
      and variant.status='ACTIVE' and link.option_axis_id=${input.axisId}::uuid
      and (${input.valueId ?? null}::uuid is null or link.option_value_id=${input.valueId ?? null}::uuid)
    order by variant.sku,variant.id limit 20`.execute(db);
  return {
    total: Number(result.rows[0]?.total ?? 0),
    variants: result.rows.map(({ id, sku, title }) => ({ id, sku, title })),
  };
}

function optionStructureInUseError(
  kind: 'option' | 'option value',
  label: string,
  affected: { total: number; variants: readonly CatalogVariantIntegrityIssue[] },
): CatalogDomainError {
  const requiresUnpublish = kind === 'option';
  return new CatalogDomainError(
    'OPTION_STRUCTURE_IN_USE',
    requiresUnpublish
      ? `${label} cannot be archived while the Product is published because ${affected.total} active Variant${affected.total === 1 ? '' : 's'} use this option. Unpublish the Product, update its option structure and Variants, then publish again after readiness passes.`
      : `${label} cannot be archived because ${affected.total} active Variant${affected.total === 1 ? '' : 's'} use this option value. Archive or reconfigure the affected Variants first. If every active Variant must change, unpublish the Product before rebuilding it.`,
    {
      recoveryAction: requiresUnpublish
        ? 'UNPUBLISH_AND_RECONFIGURE'
        : 'RESOLVE_ACTIVE_VARIANTS_OR_UNPUBLISH',
      affectedVariantCount: affected.total,
      affectedVariants: affected.variants,
    },
  );
}

function asProduct(row: {
  display_reference?: string | null;
  id: string;
  handle: string;
  title: string;
  status: ProductSummary['status'];
  publication_status: ProductSummary['publicationStatus'];
  version: string;
  product_type_name?: string;
  variant_count?: string;
  sku_preview?: string | null;
  updated_at?: string;
}): ProductSummary {
  return {
    id: row.id,
    ...(row.display_reference === undefined ? {} : { displayReference: row.display_reference }),
    handle: row.handle,
    title: row.title,
    status: row.status,
    publicationStatus: row.publication_status,
    version: Number(row.version),
    ...(row.product_type_name === undefined ? {} : { productTypeName: row.product_type_name }),
    ...(row.variant_count === undefined ? {} : { variantCount: Number(row.variant_count) }),
    ...(row.sku_preview === undefined ? {} : { skuPreview: row.sku_preview }),
    ...(row.updated_at === undefined ? {} : { updatedAt: row.updated_at }),
  };
}

async function getCatalogProductFacts(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  productId: string,
): Promise<CatalogProductFacts | undefined> {
  const result = await sql<{
    title: string;
    description: string | null;
    publication_status: ProductSummary['publicationStatus'];
    product_type_active: boolean;
    default_currency: string;
    required_attribute_missing_count: string;
    priced_variant_count: string;
    public_media_count: string;
    available_variant_count: string;
    category_count: string;
    has_visual_axis: boolean;
    visual_primary_value_count: string;
    visual_primary_media_count: string;
    shared_gallery_media_count: string;
  }>`
    select product.title,product.description,product.publication_status,
      (product_type.status='ACTIVE') as product_type_active,
      organization.default_currency,
      (select count(*)::text
        from catalog.product_type_attributes required
        join catalog.attribute_definitions definition
          on definition.id=required.attribute_definition_id
          and definition.organization_id=product.organization_id
          and definition.status='ACTIVE'
        left join catalog.product_attribute_values value
          on value.organization_id=product.organization_id
          and value.product_id=product.id
          and value.attribute_definition_id=required.attribute_definition_id
        where required.organization_id=product.organization_id
          and required.product_type_id=product.product_type_id
          and required.is_required and definition.scope='PRODUCT' and value.id is null
      ) as required_attribute_missing_count,
      (select count(*)::text
        from catalog.product_variants variant
        where variant.organization_id=product.organization_id
          and variant.product_id=product.id and variant.status='ACTIVE'
          and exists (select 1 from pricing.price_definitions price
            where price.organization_id=product.organization_id
              and price.variant_id=variant.id
              and price.currency_code=organization.default_currency
              and price.status='ACTIVE' and price.effective_from<=now()
              and (price.effective_to is null or price.effective_to>now()))
      ) as priced_variant_count,
      (select count(*)::text
        from catalog.product_media product_media
        join media.media_assets asset
          on asset.id=product_media.asset_id
          and asset.organization_id=product_media.organization_id
        where product_media.organization_id=product.organization_id
          and product_media.product_id=product.id
          and asset.status in ('READY','ARCHIVED') and asset.visibility_class='PUBLIC'
      ) as public_media_count,
      (select count(*)::text
        from catalog.product_variants variant
        where variant.organization_id=product.organization_id
          and variant.product_id=product.id and variant.status='ACTIVE'
          and exists (select 1
            from inventory.inventory_items item
            join inventory.inventory_levels level
              on level.inventory_item_id=item.id and level.organization_id=item.organization_id
            where item.organization_id=product.organization_id and item.variant_id=variant.id
              and level.sellable_quantity-level.reserved_quantity>0)
      ) as available_variant_count,
      (select count(*)::text from catalog.product_categories product_category
        join catalog.categories category
          on category.id=product_category.category_id
          and category.organization_id=product_category.organization_id
        where product_category.organization_id=product.organization_id
          and product_category.product_id=product.id and category.status='ACTIVE'
      ) as category_count,
      (select exists (
        select 1 from catalog.product_option_axes axis
        where axis.organization_id = product.organization_id
          and axis.product_id = product.id
          and axis.status = 'ACTIVE'
          and axis.is_visual
      )) as has_visual_axis,
      (select count(*)::text
        from catalog.product_option_values val
        join catalog.product_option_axes axis
          on axis.id = val.option_axis_id
          and axis.organization_id = val.organization_id
        where val.organization_id = product.organization_id
          and val.product_id = product.id
          and axis.status = 'ACTIVE'
          and axis.is_visual
          and val.status = 'ACTIVE'
          and val.is_primary
      ) as visual_primary_value_count,
      (select count(*)::text
        from catalog.product_media product_media
        join media.media_assets asset
          on asset.id = product_media.asset_id
          and asset.organization_id = product_media.organization_id
        join catalog.product_option_values val
          on val.id = product_media.option_value_id
          and val.organization_id = product_media.organization_id
        join catalog.product_option_axes axis
          on axis.id = val.option_axis_id
          and axis.organization_id = val.organization_id
        where product_media.organization_id = product.organization_id
          and product_media.product_id = product.id
          and axis.status = 'ACTIVE'
          and axis.is_visual
          and val.status = 'ACTIVE'
          and val.is_primary
          and asset.status in ('READY','ARCHIVED')
          and asset.visibility_class = 'PUBLIC'
      ) as visual_primary_media_count,
      (select count(*)::text
        from catalog.product_media product_media
        join media.media_assets asset
          on asset.id = product_media.asset_id
          and asset.organization_id = product_media.organization_id
        where product_media.organization_id = product.organization_id
          and product_media.product_id = product.id
          and product_media.variant_id is null
          and product_media.option_value_id is null
          and product_media.role in ('GALLERY', 'THUMBNAIL', 'COLOR_GALLERY')
          and asset.status in ('READY','ARCHIVED')
          and asset.visibility_class = 'PUBLIC'
      ) as shared_gallery_media_count
    from catalog.products product
    join platform.organizations organization on organization.id=product.organization_id
    join catalog.product_types product_type
      on product_type.id=product.product_type_id
      and product_type.organization_id=product.organization_id
    where product.organization_id=${organizationId} and product.id=${productId}::uuid
  `.execute(db);
  const row = result.rows[0];
  if (!row) return undefined;
  const variantIntegrity = await getCatalogProductVariantIntegrity(db, organizationId, productId);
  return {
    title: row.product_type_active ? row.title : '',
    description: row.description,
    publicationStatus: row.publication_status,
    defaultCurrency: row.default_currency,
    activeVariantCount: variantIntegrity.activeVariantCount,
    requiredAttributeMissingCount: Number(row.required_attribute_missing_count),
    incompleteVariantCount: variantIntegrity.invalidVariantCount,
    pricedVariantCount: Number(row.priced_variant_count),
    publicMediaCount: Number(row.public_media_count),
    availableVariantCount: Number(row.available_variant_count),
    categoryCount: Number(row.category_count),
    hasVisualAxis: Boolean(row.has_visual_axis),
    visualPrimaryValueCount: Number(row.visual_primary_value_count),
    visualPrimaryMediaCount: Number(row.visual_primary_media_count),
    sharedGalleryMediaCount: Number(row.shared_gallery_media_count),
  };
}

function readinessFromFacts(facts: CatalogProductFacts): {
  readiness: CatalogProductReadiness;
  operationalSignals: CatalogProductOperationalSignals;
} {
  const checks: CatalogReadinessCheck[] = [
    {
      code: 'IDENTITY',
      label: 'Product identity',
      state: facts.title.trim() ? 'PASS' : 'BLOCKER',
      message: facts.title.trim()
        ? 'The Product has a valid title and active Product Type.'
        : 'Choose an active Product Type and provide a Product title.',
      actionHref: '#overview',
    },
    {
      code: 'ACTIVE_VARIANT',
      label: 'Sellable Variant',
      state: facts.activeVariantCount > 0 ? 'PASS' : 'BLOCKER',
      message:
        facts.activeVariantCount > 0
          ? `${facts.activeVariantCount} active Variant${facts.activeVariantCount === 1 ? '' : 's'} configured.`
          : 'Create at least one active sellable Variant before publishing.',
      actionHref: '#variants',
    },
    {
      code: 'REQUIRED_ATTRIBUTES',
      label: 'Required attributes',
      state: facts.requiredAttributeMissingCount === 0 ? 'PASS' : 'BLOCKER',
      message:
        facts.requiredAttributeMissingCount === 0
          ? 'All required Product attributes are complete.'
          : `${facts.requiredAttributeMissingCount} required Product attribute${facts.requiredAttributeMissingCount === 1 ? ' is' : 's are'} missing.`,
      actionHref: '#organization',
    },
    {
      code: 'OPTION_COMBINATIONS',
      label: 'Variant combinations',
      state: facts.incompleteVariantCount === 0 ? 'PASS' : 'BLOCKER',
      message:
        facts.incompleteVariantCount === 0
          ? 'Active Variants use exactly one active value from every active option.'
          : `${facts.incompleteVariantCount} active Variant${facts.incompleteVariantCount === 1 ? ' has' : 's have'} an invalid option combination. Repair or archive affected Variants before publishing.`,
      actionHref: '#variants',
    },
    {
      code: 'CURRENT_PRICE',
      label: `Current ${facts.defaultCurrency} price`,
      state:
        facts.activeVariantCount > 0 && facts.pricedVariantCount === facts.activeVariantCount
          ? 'PASS'
          : 'WARNING',
      message:
        facts.activeVariantCount > 0 && facts.pricedVariantCount === facts.activeVariantCount
          ? 'Every active Variant has a current selling price.'
          : `${Math.max(facts.activeVariantCount - facts.pricedVariantCount, 0)} active Variant${facts.activeVariantCount - facts.pricedVariantCount === 1 ? '' : 's'} need${facts.activeVariantCount - facts.pricedVariantCount === 1 ? 's' : ''} a current price.`,
      actionHref: '/pricing',
    },
    {
      code: 'PUBLIC_MEDIA',
      label: 'Primary presentation media',
      state: (() => {
        if (facts.hasVisualAxis) {
          if (facts.visualPrimaryValueCount !== 1) return 'BLOCKER';
          return facts.visualPrimaryMediaCount > 0 ? 'PASS' : 'WARNING';
        }
        return facts.sharedGalleryMediaCount > 0 ? 'PASS' : 'WARNING';
      })(),
      message: (() => {
        if (facts.hasVisualAxis) {
          if (facts.visualPrimaryValueCount === 0) {
            return 'Select a primary option value for the visual presentation axis.';
          }
          if (facts.visualPrimaryValueCount > 1) {
            return 'Only one option value on the visual presentation axis may be primary.';
          }
          return facts.visualPrimaryMediaCount > 0
            ? 'Primary visual presentation value has public media attached.'
            : 'Primary visual presentation value has no public media attached yet.';
        }
        return facts.sharedGalleryMediaCount > 0
          ? 'Shared product gallery has public media attached.'
          : 'Product shared gallery has no public media attached yet.';
      })(),
      actionHref: '/media',
    },
    {
      code: 'CATEGORY',
      label: 'Active category',
      state: facts.categoryCount > 0 ? 'PASS' : 'WARNING',
      message:
        facts.categoryCount > 0
          ? `${facts.categoryCount} active categor${facts.categoryCount === 1 ? 'y' : 'ies'} assigned.`
          : 'Assign an active category so customers can browse to this Product.',
      actionHref: '#organization',
    },
    {
      code: 'AVAILABLE_INVENTORY',
      label: 'Available inventory',
      state: facts.availableVariantCount > 0 ? 'PASS' : 'WARNING',
      message:
        facts.availableVariantCount > 0
          ? `${facts.availableVariantCount} active Variant${facts.availableVariantCount === 1 ? ' is' : 's are'} currently available to sell.`
          : 'No active Variant is currently available to sell. Publication may still be intentional.',
      actionHref: '/inventory/stock',
    },
    {
      code: 'DESCRIPTION',
      label: 'Customer description',
      state: facts.description?.trim() ? 'PASS' : 'WARNING',
      message: facts.description?.trim()
        ? 'A customer-facing Product description is present.'
        : 'Add a useful customer-facing description before merchandising this Product.',
      actionHref: '#overview',
    },
  ];
  const blockerCount = checks.filter((check) => check.state === 'BLOCKER').length;
  const warningCount = checks.filter((check) => check.state === 'WARNING').length;
  const state: CatalogReadinessState =
    facts.publicationStatus === 'PUBLISHED'
      ? blockerCount > 0 || warningCount > 0
        ? 'ATTENTION'
        : 'PUBLISHED'
      : blockerCount > 0
        ? 'BLOCKED'
        : 'READY';
  return {
    readiness: {
      state,
      canPublish: blockerCount === 0,
      blockerCount,
      warningCount,
      checks,
    },
    operationalSignals: {
      defaultCurrency: facts.defaultCurrency,
      activeVariantCount: facts.activeVariantCount,
      pricedVariantCount: facts.pricedVariantCount,
      publicMediaCount: facts.publicMediaCount,
      availableVariantCount: facts.availableVariantCount,
      categoryCount: facts.categoryCount,
    },
  };
}

export async function getCatalogProductReadiness(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  productId: string,
): Promise<
  | {
      readiness: CatalogProductReadiness;
      operationalSignals: CatalogProductOperationalSignals;
    }
  | undefined
> {
  const facts = await getCatalogProductFacts(db, organizationId, productId);
  return facts ? readinessFromFacts(facts) : undefined;
}

export async function createCatalogProduct(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    productTypeId: string;
    title: string;
    handle: string;
    description?: string;
    categoryIds?: readonly string[];
    primaryCategoryId?: string;
    tagIds?: readonly string[];
    occasionIds?: readonly string[];
    collectionIds?: readonly string[];
    sizeSystemId?: string | null;
    sizeGuideId?: string | null;
    sizingGuideSource?: 'CATEGORY' | 'DIRECT' | 'NONE';
    noGuideReason?: string | null;
    attributes?: readonly { attributeDefinitionId: string; value: string | boolean | null }[];
    shipping?: {
      weight?: { value: string; unit: 'G' | 'KG' | 'OZ' | 'LB' } | null;
      dimensions?: {
        length: string;
        width: string;
        height: string;
        unit: 'MM' | 'CM' | 'IN';
      } | null;
    } | null;
    inventoryPolicy?: 'DENY' | 'CONTINUE';
    shippingProfile?: 'STANDARD' | 'FRAGILE' | 'HEAVY';
    initialVariant?: {
      sku: string;
      barcode?: string | null;
      priceAmount?: string;
      compareAtAmount?: string | null;
      currency?: string;
      estimatedCostAmount?: string | null;
      initialStock?: readonly {
        locationId: string;
        quantity: number;
      }[];
      weight?: { value: string; unit: 'G' | 'KG' | 'OZ' | 'LB' } | null;
      dimensions?: {
        length: string;
        width: string;
        height: string;
        unit: 'MM' | 'CM' | 'IN';
      } | null;
    };
    options?: readonly {
      clientRef?: string;
      code?: string;
      name: string;
      position?: number;
      isVisual?: boolean;
      values: readonly {
        clientRef?: string;
        code?: string;
        displayValue: string;
        position?: number;
        colorId?: string | null;
        sizeDefinitionId?: string | null;
        isPrimary?: boolean;
      }[];
    }[];
    variants?: readonly {
      clientRef?: string;
      sku: string;
      status?: 'ACTIVE' | 'ARCHIVED';
      title?: string | null;
      barcode?: string | null;
      barcodeSymbology?: 'EAN13' | 'CODE128' | 'UPCA' | null;
      inventoryPolicy?: 'DENY' | 'CONTINUE' | null;
      reorderPoint?: number | null;
      optionValueRefs?: readonly string[];
      optionValueIds?: readonly string[];
      optionSelections?: readonly {
        axisName: string;
        valueDisplay: string;
      }[];
      priceAmount?: string | null;
      compareAtAmount?: string | null;
      currency?: string;
      estimatedCostAmount?: string | null;
      initialStock?: readonly {
        locationId: string;
        quantity: number;
      }[];
      weight?: { value: string; unit: 'G' | 'KG' | 'OZ' | 'LB' } | null;
      dimensions?: {
        length: string;
        width: string;
        height: string;
        unit: 'MM' | 'CM' | 'IN';
      } | null;
      primaryColorId?: string | null;
      associatedColorIds?: readonly string[];
    }[];
    media?: readonly {
      assetId: string;
      optionValueRef?: string | null;
      variantRef?: string | null;
      role: 'GALLERY' | 'THUMBNAIL' | 'COLOR_GALLERY' | 'SIZE_DIAGRAM';
      altTextOverride?: string | null;
      isPrimary?: boolean;
      position?: number;
    }[];
    seoTitle?: string | null;
    seoDescription?: string | null;
  },
): Promise<ProductSummary> {
  return withCatalogTransaction(db, async (transaction) => {
    const productType = await sql<{ id: string }>`
      select id from catalog.product_types where id = ${input.productTypeId} and organization_id = ${input.organizationId} and status = 'ACTIVE'
    `.execute(transaction);
    if (!productType.rows[0])
      throw new CatalogDomainError('VALIDATION_FAILED', 'Product type is not available.');
    const categoryIds = [...new Set(input.categoryIds ?? [])];
    const tagIds = [...new Set(input.tagIds ?? [])];
    const occasionIds = [...new Set(input.occasionIds ?? [])];
    const collectionIds = [...new Set(input.collectionIds ?? [])];
    if (input.primaryCategoryId && !categoryIds.includes(input.primaryCategoryId))
      throw new CatalogDomainError(
        'VALIDATION_FAILED',
        'The primary Category must also be assigned to the Product.',
      );
    if (categoryIds.length > 0) {
      const categories = await sql<{ id: string }>`with recursive lineage as (
        select selected.id category_id,category.id ancestor_id,category.parent_category_id,category.status
        from unnest(${categoryIds}::uuid[]) selected(id)
        join catalog.categories category on category.id=selected.id
          and category.organization_id=${input.organizationId}
        union all
        select lineage.category_id,parent.id,parent.parent_category_id,parent.status
        from lineage join catalog.categories parent on parent.id=lineage.parent_category_id
          and parent.organization_id=${input.organizationId}
      ) select category_id::text id from lineage group by category_id
        having bool_and(status='ACTIVE')`.execute(transaction);
      if (categories.rows.length !== categoryIds.length)
        throw new CatalogDomainError(
          'VALIDATION_FAILED',
          'Every assigned Category and its parent path must be active.',
        );
    }
    for (const [table, ids] of [
      ['tags', tagIds],
      ['occasions', occasionIds],
    ] as const) {
      if (ids.length === 0) continue;
      const source = table === 'tags' ? sql`catalog.tags` : sql`catalog.occasions`;
      const available = await sql<{ id: string }>`select id::text from ${source}
        where organization_id=${input.organizationId} and status='ACTIVE'
          and id=any(${ids}::uuid[])`.execute(transaction);
      if (available.rows.length !== ids.length)
        throw new CatalogDomainError(
          'VALIDATION_FAILED',
          `Every selected ${table.slice(0, -1)} must be active.`,
        );
    }

    const baseWeightVal = input.shipping?.weight?.value
      ? Number(input.shipping.weight.value)
      : null;
    const baseWeightUnit =
      baseWeightVal && input.shipping?.weight?.unit ? input.shipping.weight.unit : null;
    const baseLenVal = input.shipping?.dimensions?.length
      ? Number(input.shipping.dimensions.length)
      : null;
    const baseWidthVal = input.shipping?.dimensions?.width
      ? Number(input.shipping.dimensions.width)
      : null;
    const baseHeightVal = input.shipping?.dimensions?.height
      ? Number(input.shipping.dimensions.height)
      : null;
    const baseDimUnit =
      baseLenVal && baseWidthVal && baseHeightVal && input.shipping?.dimensions?.unit
        ? input.shipping.dimensions.unit
        : null;

    const created = await sql<{
      id: string;
      handle: string;
      title: string;
      status: ProductSummary['status'];
      publication_status: ProductSummary['publicationStatus'];
      version: string;
    }>`
      insert into catalog.products
        (organization_id,product_type_id,handle,title,description,primary_category_id,seo_title,seo_description,
         weight_value,weight_unit,length_value,width_value,height_value,dimension_unit,inventory_policy,shipping_profile)
      values (${input.organizationId},${input.productTypeId},${input.handle},${input.title},
        ${input.description ?? null},${input.primaryCategoryId ?? null}::uuid,
        ${input.seoTitle ?? null},${input.seoDescription ?? null},
        ${baseWeightVal},${baseWeightUnit},
        ${baseLenVal},${baseWidthVal},${baseHeightVal},${baseDimUnit},
        ${input.inventoryPolicy ?? 'DENY'},${input.shippingProfile ?? 'STANDARD'})
      returning id, handle, title, status, publication_status, version::text
    `.execute(transaction);
    const product = created.rows[0];
    if (!product) throw new Error('Product creation did not return a product.');
    for (const categoryId of categoryIds)
      await sql`insert into catalog.product_categories (organization_id,product_id,category_id)
        values (${input.organizationId},${product.id},${categoryId})`.execute(transaction);
    for (const tagId of tagIds)
      await sql`insert into catalog.product_tags (organization_id,product_id,tag_id)
        values (${input.organizationId},${product.id},${tagId})`.execute(transaction);
    for (const occasionId of occasionIds)
      await sql`insert into catalog.product_occasions (organization_id,product_id,occasion_id)
        values (${input.organizationId},${product.id},${occasionId})`.execute(transaction);
    await assignProductCollections(transaction, { ...input, productId: product.id, collectionIds });

    if (input.sizeSystemId) {
      const sizingGuideSource = input.sizeGuideId
        ? 'DIRECT'
        : (input.sizingGuideSource ?? 'CATEGORY');
      if (sizingGuideSource === 'NONE' && !input.noGuideReason?.trim()) {
        throw new CatalogDomainError(
          'VALIDATION_FAILED',
          'Explain why this sized Product intentionally has no customer guide.',
        );
      }
      if (input.sizeGuideId) {
        const guide = await sql<{ size_system_id: string | null; sizing_domain_id: string }>`
          select size_system_id::text, sizing_domain_id::text from sizing.size_guides
          where organization_id=${input.organizationId} and id=${input.sizeGuideId}::uuid
            and status='ACTIVE' and current_published_revision_id is not null
        `.execute(transaction);
        const guideRow = guide.rows[0];
        const selectedSystem = await sql<{ sizing_domain_id: string }>`
          select sizing_domain_id::text from sizing.size_systems
          where organization_id=${input.organizationId} and id=${input.sizeSystemId}::uuid and status='ACTIVE'
        `.execute(transaction);
        if (
          !guideRow ||
          !selectedSystem.rows[0] ||
          (guideRow.size_system_id !== null && guideRow.size_system_id !== input.sizeSystemId) ||
          guideRow.sizing_domain_id !== selectedSystem.rows[0].sizing_domain_id
        ) {
          throw new CatalogDomainError(
            'VALIDATION_FAILED',
            'Selected published size guide is not compatible with the Product size system.',
          );
        }
      }
      await sql`
        insert into sizing.product_size_configurations (
          organization_id, product_id, size_system_id, size_guide_id,
          guide_outcome, no_guide_reason, assignment_origin,
          assigned_by_actor_id, assigned_at, status
        )
        values (
          ${input.organizationId}, ${product.id}::uuid, ${input.sizeSystemId}::uuid,
          ${input.sizeGuideId ?? null}::uuid,
          ${sizingGuideSource === 'DIRECT' ? 'DIRECT' : sizingGuideSource === 'NONE' ? 'NONE' : 'INHERIT'},
          ${sizingGuideSource === 'NONE' ? input.noGuideReason!.trim() : null},
          ${sizingGuideSource === 'DIRECT' ? 'MANUAL' : null},
          ${sizingGuideSource === 'DIRECT' ? input.actorId : null}::uuid,
          ${sizingGuideSource === 'DIRECT' ? sql`now()` : null},
          'ACTIVE'
        )
      `.execute(transaction);
    }

    // Validate the complete Product-level definition set even when no values were supplied.
    {
      const definitions = await sql<{
        id: string;
        name: string;
        value_type: CatalogProductAttribute['valueType'];
        is_required: boolean;
        reference_option_ids: string[];
      }>`
        select definition.id::text,definition.name,definition.value_type,binding.is_required,
          array(select option.id::text from catalog.attribute_reference_options option
            where option.organization_id=product.organization_id
              and option.attribute_definition_id=definition.id
              and option.status='ACTIVE') as reference_option_ids
        from catalog.products product
        join catalog.product_type_attributes binding
          on binding.organization_id=product.organization_id
          and binding.product_type_id=product.product_type_id
        join catalog.attribute_definitions definition
          on definition.id=binding.attribute_definition_id
          and definition.organization_id=product.organization_id
          and definition.scope='PRODUCT' and definition.status='ACTIVE'
        where product.organization_id=${input.organizationId} and product.id=${product.id}::uuid
      `.execute(transaction);
      const byId = new Map(definitions.rows.map((def) => [def.id, def]));
      const supplied = new Map<string, string | boolean | null>();
      for (const entry of input.attributes ?? []) {
        const isUnset =
          entry.value === null ||
          (typeof entry.value === 'string' && entry.value.trim().length === 0);
        if (!byId.has(entry.attributeDefinitionId) && isUnset) continue;
        if (supplied.has(entry.attributeDefinitionId))
          throw new CatalogDomainError('VALIDATION_FAILED', 'Provide each Product attribute once.');
        if (!byId.has(entry.attributeDefinitionId))
          throw new CatalogDomainError(
            'VALIDATION_FAILED',
            'An attribute is not active for this Product Type.',
          );
        supplied.set(entry.attributeDefinitionId, entry.value);
      }
      const normalized = definitions.rows.map((definition) => {
        const value = normalizedAttributeValue(definition, supplied.get(definition.id) ?? null);
        if (
          definition.value_type === 'REFERENCE' &&
          value !== undefined &&
          !definition.reference_option_ids.includes(String(value.value))
        )
          throw new CatalogDomainError(
            'VALIDATION_FAILED',
            `${definition.name} selection is not available for this tenant attribute.`,
          );
        return { definition, value };
      });
      const missing = normalized.filter(
        (entry) => entry.definition.is_required && entry.value === undefined,
      );
      if (missing.length > 0)
        throw new CatalogDomainError(
          'VALIDATION_FAILED',
          `Complete required attribute${missing.length === 1 ? '' : 's'}: ${missing.map((entry) => entry.definition.name).join(', ')}.`,
        );
      for (const entry of normalized) {
        if (entry.value === undefined) continue;
        if (entry.value.column === 'value_reference_id') {
          await sql`
            insert into catalog.product_attribute_values
              (organization_id,product_id,attribute_definition_id,value_reference_id)
            values (${input.organizationId},${product.id}::uuid,
              ${entry.definition.id}::uuid,${entry.value.value}::uuid)
          `.execute(transaction);
        } else {
          await sql`
            insert into catalog.product_attribute_values
              (organization_id,product_id,attribute_definition_id,${sql.raw(entry.value.column)})
            values (${input.organizationId},${product.id}::uuid,${entry.definition.id}::uuid,${entry.value.value})
          `.execute(transaction);
        }
      }
    }

    const createdValuesByRef = new Map<string, { id: string; axisId: string }>();
    const createdValuesByKey = new Map<string, { id: string; axisId: string }>();
    const createdValuesById = new Map<string, { id: string; axisId: string }>();
    const createdVariantsByRef = new Map<string, string>();

    if (input.options && input.options.length > 0) {
      const visualAxesCount = input.options.filter((axis) => axis.isVisual).length;
      if (visualAxesCount > 1) {
        throw new CatalogDomainError(
          'VALIDATION_FAILED',
          'At most one option axis may be designated as visual.',
        );
      }

      for (const [axisIdx, axis] of input.options.entries()) {
        if (axis.isVisual) {
          const primaryValuesCount = axis.values.filter((val) => val.isPrimary).length;
          if (primaryValuesCount > 1) {
            throw new CatalogDomainError(
              'VALIDATION_FAILED',
              'A visual option axis can have at most one primary presentation value.',
            );
          }
        } else {
          const primaryOnNonVisual = axis.values.some((val) => val.isPrimary);
          if (primaryOnNonVisual) {
            throw new CatalogDomainError(
              'VALIDATION_FAILED',
              'Only values on a visual option axis can be designated as primary.',
            );
          }
        }

        const rawCode = (axis.code || axis.name)
          .toLowerCase()
          .trim()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '');
        const axisCode = rawCode || `opt-${axisIdx + 1}`;
        const axisResult = await sql<{ id: string }>`
          insert into catalog.product_option_axes (organization_id, product_id, code, name, is_visual, position)
          values (${input.organizationId}, ${product.id}::uuid, ${axisCode}, ${axis.name.trim()}, ${axis.isVisual ?? false}, ${axis.position ?? axisIdx})
          returning id::text
        `.execute(transaction);
        const axisId = axisResult.rows[0]?.id;
        if (!axisId) continue;

        for (const [valIdx, val] of axis.values.entries()) {
          const rawValCode = (val.code || val.displayValue)
            .toLowerCase()
            .trim()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '');
          const valCode = rawValCode || `val-${valIdx + 1}`;
          const valResult = await sql<{ id: string }>`
            insert into catalog.product_option_values (
              organization_id, product_id, option_axis_id, code, display_value, is_primary, position, color_id, size_definition_id
            ) values (
              ${input.organizationId}, ${product.id}::uuid, ${axisId}::uuid, ${valCode}, ${val.displayValue.trim()},
              ${val.isPrimary ?? false}, ${val.position ?? valIdx}, ${val.colorId ?? null}::uuid, ${val.sizeDefinitionId ?? null}::uuid
            ) returning id::text
          `.execute(transaction);
          const valId = valResult.rows[0]?.id;
          if (valId) {
            if (val.clientRef) {
              createdValuesByRef.set(val.clientRef, { id: valId, axisId });
            }
            createdValuesByKey.set(
              `${axis.name.toLowerCase().trim()}:::${val.displayValue.toLowerCase().trim()}`,
              { id: valId, axisId },
            );
            createdValuesById.set(valId, { id: valId, axisId });
          }
        }
      }
    }

    if (input.variants && input.variants.length > 0) {
      for (const v of input.variants) {
        const normalizedSku = v.sku.trim().toUpperCase();
        if (!normalizedSku) continue;

        const matchedValues: { axisId: string; valueId: string }[] = [];
        const optValueRefs = v.optionValueIds ?? v.optionValueRefs;
        if (optValueRefs && optValueRefs.length > 0) {
          for (const ref of optValueRefs) {
            const match = createdValuesByRef.get(ref) ?? createdValuesById.get(ref);
            if (!match) {
              throw new CatalogDomainError(
                'VALIDATION_FAILED',
                `Option value reference '${ref}' could not be resolved.`,
              );
            }
            matchedValues.push({ axisId: match.axisId, valueId: match.id });
          }
        } else if (v.optionSelections) {
          for (const sel of v.optionSelections) {
            const key = `${sel.axisName.toLowerCase().trim()}:::${sel.valueDisplay.toLowerCase().trim()}`;
            const match = createdValuesByKey.get(key);
            if (match) {
              matchedValues.push({ axisId: match.axisId, valueId: match.id });
            }
          }
        }

        const optIds = matchedValues.map((m) => m.valueId);
        const signature = optIds.length > 0 ? [...optIds].sort().join(':') : 'default';

        const weightVal = v.weight?.value ? Number(v.weight.value) : null;
        const weightUnit = weightVal && v.weight?.unit ? v.weight.unit : null;
        const lenVal = v.dimensions?.length ? Number(v.dimensions.length) : null;
        const widthVal = v.dimensions?.width ? Number(v.dimensions.width) : null;
        const heightVal = v.dimensions?.height ? Number(v.dimensions.height) : null;
        const dimUnit =
          lenVal && widthVal && heightVal && v.dimensions?.unit ? v.dimensions.unit : null;
        const estimatedCost = v.estimatedCostAmount ? Number(v.estimatedCostAmount) : null;

        const variantResult = await sql<{ id: string }>`
            insert into catalog.product_variants (
              organization_id, product_id, title, sku, sku_normalized, barcode, barcode_symbology,
              inventory_policy, reorder_point, option_signature,
              weight_value, weight_unit, length_value, width_value, height_value, dimension_unit,
              estimated_cost_amount, status
            ) values (
              ${input.organizationId}, ${product.id}::uuid, ${v.title?.trim() || null}, ${v.sku.trim()},
              ${normalizedSku}, ${v.barcode?.trim() || null}, ${v.barcodeSymbology ?? null},
              ${v.inventoryPolicy ?? null}, ${v.reorderPoint ?? null}, ${signature},
              ${weightVal}, ${weightUnit},
              ${lenVal}, ${widthVal}, ${heightVal}, ${dimUnit},
              ${estimatedCost}, ${v.status ?? 'ACTIVE'}
            ) returning id::text
          `.execute(transaction);
        const variantId = variantResult.rows[0]?.id;
        if (!variantId) continue;

        if (v.clientRef) {
          createdVariantsByRef.set(v.clientRef, variantId);
        }

        for (const item of matchedValues) {
          await sql`
              insert into catalog.variant_option_values (organization_id, variant_id, option_axis_id, option_value_id)
              values (${input.organizationId}, ${variantId}::uuid, ${item.axisId}::uuid, ${item.valueId}::uuid)
            `.execute(transaction);
        }

        if (v.primaryColorId) {
          await sql`
              insert into catalog.variant_colors (organization_id, variant_id, color_id, role, position)
              values (${input.organizationId}, ${variantId}::uuid, ${v.primaryColorId}::uuid, 'PRIMARY', 0)
            `.execute(transaction);
        }

        for (const [pos, colorId] of (v.associatedColorIds ?? []).entries()) {
          await sql`
              insert into catalog.variant_colors (organization_id, variant_id, color_id, role, position)
              values (${input.organizationId}, ${variantId}::uuid, ${colorId}::uuid, 'ASSOCIATED', ${pos})
            `.execute(transaction);
        }

        if (v.initialStock && v.initialStock.length > 0) {
          for (const stock of v.initialStock) {
            if (stock.quantity > 0) {
              await adjustInventory(transaction, {
                organizationId: input.organizationId,
                actorId: input.actorId,
                variantId,
                locationId: stock.locationId,
                condition: 'SELLABLE',
                quantityDelta: String(stock.quantity),
                reasonCode: 'OPENING_BALANCE',
                note: 'Opening inventory recorded during product creation',
                idempotencyKey: `init-stock-${variantId}-${stock.locationId}-${Date.now()}`,
              });
            }
          }
        } else {
          await sql`
              insert into inventory.inventory_items (organization_id, variant_id)
              values (${input.organizationId}, ${variantId}::uuid)
              on conflict (variant_id) do nothing
            `.execute(transaction);
        }

        if (v.priceAmount) {
          const currency = v.currency || 'BDT';
          await sql`
              insert into pricing.price_definitions (
                organization_id, variant_id, currency_code, amount, compare_at_amount, status
              ) values (
                ${input.organizationId}, ${variantId}::uuid, ${currency}, ${v.priceAmount}::numeric,
                ${v.compareAtAmount ? sql`${v.compareAtAmount}::numeric` : null}, 'ACTIVE'
              )
            `.execute(transaction);
        }
      }
    }

    if (
      (!input.variants || input.variants.length === 0) &&
      input.initialVariant &&
      input.initialVariant.sku
    ) {
      const normalizedSku = input.initialVariant.sku.trim().toUpperCase();
      if (normalizedSku) {
        const weightVal = input.initialVariant.weight?.value
          ? Number(input.initialVariant.weight.value)
          : null;
        const weightUnit =
          weightVal && input.initialVariant.weight?.unit ? input.initialVariant.weight.unit : null;
        const lenVal = input.initialVariant.dimensions?.length
          ? Number(input.initialVariant.dimensions.length)
          : null;
        const widthVal = input.initialVariant.dimensions?.width
          ? Number(input.initialVariant.dimensions.width)
          : null;
        const heightVal = input.initialVariant.dimensions?.height
          ? Number(input.initialVariant.dimensions.height)
          : null;
        const dimUnit =
          lenVal && widthVal && heightVal && input.initialVariant.dimensions?.unit
            ? input.initialVariant.dimensions.unit
            : null;
        const estimatedCost = input.initialVariant.estimatedCostAmount
          ? Number(input.initialVariant.estimatedCostAmount)
          : null;

        const variantResult = await sql<{ id: string }>`
          insert into catalog.product_variants (
            organization_id, product_id, sku, sku_normalized, barcode, option_signature,
            weight_value, weight_unit, length_value, width_value, height_value, dimension_unit,
            estimated_cost_amount, status
          ) values (
            ${input.organizationId}, ${product.id}::uuid, ${input.initialVariant.sku.trim()},
            ${normalizedSku}, ${input.initialVariant.barcode?.trim() || null}, 'default',
            ${weightVal}, ${weightUnit}, ${lenVal}, ${widthVal}, ${heightVal}, ${dimUnit},
            ${estimatedCost}, 'ACTIVE'
          ) returning id::text
        `.execute(transaction);
        const createdVariant = variantResult.rows[0];
        if (createdVariant) {
          const initialStocks =
            input.initialVariant.initialStock && input.initialVariant.initialStock.length > 0
              ? input.initialVariant.initialStock
              : input.variants && input.variants.length > 0 && input.variants[0]?.initialStock
                ? input.variants[0].initialStock
                : null;
          if (initialStocks && initialStocks.length > 0) {
            for (const stock of initialStocks) {
              if (Number(stock.quantity) > 0) {
                await adjustInventory(transaction, {
                  organizationId: input.organizationId,
                  actorId: input.actorId,
                  variantId: createdVariant.id,
                  locationId: stock.locationId,
                  condition: 'SELLABLE',
                  quantityDelta: String(stock.quantity),
                  reasonCode: 'OPENING_BALANCE',
                  note: 'Opening inventory recorded during product creation',
                  idempotencyKey: `init-stock-${createdVariant.id}-${stock.locationId}-${Date.now()}`,
                });
              }
            }
          } else {
            await sql`
              insert into inventory.inventory_items (organization_id, variant_id)
              values (${input.organizationId}, ${createdVariant.id}::uuid)
              on conflict (variant_id) do nothing
            `.execute(transaction);
          }
          if (input.initialVariant.priceAmount) {
            const currency = input.initialVariant.currency || 'BDT';
            const amount = input.initialVariant.priceAmount;
            const compareAtAmount = input.initialVariant.compareAtAmount ?? null;
            await sql`
              insert into pricing.price_definitions (
                organization_id, variant_id, currency_code, amount, compare_at_amount, status
              ) values (
                ${input.organizationId}, ${createdVariant.id}::uuid, ${currency}, ${amount}::numeric,
                ${compareAtAmount ? sql`${compareAtAmount}::numeric` : null}, 'ACTIVE'
              )
            `.execute(transaction);
          }
        }
      }
    }

    if (input.media && input.media.length > 0) {
      const hasVisualAxis = (input.options ?? []).some((opt) => opt.isVisual);

      for (const [pos, m] of input.media.entries()) {
        const optionValueId = m.optionValueRef
          ? (createdValuesByRef.get(m.optionValueRef)?.id ??
            createdValuesById.get(m.optionValueRef)?.id ??
            null)
          : null;
        const variantId = m.variantRef ? (createdVariantsByRef.get(m.variantRef) ?? null) : null;

        if (hasVisualAxis) {
          if (m.role !== 'SIZE_DIAGRAM' && !optionValueId && !variantId) {
            throw new CatalogDomainError(
              'VALIDATION_FAILED',
              'Products with a visual option axis must attach merchandising media to an option value or variant.',
            );
          }
        }

        if (m.isPrimary) {
          await sql`
            update catalog.product_media set is_primary = false, updated_at = now()
            where organization_id = ${input.organizationId} and product_id = ${product.id}::uuid
              and variant_id is not distinct from ${variantId}::uuid
              and option_value_id is not distinct from ${optionValueId}::uuid
          `.execute(transaction);
        }

        const placement = await sql<{ id: string }>`
          insert into catalog.product_media (
            organization_id, product_id, variant_id, option_value_id, asset_id, role,
            alt_text_override, is_primary, position
          ) values (
            ${input.organizationId}, ${product.id}::uuid, ${variantId}::uuid, ${optionValueId}::uuid,
            ${m.assetId}::uuid, ${m.role}, ${m.altTextOverride ?? null},
            ${m.isPrimary ?? false}, ${m.position ?? pos}
          )
          on conflict (organization_id, product_id, coalesce(variant_id, '00000000-0000-0000-0000-000000000000'::uuid),
            coalesce(option_value_id, '00000000-0000-0000-0000-000000000000'::uuid), asset_id, role)
          do update set position = excluded.position, is_primary = excluded.is_primary,
            alt_text_override = excluded.alt_text_override, updated_at = now()
          returning id::text
        `.execute(transaction);

        const placementId = placement.rows[0]?.id;
        if (placementId) {
          await sql`
            insert into media.media_usage_projection (
              organization_id, asset_id, domain, usage_type, entity_id, relationship_id, label
            ) values (
              ${input.organizationId}, ${m.assetId}::uuid, 'catalog', 'PRODUCT_MEDIA',
              ${product.id}::uuid, ${placementId}::uuid, ${input.title}
            ) on conflict do nothing
          `.execute(transaction);

          await sql`
            insert into media.media_usage_history (
              organization_id, asset_id, action, domain, usage_type, entity_id, relationship_id, actor_id
            ) values (
              ${input.organizationId}, ${m.assetId}::uuid, 'ATTACHED', 'catalog', 'PRODUCT_MEDIA',
              ${product.id}::uuid, ${placementId}::uuid, ${input.actorId}::uuid
            )
          `.execute(transaction);
        }
      }
    }

    await emitCatalogEvent(transaction, {
      organizationId: input.organizationId,
      productId: product.id,
      eventType: 'catalog.product.created',
      actorId: input.actorId,
      auditAction: 'catalog.product.created',
    });
    return asProduct(product);
  });
}

export async function updateCatalogProduct(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    productId: string;
    expectedVersion: number;
    title?: string;
    handle?: string;
    description?: string | null;
    productTypeId?: string;
    shipping?: {
      weight?: { value: string; unit: 'G' | 'KG' | 'OZ' | 'LB' } | null;
      dimensions?: {
        length: string;
        width: string;
        height: string;
        unit: 'MM' | 'CM' | 'IN';
      } | null;
    } | null;
  },
): Promise<ProductSummary> {
  return db.transaction().execute(async (transaction) => {
    if (
      input.title === undefined &&
      input.handle === undefined &&
      input.description === undefined &&
      input.productTypeId === undefined &&
      input.shipping === undefined
    )
      throw new CatalogDomainError('VALIDATION_FAILED', 'Provide at least one Product change.');
    const before = await sql<{ handle: string }>`
      select handle from catalog.products where id = ${input.productId} and organization_id = ${input.organizationId}
    `.execute(transaction);
    if (!before.rows[0]) throw new CatalogDomainError('NOT_FOUND', 'Product was not found.');
    const title = input.title?.trim();
    if (input.title !== undefined && !title)
      throw new CatalogDomainError('VALIDATION_FAILED', 'Product title is required.');
    const handle = input.handle?.trim();
    if (input.handle !== undefined && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(handle ?? ''))
      throw new CatalogDomainError(
        'VALIDATION_FAILED',
        'Storefront handle must use lowercase words separated by hyphens.',
      );
    if (input.productTypeId) {
      const productType = await sql<{ id: string }>`
        select id from catalog.product_types
        where id=${input.productTypeId}::uuid and organization_id=${input.organizationId}
          and status='ACTIVE'
      `.execute(transaction);
      if (!productType.rows[0])
        throw new CatalogDomainError(
          'VALIDATION_FAILED',
          'Choose an active Product Type from this organization.',
        );
    }
    const hasShipping = input.shipping !== undefined;
    const baseWeightVal = input.shipping?.weight?.value
      ? Number(input.shipping.weight.value)
      : null;
    const baseWeightUnit =
      baseWeightVal && input.shipping?.weight?.unit ? input.shipping.weight.unit : null;
    const baseLenVal = input.shipping?.dimensions?.length
      ? Number(input.shipping.dimensions.length)
      : null;
    const baseWidthVal = input.shipping?.dimensions?.width
      ? Number(input.shipping.dimensions.width)
      : null;
    const baseHeightVal = input.shipping?.dimensions?.height
      ? Number(input.shipping.dimensions.height)
      : null;
    const baseDimUnit =
      baseLenVal && baseWidthVal && baseHeightVal && input.shipping?.dimensions?.unit
        ? input.shipping.dimensions.unit
        : null;

    const updated = await sql<{
      id: string;
      handle: string;
      title: string;
      status: ProductSummary['status'];
      publication_status: ProductSummary['publicationStatus'];
      version: string;
    }>`
      update catalog.products
      set title = coalesce(${title ?? null}, title),
          handle = coalesce(${handle ?? null}, handle),
          description = case when ${input.description === undefined} then description else ${input.description ?? null} end,
          product_type_id = coalesce(${input.productTypeId ?? null}::uuid, product_type_id),
          weight_value = case when ${hasShipping} then ${baseWeightVal} else weight_value end,
          weight_unit = case when ${hasShipping} then ${baseWeightUnit} else weight_unit end,
          length_value = case when ${hasShipping} then ${baseLenVal} else length_value end,
          width_value = case when ${hasShipping} then ${baseWidthVal} else width_value end,
          height_value = case when ${hasShipping} then ${baseHeightVal} else height_value end,
          dimension_unit = case when ${hasShipping} then ${baseDimUnit} else dimension_unit end,
          version = version + 1,
          updated_at = now()
      where id = ${input.productId} and organization_id = ${input.organizationId} and version = ${input.expectedVersion}
      returning id, handle, title, status, publication_status, version::text
    `.execute(transaction);
    const product = updated.rows[0];
    if (!product)
      throw new CatalogDomainError('STALE_VERSION', 'Product has changed; reload before saving.');
    if (before.rows[0].handle !== product.handle) {
      await sql`
        insert into catalog.product_handle_history (organization_id, product_id, old_handle)
        values (${input.organizationId}, ${input.productId}, ${before.rows[0].handle})
      `.execute(transaction);
    }
    await emitCatalogEvent(transaction, {
      organizationId: input.organizationId,
      productId: input.productId,
      eventType: 'catalog.product.updated',
      actorId: input.actorId,
      auditAction: 'catalog.product.updated',
    });
    return asProduct(product);
  });
}

export async function publishCatalogProduct(
  db: Kysely<DatabaseSchema>,
  input: { organizationId: string; actorId: string; productId: string; expectedVersion: number },
): Promise<ProductSummary> {
  return withCatalogTransaction(db, async (transaction) => {
    const locked = await lockCatalogProduct(transaction, input.organizationId, input.productId);
    if (!locked) throw new CatalogDomainError('NOT_FOUND', 'Product was not found.');
    if (locked.version !== input.expectedVersion)
      throw new CatalogDomainError(
        'STALE_VERSION',
        'Product has changed; reload before publishing.',
      );
    const validation = await getCatalogProductReadiness(
      transaction,
      input.organizationId,
      input.productId,
    );
    if (!validation) throw new CatalogDomainError('NOT_FOUND', 'Product was not found.');
    const blockers = validation.readiness.checks.filter((check) => check.state === 'BLOCKER');
    if (blockers.length > 0)
      throw new CatalogDomainError(
        'VALIDATION_FAILED',
        blockers.map((check) => check.message).join(' '),
      );
    const updated = await sql<{
      id: string;
      handle: string;
      title: string;
      status: ProductSummary['status'];
      publication_status: ProductSummary['publicationStatus'];
      version: string;
    }>`
      update catalog.products
      set status = 'ACTIVE', publication_status = 'PUBLISHED', published_at = now(), version = version + 1, updated_at = now()
      where id = ${input.productId} and organization_id = ${input.organizationId} and version = ${input.expectedVersion}
      returning id, handle, title, status, publication_status, version::text
    `.execute(transaction);
    const result = updated.rows[0];
    if (!result)
      throw new CatalogDomainError(
        'STALE_VERSION',
        'Product has changed; reload before publishing.',
      );
    await emitCatalogEvent(transaction, {
      organizationId: input.organizationId,
      productId: input.productId,
      eventType: 'catalog.product.published',
      actorId: input.actorId,
      auditAction: 'catalog.product.published',
    });
    return asProduct(result);
  });
}

export async function unpublishCatalogProduct(
  db: Kysely<DatabaseSchema>,
  input: { organizationId: string; actorId: string; productId: string; expectedVersion: number },
): Promise<ProductSummary> {
  return db.transaction().execute(async (transaction) => {
    const updated = await sql<{
      id: string;
      handle: string;
      title: string;
      status: ProductSummary['status'];
      publication_status: ProductSummary['publicationStatus'];
      version: string;
    }>`
      update catalog.products
      set publication_status = 'UNPUBLISHED', version = version + 1, updated_at = now()
      where id = ${input.productId} and organization_id = ${input.organizationId} and version = ${input.expectedVersion}
      returning id, handle, title, status, publication_status, version::text
    `.execute(transaction);
    const product = updated.rows[0];
    if (!product)
      throw new CatalogDomainError('STALE_VERSION', 'Product was not found or has changed.');
    await emitCatalogEvent(transaction, {
      organizationId: input.organizationId,
      productId: input.productId,
      eventType: 'catalog.product.unpublished',
      actorId: input.actorId,
      auditAction: 'catalog.product.unpublished',
    });
    return asProduct(product);
  });
}

export async function archiveCatalogProduct(
  db: Kysely<DatabaseSchema>,
  input: { organizationId: string; actorId: string; productId: string; expectedVersion: number },
): Promise<ProductSummary> {
  return db.transaction().execute(async (transaction) => {
    const updated = await sql<{
      id: string;
      handle: string;
      title: string;
      status: ProductSummary['status'];
      publication_status: ProductSummary['publicationStatus'];
      version: string;
    }>`update catalog.products set status='ARCHIVED',publication_status='UNPUBLISHED',
        published_at=null,version=version+1,updated_at=now()
      where id=${input.productId}::uuid and organization_id=${input.organizationId}
        and version=${input.expectedVersion} and status<>'ARCHIVED'
      returning id::text,handle,title,status,publication_status,version::text`.execute(transaction);
    const product = updated.rows[0];
    if (!product)
      throw new CatalogDomainError('STALE_VERSION', 'Product was not found or has changed.');
    await sql`update inventory.inventory_items item set status='ARCHIVED',version=item.version+1,updated_at=now()
      from catalog.product_variants variant
      where item.organization_id=${input.organizationId} and item.variant_id=variant.id
        and variant.organization_id=item.organization_id and variant.product_id=${input.productId}::uuid
        and item.status<>'ARCHIVED'`.execute(transaction);
    await emitCatalogEvent(transaction, {
      organizationId: input.organizationId,
      productId: input.productId,
      eventType: 'catalog.product.archived',
      actorId: input.actorId,
      auditAction: 'catalog.product.archived',
    });
    return asProduct(product);
  });
}

export async function restoreCatalogProduct(
  db: Kysely<DatabaseSchema>,
  input: { organizationId: string; actorId: string; productId: string; expectedVersion: number },
): Promise<ProductSummary> {
  return db.transaction().execute(async (transaction) => {
    const updated = await sql<{
      id: string;
      handle: string;
      title: string;
      status: ProductSummary['status'];
      publication_status: ProductSummary['publicationStatus'];
      version: string;
    }>`update catalog.products set status='DRAFT',publication_status='UNPUBLISHED',
        published_at=null,version=version+1,updated_at=now()
      where id=${input.productId}::uuid and organization_id=${input.organizationId}
        and version=${input.expectedVersion} and status='ARCHIVED'
      returning id::text,handle,title,status,publication_status,version::text`.execute(transaction);
    const product = updated.rows[0];
    if (!product)
      throw new CatalogDomainError('STALE_VERSION', 'Archived Product was not found or changed.');
    await sql`update inventory.inventory_items item set status='ACTIVE',version=item.version+1,updated_at=now()
      from catalog.product_variants variant
      where item.organization_id=${input.organizationId} and item.variant_id=variant.id
        and variant.organization_id=item.organization_id and variant.product_id=${input.productId}::uuid
        and variant.status='ACTIVE' and item.status<>'ACTIVE'`.execute(transaction);
    await emitCatalogEvent(transaction, {
      organizationId: input.organizationId,
      productId: input.productId,
      eventType: 'catalog.product.restored',
      actorId: input.actorId,
      auditAction: 'catalog.product.restored',
    });
    return asProduct(product);
  });
}

export async function createCatalogCategory(
  db: Kysely<DatabaseSchema>,
  input: { organizationId: string; name: string; handle: string; parentCategoryId?: string },
): Promise<{ id: string; name: string; handle: string; parentCategoryId?: string }> {
  const result = await sql<{
    id: string;
    name: string;
    handle: string;
    parent_category_id: string | null;
  }>`
    insert into catalog.categories (organization_id, name, handle, parent_category_id)
    values (${input.organizationId}, ${input.name}, ${input.handle}, ${input.parentCategoryId ?? null})
    returning id, name, handle, parent_category_id
  `.execute(db);
  const category = result.rows[0];
  if (!category) throw new Error('Category creation did not return a category.');
  return {
    ...category,
    ...(category.parent_category_id ? { parentCategoryId: category.parent_category_id } : {}),
  };
}

export async function moveCatalogCategory(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    categoryId: string;
    parentCategoryId?: string | null;
    expectedVersion: number;
  },
): Promise<void> {
  await db.transaction().execute(async (transaction) => {
    await sql`select pg_advisory_xact_lock(hashtextextended(${input.organizationId}::text, 3228))`.execute(
      transaction,
    );
    if (input.parentCategoryId) {
      const invalid = await sql<{ found: boolean }>`
        with recursive descendants as (
          select id from catalog.categories where id = ${input.categoryId} and organization_id = ${input.organizationId}
          union all
          select child.id from catalog.categories child join descendants on child.parent_category_id = descendants.id
          where child.organization_id = ${input.organizationId}
        ) select exists(select 1 from descendants where id = ${input.parentCategoryId}) as found
      `.execute(transaction);
      if (invalid.rows[0]?.found)
        throw new CatalogDomainError(
          'CATEGORY_CYCLE',
          'A category cannot be moved under itself or a descendant.',
        );
    }
    const moved = await sql`
      update catalog.categories set parent_category_id = ${input.parentCategoryId ?? null}, version = version + 1, updated_at = now()
      where id = ${input.categoryId} and organization_id = ${input.organizationId} and version = ${input.expectedVersion}
    `.execute(transaction);
    if (Number(moved.numAffectedRows) !== 1) {
      throw new CatalogDomainError('STALE_VERSION', 'Category was not found or has changed.');
    }
  });
}

export async function listCatalogCategoryChoices(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
): Promise<readonly { id: string; name: string; handle: string; path: string; depth: number }[]> {
  const result = await sql<{
    id: string;
    name: string;
    handle: string;
    path: string;
    depth: number;
  }>`
    with recursive category_tree as (
      select category.id,category.name,category.handle,category.name::text as path,
        0::integer as depth,array[category.id] as visited
      from catalog.categories category
      where category.organization_id=${organizationId} and category.status='ACTIVE'
        and category.parent_category_id is null
      union all
      select child.id,child.name,child.handle,
        (parent.path || ' / ' || child.name)::text,parent.depth+1,parent.visited || child.id
      from catalog.categories child
      join category_tree parent on parent.id=child.parent_category_id
      where child.organization_id=${organizationId} and child.status='ACTIVE'
        and not child.id=any(parent.visited)
    )
    select id::text,name,handle,path,depth from category_tree order by path,id
  `.execute(db);
  return result.rows;
}

export async function setCatalogProductCategories(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    productId: string;
    expectedVersion: number;
    categoryIds: readonly string[];
    primaryCategoryId?: string | null;
  },
): Promise<ProductSummary> {
  return db.transaction().execute(async (transaction) => {
    const categoryIds = [...new Set(input.categoryIds)];
    if (categoryIds.length !== input.categoryIds.length)
      throw new CatalogDomainError('VALIDATION_FAILED', 'Choose each Category only once.');
    if (input.primaryCategoryId && !categoryIds.includes(input.primaryCategoryId))
      throw new CatalogDomainError(
        'VALIDATION_FAILED',
        'The primary Category must also be assigned to the Product.',
      );
    if (categoryIds.length > 0) {
      const categories = await sql<{ id: string }>`with recursive lineage as (
        select selected.id category_id,category.id ancestor_id,category.parent_category_id,category.status
        from unnest(${categoryIds}::uuid[]) selected(id)
        join catalog.categories category on category.id=selected.id
          and category.organization_id=${input.organizationId}
        union all
        select lineage.category_id,parent.id,parent.parent_category_id,parent.status
        from lineage join catalog.categories parent on parent.id=lineage.parent_category_id
          and parent.organization_id=${input.organizationId}
      ) select category_id::text id from lineage group by category_id
        having bool_and(status='ACTIVE')`.execute(transaction);
      if (categories.rows.length !== categoryIds.length)
        throw new CatalogDomainError(
          'VALIDATION_FAILED',
          'Every assigned Category and its parent path must be active.',
        );
    }
    const updated = await sql<{
      id: string;
      handle: string;
      title: string;
      status: ProductSummary['status'];
      publication_status: ProductSummary['publicationStatus'];
      version: string;
    }>`
      update catalog.products set primary_category_id=${input.primaryCategoryId ?? null}::uuid,
        version=version+1,updated_at=now()
      where organization_id=${input.organizationId} and id=${input.productId}::uuid
        and version=${input.expectedVersion}
      returning id::text,handle,title,status,publication_status,version::text
    `.execute(transaction);
    const product = updated.rows[0];
    if (!product)
      throw new CatalogDomainError('STALE_VERSION', 'Product changed; reload Categories.');
    await sql`delete from catalog.product_categories where organization_id=${input.organizationId} and product_id=${input.productId}::uuid`.execute(
      transaction,
    );
    for (const categoryId of categoryIds)
      await sql`
        insert into catalog.product_categories (organization_id,product_id,category_id)
        values (${input.organizationId},${input.productId}::uuid,${categoryId}::uuid)
      `.execute(transaction);
    await emitCatalogEvent(transaction, {
      organizationId: input.organizationId,
      productId: input.productId,
      eventType: 'catalog.product.categories_updated',
      actorId: input.actorId,
      auditAction: 'catalog.product.categories_updated',
    });
    return asProduct(product);
  });
}

function normalizedAttributeValue(
  definition: { value_type: CatalogProductAttribute['valueType']; name: string },
  value: string | boolean | null,
):
  | {
      column:
        | 'value_text'
        | 'value_integer'
        | 'value_decimal'
        | 'value_boolean'
        | 'value_date'
        | 'value_reference_id';
      value: string | boolean;
    }
  | undefined {
  if (value === null || (typeof value === 'string' && !value.trim())) return undefined;
  if (definition.value_type === 'BOOLEAN') {
    if (typeof value !== 'boolean')
      throw new CatalogDomainError(
        'VALIDATION_FAILED',
        `${definition.name} must be true or false.`,
      );
    return { column: 'value_boolean', value };
  }
  if (typeof value !== 'string')
    throw new CatalogDomainError('VALIDATION_FAILED', `${definition.name} has an invalid value.`);
  const normalized = value.trim();
  if (definition.value_type === 'REFERENCE') {
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(normalized)
    )
      throw new CatalogDomainError(
        'VALIDATION_FAILED',
        `${definition.name} has an invalid selection.`,
      );
    return { column: 'value_reference_id', value: normalized };
  }
  if (definition.value_type === 'INTEGER') {
    if (!/^-?\d+$/.test(normalized))
      throw new CatalogDomainError(
        'VALIDATION_FAILED',
        `${definition.name} must be a whole number.`,
      );
    const integer = BigInt(normalized);
    if (integer < -9223372036854775808n || integer > 9223372036854775807n)
      throw new CatalogDomainError('VALIDATION_FAILED', `${definition.name} is outside its range.`);
  }
  if (definition.value_type === 'DECIMAL') {
    const match = /^-?(\d+)(?:\.(\d+))?$/.exec(normalized);
    if (!match)
      throw new CatalogDomainError('VALIDATION_FAILED', `${definition.name} must be a number.`);
    if (match[1]!.length > 16 || (match[2]?.length ?? 0) > 12)
      throw new CatalogDomainError('VALIDATION_FAILED', `${definition.name} is outside its range.`);
  }
  if (definition.value_type === 'DATE') {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(normalized)
      ? new Date(`${normalized}T00:00:00.000Z`)
      : null;
    if (!date || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== normalized)
      throw new CatalogDomainError('VALIDATION_FAILED', `${definition.name} must be a valid date.`);
  }
  return {
    column:
      definition.value_type === 'TEXT'
        ? 'value_text'
        : definition.value_type === 'INTEGER'
          ? 'value_integer'
          : definition.value_type === 'DECIMAL'
            ? 'value_decimal'
            : definition.value_type === 'DATE'
              ? 'value_date'
              : 'value_reference_id',
    value: normalized,
  };
}

export async function setCatalogProductAttributes(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    productId: string;
    expectedVersion: number;
    values: readonly { attributeDefinitionId: string; value: string | boolean | null }[];
  },
): Promise<ProductSummary> {
  return db.transaction().execute(async (transaction) => {
    const definitions = await sql<{
      id: string;
      name: string;
      value_type: CatalogProductAttribute['valueType'];
      is_required: boolean;
      reference_option_ids: string[];
    }>`
      select definition.id::text,definition.name,definition.value_type,binding.is_required,
        array(select option.id::text from catalog.attribute_reference_options option
          left join catalog.product_attribute_values existing
            on existing.organization_id=option.organization_id
            and existing.product_id=product.id
            and existing.attribute_definition_id=definition.id
            and existing.value_reference_id=option.id
          where option.organization_id=product.organization_id
            and option.attribute_definition_id=definition.id
            and (option.status='ACTIVE' or existing.id is not null)) as reference_option_ids
      from catalog.products product
      join catalog.product_type_attributes binding
        on binding.organization_id=product.organization_id
        and binding.product_type_id=product.product_type_id
      join catalog.attribute_definitions definition
        on definition.id=binding.attribute_definition_id
        and definition.organization_id=product.organization_id
        and definition.scope='PRODUCT' and definition.status='ACTIVE'
      where product.organization_id=${input.organizationId} and product.id=${input.productId}::uuid
    `.execute(transaction);
    const byId = new Map(definitions.rows.map((definition) => [definition.id, definition]));
    const supplied = new Map<string, string | boolean | null>();
    for (const entry of input.values) {
      const isUnset =
        entry.value === null ||
        (typeof entry.value === 'string' && entry.value.trim().length === 0);
      if (!byId.has(entry.attributeDefinitionId) && isUnset) continue;
      if (supplied.has(entry.attributeDefinitionId))
        throw new CatalogDomainError('VALIDATION_FAILED', 'Provide each Product attribute once.');
      if (!byId.has(entry.attributeDefinitionId))
        throw new CatalogDomainError(
          'VALIDATION_FAILED',
          'An attribute is not active for this Product Type.',
        );
      supplied.set(entry.attributeDefinitionId, entry.value);
    }
    const normalized = definitions.rows.map((definition) => {
      const value = normalizedAttributeValue(definition, supplied.get(definition.id) ?? null);
      if (
        definition.value_type === 'REFERENCE' &&
        value !== undefined &&
        !definition.reference_option_ids.includes(String(value.value))
      )
        throw new CatalogDomainError(
          'VALIDATION_FAILED',
          `${definition.name} selection is not available for this tenant attribute.`,
        );
      return { definition, value };
    });
    const missing = normalized.filter(
      (entry) => entry.definition.is_required && entry.value === undefined,
    );
    if (missing.length > 0)
      throw new CatalogDomainError(
        'VALIDATION_FAILED',
        `Complete required attribute${missing.length === 1 ? '' : 's'}: ${missing.map((entry) => entry.definition.name).join(', ')}.`,
      );
    const updated = await sql<{
      id: string;
      handle: string;
      title: string;
      status: ProductSummary['status'];
      publication_status: ProductSummary['publicationStatus'];
      version: string;
    }>`
      update catalog.products set version=version+1,updated_at=now()
      where organization_id=${input.organizationId} and id=${input.productId}::uuid
        and version=${input.expectedVersion}
      returning id::text,handle,title,status,publication_status,version::text
    `.execute(transaction);
    const product = updated.rows[0];
    if (!product)
      throw new CatalogDomainError('STALE_VERSION', 'Product changed; reload attributes.');
    await sql`
      delete from catalog.product_attribute_values value
      using catalog.attribute_definitions definition
      where value.attribute_definition_id=definition.id
        and definition.organization_id=value.organization_id
        and value.organization_id=${input.organizationId}
        and value.product_id=${input.productId}::uuid
        and definition.scope='PRODUCT' and definition.status='ACTIVE'
    `.execute(transaction);
    for (const entry of normalized) {
      if (entry.value === undefined) continue;
      if (entry.value.column === 'value_reference_id')
        await sql`
          insert into catalog.product_attribute_values
            (organization_id,product_id,attribute_definition_id,value_reference_id)
          values (${input.organizationId},${input.productId}::uuid,
            ${entry.definition.id}::uuid,${entry.value.value}::uuid)
        `.execute(transaction);
      else
        await sql`
          insert into catalog.product_attribute_values
            (organization_id,product_id,attribute_definition_id,${sql.raw(entry.value.column)})
          values (${input.organizationId},${input.productId}::uuid,${entry.definition.id}::uuid,${entry.value.value})
        `.execute(transaction);
    }
    await emitCatalogEvent(transaction, {
      organizationId: input.organizationId,
      productId: input.productId,
      eventType: 'catalog.product.attributes_updated',
      actorId: input.actorId,
      auditAction: 'catalog.product.attributes_updated',
    });
    return asProduct(product);
  });
}

function normalizedContentText(value: string, label: string, maximumLength: number): string {
  const normalized = value.trim();
  if (!normalized) throw new CatalogDomainError('VALIDATION_FAILED', `${label} cannot be empty.`);
  if (normalized.length > maximumLength)
    throw new CatalogDomainError(
      'VALIDATION_FAILED',
      `${label} cannot exceed ${maximumLength} characters.`,
    );
  return normalized;
}

function normalizedOptionalContentText(
  value: string | null,
  label: string,
  maximumLength: number,
): string | null {
  if (value === null || !value.trim()) return null;
  return normalizedContentText(value, label, maximumLength);
}

export async function replaceCatalogProductContent(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    productId: string;
    expectedVersion: number;
    informationGroups: readonly {
      title: string;
      items: readonly { label: string; value: string }[];
    }[];
    faqs: readonly { question: string; answer: string }[];
    seoTitle: string | null;
    seoDescription: string | null;
  },
): Promise<ProductSummary> {
  if (input.informationGroups.length > 12)
    throw new CatalogDomainError(
      'VALIDATION_FAILED',
      'A Product can have at most 12 information groups.',
    );
  if (input.faqs.length > 30)
    throw new CatalogDomainError('VALIDATION_FAILED', 'A Product can have at most 30 FAQs.');
  const informationGroups = input.informationGroups.map((group, groupIndex) => {
    if (group.items.length === 0)
      throw new CatalogDomainError(
        'VALIDATION_FAILED',
        `Information group ${groupIndex + 1} needs at least one item.`,
      );
    if (group.items.length > 24)
      throw new CatalogDomainError(
        'VALIDATION_FAILED',
        `Information group ${groupIndex + 1} can have at most 24 items.`,
      );
    const items = group.items.map((item, itemIndex) => ({
      label: normalizedContentText(
        item.label,
        `Information group ${groupIndex + 1}, item ${itemIndex + 1} label`,
        120,
      ),
      value: normalizedContentText(
        item.value,
        `Information group ${groupIndex + 1}, item ${itemIndex + 1} value`,
        2000,
      ),
    }));
    const labels = items.map((item) => item.label.toLocaleLowerCase('en'));
    if (new Set(labels).size !== labels.length)
      throw new CatalogDomainError(
        'VALIDATION_FAILED',
        `Information group ${groupIndex + 1} contains duplicate labels.`,
      );
    return {
      title: normalizedContentText(group.title, `Information group ${groupIndex + 1} title`, 120),
      items,
    };
  });
  const groupTitles = informationGroups.map((group) => group.title.toLocaleLowerCase('en'));
  if (new Set(groupTitles).size !== groupTitles.length)
    throw new CatalogDomainError(
      'VALIDATION_FAILED',
      'Provide each Product information group once.',
    );
  const faqs = input.faqs.map((faq, index) => ({
    question: normalizedContentText(faq.question, `FAQ ${index + 1} question`, 300),
    answer: normalizedContentText(faq.answer, `FAQ ${index + 1} answer`, 3000),
  }));
  const faqQuestions = faqs.map((faq) => faq.question.toLocaleLowerCase('en'));
  if (new Set(faqQuestions).size !== faqQuestions.length)
    throw new CatalogDomainError('VALIDATION_FAILED', 'Provide each FAQ question once.');
  const seoTitle = normalizedOptionalContentText(input.seoTitle, 'SEO title', 180);
  const seoDescription = normalizedOptionalContentText(
    input.seoDescription,
    'SEO description',
    500,
  );

  return withCatalogTransaction(db, async (transaction) => {
    const updated = await sql<{
      id: string;
      handle: string;
      title: string;
      status: ProductSummary['status'];
      publication_status: ProductSummary['publicationStatus'];
      version: string;
    }>`
      update catalog.products
      set seo_title=${seoTitle},seo_description=${seoDescription},version=version+1,updated_at=now()
      where organization_id=${input.organizationId} and id=${input.productId}::uuid
        and version=${input.expectedVersion}
      returning id::text,handle,title,status,publication_status,version::text
    `.execute(transaction);
    const product = updated.rows[0];
    if (!product) throw new CatalogDomainError('STALE_VERSION', 'Product changed; reload content.');

    await sql`
      delete from catalog.product_information_items item
      where item.organization_id=${input.organizationId}
        and item.group_id in (
          select id from catalog.product_information_groups
          where organization_id=${input.organizationId} and product_id=${input.productId}::uuid
        )
    `.execute(transaction);
    await sql`
      delete from catalog.product_information_groups
      where organization_id=${input.organizationId} and product_id=${input.productId}::uuid
    `.execute(transaction);
    await sql`
      delete from catalog.product_faqs
      where organization_id=${input.organizationId} and product_id=${input.productId}::uuid
    `.execute(transaction);

    for (const [groupIndex, group] of informationGroups.entries()) {
      const inserted = await sql<{ id: string }>`
        insert into catalog.product_information_groups
          (organization_id,product_id,title,position)
        values (${input.organizationId},${input.productId}::uuid,${group.title},${groupIndex})
        returning id::text
      `.execute(transaction);
      const groupId = inserted.rows[0]?.id;
      if (!groupId) throw new Error('Information group insert did not return an id.');
      for (const [itemIndex, item] of group.items.entries())
        await sql`
          insert into catalog.product_information_items
            (organization_id,group_id,label,value_text,position)
          values (${input.organizationId},${groupId}::uuid,${item.label},${item.value},${itemIndex})
        `.execute(transaction);
    }
    for (const [faqIndex, faq] of faqs.entries())
      await sql`
        insert into catalog.product_faqs
          (organization_id,product_id,question,answer,position)
        values (
          ${input.organizationId},${input.productId}::uuid,
          ${faq.question},${faq.answer},${faqIndex}
        )
      `.execute(transaction);

    await emitCatalogEvent(transaction, {
      organizationId: input.organizationId,
      productId: input.productId,
      eventType: 'catalog.product.content_updated',
      actorId: input.actorId,
      auditAction: 'catalog.product.content_updated',
    });
    return asProduct(product);
  });
}

export interface CatalogVariantWrite {
  readonly sku: string;
  readonly title?: string;
  readonly optionValueIds: readonly string[];
  readonly barcode?: string;
  readonly primaryColorId?: string;
  readonly associatedColorIds?: readonly string[];
  readonly weight?: { readonly value: string; readonly unit: 'G' | 'KG' | 'OZ' | 'LB' };
  readonly dimensions?: {
    readonly length: string;
    readonly width: string;
    readonly height: string;
    readonly unit: 'MM' | 'CM' | 'IN';
  };
}

async function validateVariantOptionSelection(
  db: Kysely<DatabaseSchema>,
  input: { organizationId: string; productId: string; optionValueIds: readonly string[] },
): Promise<readonly { option_value_id: string; option_axis_id: string }[]> {
  const axisCount = await sql<{ count: string }>`select count(*)::text count
    from catalog.product_option_axes where organization_id=${input.organizationId}
      and product_id=${input.productId}::uuid and status='ACTIVE'`.execute(db);
  const expected = Number(axisCount.rows[0]?.count ?? 0);
  if (input.optionValueIds.length !== expected)
    throw new CatalogDomainError(
      'VALIDATION_FAILED',
      expected === 0
        ? 'This Product has no customer options; create its single default Variant without option values.'
        : `Choose exactly one value from each of the Product's ${expected} active options.`,
    );
  if (expected === 0) return [];
  const uniqueIds = [...new Set(input.optionValueIds)];
  if (uniqueIds.length !== input.optionValueIds.length)
    throw new CatalogDomainError('VALIDATION_FAILED', 'A Variant cannot repeat an option value.');
  const selected = await sql<{ option_value_id: string; option_axis_id: string }>`
    select value.id::text as option_value_id,axis.id::text as option_axis_id
    from catalog.product_option_values value
    join catalog.product_option_axes axis
      on axis.id=value.option_axis_id and axis.organization_id=value.organization_id
    where value.id=any(${uniqueIds}::uuid[]) and axis.product_id=${input.productId}::uuid
      and value.organization_id=${input.organizationId} and value.status='ACTIVE' and axis.status='ACTIVE'
  `.execute(db);
  if (
    selected.rows.length !== expected ||
    new Set(selected.rows.map((row) => row.option_axis_id)).size !== expected
  )
    throw new CatalogDomainError(
      'VALIDATION_FAILED',
      'Variant options must be active values from distinct options on this Product.',
    );
  return selected.rows;
}

async function validateVariantColors(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    primaryColorId?: string | null;
    associatedColorIds?: readonly string[];
  },
): Promise<readonly string[]> {
  const ids = [
    ...(input.primaryColorId ? [input.primaryColorId] : []),
    ...new Set(input.associatedColorIds ?? []),
  ];
  if (new Set(ids).size !== ids.length)
    throw new CatalogDomainError(
      'VALIDATION_FAILED',
      'The primary Color cannot also be an associated Color.',
    );
  if (ids.length === 0) return ids;
  const colors = await sql<{ id: string }>`select id::text from catalog.colors
    where organization_id=${input.organizationId} and status='ACTIVE' and id=any(${ids}::uuid[])`.execute(
    db,
  );
  if (colors.rows.length !== ids.length)
    throw new CatalogDomainError(
      'VALIDATION_FAILED',
      'Every Variant Color must be active and belong to this organization.',
    );
  return ids;
}

export async function createCatalogVariants(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    productId: string;
    variants: readonly CatalogVariantWrite[];
    actorId?: string;
  },
): Promise<readonly { id: string; sku: string; version: number }[]> {
  if (input.variants.length === 0 || input.variants.length > 250)
    throw new CatalogDomainError(
      'VALIDATION_FAILED',
      'Create between 1 and 250 Variants in one operation.',
    );
  const normalizedSkus = input.variants.map((variant) => normalizeSku(variant.sku));
  if (normalizedSkus.some((sku) => !sku))
    throw new CatalogDomainError('VALIDATION_FAILED', 'Every Variant needs an SKU.');
  if (new Set(normalizedSkus).size !== normalizedSkus.length)
    throw new CatalogDomainError('VALIDATION_FAILED', 'Variant SKUs must be unique.');

  return db.transaction().execute(async (transaction) => {
    const product = await lockCatalogProduct(transaction, input.organizationId, input.productId);
    if (!product || product.status === 'ARCHIVED')
      throw new CatalogDomainError('NOT_FOUND', 'Product was not found or is archived.');
    const created: { id: string; sku: string; version: number }[] = [];
    for (const [index, variantInput] of input.variants.entries()) {
      const selected = await validateVariantOptionSelection(transaction, {
        organizationId: input.organizationId,
        productId: input.productId,
        optionValueIds: variantInput.optionValueIds,
      });
      await validateVariantColors(transaction, {
        organizationId: input.organizationId,
        ...(variantInput.primaryColorId ? { primaryColorId: variantInput.primaryColorId } : {}),
        ...(variantInput.associatedColorIds
          ? { associatedColorIds: variantInput.associatedColorIds }
          : {}),
      });
      const title = variantInput.title?.trim() || null;
      const barcode = variantInput.barcode?.trim() || null;
      const signature =
        selected.length > 0 ? optionSignature(variantInput.optionValueIds) : 'default';
      const row = await sql<{ id: string; sku: string; version: string }>`
        insert into catalog.product_variants
          (organization_id,product_id,title,sku,sku_normalized,barcode,option_signature,
            weight_value,weight_unit,length_value,width_value,height_value,dimension_unit)
        values (${input.organizationId},${input.productId},${title},${variantInput.sku.trim()},
          ${normalizedSkus[index]!},${barcode},${signature},${variantInput.weight?.value ?? null},
          ${variantInput.weight?.unit ?? null},${variantInput.dimensions?.length ?? null},
          ${variantInput.dimensions?.width ?? null},${variantInput.dimensions?.height ?? null},
          ${variantInput.dimensions?.unit ?? null})
        returning id::text,sku,version::text`.execute(transaction);
      const variant = row.rows[0];
      if (!variant) throw new Error('Variant creation did not return a Variant.');
      for (const value of selected)
        await sql`insert into catalog.variant_option_values
          (organization_id,variant_id,option_axis_id,option_value_id)
          values (${input.organizationId},${variant.id},${value.option_axis_id},${value.option_value_id})`.execute(
          transaction,
        );
      if (variantInput.primaryColorId)
        await sql`insert into catalog.variant_colors
          (organization_id,variant_id,color_id,role,position)
          values (${input.organizationId},${variant.id},${variantInput.primaryColorId},'PRIMARY',0)`.execute(
          transaction,
        );
      for (const [position, colorId] of (variantInput.associatedColorIds ?? []).entries())
        await sql`insert into catalog.variant_colors
          (organization_id,variant_id,color_id,role,position)
          values (${input.organizationId},${variant.id},${colorId},'ASSOCIATED',${position})`.execute(
          transaction,
        );
      // Catalog establishes the inventory identity; stock remains owned by Inventory.
      await sql`insert into inventory.inventory_items (organization_id,variant_id)
        values (${input.organizationId},${variant.id}) on conflict (variant_id) do nothing`.execute(
        transaction,
      );
      created.push({ id: variant.id, sku: variant.sku, version: Number(variant.version) });
    }
    await assertPublishedProductVariantIntegrity(transaction, input.organizationId, product);
    if (input.actorId)
      await emitCatalogEvent(transaction, {
        organizationId: input.organizationId,
        productId: input.productId,
        actorId: input.actorId,
        eventType: 'catalog.product.variants_updated',
        auditAction: 'catalog.product.variants_created',
        metadata: { variantIds: created.map((variant) => variant.id) },
      });
    return created;
  });
}

export async function createCatalogVariant(
  db: Kysely<DatabaseSchema>,
  input: { organizationId: string; productId: string; actorId?: string } & CatalogVariantWrite,
): Promise<{ id: string; sku: string; version: number }> {
  const [variant] = await createCatalogVariants(db, {
    organizationId: input.organizationId,
    productId: input.productId,
    ...(input.actorId ? { actorId: input.actorId } : {}),
    variants: [input],
  });
  if (!variant) throw new Error('Variant creation did not return a Variant.');
  return variant;
}

export async function updateCatalogVariant(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    productId: string;
    variantId: string;
    expectedVersion: number;
    sku?: string;
    title?: string | null;
    optionValueIds?: readonly string[];
    barcode?: string | null;
    status?: 'ACTIVE' | 'ARCHIVED';
    primaryColorId?: string | null;
    associatedColorIds?: readonly string[];
    weight?: { readonly value: string; readonly unit: 'G' | 'KG' | 'OZ' | 'LB' } | null;
    dimensions?: {
      readonly length: string;
      readonly width: string;
      readonly height: string;
      readonly unit: 'MM' | 'CM' | 'IN';
    } | null;
    estimatedCostAmount?: string | null;
    actorId?: string;
  },
): Promise<{ id: string; sku: string; version: number }> {
  return db.transaction().execute(async (transaction) => {
    const product = await lockCatalogProduct(transaction, input.organizationId, input.productId);
    if (!product || product.status === 'ARCHIVED')
      throw new CatalogDomainError('NOT_FOUND', 'Product was not found or is archived.');
    const current = await sql<{ id: string; sku: string }>`select id::text,sku
      from catalog.product_variants where organization_id=${input.organizationId}
        and product_id=${input.productId}::uuid and id=${input.variantId}::uuid`.execute(
      transaction,
    );
    if (!current.rows[0]) throw new CatalogDomainError('NOT_FOUND', 'Variant was not found.');
    const sku = input.sku === undefined ? undefined : normalizeSku(input.sku);
    if (sku !== undefined && !sku)
      throw new CatalogDomainError('VALIDATION_FAILED', 'Variant SKU is required.');
    const selected =
      input.optionValueIds === undefined
        ? undefined
        : await validateVariantOptionSelection(transaction, {
            organizationId: input.organizationId,
            productId: input.productId,
            optionValueIds: input.optionValueIds,
          });
    if (input.primaryColorId !== undefined || input.associatedColorIds !== undefined) {
      const existing = await sql<{ color_id: string; role: 'PRIMARY' | 'ASSOCIATED' }>`
        select color_id::text,role from catalog.variant_colors
        where organization_id=${input.organizationId} and variant_id=${input.variantId}::uuid
        order by role,position,color_id`.execute(transaction);
      const primaryColorId =
        input.primaryColorId === undefined
          ? (existing.rows.find((color) => color.role === 'PRIMARY')?.color_id ?? null)
          : input.primaryColorId;
      const associatedColorIds =
        input.associatedColorIds === undefined
          ? existing.rows
              .filter((color) => color.role === 'ASSOCIATED')
              .map((color) => color.color_id)
          : [...new Set(input.associatedColorIds)];
      await validateVariantColors(transaction, {
        organizationId: input.organizationId,
        primaryColorId,
        associatedColorIds,
      });
      await sql`delete from catalog.variant_colors where organization_id=${input.organizationId}
        and variant_id=${input.variantId}::uuid`.execute(transaction);
      if (primaryColorId)
        await sql`insert into catalog.variant_colors
          (organization_id,variant_id,color_id,role,position)
          values (${input.organizationId},${input.variantId},${primaryColorId},'PRIMARY',0)`.execute(
          transaction,
        );
      for (const [position, colorId] of associatedColorIds.entries())
        await sql`insert into catalog.variant_colors
          (organization_id,variant_id,color_id,role,position)
          values (${input.organizationId},${input.variantId},${colorId},'ASSOCIATED',${position})`.execute(
          transaction,
        );
    }
    const title = input.title === undefined ? undefined : input.title?.trim() || null;
    const barcode = input.barcode === undefined ? undefined : input.barcode?.trim() || null;
    const updated = await sql<{
      id: string;
      sku: string;
      version: string;
    }>`update catalog.product_variants
      set sku=case when ${input.sku !== undefined} then ${input.sku?.trim() ?? ''} else sku end,
        sku_normalized=case when ${input.sku !== undefined} then ${sku ?? ''} else sku_normalized end,
        title=case when ${input.title !== undefined} then ${title ?? null} else title end,
        barcode=case when ${input.barcode !== undefined} then ${barcode ?? null} else barcode end,
        status=coalesce(${input.status ?? null},status),
        option_signature=case when ${input.optionValueIds !== undefined}
          then ${selected && selected.length > 0 ? optionSignature(input.optionValueIds ?? []) : 'default'}
          else option_signature end,
        weight_value=case when ${input.weight !== undefined} then ${input.weight?.value ?? null} else weight_value end,
        weight_unit=case when ${input.weight !== undefined} then ${input.weight?.unit ?? null} else weight_unit end,
        length_value=case when ${input.dimensions !== undefined} then ${input.dimensions?.length ?? null} else length_value end,
        width_value=case when ${input.dimensions !== undefined} then ${input.dimensions?.width ?? null} else width_value end,
        height_value=case when ${input.dimensions !== undefined} then ${input.dimensions?.height ?? null} else height_value end,
        dimension_unit=case when ${input.dimensions !== undefined} then ${input.dimensions?.unit ?? null} else dimension_unit end,
        estimated_cost_amount=case when ${input.estimatedCostAmount !== undefined}
          then ${input.estimatedCostAmount ? String(input.estimatedCostAmount) : null}::numeric
          else estimated_cost_amount end,
        version=version+1,updated_at=now()
      where organization_id=${input.organizationId} and product_id=${input.productId}::uuid
        and id=${input.variantId}::uuid and version=${input.expectedVersion}
      returning id::text,sku,version::text`.execute(transaction);
    const variant = updated.rows[0];
    if (!variant)
      throw new CatalogDomainError('STALE_VERSION', 'Variant changed while you were editing it.');
    if (input.status !== undefined)
      await sql`update inventory.inventory_items set status=${input.status},version=version+1,updated_at=now()
        where organization_id=${input.organizationId} and variant_id=${input.variantId}::uuid
          and status<>${input.status}`.execute(transaction);
    if (selected) {
      await sql`delete from catalog.variant_option_values where organization_id=${input.organizationId}
        and variant_id=${input.variantId}::uuid`.execute(transaction);
      for (const value of selected)
        await sql`insert into catalog.variant_option_values
          (organization_id,variant_id,option_axis_id,option_value_id)
          values (${input.organizationId},${input.variantId},${value.option_axis_id},${value.option_value_id})`.execute(
          transaction,
        );
    }
    await assertPublishedProductVariantIntegrity(transaction, input.organizationId, product);
    if (input.actorId)
      await emitCatalogEvent(transaction, {
        organizationId: input.organizationId,
        productId: input.productId,
        actorId: input.actorId,
        eventType: 'catalog.product.variants_updated',
        auditAction: 'catalog.product.variant_updated',
        metadata: { variantId: input.variantId, status: input.status },
      });
    return { id: variant.id, sku: variant.sku, version: Number(variant.version) };
  });
}

export async function listCatalogProducts(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
): Promise<readonly ProductSummary[]> {
  const result = await sql<{
    id: string;
    display_reference: string | null;
    handle: string;
    title: string;
    status: ProductSummary['status'];
    publication_status: ProductSummary['publicationStatus'];
    version: string;
    product_type_name: string;
    variant_count: string;
    sku_preview: string | null;
    updated_at: string;
  }>`
    select product.id, product.display_reference, product.handle, product.title, product.status, product.publication_status,
      product.version::text, product_type.name as product_type_name,
      count(variant.id)::text as variant_count,
      min(variant.sku) as sku_preview,
      product.updated_at::text
    from catalog.products product
    join catalog.product_types product_type
      on product_type.id=product.product_type_id and product_type.organization_id=product.organization_id
    left join catalog.product_variants variant
      on variant.product_id=product.id and variant.organization_id=product.organization_id
    where product.organization_id = ${organizationId}
    group by product.id,product_type.name
    order by product.updated_at desc, product.id desc
  `.execute(db);
  return result.rows.map(asProduct);
}

function escapeLikePattern(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_');
}

export async function listCatalogProductWorkItems(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    query?: string;
    status?: 'ALL' | 'DRAFT' | 'ACTIVE' | 'ARCHIVED' | 'PUBLISHED';
    productTypeId?: string;
    readiness?: 'ALL' | CatalogReadinessState;
    sort?: CatalogProductWorklistSort;
    page?: number;
    pageSize?: number;
  },
): Promise<CatalogProductWorklist> {
  const page = Math.max(1, input.page ?? 1);
  const pageSize = Math.min(100, Math.max(10, input.pageSize ?? 25));
  const offset = (page - 1) * pageSize;
  const query = input.query?.trim();
  const searchPattern = query ? `%${escapeLikePattern(query)}%` : null;
  const normalizedReference = query ? normalizeDisplayReference(query) : '';
  const referencePattern =
    normalizedReference.length >= 2 && /^[A-Z0-9]+$/.test(normalizedReference)
      ? `%${normalizedReference}%`
      : null;
  const status = input.status ?? 'ALL';
  const readiness = input.readiness ?? 'ALL';
  const sort = input.sort ?? 'UPDATED_DESC';
  const productTypeId = input.productTypeId ?? null;

  const [workItems, summary] = await Promise.all([
    sql<{
      id: string;
      display_reference: string | null;
      handle: string;
      title: string;
      description: string | null;
      status: ProductSummary['status'];
      publication_status: ProductSummary['publicationStatus'];
      version: string;
      product_type_name: string;
      product_type_status: 'ACTIVE' | 'ARCHIVED';
      active_variant_count: number;
      sku_preview: string | null;
      updated_at: string;
      default_currency: string;
      priced_variant_count: number;
      public_media_count: number;
      available_variant_count: number;
      category_count: number;
      required_attribute_missing_count: number;
      incomplete_variant_count: number;
      blocker_count: number;
      warning_count: number;
      readiness_state: CatalogReadinessState;
      filtered_total: string;
      primary_media_id: string | null;
      minimum_price: string | null;
      maximum_price: string | null;
      available_quantity: string;
      has_visual_axis: boolean;
      visual_primary_value_count: number;
      visual_primary_media_count: number;
      shared_gallery_media_count: number;
    }>`
      with facts as (
        select product.id,product.display_reference,product.handle,product.title,product.description,product.status,
          product.publication_status,product.version,product.updated_at,product.product_type_id,
          product_type.name as product_type_name,product_type.status as product_type_status,
          organization.default_currency,
          (select placement.asset_id::text from catalog.product_media placement
            join media.media_assets asset on asset.organization_id=placement.organization_id
              and asset.id=placement.asset_id and asset.status in ('READY','ARCHIVED')
            where placement.organization_id=product.organization_id
              and placement.product_id=product.id
            order by placement.is_primary desc,placement.position,placement.id limit 1
          ) primary_media_id,
          (select min(price.amount)::text from pricing.price_definitions price
            join catalog.product_variants priced_variant
              on priced_variant.organization_id=price.organization_id
              and priced_variant.id=price.variant_id and priced_variant.product_id=product.id
              and priced_variant.status='ACTIVE'
            where price.organization_id=product.organization_id
              and price.currency_code=organization.default_currency and price.status='ACTIVE'
              and price.effective_from<=now()
              and (price.effective_to is null or price.effective_to>now())) minimum_price,
          (select max(price.amount)::text from pricing.price_definitions price
            join catalog.product_variants priced_variant
              on priced_variant.organization_id=price.organization_id
              and priced_variant.id=price.variant_id and priced_variant.product_id=product.id
              and priced_variant.status='ACTIVE'
            where price.organization_id=product.organization_id
              and price.currency_code=organization.default_currency and price.status='ACTIVE'
              and price.effective_from<=now()
              and (price.effective_to is null or price.effective_to>now())) maximum_price,
          (select coalesce(sum(level.sellable_quantity-level.reserved_quantity),0)::text
            from catalog.product_variants stock_variant
            join inventory.inventory_items item
              on item.organization_id=stock_variant.organization_id and item.variant_id=stock_variant.id
            left join inventory.inventory_levels level
              on level.organization_id=item.organization_id and level.inventory_item_id=item.id
            where stock_variant.organization_id=product.organization_id
              and stock_variant.product_id=product.id and stock_variant.status='ACTIVE'
          ) available_quantity,
          (select count(*)::integer from catalog.product_variants variant
            where variant.organization_id=product.organization_id
              and variant.product_id=product.id and variant.status='ACTIVE') as active_variant_count,
          (select min(variant.sku) from catalog.product_variants variant
            where variant.organization_id=product.organization_id
              and variant.product_id=product.id and variant.status='ACTIVE') as sku_preview,
          (select count(*)::integer
            from catalog.product_type_attributes required
            join catalog.attribute_definitions definition
              on definition.id=required.attribute_definition_id
              and definition.organization_id=product.organization_id
              and definition.status='ACTIVE'
            left join catalog.product_attribute_values value
              on value.organization_id=product.organization_id and value.product_id=product.id
              and value.attribute_definition_id=required.attribute_definition_id
            where required.organization_id=product.organization_id
              and required.product_type_id=product.product_type_id and required.is_required
              and definition.scope='PRODUCT' and value.id is null
          ) as required_attribute_missing_count,
          (select count(*)::integer from catalog.product_variants variant
            where variant.organization_id=product.organization_id
              and variant.product_id=product.id and variant.status='ACTIVE'
              and not ${catalogVariantIsStructurallyValid({
                organizationId: sql.ref('variant.organization_id'),
                productId: sql.ref('variant.product_id'),
                variantId: sql.ref('variant.id'),
                optionSignature: sql.ref('variant.option_signature'),
              })}
          ) as incomplete_variant_count,
          (select count(*)::integer from catalog.product_variants variant
            where variant.organization_id=product.organization_id
              and variant.product_id=product.id and variant.status='ACTIVE'
              and exists (select 1 from pricing.price_definitions price
                where price.organization_id=product.organization_id and price.variant_id=variant.id
                  and price.currency_code=organization.default_currency and price.status='ACTIVE'
                  and price.effective_from<=now()
                  and (price.effective_to is null or price.effective_to>now()))
          ) as priced_variant_count,
          (select count(*)::integer from catalog.product_media product_media
            join media.media_assets asset
              on asset.id=product_media.asset_id
              and asset.organization_id=product_media.organization_id
            where product_media.organization_id=product.organization_id
              and product_media.product_id=product.id
              and asset.status in ('READY','ARCHIVED') and asset.visibility_class='PUBLIC'
          ) as public_media_count,
          (select count(*)::integer from catalog.product_variants variant
            where variant.organization_id=product.organization_id
              and variant.product_id=product.id and variant.status='ACTIVE'
              and exists (select 1 from inventory.inventory_items item
                join inventory.inventory_levels level
                  on level.inventory_item_id=item.id and level.organization_id=item.organization_id
                where item.organization_id=product.organization_id and item.variant_id=variant.id
                  and level.sellable_quantity-level.reserved_quantity>0)
          ) as available_variant_count,
          (select count(*)::integer from catalog.product_categories product_category
            join catalog.categories category
              on category.id=product_category.category_id
              and category.organization_id=product_category.organization_id
            where product_category.organization_id=product.organization_id
              and product_category.product_id=product.id and category.status='ACTIVE'
          ) as category_count,
          (select exists (
            select 1 from catalog.product_option_axes axis
            where axis.organization_id = product.organization_id
              and axis.product_id = product.id
              and axis.status = 'ACTIVE'
              and axis.is_visual
          )) as has_visual_axis,
          (select count(*)::integer
            from catalog.product_option_values val
            join catalog.product_option_axes axis
              on axis.id = val.option_axis_id
              and axis.organization_id = val.organization_id
            where val.organization_id = product.organization_id
              and val.product_id = product.id
              and axis.status = 'ACTIVE'
              and axis.is_visual
              and val.status = 'ACTIVE'
              and val.is_primary
          ) as visual_primary_value_count,
          (select count(*)::integer
            from catalog.product_media product_media
            join media.media_assets asset
              on asset.id = product_media.asset_id
              and asset.organization_id = product_media.organization_id
            join catalog.product_option_values val
              on val.id = product_media.option_value_id
              and val.organization_id = product_media.organization_id
            join catalog.product_option_axes axis
              on axis.id = val.option_axis_id
              and axis.organization_id = val.organization_id
            where product_media.organization_id = product.organization_id
              and product_media.product_id = product.id
              and axis.status = 'ACTIVE'
              and axis.is_visual
              and val.status = 'ACTIVE'
              and val.is_primary
              and asset.status in ('READY','ARCHIVED')
              and asset.visibility_class = 'PUBLIC'
          ) as visual_primary_media_count,
          (select count(*)::integer
            from catalog.product_media product_media
            join media.media_assets asset
              on asset.id = product_media.asset_id
              and asset.organization_id = product_media.organization_id
            where product_media.organization_id = product.organization_id
              and product_media.product_id = product.id
              and product_media.variant_id is null
              and product_media.option_value_id is null
              and product_media.role in ('GALLERY', 'THUMBNAIL', 'COLOR_GALLERY')
              and asset.status in ('READY','ARCHIVED')
              and asset.visibility_class = 'PUBLIC'
          ) as shared_gallery_media_count
        from catalog.products product
        join platform.organizations organization on organization.id=product.organization_id
        join catalog.product_types product_type
          on product_type.id=product.product_type_id
          and product_type.organization_id=product.organization_id
        where product.organization_id=${input.organizationId}
          and (${status}='ALL'
            or (${status}='PUBLISHED' and product.publication_status='PUBLISHED')
            or (${status}<>'PUBLISHED' and product.status=${status}))
          and (${productTypeId}::uuid is null or product.product_type_id=${productTypeId}::uuid)
          and (${searchPattern}::text is null
            or product.title ilike ${searchPattern} escape '\\'
            or product.handle ilike ${searchPattern} escape '\\'
            or product.id::text = ${query ?? ''}
            or (${referencePattern}::text is not null and replace(product.display_reference,'-','') like ${referencePattern})
            or exists (select 1 from catalog.product_variants searched_variant
              where searched_variant.organization_id=product.organization_id
                and searched_variant.product_id=product.id
                and searched_variant.sku ilike ${searchPattern} escape '\\'))
      ), counts as (
        select facts.*,
          ((case when length(trim(title))=0 or product_type_status<>'ACTIVE' then 1 else 0 end)
            + (case when active_variant_count=0 then 1 else 0 end)
            + (case when required_attribute_missing_count>0 then 1 else 0 end)
            + (case when incomplete_variant_count>0 then 1 else 0 end)
            + (case when has_visual_axis and (visual_primary_value_count<>1 or visual_primary_media_count=0) then 1
                    when not has_visual_axis and shared_gallery_media_count=0 then 1 else 0 end))::integer as blocker_count,
          ((case when active_variant_count=0 or priced_variant_count<active_variant_count then 1 else 0 end)
            + (case when category_count=0 then 1 else 0 end)
            + (case when available_variant_count=0 then 1 else 0 end)
            + (case when nullif(trim(description),'') is null then 1 else 0 end))::integer as warning_count
        from facts
      ), scored as (
        select counts.*,
          case
            when publication_status='PUBLISHED' and (blocker_count>0 or warning_count>0) then 'ATTENTION'
            when publication_status='PUBLISHED' then 'PUBLISHED'
            when blocker_count>0 then 'BLOCKED'
            else 'READY'
          end as readiness_state
        from counts
      ), filtered as (
        select * from scored
        where ${readiness}='ALL' or readiness_state=${readiness}
      )
      select id::text,display_reference,handle,title,description,status,publication_status,version::text,product_type_name,
        product_type_status,
        active_variant_count,sku_preview,updated_at::text,default_currency,priced_variant_count,
        public_media_count,available_variant_count,category_count,required_attribute_missing_count,
        incomplete_variant_count,blocker_count,warning_count,
        readiness_state,primary_media_id,minimum_price,maximum_price,available_quantity,
        has_visual_axis,visual_primary_value_count,visual_primary_media_count,shared_gallery_media_count,
        count(*) over()::text as filtered_total
      from filtered
      order by
        case when ${sort}='ATTENTION_FIRST' then
          case readiness_state
            when 'ATTENTION' then 0
            when 'BLOCKED' then 1
            when 'READY' then 2
            else 3
          end
          else 0
        end,
        case when ${sort}='TITLE_ASC' then lower(title) end asc,
        case when ${sort}='UPDATED_ASC' then updated_at end asc,
        case when ${sort} in ('UPDATED_DESC','ATTENTION_FIRST') then updated_at end desc,
        id desc
      limit ${pageSize} offset ${offset}
    `.execute(db),
    sql<{
      total: string;
      published: string;
      drafts: string;
      archived: string;
    }>`
      select count(*)::text as total,
        count(*) filter(where publication_status='PUBLISHED')::text as published,
        count(*) filter(where status='DRAFT')::text as drafts,
        count(*) filter(where status='ARCHIVED')::text as archived
      from catalog.products where organization_id=${input.organizationId}
    `.execute(db),
  ]);

  // Normalize stale bookmarked pages after filters or deletions shrink the
  // result set. This keeps the worklist useful without weakening its bounds.
  if (workItems.rows.length === 0 && page > 1) {
    return listCatalogProductWorkItems(db, { ...input, page: 1 });
  }

  const totalItems = Number(workItems.rows[0]?.filtered_total ?? 0);
  const summaryRow = summary.rows[0];
  return {
    items: workItems.rows.map((row) => {
      const readiness = readinessFromFacts({
        title: row.product_type_status === 'ACTIVE' ? row.title : '',
        description: row.description,
        publicationStatus: row.publication_status,
        defaultCurrency: row.default_currency,
        activeVariantCount: row.active_variant_count,
        requiredAttributeMissingCount: row.required_attribute_missing_count,
        incompleteVariantCount: row.incomplete_variant_count,
        pricedVariantCount: row.priced_variant_count,
        publicMediaCount: row.public_media_count,
        availableVariantCount: row.available_variant_count,
        categoryCount: row.category_count,
        hasVisualAxis: row.has_visual_axis,
        visualPrimaryValueCount: row.visual_primary_value_count,
        visualPrimaryMediaCount: row.visual_primary_media_count,
        sharedGalleryMediaCount: row.shared_gallery_media_count,
      }).readiness;
      return {
        ...asProduct({
          ...row,
          variant_count: String(row.active_variant_count),
        }),
        readinessState: row.readiness_state,
        blockerCount: row.blocker_count,
        warningCount: row.warning_count,
        attention: readiness.checks.find((check) => check.state !== 'PASS') ?? null,
        primaryMediaId: row.primary_media_id,
        priceRange:
          row.minimum_price && row.maximum_price
            ? {
                minimum: row.minimum_price,
                maximum: row.maximum_price,
                currency: row.default_currency,
              }
            : null,
        availableQuantity: row.available_quantity,
        operationalSignals: {
          defaultCurrency: row.default_currency,
          activeVariantCount: row.active_variant_count,
          pricedVariantCount: row.priced_variant_count,
          publicMediaCount: row.public_media_count,
          availableVariantCount: row.available_variant_count,
          categoryCount: row.category_count,
        },
      };
    }),
    pagination: {
      page,
      pageSize,
      totalItems,
      totalPages: Math.ceil(totalItems / pageSize),
    },
    summary: {
      total: Number(summaryRow?.total ?? 0),
      published: Number(summaryRow?.published ?? 0),
      drafts: Number(summaryRow?.drafts ?? 0),
      archived: Number(summaryRow?.archived ?? 0),
    },
  };
}

/** Compact tenant-scoped read model for operational selectors outside Catalog. */
export async function listCatalogVariantChoicePage(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    query?: string | null | undefined;
    status?: string | null | undefined;
    page?: number | undefined;
    pageSize?: number | undefined;
  },
) {
  const page = Math.max(1, Math.trunc(input.page ?? 1));
  const pageSize = Math.min(60, Math.max(10, Math.trunc(input.pageSize ?? 24)));
  const offset = (page - 1) * pageSize;
  const queryPattern = input.query?.trim() ? `%${input.query.trim()}%` : null;
  const statusFilter = input.status?.trim() || null;

  const result = await sql<{
    id: string;
    sku: string;
    barcode: string | null;
    estimated_cost_amount: string | null;
    product_id: string;
    product_title: string;
    status: string;
    category_name: string | null;
    primary_image_url: string | null;
    inventory_on_hand: number | null;
    option_summary: string;
    filtered_total: string;
  }>`
    select
      variant.id::text,
      variant.sku,
      variant.barcode,
      variant.estimated_cost_amount::text as estimated_cost_amount,
      product.id::text as product_id,
      product.title as product_title,
      variant.status,
      category.name as category_name,
      coalesce(
        (select case
           when asset.visibility_class = 'PUBLIC' then '/api/media/public/' || asset.id::text || '?rendition=thumbnail'
           else '/api/admin/media/' || asset.id::text || '/content?rendition=thumbnail'
         end
         from catalog.product_media media
         join media.media_assets asset on asset.id = media.asset_id and asset.organization_id = media.organization_id
         where media.organization_id = variant.organization_id
           and media.product_id = product.id
           and asset.status in ('READY','ARCHIVED')
           and (media.variant_id = variant.id or media.variant_id is null)
         order by case when media.variant_id = variant.id then 0 else 1 end, media.position asc
         limit 1),
        null
      ) as primary_image_url,
      coalesce(
        (select sum(level.sellable_quantity + level.unavailable_quantity)
         from inventory.inventory_items item
         join inventory.inventory_levels level
           on level.inventory_item_id = item.id
           and level.organization_id = item.organization_id
         where item.organization_id = variant.organization_id
           and item.variant_id = variant.id),
        0
      )::float as inventory_on_hand,
      coalesce(string_agg(axis.name || ': ' || value.display_value, ' · ' order by axis.position,value.position),'') as option_summary,
      count(*) over()::text as filtered_total
    from catalog.product_variants variant
    join catalog.products product
      on product.id=variant.product_id and product.organization_id=variant.organization_id
    left join catalog.categories category
      on category.id=product.primary_category_id and category.organization_id=product.organization_id
    left join catalog.variant_option_values link
      on link.variant_id=variant.id and link.organization_id=variant.organization_id
    left join catalog.product_option_axes axis on axis.id=link.option_axis_id
    left join catalog.product_option_values value on value.id=link.option_value_id
    where variant.organization_id=${input.organizationId}
      ${statusFilter ? sql`and variant.status = ${statusFilter}` : sql``}
      ${
        queryPattern
          ? sql`and (
              product.title ilike ${queryPattern}
              or variant.sku ilike ${queryPattern}
              or variant.barcode ilike ${queryPattern}
              or exists (
                select 1
                from catalog.variant_option_values searched_link
                join catalog.product_option_values searched_value
                  on searched_value.id = searched_link.option_value_id
                  and searched_value.organization_id = searched_link.organization_id
                where searched_link.organization_id = variant.organization_id
                  and searched_link.variant_id = variant.id
                  and searched_value.display_value ilike ${queryPattern}
              )
            )`
          : sql``
      }
    group by variant.id, variant.sku, variant.barcode, variant.estimated_cost_amount, variant.status, variant.organization_id, product.id, product.title, category.name
    order by product.title,variant.sku,variant.id
    limit ${pageSize} offset ${offset}
  `.execute(db);

  if (result.rows.length === 0 && page > 1) {
    return listCatalogVariantChoicePage(db, { ...input, page: 1, pageSize });
  }

  const totalItems = Number(result.rows[0]?.filtered_total ?? 0);
  return {
    items: result.rows.map((row) => ({
      id: row.id,
      sku: row.sku,
      productId: row.product_id,
      productTitle: row.product_title,
      status: row.status,
      optionSummary: row.option_summary,
      barcode: row.barcode ?? null,
      estimatedCostAmount: row.estimated_cost_amount ?? null,
      categoryName: row.category_name ?? null,
      primaryImageUrl: row.primary_image_url ?? null,
      inventoryOnHand: row.inventory_on_hand !== null ? Number(row.inventory_on_hand) : 0,
    })),
    pagination: {
      page,
      pageSize,
      totalItems,
      totalPages: Math.ceil(totalItems / pageSize),
    },
  };
}

/** Legacy unpaginated selector retained for existing operational consumers. */
export async function listCatalogVariantChoices(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  filter?: {
    query?: string | null | undefined;
    status?: string | null | undefined;
  },
): Promise<
  readonly {
    id: string;
    sku: string;
    productId: string;
    productTitle: string;
    status: string;
    optionSummary: string;
    barcode: string | null;
    estimatedCostAmount: string | null;
    categoryName: string | null;
    primaryImageUrl: string | null;
    inventoryOnHand: number;
  }[]
> {
  const queryPattern = filter?.query?.trim() ? `%${filter.query.trim().toLowerCase()}%` : null;
  const statusFilter = filter?.status?.trim() || null;

  const result = await sql<{
    id: string;
    sku: string;
    barcode: string | null;
    estimated_cost_amount: string | null;
    product_id: string;
    product_title: string;
    status: string;
    category_name: string | null;
    primary_image_url: string | null;
    inventory_on_hand: number | null;
    option_summary: string;
  }>`
    select
      variant.id::text,
      variant.sku,
      variant.barcode,
      variant.estimated_cost_amount::text as estimated_cost_amount,
      product.id::text as product_id,
      product.title as product_title,
      variant.status,
      category.name as category_name,
      coalesce(
        (select case
           when asset.visibility_class = 'PUBLIC' then '/api/media/public/' || asset.id::text || '?rendition=thumbnail'
           else '/api/admin/media/' || asset.id::text || '/content?rendition=thumbnail'
         end
         from catalog.product_media media
         join media.media_assets asset on asset.id = media.asset_id and asset.organization_id = media.organization_id
         where media.organization_id = variant.organization_id
           and media.product_id = product.id
           and asset.status in ('READY','ARCHIVED')
           and (media.variant_id = variant.id or media.variant_id is null)
         order by case when media.variant_id = variant.id then 0 else 1 end, media.position asc
         limit 1),
        null
      ) as primary_image_url,
      coalesce(
        (select sum(level.sellable_quantity + level.unavailable_quantity)
         from inventory.inventory_items item
         join inventory.inventory_levels level
           on level.inventory_item_id = item.id
           and level.organization_id = item.organization_id
         where item.organization_id = variant.organization_id
           and item.variant_id = variant.id),
        0
      )::float as inventory_on_hand,
      coalesce(string_agg(axis.name || ': ' || value.display_value, ' · ' order by axis.position,value.position),'') as option_summary
    from catalog.product_variants variant
    join catalog.products product
      on product.id=variant.product_id and product.organization_id=variant.organization_id
    left join catalog.categories category
      on category.id=product.primary_category_id and category.organization_id=product.organization_id
    left join catalog.variant_option_values link
      on link.variant_id=variant.id and link.organization_id=variant.organization_id
    left join catalog.product_option_axes axis on axis.id=link.option_axis_id
    left join catalog.product_option_values value on value.id=link.option_value_id
    where variant.organization_id=${organizationId}
      ${statusFilter ? sql`and variant.status = ${statusFilter}` : sql``}
      ${queryPattern ? sql`and (lower(product.title) like ${queryPattern} or lower(variant.sku) like ${queryPattern} or (variant.barcode is not null and lower(variant.barcode) like ${queryPattern}))` : sql``}
    group by variant.id, variant.sku, variant.barcode, variant.estimated_cost_amount, variant.status, variant.organization_id, product.id, product.title, category.name
    order by product.title,variant.sku,variant.id
  `.execute(db);
  return result.rows.map((row) => ({
    id: row.id,
    sku: row.sku,
    productId: row.product_id,
    productTitle: row.product_title,
    status: row.status,
    optionSummary: row.option_summary,
    barcode: row.barcode ?? null,
    estimatedCostAmount: row.estimated_cost_amount ?? null,
    categoryName: row.category_name ?? null,
    primaryImageUrl: row.primary_image_url ?? null,
    inventoryOnHand: row.inventory_on_hand !== null ? Number(row.inventory_on_hand) : 0,
  }));
}

/** Tenant-scoped operational read model for the Admin Product workspace. */
export async function getCatalogProductWorkspace(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  productId: string,
): Promise<CatalogProductWorkspace | undefined> {
  const product = await sql<{
    id: string;
    display_reference: string | null;
    handle: string;
    title: string;
    description: string | null;
    status: ProductSummary['status'];
    publication_status: ProductSummary['publicationStatus'];
    version: string;
    product_type_id: string;
    product_type_name: string;
    primary_category_id: string | null;
    seo_title: string | null;
    seo_description: string | null;
    inventory_policy: string | null;
    shipping_profile: string | null;
    weight_value: string | null;
    weight_unit: string | null;
    length_value: string | null;
    width_value: string | null;
    height_value: string | null;
    dimension_unit: string | null;
    updated_at: string;
    size_system_id: string | null;
    size_guide_id: string | null;
    guide_outcome: 'INHERIT' | 'DIRECT' | 'NONE' | null;
    no_guide_reason: string | null;
  }>`
    select product.id::text,product.display_reference,product.handle,product.title,product.description,product.status,
      product.publication_status,product.version::text,product.product_type_id::text,
      product_type.name as product_type_name,product.primary_category_id::text,
      product.seo_title,product.seo_description,
      product.inventory_policy,product.shipping_profile,
      product.weight_value::text as weight_value,product.weight_unit,
      product.length_value::text as length_value,product.width_value::text as width_value,
      product.height_value::text as height_value,product.dimension_unit,
      product.updated_at::text,
      sc.size_system_id::text as size_system_id, sc.size_guide_id::text as size_guide_id,
      sc.guide_outcome, sc.no_guide_reason
    from catalog.products product
    join catalog.product_types product_type
      on product_type.id=product.product_type_id and product_type.organization_id=product.organization_id
    left join sizing.product_size_configurations sc 
      on sc.product_id=product.id and sc.organization_id=product.organization_id and sc.status='ACTIVE'
    where product.organization_id=${organizationId} and product.id=${productId}::uuid
  `.execute(db);
  const row = product.rows[0];
  if (!row) return undefined;

  const [
    axes,
    values,
    variants,
    validation,
    categories,
    tags,
    occasions,
    collections,
    attributes,
    information,
    faqs,
    media,
  ] = await Promise.all([
    sql<{
      id: string;
      code: string;
      name: string;
      is_visual: boolean;
      status: 'ACTIVE' | 'ARCHIVED';
      position: number;
      version: string;
    }>`
      select id::text,code,name,is_visual,status,position,version::text from catalog.product_option_axes
      where organization_id=${organizationId} and product_id=${productId}::uuid
      order by status,position,id
    `.execute(db),
    sql<{
      id: string;
      option_axis_id: string;
      code: string;
      label: string;
      is_primary: boolean;
      size_definition_id: string | null;
      color_id: string | null;
      color_code: string | null;
      color_name: string | null;
      color_hex: string | null;
      color_status: CatalogColor['status'] | null;
      color_version: string | null;
      status: 'ACTIVE' | 'ARCHIVED';
      position: number;
      version: string;
    }>`
      select value.id::text,value.option_axis_id::text,value.code,value.display_value as label,
        value.is_primary,value.size_definition_id::text,color.id::text color_id,color.code color_code,
        color.name color_name,color.hex_value color_hex,color.status color_status,
        color.version::text color_version,value.status,value.position,value.version::text
      from catalog.product_option_values value
      join catalog.product_option_axes axis
        on axis.id=value.option_axis_id and axis.organization_id=value.organization_id
      left join catalog.colors color
        on color.id=value.color_id and color.organization_id=value.organization_id
      where value.organization_id=${organizationId} and axis.product_id=${productId}::uuid
      order by value.status,value.position,value.id
    `.execute(db),
    sql<{
      id: string;
      title: string | null;
      sku: string;
      barcode: string | null;
      barcode_symbology: string | null;
      variant_inventory_policy: string | null;
      reorder_point: number | null;
      status: 'ACTIVE' | 'ARCHIVED';
      version: string;
      option_value_ids: string[];
      weight_value: string | null;
      weight_unit: string | null;
      length_value: string | null;
      width_value: string | null;
      height_value: string | null;
      dimension_unit: string | null;
      estimated_cost_amount: string | null;
      latest_acquisition_cost: string | null;
      latest_acquisition_currency: string | null;
      latest_acquisition_state: 'PROVISIONAL' | 'FINALIZED' | 'ADJUSTED' | null;
      latest_acquisition_receipt_number: string | null;
      latest_acquisition_received_at: string | null;
      current_price_amount: string | null;
      current_compare_at_amount: string | null;
      default_currency: string;
      sellable_quantity: string;
      colors: {
        id: string;
        code: string;
        name: string;
        hexValue: string | null;
        status: CatalogColor['status'];
        version: number;
        role: 'PRIMARY' | 'ASSOCIATED';
      }[];
    }>`
      select variant.id::text,variant.title,variant.sku,variant.barcode,
        variant.barcode_symbology,variant.inventory_policy as variant_inventory_policy,variant.reorder_point,
        variant.status,
        variant.version::text,variant.weight_value::text,variant.weight_unit,
        variant.length_value::text,variant.width_value::text,variant.height_value::text,
        variant.dimension_unit,variant.estimated_cost_amount::text as estimated_cost_amount,
        acquisition.unit_cost::text as latest_acquisition_cost,
        acquisition.currency_code as latest_acquisition_currency,
        acquisition.cost_state as latest_acquisition_state,
        acquisition.receipt_number as latest_acquisition_receipt_number,
        acquisition.received_at::text as latest_acquisition_received_at,
        organization.default_currency,
        coalesce((select array_agg(link.option_value_id::text order by link.option_value_id)
          from catalog.variant_option_values link where link.organization_id=variant.organization_id
            and link.variant_id=variant.id),'{}') option_value_ids,
        price.amount::text current_price_amount,price.compare_at_amount::text current_compare_at_amount,
        coalesce(stock.sellable_quantity,0)::text sellable_quantity,
        coalesce((select jsonb_agg(jsonb_build_object('id',color.id::text,'code',color.code,
          'name',color.name,'hexValue',color.hex_value,'status',color.status,
          'version',color.version,'role',link.role) order by link.role desc,link.position,color.name)
          from catalog.variant_colors link join catalog.colors color
            on color.organization_id=link.organization_id and color.id=link.color_id
          where link.organization_id=variant.organization_id and link.variant_id=variant.id),'[]'::jsonb) colors
      from catalog.product_variants variant
      join platform.organizations organization on organization.id=variant.organization_id
      left join lateral (select definition.amount,definition.compare_at_amount
        from pricing.price_definitions definition
        where definition.organization_id=variant.organization_id and definition.variant_id=variant.id
          and definition.currency_code=organization.default_currency and definition.status='ACTIVE'
          and definition.effective_from<=now()
          and (definition.effective_to is null or definition.effective_to>now())
        order by definition.effective_from desc,definition.id desc limit 1) price on true
      left join lateral (select sum(level.sellable_quantity-level.reserved_quantity) sellable_quantity
        from inventory.inventory_items item left join inventory.inventory_levels level
          on level.organization_id=item.organization_id and level.inventory_item_id=item.id
        where item.organization_id=variant.organization_id and item.variant_id=variant.id) stock on true
      left join lateral (
        select ((layer.base_purchase_cost + coalesce((
            select sum(adjustment.delta_total_cost)
            from costing.cost_layer_adjustments adjustment
            where adjustment.organization_id=layer.organization_id
              and adjustment.cost_layer_id=layer.id
          ), 0)) / layer.original_quantity)::numeric(24,8) as unit_cost,
          layer.currency_code, layer.cost_state, receipt.receipt_number, layer.received_at
        from inventory.inventory_items inventory_item
        join costing.cost_layers layer
          on layer.organization_id=inventory_item.organization_id
          and layer.inventory_item_id=inventory_item.id
        join receiving.inbound_receipt_lines receipt_line
          on receipt_line.organization_id=layer.organization_id
          and receipt_line.id=layer.inbound_receipt_line_id
        join receiving.inbound_receipts receipt
          on receipt.organization_id=receipt_line.organization_id
          and receipt.id=receipt_line.inbound_receipt_id
        where inventory_item.organization_id=variant.organization_id
          and inventory_item.variant_id=variant.id
        order by layer.received_at desc, layer.id desc
        limit 1
      ) acquisition on true
      where variant.organization_id=${organizationId} and variant.product_id=${productId}::uuid
      order by variant.sku,variant.id
    `.execute(db),
    getCatalogProductReadiness(db, organizationId, productId),
    sql<{ category_id: string }>`
      select category_id::text from catalog.product_categories
      where organization_id=${organizationId} and product_id=${productId}::uuid
      order by category_id
    `.execute(db),
    sql<{ tag_id: string }>`
      select tag_id::text from catalog.product_tags
      where organization_id=${organizationId} and product_id=${productId}::uuid
      order by tag_id
    `.execute(db),
    sql<{ occasion_id: string }>`
      select occasion_id::text from catalog.product_occasions
      where organization_id=${organizationId} and product_id=${productId}::uuid
      order by occasion_id
    `.execute(db),
    sql<{ collection_id: string }>`
      select collection_id::text from catalog.product_collections
      where organization_id=${organizationId} and product_id=${productId}::uuid
      order by collection_id
    `.execute(db),
    sql<{
      id: string;
      code: string;
      name: string;
      value_type: CatalogProductAttribute['valueType'];
      is_required: boolean;
      is_filterable: boolean;
      is_searchable: boolean;
      value_json: string | boolean | null;
      reference_options: {
        id: string;
        code: string;
        label: string;
        status: 'ACTIVE' | 'ARCHIVED';
        position: number;
        version: number;
        selectionCount: number;
      }[];
    }>`
      select definition.id::text,definition.code,definition.name,definition.value_type,
        binding.is_required,definition.is_filterable,definition.is_searchable,
        case definition.value_type
          when 'TEXT' then to_jsonb(value.value_text)
          when 'INTEGER' then to_jsonb(value.value_integer::text)
          when 'DECIMAL' then to_jsonb(value.value_decimal::text)
          when 'BOOLEAN' then to_jsonb(value.value_boolean)
          when 'DATE' then to_jsonb(value.value_date::text)
          when 'REFERENCE' then to_jsonb(value.value_reference_id::text)
        end as value_json,
        coalesce((select jsonb_agg(jsonb_build_object(
          'id',option.id::text,'code',option.code,'label',option.label,'status',option.status,
          'position',option.position,'version',option.version,'selectionCount',
          (select count(*) from catalog.product_attribute_values selection
            where selection.organization_id=option.organization_id
              and selection.value_reference_id=option.id)
          + (select count(*) from catalog.variant_attribute_values selection
            where selection.organization_id=option.organization_id
              and selection.value_reference_id=option.id))
          order by option.status,option.position,option.label,option.id)
          from catalog.attribute_reference_options option
          where option.organization_id=${organizationId}
            and option.attribute_definition_id=definition.id
            and (option.status='ACTIVE' or option.id=value.value_reference_id)),'[]'::jsonb)
          as reference_options
      from catalog.product_type_attributes binding
      join catalog.attribute_definitions definition
        on definition.id=binding.attribute_definition_id
        and definition.organization_id=${organizationId}
      left join catalog.product_attribute_values value
        on value.organization_id=${organizationId} and value.product_id=${productId}::uuid
        and value.attribute_definition_id=definition.id
      where binding.organization_id=${organizationId}
        and binding.product_type_id=${row.product_type_id}::uuid
        and definition.scope='PRODUCT' and definition.status='ACTIVE'
      order by binding.is_required desc,definition.name,definition.id
    `.execute(db),
    sql<{
      group_id: string;
      group_title: string;
      item_id: string | null;
      item_label: string | null;
      item_value: string | null;
    }>`
      select information_group.id::text as group_id,information_group.title as group_title,
        item.id::text as item_id,item.label as item_label,item.value_text as item_value
      from catalog.product_information_groups information_group
      left join catalog.product_information_items item
        on item.organization_id=information_group.organization_id
        and item.group_id=information_group.id
      where information_group.organization_id=${organizationId}
        and information_group.product_id=${productId}::uuid
      order by information_group.position,information_group.id,item.position,item.id
    `.execute(db),
    sql<{ id: string; question: string; answer: string }>`
      select id::text,question,answer from catalog.product_faqs
      where organization_id=${organizationId} and product_id=${productId}::uuid
      order by position,id
    `.execute(db),
    sql<{
      id: string;
      asset_id: string;
      variant_id: string | null;
      option_value_id: string | null;
      role: CatalogProductMedia['role'];
      is_primary: boolean;
      position: number;
      title: string | null;
      alt_text: string | null;
      visibility_class: CatalogProductMedia['visibility'];
      width_px: number | null;
      height_px: number | null;
      pending_import: boolean;
    }>`select placement.id::text,placement.asset_id::text,placement.variant_id::text,
        placement.option_value_id::text,placement.role,placement.is_primary,placement.position,
        asset.title,coalesce(placement.alt_text_override,asset.alt_text) alt_text,
        asset.visibility_class,object.width_px,object.height_px,
        (asset.status='PENDING_UPLOAD') pending_import
      from catalog.product_media placement join media.media_assets asset
        on asset.organization_id=placement.organization_id and asset.id=placement.asset_id
      left join media.media_objects object on object.organization_id=asset.organization_id
        and object.id=asset.current_object_id
      where placement.organization_id=${organizationId} and placement.product_id=${productId}::uuid
        and (asset.status in ('READY','ARCHIVED') or
          (asset.status='PENDING_UPLOAD' and exists(
            select 1 from media.external_image_imports job
            where job.organization_id=asset.organization_id and job.asset_id=asset.id
              and job.status in ('PENDING','PROCESSING','RETRY_WAIT'))))
      order by placement.is_primary desc,placement.position,placement.id`.execute(db),
  ]);
  if (!validation) return undefined;

  return {
    id: row.id,
    displayReference: row.display_reference,
    handle: row.handle,
    title: row.title,
    description: row.description,
    status: row.status,
    publicationStatus: row.publication_status,
    version: Number(row.version),
    productTypeId: row.product_type_id,
    productTypeName: row.product_type_name,
    inventoryPolicy: (row.inventory_policy as 'DENY' | 'CONTINUE') ?? 'DENY',
    shippingProfile: (row.shipping_profile as 'STANDARD' | 'FRAGILE' | 'HEAVY') ?? 'STANDARD',
    sizeSystemId: row.size_system_id,
    sizeGuideId: row.size_guide_id,
    sizingGuideSource:
      row.guide_outcome === 'DIRECT'
        ? 'DIRECT'
        : row.guide_outcome === 'NONE'
          ? 'NONE'
          : row.guide_outcome === 'INHERIT'
            ? 'CATEGORY'
            : null,
    noGuideReason: row.no_guide_reason,
    shipping:
      row.weight_value && row.weight_unit
        ? {
            weight: { value: row.weight_value, unit: row.weight_unit },
            dimensions:
              row.length_value && row.width_value && row.height_value && row.dimension_unit
                ? {
                    length: row.length_value,
                    width: row.width_value,
                    height: row.height_value,
                    unit: row.dimension_unit,
                  }
                : null,
          }
        : row.length_value && row.width_value && row.height_value && row.dimension_unit
          ? {
              weight: null,
              dimensions: {
                length: row.length_value,
                width: row.width_value,
                height: row.height_value,
                unit: row.dimension_unit,
              },
            }
          : null,
    variantCount: variants.rows.length,
    skuPreview: variants.rows[0]?.sku ?? null,
    updatedAt: row.updated_at,
    options: axes.rows.map((axis) => ({
      id: axis.id,
      code: axis.code,
      name: axis.name,
      isVisual: axis.is_visual,
      status: axis.status,
      position: axis.position,
      version: Number(axis.version),
      values: values.rows
        .filter((value) => value.option_axis_id === axis.id)
        .map((value) => ({
          id: value.id,
          code: value.code,
          label: value.label,
          isPrimary: value.is_primary,
          status: value.status,
          position: value.position,
          version: Number(value.version),
          sizeDefinitionId: value.size_definition_id,
          color:
            value.color_id && value.color_code && value.color_name && value.color_status
              ? {
                  id: value.color_id,
                  code: value.color_code,
                  name: value.color_name,
                  hexValue: value.color_hex,
                  status: value.color_status,
                  version: Number(value.color_version),
                }
              : null,
        })),
    })),
    variants: variants.rows.map((variant) => ({
      id: variant.id,
      title: variant.title,
      sku: variant.sku,
      barcode: variant.barcode,
      barcodeSymbology: (variant.barcode_symbology as 'EAN13' | 'CODE128' | 'UPCA') ?? null,
      inventoryPolicy: (variant.variant_inventory_policy as 'DENY' | 'CONTINUE') ?? null,
      reorderPoint:
        variant.reorder_point !== null && variant.reorder_point !== undefined
          ? Number(variant.reorder_point)
          : null,
      status: variant.status,
      version: Number(variant.version),
      optionValueIds: variant.option_value_ids,
      primaryColor: variant.colors.find((color) => color.role === 'PRIMARY') ?? null,
      associatedColors: variant.colors.filter((color) => color.role === 'ASSOCIATED'),
      weight:
        variant.weight_value && variant.weight_unit
          ? { value: variant.weight_value, unit: variant.weight_unit }
          : row.weight_value && row.weight_unit
            ? { value: row.weight_value, unit: row.weight_unit }
            : null,
      dimensions:
        variant.length_value &&
        variant.width_value &&
        variant.height_value &&
        variant.dimension_unit
          ? {
              length: variant.length_value,
              width: variant.width_value,
              height: variant.height_value,
              unit: variant.dimension_unit,
            }
          : row.length_value && row.width_value && row.height_value && row.dimension_unit
            ? {
                length: row.length_value,
                width: row.width_value,
                height: row.height_value,
                unit: row.dimension_unit,
              }
            : null,
      shipping:
        (variant.weight_value && variant.weight_unit) ||
        (row.weight_value && row.weight_unit) ||
        (variant.length_value &&
          variant.width_value &&
          variant.height_value &&
          variant.dimension_unit) ||
        (row.length_value && row.width_value && row.height_value && row.dimension_unit)
          ? {
              weight:
                variant.weight_value && variant.weight_unit
                  ? { value: variant.weight_value, unit: variant.weight_unit }
                  : row.weight_value && row.weight_unit
                    ? { value: row.weight_value, unit: row.weight_unit }
                    : null,
              dimensions:
                variant.length_value &&
                variant.width_value &&
                variant.height_value &&
                variant.dimension_unit
                  ? {
                      length: variant.length_value,
                      width: variant.width_value,
                      height: variant.height_value,
                      unit: variant.dimension_unit,
                    }
                  : row.length_value && row.width_value && row.height_value && row.dimension_unit
                    ? {
                        length: row.length_value,
                        width: row.width_value,
                        height: row.height_value,
                        unit: row.dimension_unit,
                      }
                    : null,
            }
          : null,
      estimatedCostAmount: variant.estimated_cost_amount ?? null,
      latestAcquisitionCost:
        variant.latest_acquisition_cost &&
        variant.latest_acquisition_currency &&
        variant.latest_acquisition_state &&
        variant.latest_acquisition_receipt_number &&
        variant.latest_acquisition_received_at
          ? {
              amount: variant.latest_acquisition_cost,
              currency: variant.latest_acquisition_currency,
              state: variant.latest_acquisition_state,
              receiptNumber: variant.latest_acquisition_receipt_number,
              receivedAt: variant.latest_acquisition_received_at,
            }
          : null,
      currentPrice: variant.current_price_amount
        ? {
            amount: variant.current_price_amount,
            compareAtAmount: variant.current_compare_at_amount,
            currency: variant.default_currency,
          }
        : null,
      sellableQuantity: variant.sellable_quantity,
      media: media.rows
        .filter((placement) => placement.variant_id === variant.id)
        .map((placement) => ({
          id: placement.id,
          assetId: placement.asset_id,
          variantId: placement.variant_id,
          optionValueId: placement.option_value_id,
          role: placement.role,
          isPrimary: placement.is_primary,
          position: placement.position,
          title: placement.title,
          altText: placement.alt_text,
          visibility: placement.visibility_class,
          width: placement.width_px,
          height: placement.height_px,
        })),
    })),
    media: media.rows.map((placement) => ({
      id: placement.id,
      assetId: placement.asset_id,
      variantId: placement.variant_id,
      optionValueId: placement.option_value_id,
      role: placement.role,
      isPrimary: placement.is_primary,
      position: placement.position,
      title: placement.title,
      altText: placement.alt_text,
      visibility: placement.visibility_class,
      width: placement.width_px,
      height: placement.height_px,
      pendingImport: placement.pending_import,
    })),
    readiness: validation.readiness,
    operationalSignals: validation.operationalSignals,
    organization: {
      categoryIds: categories.rows.map((category) => category.category_id),
      primaryCategoryId: row.primary_category_id,
      tagIds: tags.rows.map((tag) => tag.tag_id),
      occasionIds: occasions.rows.map((occasion) => occasion.occasion_id),
      collectionIds: collections.rows.map((collection) => collection.collection_id),
      attributes: attributes.rows.map((attribute) => ({
        id: attribute.id,
        code: attribute.code,
        name: attribute.name,
        valueType: attribute.value_type,
        required: attribute.is_required,
        filterable: attribute.is_filterable,
        searchable: attribute.is_searchable,
        value: attribute.value_json,
        referenceOptions: attribute.reference_options,
      })),
    },
    content: {
      informationGroups: information.rows
        .filter(
          (entry, index, entries) =>
            entries.findIndex((candidate) => candidate.group_id === entry.group_id) === index,
        )
        .map((group) => ({
          id: group.group_id,
          title: group.group_title,
          items: information.rows
            .filter((item) => item.group_id === group.group_id && item.item_id)
            .map((item) => ({
              id: item.item_id!,
              label: item.item_label!,
              value: item.item_value!,
            })),
        })),
      faqs: faqs.rows,
      seoTitle: row.seo_title,
      seoDescription: row.seo_description,
    },
  };
}

export interface StorefrontProduct {
  readonly id: string;
  readonly handle: string;
  readonly title: string;
  readonly description: string | null;
  readonly seoTitle: string | null;
  readonly seoDescription: string | null;
  readonly ratingSummary?: {
    readonly productId: string;
    readonly ratingCount: number;
    readonly ratingSum: number;
    readonly averageRating: string | null;
    readonly formattedAverage: string | null;
    readonly rating1Count: number;
    readonly rating2Count: number;
    readonly rating3Count: number;
    readonly rating4Count: number;
    readonly rating5Count: number;
    readonly textReviewCount: number;
    readonly mediaReviewCount: number;
    readonly verifiedReviewCount: number;
    readonly distributionPercentages: {
      readonly star1: number;
      readonly star2: number;
      readonly star3: number;
      readonly star4: number;
      readonly star5: number;
    };
    readonly updatedAt: string;
  } | null;
  readonly shipping?: {
    readonly weight: { readonly value: string; readonly unit: string } | null;
    readonly dimensions: {
      readonly length: string;
      readonly width: string;
      readonly height: string;
      readonly unit: string;
    } | null;
  } | null;
  readonly options: readonly {
    id: string;
    code: string;
    name: string;
    isVisual: boolean;
    values: readonly {
      id: string;
      code: string;
      label: string;
      colorHex?: string;
      isPrimary?: boolean;
    }[];
  }[];
  readonly variants: readonly {
    id: string;
    sku: string;
    optionValueIds: readonly string[];
    available: boolean;
    stockStatus?: 'AVAILABLE' | 'OUT_OF_STOCK' | 'UNAVAILABLE';
    shipping?: {
      readonly weight: { readonly value: string; readonly unit: string } | null;
      readonly dimensions: {
        readonly length: string;
        readonly width: string;
        readonly height: string;
        readonly unit: string;
      } | null;
    } | null;
  }[];
  readonly media: readonly {
    id: string;
    variantId: string | null;
    optionValueId: string | null;
    role: string;
    altText: string | null;
    isPrimary: boolean;
    width?: number | null;
    height?: number | null;
  }[];
  readonly primaryCategory?: {
    readonly id: string;
    readonly name: string;
    readonly handle: string;
    readonly path: string;
  } | null;
  readonly details: readonly { group: string; label: string; value: string }[];
  readonly faqs: readonly { question: string; answer: string }[];
}

export interface StorefrontProductCard {
  readonly id: string;
  readonly handle: string;
  readonly title: string;
  readonly description: string | null;
}

/** Public listings return only published catalog truth. */
export async function listStorefrontCatalogProducts(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  query?: string,
): Promise<readonly StorefrontProductCard[]> {
  const term = query?.trim();
  const result = await sql<StorefrontProductCard>`
    select product.id::text,product.handle,product.title,product.description from catalog.products product
    where product.organization_id=${organizationId} and product.status='ACTIVE'
      and product.publication_status='PUBLISHED'
      and ${catalogProductHasCoherentActiveVariants(
        sql.ref('product.organization_id'),
        sql.ref('product.id'),
      )}
      and (${term ?? null}::text is null or to_tsvector('simple',coalesce(product.title,'') || ' ' || coalesce(product.description,'')) @@ websearch_to_tsquery('simple',${term ?? null}))
    order by product.published_at desc nulls last,product.id desc limit 48
  `.execute(db);
  return result.rows;
}

/** Public read deliberately filters lifecycle and publication state before any detail is loaded. */
export async function getStorefrontCatalogProduct(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  handle: string,
): Promise<StorefrontProduct | undefined> {
  const product = await sql<{
    id: string;
    handle: string;
    title: string;
    description: string | null;
    seo_title: string | null;
    seo_description: string | null;
    weight_value: string | null;
    weight_unit: string | null;
    length_value: string | null;
    width_value: string | null;
    height_value: string | null;
    dimension_unit: string | null;
    product_type_id: string;
    primary_category_id: string | null;
  }>`
    select product.id,product.handle,product.title,product.description,product.seo_title,product.seo_description,
      product.product_type_id::text,
      product.weight_value::text,product.weight_unit,product.length_value::text,product.width_value::text,
      product.height_value::text,product.dimension_unit,
      product.primary_category_id::text
    from catalog.products product
    where product.organization_id = ${organizationId} and product.handle = ${handle}
      and product.status = 'ACTIVE' and product.publication_status = 'PUBLISHED'
      and ${catalogProductHasCoherentActiveVariants(
        sql.ref('product.organization_id'),
        sql.ref('product.id'),
      )}
  `.execute(db);
  const row = product.rows[0];
  if (!row) return undefined;

  const baseShipping =
    row.weight_value || row.length_value
      ? {
          weight:
            row.weight_value && row.weight_unit
              ? { value: row.weight_value, unit: row.weight_unit }
              : null,
          dimensions:
            row.length_value && row.width_value && row.height_value && row.dimension_unit
              ? {
                  length: row.length_value,
                  width: row.width_value,
                  height: row.height_value,
                  unit: row.dimension_unit,
                }
              : null,
        }
      : null;

  const axes = await sql<{ id: string; code: string; name: string; is_visual: boolean }>`
    select id, code, name, is_visual from catalog.product_option_axes
    where organization_id=${organizationId} and product_id=${row.id}
      and status='ACTIVE' order by position,id
  `.execute(db);
  const options = await Promise.all(
    axes.rows.map(async (axis) => {
      const values = await sql<{
        id: string;
        code: string;
        display_value: string;
        hex_value: string | null;
        is_primary: boolean;
      }>`
        select value.id, value.code, value.display_value, color.hex_value, value.is_primary
        from catalog.product_option_values value left join catalog.colors color on color.id = value.color_id
        where value.organization_id=${organizationId} and value.option_axis_id=${axis.id}
          and value.status='ACTIVE' order by value.position,value.id
      `.execute(db);
      return {
        id: axis.id,
        code: axis.code,
        name: axis.name,
        isVisual: Boolean(axis.is_visual),
        values: values.rows.map((value) => ({
          id: value.id,
          code: value.code,
          label: value.display_value,
          isPrimary: Boolean(value.is_primary),
          ...(value.hex_value ? { colorHex: value.hex_value } : {}),
        })),
      };
    }),
  );
  const variants = await sql<{
    id: string;
    sku: string;
    option_value_ids: string[];
    available: boolean;
    weight_value: string | null;
    weight_unit: string | null;
    length_value: string | null;
    width_value: string | null;
    height_value: string | null;
    dimension_unit: string | null;
  }>`
    select variant.id,variant.sku,
      variant.weight_value::text,variant.weight_unit,variant.length_value::text,variant.width_value::text,
      variant.height_value::text,variant.dimension_unit,
      coalesce(array_agg(link.option_value_id order by link.option_value_id)
        filter (where link.option_value_id is not null),'{}') as option_value_ids,
      coalesce(bool_or(level.sellable_quantity-level.reserved_quantity>0),false) as available
    from catalog.product_variants variant
    left join catalog.variant_option_values link
      on link.organization_id=variant.organization_id and link.variant_id=variant.id
    left join inventory.inventory_items item on item.variant_id=variant.id and item.organization_id=variant.organization_id
    left join inventory.inventory_levels level on level.inventory_item_id=item.id and level.organization_id=variant.organization_id
    where variant.organization_id=${organizationId} and variant.product_id=${row.id}
      and variant.status='ACTIVE'
    group by variant.id, variant.sku, variant.weight_value, variant.weight_unit, variant.length_value, variant.width_value, variant.height_value, variant.dimension_unit
    order by variant.sku
  `.execute(db);
  const media = await sql<{
    id: string;
    variant_id: string | null;
    option_value_id: string | null;
    role: string;
    alt_text: string | null;
    is_primary: boolean;
    width_px: number | null;
    height_px: number | null;
    rendition_versions: Partial<Record<'thumbnail' | 'card' | 'pdp' | 'zoom', string>> | null;
  }>`
    select link.asset_id::text as id,link.variant_id::text,link.option_value_id::text,
      link.role,coalesce(link.alt_text_override,asset.alt_text) alt_text,link.is_primary,
      object.width_px,object.height_px,
      renditions.versions as rendition_versions
    from catalog.product_media link
    join media.media_assets asset
      on asset.id=link.asset_id and asset.organization_id=link.organization_id
    join media.media_objects object
      on object.id=asset.current_object_id and object.organization_id=asset.organization_id
    left join lateral (
      select jsonb_object_agg(latest.rendition_key, latest.checksum_sha256) as versions
      from (
        select distinct on (rendition.rendition_key)
          rendition.rendition_key, rendition.checksum_sha256
        from media.media_renditions rendition
        where rendition.organization_id=asset.organization_id
          and rendition.asset_id=asset.id
          and rendition.source_object_id=asset.current_object_id
          and asset.asset_type='IMAGE'
          and rendition.storage_provider<>'url'
          and rendition.mime_type in ('image/webp','image/avif')
          and rendition.rendition_key in ('thumbnail','card','pdp','zoom')
        order by rendition.rendition_key, rendition.created_at desc
      ) latest
    ) renditions on true
    where link.organization_id=${organizationId} and link.product_id=${row.id}
      and asset.status in ('READY','ARCHIVED') and asset.visibility_class='PUBLIC'
    order by link.is_primary desc,link.position,link.id
  `.execute(db);
  const details = await sql<{ group_title: string; label: string; value_text: string }>`
    select information_group.title as group_title, item.label, item.value_text
    from catalog.product_information_groups information_group
    join catalog.product_information_items item
      on item.organization_id=information_group.organization_id and item.group_id=information_group.id
    where information_group.organization_id=${organizationId}
      and information_group.product_id=${row.id}
    order by information_group.position, item.position, item.id
  `.execute(db);
  const keyAttributes = await sql<{ label: string; value_text: string }>`
    select definition.name as label,
      case definition.value_type
        when 'TEXT' then value.value_text
        when 'INTEGER' then value.value_integer::text
        when 'DECIMAL' then value.value_decimal::text
        when 'BOOLEAN' then case when value.value_boolean then 'Yes' else 'No' end
        when 'DATE' then value.value_date::text
        when 'REFERENCE' then reference_option.label
      end as value_text
    from catalog.product_type_attributes binding
    join catalog.attribute_definitions definition
      on definition.organization_id=binding.organization_id
      and definition.id=binding.attribute_definition_id
    join catalog.product_attribute_values value
      on value.organization_id=binding.organization_id
      and value.product_id=${row.id}
      and value.attribute_definition_id=definition.id
    left join catalog.attribute_reference_options reference_option
      on reference_option.organization_id=value.organization_id
      and reference_option.attribute_definition_id=value.attribute_definition_id
      and reference_option.id=value.value_reference_id
    where binding.organization_id=${organizationId}
      and binding.product_type_id=${row.product_type_id}::uuid
      and definition.scope='PRODUCT'
      and definition.status='ACTIVE'
    order by binding.is_required desc,definition.name,definition.id
  `.execute(db);
  const faqs = await sql<{ question: string; answer: string }>`
    select question,answer from catalog.product_faqs
    where organization_id=${organizationId} and product_id=${row.id} order by position,id
  `.execute(db);

  const effectiveCategoryId =
    row.primary_category_id ??
    (
      await sql<{ category_id: string }>`
        select category_id::text from catalog.product_categories
        where organization_id = ${organizationId} and product_id = ${row.id}::uuid
        limit 1
      `.execute(db)
    ).rows[0]?.category_id ??
    null;

  const categoryResult = effectiveCategoryId
    ? await sql<{ id: string; name: string; handle: string; path: string }>`
        with recursive tree as (
          select id, name, handle, parent_category_id, handle::text as path
          from catalog.categories
          where organization_id = ${organizationId} and parent_category_id is null and status = 'ACTIVE'
          union all
          select child.id, child.name, child.handle, child.parent_category_id, tree.path || '/' || child.handle
          from catalog.categories child join tree on tree.id = child.parent_category_id
          where child.organization_id = ${organizationId} and child.status = 'ACTIVE'
        )
        select id::text, name, handle, path from tree where id = ${effectiveCategoryId}::uuid
      `.execute(db)
    : { rows: [] };

  const primaryCategory = categoryResult.rows[0]
    ? {
        id: categoryResult.rows[0].id,
        name: categoryResult.rows[0].name,
        handle: categoryResult.rows[0].handle,
        path: categoryResult.rows[0].path,
      }
    : null;

  return {
    id: row.id,
    handle: row.handle,
    title: row.title,
    description: row.description,
    seoTitle: row.seo_title,
    seoDescription: row.seo_description,
    primaryCategory,
    shipping: baseShipping,
    options,
    variants: variants.rows.map((variant) => {
      const effectiveWeight =
        variant.weight_value && variant.weight_unit
          ? { value: variant.weight_value, unit: variant.weight_unit }
          : (baseShipping?.weight ?? null);
      const effectiveDimensions =
        variant.length_value &&
        variant.width_value &&
        variant.height_value &&
        variant.dimension_unit
          ? {
              length: variant.length_value,
              width: variant.width_value,
              height: variant.height_value,
              unit: variant.dimension_unit,
            }
          : (baseShipping?.dimensions ?? null);
      const effectiveShipping =
        effectiveWeight || effectiveDimensions
          ? {
              weight: effectiveWeight,
              dimensions: effectiveDimensions,
            }
          : null;

      return {
        id: variant.id,
        sku: variant.sku,
        optionValueIds: variant.option_value_ids,
        available: variant.available,
        stockStatus: variant.available ? 'AVAILABLE' : 'OUT_OF_STOCK',
        shipping: effectiveShipping,
      };
    }),
    media: media.rows.map((asset) => ({
      id: asset.id,
      variantId: asset.variant_id,
      optionValueId: asset.option_value_id,
      role: asset.role,
      altText: asset.alt_text,
      isPrimary: asset.is_primary,
      width: asset.width_px,
      height: asset.height_px,
      ...(asset.rendition_versions ? { renditionVersions: asset.rendition_versions } : {}),
    })),
    details: [
      ...keyAttributes.rows.map((attribute) => ({
        group: 'Key Attributes',
        label: attribute.label,
        value: attribute.value_text,
      })),
      ...details.rows
        .filter(
          (detail) =>
            detail.group_title.toLocaleLowerCase('en') !== 'key attributes' ||
            !keyAttributes.rows.some(
              (attribute) =>
                attribute.label.toLocaleLowerCase('en') === detail.label.toLocaleLowerCase('en'),
            ),
        )
        .map((detail) => ({
          group: detail.group_title,
          label: detail.label,
          value: detail.value_text,
        })),
    ],
    faqs: faqs.rows.map((faq) => ({ question: faq.question, answer: faq.answer })),
    ratingSummary: await (async () => {
      const summaryRow = await sql<{
        rating_count: number;
        rating_sum: number;
        rating_1_count: number;
        rating_2_count: number;
        rating_3_count: number;
        rating_4_count: number;
        rating_5_count: number;
        text_review_count: number;
        media_review_count: number;
        verified_review_count: number;
        average_rating: string | null;
        updated_at: string;
      }>`
        select
          rating_count, rating_sum,
          rating_1_count, rating_2_count, rating_3_count, rating_4_count, rating_5_count,
          text_review_count, media_review_count, verified_review_count,
          case when rating_count = 0 then null
               else (rating_sum::numeric / rating_count)::numeric(10,4)::text
          end as average_rating,
          updated_at::text
        from reviews.product_rating_summary
        where organization_id = ${organizationId} and product_id = ${row.id}::uuid
      `.execute(db);
      const s = summaryRow.rows[0];
      if (!s) return null;
      const count = s.rating_count;
      const pct = (val: number) => (count > 0 ? Math.round((val / count) * 100) : 0);
      return {
        productId: row.id,
        ratingCount: s.rating_count,
        ratingSum: s.rating_sum,
        averageRating: s.average_rating ? Number(s.average_rating).toFixed(1) : null,
        formattedAverage: s.average_rating ? Number(s.average_rating).toFixed(1) : null,
        rating1Count: s.rating_1_count,
        rating2Count: s.rating_2_count,
        rating3Count: s.rating_3_count,
        rating4Count: s.rating_4_count,
        rating5Count: s.rating_5_count,
        textReviewCount: s.text_review_count,
        mediaReviewCount: s.media_review_count,
        verifiedReviewCount: s.verified_review_count,
        distributionPercentages: {
          star1: pct(s.rating_1_count),
          star2: pct(s.rating_2_count),
          star3: pct(s.rating_3_count),
          star4: pct(s.rating_4_count),
          star5: pct(s.rating_5_count),
        },
        updatedAt: s.updated_at,
      };
    })(),
  };
}
export async function listCatalogCategories(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
): Promise<
  readonly {
    id: string;
    name: string;
    handle: string;
    status: 'ACTIVE' | 'INACTIVE' | 'ARCHIVED';
    effectiveStatus: 'ACTIVE' | 'INACTIVE';
    effectiveStatusReason: 'ACTIVE' | 'SELF_INACTIVE' | 'ANCESTOR_INACTIVE';
    parentCategoryId: string | null;
    path: string;
    depth: number;
    position: number;
    productCount: number;
    childCount: number;
    version: number;
    updatedAt: string;
  }[]
> {
  const result = await sql<{
    id: string;
    name: string;
    handle: string;
    status: 'ACTIVE' | 'INACTIVE' | 'ARCHIVED';
    parent_category_id: string | null;
    position: number;
    effective_status: 'ACTIVE' | 'INACTIVE';
    effective_status_reason: 'ACTIVE' | 'SELF_INACTIVE' | 'ANCESTOR_INACTIVE';
    path: string;
    depth: number;
    version: number;
    updated_at: Date;
    product_count: string;
    child_count: string;
  }>`
    with recursive category_tree as (
      select 
        category.id,
        category.name,
        category.handle,
        category.status,
        category.parent_category_id,
        category.position,
        category.version,
        category.updated_at,
        case 
          when category.status = 'ACTIVE' then 'ACTIVE' 
          else 'INACTIVE' 
        end::text as effective_status,
        case 
          when category.status = 'ACTIVE' then 'ACTIVE' 
          else 'SELF_INACTIVE' 
        end::text as effective_status_reason,
        category.name::text as path,
        0::integer as depth,
        array[category.id] as visited
      from catalog.categories category
      where category.organization_id=${organizationId}
        and category.parent_category_id is null
        
      union all
      
      select 
        child.id,
        child.name,
        child.handle,
        child.status,
        child.parent_category_id,
        child.position,
        child.version,
        child.updated_at,
        case 
          when parent.effective_status = 'INACTIVE' or parent.status = 'ARCHIVED' then 'INACTIVE'
          when child.status = 'ACTIVE' then 'ACTIVE' 
          else 'INACTIVE' 
        end::text as effective_status,
        case 
          when parent.effective_status = 'INACTIVE' or parent.status = 'ARCHIVED' then 'ANCESTOR_INACTIVE'
          when child.status = 'ACTIVE' then 'ACTIVE' 
          else 'SELF_INACTIVE' 
        end::text as effective_status_reason,
        (parent.path || ' / ' || child.name)::text,
        parent.depth+1,
        parent.visited || child.id
      from catalog.categories child
      join category_tree parent on parent.id=child.parent_category_id
      where child.organization_id=${organizationId}
        and not child.id=any(parent.visited)
    )
    select 
      tree.id::text,
      tree.name,
      tree.handle,
      tree.status,
      tree.parent_category_id::text,
      tree.position::integer,
      tree.version::integer,
      tree.updated_at,
      tree.effective_status,
      tree.effective_status_reason,
      tree.path,
      tree.depth,
      (select count(*)::text from catalog.product_categories pc where pc.category_id = tree.id and pc.organization_id = ${organizationId}) as product_count,
      (select count(*)::text from catalog.categories c where c.parent_category_id = tree.id and c.organization_id = ${organizationId}) as child_count
    from category_tree tree
    order by tree.path, tree.position, tree.id
  `.execute(db);

  return result.rows.map((row) => ({
    id: row.id,
    name: row.name,
    handle: row.handle,
    status: row.status,
    effectiveStatus: row.effective_status as 'ACTIVE' | 'INACTIVE',
    effectiveStatusReason: row.effective_status_reason as
      'ACTIVE' | 'SELF_INACTIVE' | 'ANCESTOR_INACTIVE',
    parentCategoryId: row.parent_category_id,
    path: row.path,
    depth: row.depth,
    position: row.position,
    productCount: Number(row.product_count),
    childCount: Number(row.child_count),
    version: row.version,
    updatedAt: row.updated_at.toISOString(),
  }));
}

export async function updateCatalogCategory(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    categoryId: string;
    name?: string;
    handle?: string;
    status?: 'ACTIVE' | 'INACTIVE' | 'ARCHIVED';
    parentCategoryId?: string | null;
    position?: number;
    expectedVersion: number;
  },
): Promise<void> {
  await db.transaction().execute(async (transaction) => {
    // 1. check cycle if parentCategoryId is provided and different
    if (input.parentCategoryId !== undefined) {
      if (input.parentCategoryId) {
        const invalid = await sql<{ found: boolean }>`
          with recursive descendants as (
            select id from catalog.categories where id = ${input.categoryId} and organization_id = ${input.organizationId}
            union all
            select child.id from catalog.categories child join descendants on child.parent_category_id = descendants.id
            where child.organization_id = ${input.organizationId}
          ) select exists(select 1 from descendants where id = ${input.parentCategoryId}) as found
        `.execute(transaction);
        if (invalid.rows[0]?.found)
          throw new CatalogDomainError(
            'CATEGORY_CYCLE',
            'A category cannot be moved under itself or a descendant.',
          );
      }
    }

    // 2. if handle is updated, handle history
    if (input.handle) {
      const current = await sql<{ handle: string }>`
        select handle from catalog.categories where id=${input.categoryId} and organization_id=${input.organizationId}
      `.execute(transaction);
      if (current.rows.length === 0)
        throw new CatalogDomainError('NOT_FOUND', 'Category not found');

      const oldHandle = current.rows[0]?.handle;
      if (oldHandle && oldHandle !== input.handle) {
        await sql`
          insert into catalog.category_handle_history (organization_id, category_id, old_handle)
          values (${input.organizationId}, ${input.categoryId}, ${oldHandle})
          on conflict do nothing
        `.execute(transaction);
      }
    }

    // 3. Update category
    const parts = [];
    if (input.name !== undefined) parts.push(sql`name = ${input.name}`);
    if (input.handle !== undefined) parts.push(sql`handle = ${input.handle}`);
    if (input.status !== undefined) parts.push(sql`status = ${input.status}`);
    if (input.parentCategoryId !== undefined)
      parts.push(sql`parent_category_id = ${input.parentCategoryId ?? null}`);
    if (input.position !== undefined) parts.push(sql`position = ${input.position}`);

    if (parts.length === 0) return;

    parts.push(sql`version = version + 1`, sql`updated_at = now()`);

    const updateQuery = sql`
      update catalog.categories
      set ${sql.join(parts, sql`, `)}
      where id = ${input.categoryId} 
        and organization_id = ${input.organizationId} 
        and version = ${input.expectedVersion}
    `;

    const result = await updateQuery.execute(transaction);
    if (Number(result.numAffectedRows) !== 1) {
      throw new CatalogDomainError('STALE_VERSION', 'Category was not found or has changed.');
    }
  });
}

export type CatalogProductWorkspaceWrite = SaveCatalogProductWorkspaceDto;

type ProductWorkspaceSave = {
  organizationId: string;
  actorId: string;
  productId?: string | undefined;
} & CatalogProductWorkspaceWrite;

export async function saveCatalogProductWorkspace(
  db: Kysely<DatabaseSchema>,
  { idempotencyKey, ...input }: ProductWorkspaceSave & { idempotencyKey?: string | undefined },
): Promise<CatalogProductWorkspace> {
  if (!idempotencyKey) return writeCatalogProductWorkspace(db, input);

  return withCatalogTransaction(db, async (transaction) => {
    const operationType = input.productId ? 'catalog.workspace.update' : 'catalog.workspace.create';
    const claim = {
      organizationId: input.organizationId,
      principalType: 'STAFF',
      principalId: input.actorId,
      operationType,
      idempotencyKey,
      requestFingerprint: hashToken(JSON.stringify(input)),
    };
    try {
      const record = await claimIdempotencyRecord(transaction, claim);
      if (record.created) {
        const saved = await writeCatalogProductWorkspace(transaction, input);
        await sql`
          update platform.idempotency_records
          set status = 'SUCCEEDED', result_entity_type = 'catalog.product',
              result_entity_id = ${saved.id}::uuid, completed_at = now()
          where id = ${record.id}::uuid
        `.execute(transaction);
        return saved;
      }
      const prior = await sql<{ id: string }>`
        select result_entity_id::text as id from platform.idempotency_records
        where id = ${record.id}::uuid and status = 'SUCCEEDED'
      `.execute(transaction);
      const productId = prior.rows[0]?.id;
      const saved = productId
        ? await getCatalogProductWorkspace(transaction, input.organizationId, productId)
        : undefined;
      if (saved) return saved;
      throw new CatalogDomainError('CONFLICT', 'The previous save could not be recovered. Refresh Products before retrying.');
    } catch (error) {
      if (!(error instanceof IdempotencyKeyReuseError)) throw error;
      const prior = await sql<{ id: string }>`
        select result_entity_id::text as id from platform.idempotency_records
        where organization_id = ${claim.organizationId}::uuid and principal_type = ${claim.principalType}
          and principal_id = ${claim.principalId}::uuid and operation_type = ${claim.operationType}
          and idempotency_key = ${idempotencyKey} and status = 'SUCCEEDED'
      `.execute(transaction);
      const productId = prior.rows[0]?.id;
      throw new CatalogDomainError(
        'CONFLICT',
        'This draft was already saved. Open the saved product before applying further changes.',
        productId ? { savedProductId: productId } : undefined,
      );
    }
  });
}

async function applyWorkspaceSizing(
  db: Kysely<DatabaseSchema>,
  input: ProductWorkspaceSave,
  productId: string,
) {
  if (!input.sizing) return;
  try {
    await updateProductSizeGuideV2(db, {
      ...input.sizing,
      organizationId: input.organizationId,
      actorId: input.actorId,
      productId,
    });
  } catch (error) {
    if (!(error instanceof SizingV2Error)) throw error;
    throw new CatalogDomainError('VALIDATION_FAILED', error.message, { field: 'sizing' });
  }
}

async function writeCatalogProductWorkspace(
  db: Kysely<DatabaseSchema>,
  input: ProductWorkspaceSave,
): Promise<CatalogProductWorkspace> {
  return withCatalogTransaction(db, async (transaction) => {
    let targetProductId = input.productId;
    const title = input.title.trim();
    if (!title) throw new CatalogDomainError('VALIDATION_FAILED', 'Product title is required.');
    const skus = new Set<string>();
    for (const variant of input.variants ?? []) {
      const sku = normalizeSku(variant.sku);
      if (!sku) continue;
      if (skus.has(sku)) {
        throw new CatalogDomainError(
          'CONFLICT',
          `SKU ${sku} is assigned to multiple variants. Enter a unique SKU for each variant in Variants & Stock.`,
          { field: 'sku' },
        );
      }
      skus.add(sku);
      const stockLocations = variant.initialStock?.map((stock) => stock.locationId) ?? [];
      if (new Set(stockLocations).size !== stockLocations.length) {
        throw new CatalogDomainError(
          'VALIDATION_FAILED',
          `Enter one opening stock quantity per warehouse for SKU ${sku}.`,
          { field: 'variants' },
        );
      }
    }

    if (!targetProductId) {
      const seoTitleVal = input.seoTitle ?? input.content?.seoTitle;
      const seoDescVal = input.seoDescription ?? input.content?.seoDescription;
      const created = await createCatalogProduct(transaction, {
        organizationId: input.organizationId,
        actorId: input.actorId,
        productTypeId: input.productTypeId,
        title,
        handle: input.handle,
        ...(input.description ? { description: input.description } : {}),
        ...(input.categoryIds ? { categoryIds: input.categoryIds } : {}),
        ...(input.primaryCategoryId ? { primaryCategoryId: input.primaryCategoryId } : {}),
        ...(input.tagIds ? { tagIds: input.tagIds } : {}),
        ...(input.occasionIds ? { occasionIds: input.occasionIds } : {}),
        ...(input.collectionIds ? { collectionIds: input.collectionIds } : {}),
        ...(input.sizeSystemId !== undefined ? { sizeSystemId: input.sizeSystemId } : {}),
        ...(input.sizeGuideId !== undefined ? { sizeGuideId: input.sizeGuideId } : {}),
        ...(input.sizingGuideSource !== undefined
          ? { sizingGuideSource: input.sizingGuideSource }
          : {}),
        ...(input.noGuideReason !== undefined ? { noGuideReason: input.noGuideReason } : {}),
        ...(input.inventoryPolicy ? { inventoryPolicy: input.inventoryPolicy } : {}),
        ...(input.shippingProfile ? { shippingProfile: input.shippingProfile } : {}),
        ...(input.attributes ? { attributes: input.attributes } : {}),
        ...(input.shipping ? { shipping: input.shipping } : {}),
        ...(input.options ? { options: input.options } : {}),
        ...(input.variants ? { variants: input.variants } : {}),
        ...(input.media ? { media: input.media } : {}),
        ...(seoTitleVal !== undefined ? { seoTitle: seoTitleVal } : {}),
        ...(seoDescVal !== undefined ? { seoDescription: seoDescVal } : {}),
      });
      targetProductId = created.id;

      if (input.content) {
        await replaceCatalogProductContent(transaction, {
          organizationId: input.organizationId,
          actorId: input.actorId,
          productId: targetProductId,
          expectedVersion: Number(created.version),
          informationGroups: input.content.informationGroups ?? [],
          faqs: input.content.faqs ?? [],
          seoTitle: input.content.seoTitle ?? input.seoTitle ?? null,
          seoDescription: input.content.seoDescription ?? input.seoDescription ?? null,
        });
      }

      await applyWorkspaceSizing(transaction, input, targetProductId);

      if (input.targetStatus === 'ACTIVE') {
        const latest = await lockCatalogProduct(transaction, input.organizationId, targetProductId);
        await publishCatalogProduct(transaction, {
          organizationId: input.organizationId,
          productId: targetProductId,
          actorId: input.actorId,
          expectedVersion: latest?.version ?? 1,
        });
      }

      const workspace = await getCatalogProductWorkspace(
        transaction,
        input.organizationId,
        targetProductId,
      );
      if (!workspace) throw new Error('Failed to load created product workspace.');
      return workspace;
    }

    const product = await lockCatalogProduct(transaction, input.organizationId, targetProductId);
    if (!product) {
      throw new CatalogDomainError('NOT_FOUND', 'Product was not found.');
    }
    if (input.version !== undefined && product.version !== input.version) {
      throw new CatalogDomainError(
        'STALE_VERSION',
        'Product has been modified by another operation. Please reload before saving.',
      );
    }

    const handle = input.handle.trim();
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(handle)) {
      throw new CatalogDomainError(
        'VALIDATION_FAILED',
        'Storefront handle must use lowercase words separated by hyphens.',
      );
    }

    const ptRow = await sql<{ id: string }>`
      select id from catalog.product_types
      where id = ${input.productTypeId}::uuid and organization_id = ${input.organizationId} and status = 'ACTIVE'
    `.execute(transaction);
    if (!ptRow.rows[0]) {
      throw new CatalogDomainError(
        'VALIDATION_FAILED',
        'Choose an active Product Type from this organization.',
      );
    }

    const baseWeightVal = input.shipping?.weight?.value
      ? Number(input.shipping.weight.value)
      : null;
    const baseWeightUnit =
      baseWeightVal && input.shipping?.weight?.unit ? input.shipping.weight.unit : null;
    const baseLenVal = input.shipping?.dimensions?.length
      ? Number(input.shipping.dimensions.length)
      : null;
    const baseWidthVal = input.shipping?.dimensions?.width
      ? Number(input.shipping.dimensions.width)
      : null;
    const baseHeightVal = input.shipping?.dimensions?.height
      ? Number(input.shipping.dimensions.height)
      : null;
    const baseDimUnit =
      baseLenVal && baseWidthVal && baseHeightVal && input.shipping?.dimensions?.unit
        ? input.shipping.dimensions.unit
        : null;

    const handleBefore = await sql<{ handle: string }>`
      select handle from catalog.products where id = ${targetProductId}::uuid and organization_id = ${input.organizationId}
    `.execute(transaction);
    const oldHandle = handleBefore.rows[0]?.handle;

    const updated = await sql<{ id: string; version: string }>`
      update catalog.products
      set title = ${title},
          handle = ${handle},
          description = ${input.description ?? null},
          product_type_id = ${input.productTypeId}::uuid,
          primary_category_id = ${input.primaryCategoryId ?? null}::uuid,
          seo_title = ${input.seoTitle ?? input.content?.seoTitle ?? null},
          seo_description = ${input.seoDescription ?? input.content?.seoDescription ?? null},
          inventory_policy = coalesce(${input.inventoryPolicy ?? null}, inventory_policy),
          shipping_profile = coalesce(${input.shippingProfile ?? null}, shipping_profile),
          weight_value = ${baseWeightVal},
          weight_unit = ${baseWeightUnit},
          length_value = ${baseLenVal},
          width_value = ${baseWidthVal},
          height_value = ${baseHeightVal},
          dimension_unit = ${baseDimUnit},
          version = version + 1,
          updated_at = now()
      where id = ${targetProductId}::uuid and organization_id = ${input.organizationId}
      returning id::text, version::text
    `.execute(transaction);

    if (!updated.rows[0]) {
      throw new CatalogDomainError('STALE_VERSION', 'Product has changed; reload before saving.');
    }

    if (oldHandle && oldHandle !== handle) {
      await sql`
        insert into catalog.product_handle_history (organization_id, product_id, old_handle)
        values (${input.organizationId}, ${targetProductId}::uuid, ${oldHandle})
        on conflict (organization_id, old_handle) do nothing
      `.execute(transaction);
    }

    const categoryIds = [...new Set(input.categoryIds ?? [])];
    if (input.primaryCategoryId && !categoryIds.includes(input.primaryCategoryId)) {
      throw new CatalogDomainError(
        'VALIDATION_FAILED',
        'The primary Category must also be assigned to the Product.',
      );
    }
    if (categoryIds.length > 0) {
      const categories = await sql<{ id: string }>`with recursive lineage as (
        select selected.id category_id,category.id ancestor_id,category.parent_category_id,category.status
        from unnest(${categoryIds}::uuid[]) selected(id)
        join catalog.categories category on category.id=selected.id
          and category.organization_id=${input.organizationId}
        union all
        select lineage.category_id,parent.id,parent.parent_category_id,parent.status
        from lineage join catalog.categories parent on parent.id=lineage.parent_category_id
          and parent.organization_id=${input.organizationId}
      ) select category_id::text id from lineage group by category_id
        having bool_and(status='ACTIVE')`.execute(transaction);
      if (categories.rows.length !== categoryIds.length) {
        throw new CatalogDomainError(
          'VALIDATION_FAILED',
          'Every assigned Category and its parent path must be active.',
        );
      }
    }
    await sql`delete from catalog.product_categories where organization_id=${input.organizationId} and product_id=${targetProductId}::uuid`.execute(
      transaction,
    );
    for (const catId of categoryIds) {
      await sql`insert into catalog.product_categories (organization_id, product_id, category_id) values (${input.organizationId}, ${targetProductId}::uuid, ${catId}::uuid)`.execute(
        transaction,
      );
    }

    const tagIds = [...new Set(input.tagIds ?? [])];
    const occasionIds = [...new Set(input.occasionIds ?? [])];
    const collectionIds = [...new Set(input.collectionIds ?? [])];
    for (const [table, ids] of [
      ['tags', tagIds],
      ['occasions', occasionIds],
    ] as const) {
      if (ids.length === 0) continue;
      const source = table === 'tags' ? sql`catalog.tags` : sql`catalog.occasions`;
      const available = await sql<{ id: string }>`select id::text from ${source}
        where organization_id=${input.organizationId} and status='ACTIVE' and id=any(${ids}::uuid[])`.execute(
        transaction,
      );
      if (available.rows.length !== ids.length) {
        throw new CatalogDomainError(
          'VALIDATION_FAILED',
          `Every selected ${table.slice(0, -1)} must be active.`,
        );
      }
    }
    await sql`delete from catalog.product_tags where organization_id=${input.organizationId} and product_id=${targetProductId}::uuid`.execute(
      transaction,
    );
    for (const tId of tagIds) {
      await sql`insert into catalog.product_tags (organization_id, product_id, tag_id) values (${input.organizationId}, ${targetProductId}::uuid, ${tId}::uuid)`.execute(
        transaction,
      );
    }
    await sql`delete from catalog.product_occasions where organization_id=${input.organizationId} and product_id=${targetProductId}::uuid`.execute(
      transaction,
    );
    for (const oId of occasionIds) {
      await sql`insert into catalog.product_occasions (organization_id, product_id, occasion_id) values (${input.organizationId}, ${targetProductId}::uuid, ${oId}::uuid)`.execute(
        transaction,
      );
    }
    if (input.collectionIds !== undefined) {
      await assignProductCollections(transaction, {
        ...input,
        productId: targetProductId,
        collectionIds,
      });
    }

    if (input.sizeSystemId) {
      const sizingGuideSource = input.sizeGuideId
        ? 'DIRECT'
        : (input.sizingGuideSource ?? 'CATEGORY');
      if (sizingGuideSource === 'NONE' && !input.noGuideReason?.trim()) {
        throw new CatalogDomainError(
          'VALIDATION_FAILED',
          'Explain why this sized Product intentionally has no customer guide.',
        );
      }
      if (input.sizeGuideId) {
        const guide = await sql<{ size_system_id: string | null; sizing_domain_id: string }>`
          select size_system_id::text, sizing_domain_id::text from sizing.size_guides
          where organization_id=${input.organizationId} and id=${input.sizeGuideId}::uuid
            and status='ACTIVE' and current_published_revision_id is not null
        `.execute(transaction);
        const guideRow = guide.rows[0];
        const selectedSystem = await sql<{ sizing_domain_id: string }>`
          select sizing_domain_id::text from sizing.size_systems
          where organization_id=${input.organizationId} and id=${input.sizeSystemId}::uuid and status='ACTIVE'
        `.execute(transaction);
        if (
          !guideRow ||
          !selectedSystem.rows[0] ||
          (guideRow.size_system_id !== null && guideRow.size_system_id !== input.sizeSystemId) ||
          guideRow.sizing_domain_id !== selectedSystem.rows[0].sizing_domain_id
        ) {
          throw new CatalogDomainError(
            'VALIDATION_FAILED',
            'Selected published size guide is not compatible with the Product size system.',
          );
        }
      }
      await sql`
        insert into sizing.product_size_configurations (
          organization_id, product_id, size_system_id, size_guide_id,
          guide_outcome, no_guide_reason, assignment_origin,
          assigned_by_actor_id, assigned_at, status
        )
        values (
          ${input.organizationId}, ${targetProductId}::uuid, ${input.sizeSystemId}::uuid,
          ${input.sizeGuideId ?? null}::uuid,
          ${sizingGuideSource === 'DIRECT' ? 'DIRECT' : sizingGuideSource === 'NONE' ? 'NONE' : 'INHERIT'},
          ${sizingGuideSource === 'NONE' ? input.noGuideReason!.trim() : null},
          ${sizingGuideSource === 'DIRECT' ? 'MANUAL' : null},
          ${sizingGuideSource === 'DIRECT' ? input.actorId : null}::uuid,
          ${sizingGuideSource === 'DIRECT' ? sql`now()` : null},
          'ACTIVE'
        )
        on conflict (organization_id, product_id) do update
        set size_system_id = excluded.size_system_id,
            size_guide_id = excluded.size_guide_id,
            guide_outcome = excluded.guide_outcome,
            no_guide_reason = excluded.no_guide_reason,
            assignment_origin = excluded.assignment_origin,
            source_purchase_id = null,
            assigned_by_actor_id = excluded.assigned_by_actor_id,
            assigned_at = excluded.assigned_at,
            status = 'ACTIVE', version = sizing.product_size_configurations.version + 1,
            updated_at = now()
      `.execute(transaction);
    } else {
      await sql`
        delete from sizing.product_size_configurations
        where organization_id=${input.organizationId} and product_id=${targetProductId}::uuid
      `.execute(transaction);
    }

    if (input.attributes) {
      await sql`delete from catalog.product_attribute_values where organization_id=${input.organizationId} and product_id=${targetProductId}::uuid`.execute(
        transaction,
      );
      const definitions = await sql<{
        id: string;
        name: string;
        value_type: CatalogProductAttribute['valueType'];
        is_required: boolean;
        reference_option_ids: string[];
      }>`
        select definition.id::text,definition.name,definition.value_type,binding.is_required,
          array(select option.id::text from catalog.attribute_reference_options option
            where option.organization_id=${input.organizationId}
              and option.attribute_definition_id=definition.id
              and option.status='ACTIVE') as reference_option_ids
        from catalog.product_type_attributes binding
        join catalog.attribute_definitions definition
          on definition.id=binding.attribute_definition_id
          and definition.organization_id=${input.organizationId}
          and definition.scope='PRODUCT' and definition.status='ACTIVE'
        where binding.organization_id=${input.organizationId} and binding.product_type_id=${input.productTypeId}::uuid
      `.execute(transaction);
      const byId = new Map(definitions.rows.map((def) => [def.id, def]));
      for (const entry of input.attributes) {
        const def = byId.get(entry.attributeDefinitionId);
        if (!def) continue;
        const norm = normalizedAttributeValue(def, entry.value);
        if (!norm || norm.value === undefined) continue;
        if (norm.column === 'value_reference_id') {
          await sql`
            insert into catalog.product_attribute_values (organization_id, product_id, attribute_definition_id, value_reference_id)
            values (${input.organizationId}, ${targetProductId}::uuid, ${def.id}::uuid, ${norm.value}::uuid)
          `.execute(transaction);
        } else {
          await sql`
            insert into catalog.product_attribute_values (organization_id, product_id, attribute_definition_id, ${sql.raw(norm.column)})
            values (${input.organizationId}, ${targetProductId}::uuid, ${def.id}::uuid, ${norm.value})
          `.execute(transaction);
        }
      }
    }

    const resolvedValuesByRef = new Map<string, { id: string; axisId: string }>();
    const resolvedValuesByKey = new Map<string, { id: string; axisId: string }>();
    const resolvedValuesById = new Map<string, { id: string; axisId: string }>();
    const resolvedVariantsByRef = new Map<string, string>();

    if (input.options && input.options.length > 0) {
      const visualAxesCount = input.options.filter((axis) => axis.isVisual).length;
      if (visualAxesCount > 1) {
        throw new CatalogDomainError(
          'VALIDATION_FAILED',
          'At most one option axis may be designated as visual.',
        );
      }

      for (const [axisIdx, axis] of input.options.entries()) {
        const rawCode = (axis.code || axis.name)
          .toLowerCase()
          .trim()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '');
        const axisCode = rawCode || `opt-${axisIdx + 1}`;
        let axisId = axis.id;

        if (axisId) {
          const existingAxis = await sql<{ id: string }>`
            select id::text from catalog.product_option_axes
            where id = ${axisId}::uuid and product_id = ${targetProductId}::uuid and organization_id = ${input.organizationId}
          `.execute(transaction);
          if (existingAxis.rows[0]) {
            await sql`
              update catalog.product_option_axes
              set name = ${axis.name.trim()}, is_visual = ${axis.isVisual ?? false}, position = ${axis.position ?? axisIdx},
                  status = 'ACTIVE', version = version + 1, updated_at = now()
              where id = ${axisId}::uuid and organization_id = ${input.organizationId}
            `.execute(transaction);
          } else {
            axisId = undefined;
          }
        }

        if (!axisId) {
          const newAxis = await sql<{ id: string }>`
            insert into catalog.product_option_axes (organization_id, product_id, code, name, is_visual, position)
            values (${input.organizationId}, ${targetProductId}::uuid, ${axisCode}, ${axis.name.trim()}, ${axis.isVisual ?? false}, ${axis.position ?? axisIdx})
            returning id::text
          `.execute(transaction);
          axisId = newAxis.rows[0]?.id;
        }

        if (!axisId) continue;
        if (axis.clientRef) {
          resolvedValuesByRef.set(axis.clientRef, { id: axisId, axisId });
        }

        for (const [valIdx, val] of axis.values.entries()) {
          const rawValCode = (val.code || val.displayValue)
            .toLowerCase()
            .trim()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '');
          const valCode = rawValCode || `val-${valIdx + 1}`;
          let valId = val.id;

          if (valId) {
            const existingVal = await sql<{ id: string }>`
              select id::text from catalog.product_option_values
              where id = ${valId}::uuid and product_id = ${targetProductId}::uuid and organization_id = ${input.organizationId}
            `.execute(transaction);
            if (existingVal.rows[0]) {
              await sql`
                update catalog.product_option_values
                set display_value = ${val.displayValue.trim()}, is_primary = ${val.isPrimary ?? false}, position = ${val.position ?? valIdx},
                    color_id = ${val.colorId ?? null}::uuid, size_definition_id = ${val.sizeDefinitionId ?? null}::uuid,
                    status = 'ACTIVE', version = version + 1, updated_at = now()
                where id = ${valId}::uuid and organization_id = ${input.organizationId}
              `.execute(transaction);
            } else {
              valId = undefined;
            }
          }

          if (!valId) {
            const newVal = await sql<{ id: string }>`
              insert into catalog.product_option_values (
                organization_id, product_id, option_axis_id, code, display_value, is_primary, position, color_id, size_definition_id
              ) values (
                ${input.organizationId}, ${targetProductId}::uuid, ${axisId}::uuid, ${valCode}, ${val.displayValue.trim()},
                ${val.isPrimary ?? false}, ${val.position ?? valIdx}, ${val.colorId ?? null}::uuid, ${val.sizeDefinitionId ?? null}::uuid
              ) returning id::text
            `.execute(transaction);
            valId = newVal.rows[0]?.id;
          }

          if (valId) {
            if (val.clientRef) {
              resolvedValuesByRef.set(val.clientRef, { id: valId, axisId });
            }
            resolvedValuesByKey.set(
              `${axis.name.toLowerCase().trim()}:::${val.displayValue.toLowerCase().trim()}`,
              { id: valId, axisId },
            );
            resolvedValuesById.set(valId, { id: valId, axisId });
          }
        }
      }
    }

    const activeVariantIds: string[] = [];
    if (input.variants && input.variants.length > 0) {
      for (const v of input.variants) {
        const normalizedSku = v.sku.trim().toUpperCase();
        if (!normalizedSku) continue;

        const matchedValues: { axisId: string; valueId: string }[] = [];
        if (v.optionValueIds && v.optionValueIds.length > 0) {
          for (const ref of v.optionValueIds) {
            const match = resolvedValuesByRef.get(ref) ?? resolvedValuesById.get(ref);
            if (match) {
              matchedValues.push({ axisId: match.axisId, valueId: match.id });
            }
          }
        } else if (v.optionSelections) {
          for (const sel of v.optionSelections) {
            const key = `${sel.axisName.toLowerCase().trim()}:::${sel.valueDisplay.toLowerCase().trim()}`;
            const match = resolvedValuesByKey.get(key);
            if (match) {
              matchedValues.push({ axisId: match.axisId, valueId: match.id });
            }
          }
        }

        const optIds = matchedValues.map((m) => m.valueId);
        const signature = optIds.length > 0 ? [...optIds].sort().join(':') : 'default';

        const weightVal = v.weight?.value ? Number(v.weight.value) : null;
        const weightUnit = weightVal && v.weight?.unit ? v.weight.unit : null;
        const lenVal = v.dimensions?.length ? Number(v.dimensions.length) : null;
        const widthVal = v.dimensions?.width ? Number(v.dimensions.width) : null;
        const heightVal = v.dimensions?.height ? Number(v.dimensions.height) : null;
        const dimUnit =
          lenVal && widthVal && heightVal && v.dimensions?.unit ? v.dimensions.unit : null;
        const estimatedCost = v.estimatedCostAmount ? Number(v.estimatedCostAmount) : null;

        let variantId = v.id;
        if (variantId) {
          const existingVariant = await sql<{ id: string }>`
            select id::text from catalog.product_variants
            where id = ${variantId}::uuid and product_id = ${targetProductId}::uuid and organization_id = ${input.organizationId}
          `.execute(transaction);
          if (existingVariant.rows[0]) {
            await sql`
              update catalog.product_variants
              set sku = ${v.sku.trim()},
                  sku_normalized = ${normalizedSku},
                  title = case when ${v.title !== undefined} then ${v.title?.trim() || null} else title end,
                  barcode = case when ${v.barcode !== undefined} then ${v.barcode?.trim() || null} else barcode end,
                  barcode_symbology = case
                    when ${v.barcodeSymbology !== undefined} then ${v.barcodeSymbology ?? null}
                    when ${v.barcode !== undefined && !v.barcode?.trim()} then null
                    else barcode_symbology end,
                  inventory_policy = case when ${v.inventoryPolicy !== undefined}
                    then ${v.inventoryPolicy ?? null} else inventory_policy end,
                  reorder_point = case when ${v.reorderPoint !== undefined}
                    then ${v.reorderPoint ?? null} else reorder_point end,
                  status = coalesce(${v.status ?? null}, status),
                  weight_value = ${weightVal},
                  weight_unit = ${weightUnit},
                  length_value = ${lenVal},
                  width_value = ${widthVal},
                  height_value = ${heightVal},
                  dimension_unit = ${dimUnit},
                  estimated_cost_amount = ${estimatedCost},
                  ${matchedValues.length > 0 ? sql`option_signature = ${signature},` : sql``}
                  version = version + 1,
                  updated_at = now()
              where id = ${variantId}::uuid and organization_id = ${input.organizationId}
            `.execute(transaction);
          } else {
            variantId = undefined;
          }
        }

        if (!variantId) {
          const newVar = await sql<{ id: string }>`
            insert into catalog.product_variants (
              organization_id, product_id, sku, sku_normalized, title, barcode, barcode_symbology,
              inventory_policy, reorder_point, status, weight_value, weight_unit,
              length_value, width_value, height_value, dimension_unit, estimated_cost_amount, option_signature
            ) values (
              ${input.organizationId}, ${targetProductId}::uuid, ${v.sku.trim()}, ${normalizedSku},
              ${v.title?.trim() || null}, ${v.barcode?.trim() || null}, ${v.barcodeSymbology ?? null},
              ${v.inventoryPolicy ?? null}, ${v.reorderPoint ?? null}, ${v.status ?? 'ACTIVE'},
              ${weightVal}, ${weightUnit}, ${lenVal}, ${widthVal}, ${heightVal}, ${dimUnit},
              ${estimatedCost}, ${signature}
            ) returning id::text
          `.execute(transaction);
          variantId = newVar.rows[0]?.id;
        }

        if (!variantId) continue;
        activeVariantIds.push(variantId);

        if (v.clientRef) {
          resolvedVariantsByRef.set(v.clientRef, variantId);
        }

        if (matchedValues.length > 0) {
          await sql`delete from catalog.variant_option_values where variant_id = ${variantId}::uuid and organization_id = ${input.organizationId}`.execute(
            transaction,
          );
          for (const item of matchedValues) {
            await sql`
              insert into catalog.variant_option_values (organization_id, variant_id, option_axis_id, option_value_id)
              values (${input.organizationId}, ${variantId}::uuid, ${item.axisId}::uuid, ${item.valueId}::uuid)
            `.execute(transaction);
          }
        }

        if (v.primaryColorId !== undefined || v.associatedColorIds !== undefined) {
          await sql`
            delete from catalog.variant_colors
            where variant_id = ${variantId}::uuid and organization_id = ${input.organizationId}
              and ((role = 'PRIMARY' and ${v.primaryColorId !== undefined})
                or (role = 'ASSOCIATED' and ${v.associatedColorIds !== undefined}))
          `.execute(transaction);
        }
        if (v.primaryColorId) {
          await sql`
            insert into catalog.variant_colors (organization_id, variant_id, color_id, role, position)
            values (${input.organizationId}, ${variantId}::uuid, ${v.primaryColorId}::uuid, 'PRIMARY', 0)
          `.execute(transaction);
        }
        for (const [pos, colorId] of (v.associatedColorIds ?? []).entries()) {
          await sql`
            insert into catalog.variant_colors (organization_id, variant_id, color_id, role, position)
            values (${input.organizationId}, ${variantId}::uuid, ${colorId}::uuid, 'ASSOCIATED', ${pos})
          `.execute(transaction);
        }

        await sql`
          insert into inventory.inventory_items (organization_id, variant_id)
          values (${input.organizationId}, ${variantId}::uuid)
          on conflict (variant_id) do nothing
        `.execute(transaction);

        if (v.initialStock && v.initialStock.length > 0) {
          for (const stock of v.initialStock) {
            if (Number(stock.quantity) > 0) {
              await adjustInventory(transaction, {
                organizationId: input.organizationId,
                actorId: input.actorId,
                variantId,
                locationId: stock.locationId,
                condition: 'SELLABLE',
                quantityDelta: String(stock.quantity),
                reasonCode: 'OPENING_BALANCE',
                note: 'Opening inventory recorded during product edit',
                idempotencyKey: `init-stock-${variantId}-${stock.locationId}-${Date.now()}`,
              });
            }
          }
        }

        if (v.priceAmount) {
          const currency = v.currency || 'BDT';
          const updatedPrice = await sql`
            update pricing.price_definitions
            set amount = ${v.priceAmount}::numeric,
                compare_at_amount = ${v.compareAtAmount ? sql`${v.compareAtAmount}::numeric` : null},
                currency_code = ${currency},
                updated_at = now()
            where variant_id = ${variantId}::uuid and organization_id = ${input.organizationId} and status = 'ACTIVE'
          `.execute(transaction);
          if (Number(updatedPrice.numAffectedRows) === 0) {
            await sql`
              insert into pricing.price_definitions (organization_id, variant_id, currency_code, amount, compare_at_amount, status)
              values (${input.organizationId}, ${variantId}::uuid, ${currency}, ${v.priceAmount}::numeric, ${v.compareAtAmount ? sql`${v.compareAtAmount}::numeric` : null}, 'ACTIVE')
            `.execute(transaction);
          }
        }
      }

      if (activeVariantIds.length > 0) {
        await sql`
          update catalog.product_variants
          set status = 'ARCHIVED', updated_at = now()
          where product_id = ${targetProductId}::uuid
            and organization_id = ${input.organizationId}
            and not (id = any(${activeVariantIds}::uuid[]))
            and status = 'ACTIVE'
        `.execute(transaction);
      }
    }

    if (input.media) {
      const placements = input.media.map((m, index) => {
        const optionVal = m.optionValueId
          ? (resolvedValuesById.get(m.optionValueId)?.id ?? m.optionValueId)
          : m.optionValueRef
            ? (resolvedValuesByRef.get(m.optionValueRef)?.id ?? null)
            : null;
        const varId = m.variantId
          ? (resolvedVariantsByRef.get(m.variantId) ?? m.variantId)
          : m.variantRef
            ? (resolvedVariantsByRef.get(m.variantRef) ?? null)
            : null;

        return {
          assetId: m.assetId,
          role: m.role || (m.isPrimary ? 'THUMBNAIL' : 'GALLERY'),
          position: m.position ?? index,
          variantId: varId,
          optionValueId: optionVal,
          isPrimary: Boolean(m.isPrimary),
          altTextOverride: m.altTextOverride || null,
        };
      });

      await syncProductMediaPlacements(transaction, {
        organizationId: input.organizationId,
        actorId: input.actorId,
        productId: targetProductId,
        placements,
      });
    }

    if (input.content) {
      const validFaqs = (input.content.faqs ?? []).filter(
        (f) => f.question.trim() && f.answer.trim(),
      );
      const validGroups = input.content.informationGroups ?? [];
      const latestProd = await lockCatalogProduct(
        transaction,
        input.organizationId,
        targetProductId,
      );
      await replaceCatalogProductContent(transaction, {
        organizationId: input.organizationId,
        actorId: input.actorId,
        productId: targetProductId,
        expectedVersion: latestProd?.version ?? 1,
        informationGroups: validGroups,
        faqs: validFaqs,
        seoTitle: input.content.seoTitle ?? input.seoTitle ?? null,
        seoDescription: input.content.seoDescription ?? input.seoDescription ?? null,
      });
    }

    await assertPublishedProductVariantIntegrity(transaction, input.organizationId, product);
    await applyWorkspaceSizing(transaction, input, targetProductId);

    if (input.targetStatus === 'ACTIVE') {
      const latestProd = await lockCatalogProduct(
        transaction,
        input.organizationId,
        targetProductId,
      );
      await publishCatalogProduct(transaction, {
        organizationId: input.organizationId,
        productId: targetProductId,
        actorId: input.actorId,
        expectedVersion: latestProd?.version ?? 1,
      });
    }

    await emitCatalogEvent(transaction, {
      organizationId: input.organizationId,
      productId: targetProductId,
      actorId: input.actorId,
      eventType: 'catalog.product.workspace_saved',
      auditAction: 'catalog.product.workspace_saved',
      metadata: { title: input.title, variantCount: input.variants?.length ?? 0 },
    });

    const workspace = await getCatalogProductWorkspace(
      transaction,
      input.organizationId,
      targetProductId,
    );
    if (!workspace) throw new Error('Failed to load updated product workspace.');
    return workspace;
  });
}
