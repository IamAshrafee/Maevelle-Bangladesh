import { sql, type Kysely } from 'kysely';
import { checkoutDeliveryAreas } from '@maevelle/contracts';

import type { DatabaseSchema } from '../index.js';
import { appendAuditEvent } from '../platform.js';
import type { CartView } from '../cart.js';
import { decimal4Minor, decimalPattern, OrderDomainError, type DeliveryQuote } from './types.js';

/** Coverage is an explicit merchant decision, independently of the rate selection. */
export function deliveryCoverageRules(input: { organizationId: string; currency: string }) {
  return sql`select r.geography_node_id,r.priority,r.id,r.checkout_serviceability
    from orders.delivery_pricing_rules r left join geography.nodes n on n.id=r.geography_node_id
    where r.organization_id=${input.organizationId} and r.status='ACTIVE' and r.country_code='BD' and r.currency_code=${input.currency}
      and r.checkout_serviceability<>'UNVERIFIED'
      and (r.geography_node_id is null or n.node_type not in ('COUNTRY','DIVISION'))`;
}
export function deliveryCoverageSelection(input: { organizationId: string; currency: string }) {
  return sql`select r.checkout_serviceability from (${deliveryCoverageRules(input)}) r
    left join ancestry a on a.id=r.geography_node_id
    where r.geography_node_id is null or a.id is not null
    order by a.depth nulls last,r.priority desc,r.id limit 1`;
}

export function checkoutAreaScope(geographyNodeId?: string) {
  if (geographyNodeId === checkoutDeliveryAreas.dhaka.id)
    return sql`geography_node_id = ${geographyNodeId}::uuid`;
  if (geographyNodeId === checkoutDeliveryAreas.nationwide.id)
    return sql`geography_node_id is null`;
  return null;
}

/** District-only addresses are ambiguous when a city inside that district has its own tariff. */
export function deliveryNeedsSubarea(
  input: { organizationId: string; currency: string },
  districtId: string,
) {
  return sql`exists(select 1 from geography.nodes city
    join orders.delivery_pricing_rules r on r.geography_node_id=city.id
    where city.parent_id=${sql.ref(districtId)} and city.node_type='CITY_CORPORATION' and city.status='ACTIVE'
      and r.organization_id=${input.organizationId} and r.status='ACTIVE'
      and r.country_code='BD' and r.currency_code=${input.currency})`;
}

/** Shared tariff priority: priority descending, then nearest ancestor, then stable ID. */
export function deliveryPricingSelection(input: {
  organizationId: string;
  currency: string;
  countryCode: string;
  geographyNodeId?: string;
}) {
  const areaScope = checkoutAreaScope(input.geographyNodeId);
  return sql`    select rule.id, rule.name, rule.flat_amount::text, rule.currency_code, rule.version::text,
      rule.geography_node_id, rule.checkout_serviceability
    from orders.delivery_pricing_rules rule
    where rule.organization_id = ${input.organizationId}
      and rule.status = 'ACTIVE'
      and rule.country_code = ${input.countryCode.toUpperCase()}
      and rule.currency_code = ${input.currency}
      and (${areaScope ?? sql`rule.geography_node_id is null or rule.geography_node_id in (select id from ancestry)`})
    order by rule.priority desc,
      case when rule.geography_node_id is null then 1000000 else coalesce((select depth from ancestry where id = rule.geography_node_id), 1000000) end,
      rule.id
    limit 1`;
}

export async function resolveDeliveryQuote(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    currency: string;
    countryCode: string;
    geographyNodeId?: string;
  },
): Promise<DeliveryQuote> {
  const result = await sql<{
    id: string;
    name: string;
    flat_amount: string;
    currency_code: string;
  }>`
    with recursive ancestry(id, depth) as (
      select ${input.geographyNodeId ?? null}::uuid, 0 where ${input.geographyNodeId ?? null}::uuid is not null
      union all
      select node.parent_id, ancestry.depth + 1
      from geography.nodes node join ancestry on ancestry.id = node.id
      where node.parent_id is not null
    )
    ${deliveryPricingSelection(input)}
  `.execute(db);
  const row = result.rows[0];
  if (!row)
    throw new OrderDomainError(
      'VALIDATION_FAILED',
      'Delivery is not configured for this address and currency.',
    );
  return {
    ruleId: row.id,
    ruleName: row.name,
    amount: row.flat_amount,
    currency: row.currency_code,
  };
}

export async function quoteForCheckout(
  db: Kysely<DatabaseSchema>,
  checkout: {
    organization_id: string;
    country_code: string | null;
    geography_node_id: string | null;
  },
  cart: CartView,
): Promise<DeliveryQuote | null> {
  if (!checkout.country_code) return null;
  return resolveDeliveryQuote(db, {
    organizationId: checkout.organization_id,
    currency: cart.currency,
    countryCode: checkout.country_code,
    ...(checkout.geography_node_id ? { geographyNodeId: checkout.geography_node_id } : {}),
  });
}

export interface DeliveryPricingRuleRecord {
  readonly checkout_serviceability: 'UNVERIFIED' | 'SUPPORTED' | 'UNSUPPORTED';
  readonly allowed_payment_methods: readonly ('COD' | 'BKASH_MANUAL' | 'NAGAD_MANUAL')[];
  readonly id: string;
  readonly name: string;
  readonly country_code: string;
  readonly geography_node_id: string | null;
  readonly geography_node_name: string | null;
  readonly geography_node_type: string | null;
  readonly geography_parent_name: string | null;
  readonly flat_amount: string;
  readonly currency_code: string;
  readonly priority: number;
  readonly status: 'ACTIVE' | 'INACTIVE';
  readonly version: number;
  readonly created_at: string;
  readonly updated_at: string;
}

export interface DeliveryQuoteSimulationResult {
  readonly matched: boolean;
  readonly quote?: DeliveryQuote & {
    readonly priority: number | null;
    readonly geographyNodeName: string | null;
    readonly geographyNodeType: string | null;
    readonly geographyParentName: string | null;
  };
  readonly reason?: string;
}

const validPaymentMethods = ['COD', 'BKASH_MANUAL', 'NAGAD_MANUAL'] as const;
type AllowedPaymentMethod = (typeof validPaymentMethods)[number];

function normalizeAllowedPaymentMethods(
  methods: readonly string[] | undefined,
): readonly AllowedPaymentMethod[] | null {
  if (!methods) return null;
  const unique = Array.from(new Set(methods)).filter((m): m is AllowedPaymentMethod =>
    (validPaymentMethods as readonly string[]).includes(m),
  );
  if (unique.length === 0 || unique.length !== Array.from(new Set(methods)).length) {
    throw new OrderDomainError(
      'VALIDATION_FAILED',
      'Select at least one supported checkout payment method.',
    );
  }
  return unique;
}

export async function listDeliveryPricingRules(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
): Promise<readonly DeliveryPricingRuleRecord[]> {
  const result = await sql<{
    checkout_serviceability: 'UNVERIFIED' | 'SUPPORTED' | 'UNSUPPORTED';
    allowed_payment_methods: readonly AllowedPaymentMethod[];
    id: string;
    name: string;
    country_code: string;
    geography_node_id: string | null;
    geography_node_name: string | null;
    geography_node_type: string | null;
    geography_parent_name: string | null;
    flat_amount: string;
    currency_code: string;
    priority: number;
    status: 'ACTIVE' | 'INACTIVE';
    version: string;
    created_at: string;
    updated_at: string;
  }>`
    select
      rule.checkout_serviceability,
      rule.allowed_payment_methods,
      rule.id,
      rule.name,
      rule.country_code,
      rule.geography_node_id,
      node.canonical_name as geography_node_name,
      node.node_type as geography_node_type,
      parent.canonical_name as geography_parent_name,
      rule.flat_amount::text,
      rule.currency_code,
      rule.priority,
      rule.status,
      rule.version::text,
      rule.created_at::text,
      rule.updated_at::text
    from orders.delivery_pricing_rules rule
    left join geography.nodes node on node.id = rule.geography_node_id
    left join geography.nodes parent on parent.id = node.parent_id
    where rule.organization_id = ${organizationId}
    order by rule.status, rule.priority desc, rule.name, rule.id
  `.execute(db);

  return result.rows.map((row) => ({ ...row, version: Number(row.version) }));
}

export async function simulateDeliveryPricingRuleQuote(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    currency: string;
    countryCode: string;
    geographyNodeId?: string;
  },
): Promise<DeliveryQuoteSimulationResult> {
  try {
    const quote = await resolveDeliveryQuote(db, input);
    const ruleDetails = await sql<{
      priority: number;
      geography_node_name: string | null;
      geography_node_type: string | null;
      geography_parent_name: string | null;
    }>`
      select
        rule.priority,
        node.canonical_name as geography_node_name,
        node.node_type as geography_node_type,
        parent.canonical_name as geography_parent_name
      from orders.delivery_pricing_rules rule
      left join geography.nodes node on node.id = rule.geography_node_id
      left join geography.nodes parent on parent.id = node.parent_id
      where rule.id = ${quote.ruleId} and rule.organization_id = ${input.organizationId}
    `.execute(db);

    const row = ruleDetails.rows[0];
    return {
      matched: true,
      quote: {
        ...quote,
        priority: row?.priority ?? null,
        geographyNodeName: row?.geography_node_name ?? null,
        geographyNodeType: row?.geography_node_type ?? null,
        geographyParentName: row?.geography_parent_name ?? null,
      },
    };
  } catch (caught) {
    if (caught instanceof OrderDomainError) {
      return {
        matched: false,
        reason: caught.message,
      };
    }
    throw caught;
  }
}

export async function createDeliveryPricingRule(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    name: string;
    countryCode: string;
    geographyNodeId?: string | null;
    flatAmount: string;
    currency: string;
    priority?: number;
    checkoutServiceability?: 'UNVERIFIED' | 'SUPPORTED' | 'UNSUPPORTED';
    allowedPaymentMethods?: readonly AllowedPaymentMethod[];
  },
) {
  const allowedMethods =
    normalizeAllowedPaymentMethods(input.allowedPaymentMethods) ?? validPaymentMethods;
  if (
    !input.name.trim() ||
    !/^[A-Z]{2}$/.test(input.countryCode) ||
    !/^[A-Z]{3}$/.test(input.currency)
  )
    throw new OrderDomainError('VALIDATION_FAILED', 'Delivery pricing rule details are invalid.');
  if (!decimalPattern.test(input.flatAmount) || decimal4Minor(input.flatAmount) < 0n)
    throw new OrderDomainError('VALIDATION_FAILED', 'Delivery amount is invalid.');
  if (!Number.isInteger(input.priority ?? 0))
    throw new OrderDomainError(
      'VALIDATION_FAILED',
      'Delivery pricing priority must be an integer.',
    );
  return db.transaction().execute(async (transaction) => {
    if (input.geographyNodeId) {
      const geography = await sql<{
        id: string;
      }>`select id from geography.nodes where id=${input.geographyNodeId} and status='ACTIVE'`.execute(
        transaction,
      );
      if (!geography.rows[0])
        throw new OrderDomainError('VALIDATION_FAILED', 'Delivery geography was not found.');
    }
    const conflicting = await sql<{ id: string }>`
      select id from orders.delivery_pricing_rules
      where organization_id=${input.organizationId} and status='ACTIVE'
        and country_code=${input.countryCode}
        and currency_code=${input.currency}
        and coalesce(geography_node_id, '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(${input.geographyNodeId ?? null}::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
        and priority=${input.priority ?? 0}
      limit 1
    `.execute(transaction);
    if (conflicting.rows[0])
      throw new OrderDomainError(
        'VALIDATION_FAILED',
        'An active delivery rule already covers this area, currency, and priority. Edit the existing rule to change its rate.',
      );
    const result = await sql<{ id: string; version: string }>`
      insert into orders.delivery_pricing_rules (organization_id,name,country_code,geography_node_id,flat_amount,currency_code,priority,checkout_serviceability,allowed_payment_methods)
      values (${input.organizationId},${input.name.trim()},${input.countryCode},${input.geographyNodeId ?? null},${input.flatAmount}::numeric,${input.currency},${input.priority ?? 0},${input.checkoutServiceability ?? 'UNVERIFIED'},${sql.raw(`ARRAY[${allowedMethods.map((m) => `'${m}'`).join(',')}]::text[]`)})
      returning id,version::text
    `.execute(transaction);
    await appendAuditEvent(transaction, {
      organizationId: input.organizationId,
      actorType: 'USER',
      actorId: input.actorId,
      action: 'orders.delivery_pricing_rule.created',
      targetType: 'orders.delivery_pricing_rule',
      targetId: result.rows[0]!.id,
      metadata: {
        countryCode: input.countryCode,
        flatAmount: input.flatAmount,
        priority: input.priority ?? 0,
        checkoutServiceability: input.checkoutServiceability ?? 'UNVERIFIED',
      },
    });
    return { id: result.rows[0]!.id, version: Number(result.rows[0]!.version) };
  });
}

export async function updateDeliveryPricingRule(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    ruleId: string;
    expectedVersion: number;
    name: string;
    countryCode: string;
    geographyNodeId?: string;
    flatAmount: string;
    currency: string;
    priority: number;
    status: 'ACTIVE' | 'INACTIVE';
    checkoutServiceability?: 'UNVERIFIED' | 'SUPPORTED' | 'UNSUPPORTED';
    allowedPaymentMethods?: readonly AllowedPaymentMethod[];
  },
) {
  const allowedMethods = normalizeAllowedPaymentMethods(input.allowedPaymentMethods);
  if (
    !input.name.trim() ||
    !/^[A-Z]{2}$/.test(input.countryCode) ||
    !/^[A-Z]{3}$/.test(input.currency)
  )
    throw new OrderDomainError('VALIDATION_FAILED', 'Delivery pricing rule details are invalid.');
  if (!decimalPattern.test(input.flatAmount) || decimal4Minor(input.flatAmount) < 0n)
    throw new OrderDomainError('VALIDATION_FAILED', 'Delivery amount is invalid.');
  if (!Number.isInteger(input.priority))
    throw new OrderDomainError(
      'VALIDATION_FAILED',
      'Delivery pricing priority must be an integer.',
    );
  return db.transaction().execute(async (transaction) => {
    if (input.geographyNodeId) {
      const geography = await sql<{
        id: string;
      }>`select id from geography.nodes where id=${input.geographyNodeId} and status='ACTIVE'`.execute(
        transaction,
      );
      if (!geography.rows[0])
        throw new OrderDomainError('VALIDATION_FAILED', 'Delivery geography was not found.');
    }
    if (input.status === 'ACTIVE') {
      const conflicting = await sql<{ id: string }>`
        select id from orders.delivery_pricing_rules
        where organization_id=${input.organizationId} and status='ACTIVE' and id<>${input.ruleId}
          and country_code=${input.countryCode}
          and currency_code=${input.currency}
          and coalesce(geography_node_id, '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(${input.geographyNodeId ?? null}::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
          and priority=${input.priority}
        limit 1
      `.execute(transaction);
      if (conflicting.rows[0])
        throw new OrderDomainError(
          'VALIDATION_FAILED',
          'An active delivery rule already covers this area, currency, and priority. Edit the existing rule to change its rate.',
        );
    }
    const updated = await sql<{ version: string }>`
      update orders.delivery_pricing_rules
      set name=${input.name.trim()},country_code=${input.countryCode},geography_node_id=${input.geographyNodeId ?? null},
          flat_amount=${input.flatAmount}::numeric,currency_code=${input.currency},priority=${input.priority},status=${input.status},
          checkout_serviceability=coalesce(${input.checkoutServiceability ?? null},checkout_serviceability),
          allowed_payment_methods=${allowedMethods ? sql.raw(`ARRAY[${allowedMethods.map((m) => `'${m}'`).join(',')}]::text[]`) : sql`allowed_payment_methods`},
          version=version+1,updated_at=now()
      where organization_id=${input.organizationId} and id=${input.ruleId} and version=${input.expectedVersion}
      returning version::text
    `.execute(transaction);
    if (updated.rows[0]) {
      await appendAuditEvent(transaction, {
        organizationId: input.organizationId,
        actorType: 'USER',
        actorId: input.actorId,
        action: 'orders.delivery_pricing_rule.updated',
        targetType: 'orders.delivery_pricing_rule',
        targetId: input.ruleId,
        metadata: {
          countryCode: input.countryCode,
          flatAmount: input.flatAmount,
          priority: input.priority,
          status: input.status,
          checkoutServiceability: input.checkoutServiceability ?? 'UNCHANGED',
        },
      });
      return { id: input.ruleId, version: Number(updated.rows[0].version) };
    }
    const exists = await sql<{
      id: string;
    }>`select id from orders.delivery_pricing_rules where organization_id=${input.organizationId} and id=${input.ruleId}`.execute(
      transaction,
    );
    if (!exists.rows[0])
      throw new OrderDomainError('NOT_FOUND', 'Delivery pricing rule was not found.');
    throw new OrderDomainError(
      'STALE_VERSION',
      'Delivery pricing rule changed; reload before saving.',
    );
  });
}
