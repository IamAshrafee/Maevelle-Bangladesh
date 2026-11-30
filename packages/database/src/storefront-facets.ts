import { sql } from 'kysely';

/** Each choice belongs to a single candidate variant, including inherited product attributes. */
export function storefrontFacetChoicesSql(organizationId: string) {
  return sql`
    with variant_options as (
    select candidate.variant_id, axis.code axis_code, axis.name axis_name,
      value.code, value.display_value, value.color_id
    from candidates candidate
    join catalog.variant_option_values link
      on link.organization_id = ${organizationId} and link.variant_id = candidate.variant_id
    join catalog.product_option_axes axis
      on axis.organization_id = link.organization_id and axis.id = link.option_axis_id
      and axis.status = 'ACTIVE'
    join catalog.product_option_values value
      on value.organization_id = link.organization_id and value.id = link.option_value_id
      and value.status = 'ACTIVE'
    )
    select variant_id, 'option:' || axis_code facet_key, axis_name label,
      code value, display_value value_label
    from variant_options
    union all
    select candidate.variant_id, 'color', 'Color', color.code, color.name
    from (
      select candidate.variant_id, link.color_id
      from candidates candidate join catalog.variant_colors link
        on link.organization_id = ${organizationId} and link.variant_id = candidate.variant_id
      union
      select variant_id, color_id from variant_options where color_id is not null
    ) candidate
    join catalog.colors color on color.organization_id = ${organizationId}
      and color.id = candidate.color_id and color.status = 'ACTIVE'
    union all
    select attribute.variant_id, 'attribute:' || definition.code, definition.name,
      normalized.value, coalesce(reference.label, attribute.value_text, normalized.value)
    from (
      select candidate.variant_id, candidate.product_type_id, 'PRODUCT' scope, value.*
      from candidates candidate
      join catalog.product_attribute_values value
        on value.organization_id = ${organizationId} and value.product_id = candidate.product_id
      union all
      select candidate.variant_id, candidate.product_type_id, 'VARIANT', value.id,
        value.organization_id, candidate.product_id, value.attribute_definition_id,
        value.value_text, value.value_integer, value.value_decimal, value.value_boolean,
        value.value_date, value.value_reference_id
      from candidates candidate
      join catalog.variant_attribute_values value
        on value.organization_id = ${organizationId} and value.variant_id = candidate.variant_id
    ) attribute
    join catalog.attribute_definitions definition on definition.organization_id = attribute.organization_id
      and definition.id = attribute.attribute_definition_id and definition.scope = attribute.scope
      and definition.status = 'ACTIVE' and definition.is_filterable
    join catalog.product_type_attributes applicable
      on applicable.organization_id = definition.organization_id
      and applicable.product_type_id = attribute.product_type_id
      and applicable.attribute_definition_id = definition.id
    left join catalog.attribute_reference_options reference on reference.organization_id = definition.organization_id
      and reference.attribute_definition_id = definition.id and reference.id = attribute.value_reference_id
      and reference.status = 'ACTIVE'
    cross join lateral (select case definition.value_type
      when 'TEXT' then lower(normalize(btrim(attribute.value_text)))
      when 'REFERENCE' then reference.code
      when 'INTEGER' then attribute.value_integer::text
      when 'DECIMAL' then trim_scale(attribute.value_decimal)::text
      when 'DATE' then to_char(attribute.value_date, 'YYYY-MM-DD')
      when 'BOOLEAN' then attribute.value_boolean::text
    end value) normalized
    where char_length(normalized.value) between 1 and 120 and normalized.value !~ '[[:cntrl:]]'
  `;
}

export function storefrontFacetSummarySql(availability: 'IN_STOCK' | 'OUT_OF_STOCK' | null) {
  return sql`
    select facet_key, min(label) label, value, min(value_label) value_label, count(*)::int count
    from (
      select choice.facet_key, min(choice.label) label, choice.value,
        min(choice.value_label) value_label, bool_or(evaluated.available) available
      from evaluated join choices choice on choice.variant_id = evaluated.variant_id
      where evaluated.missing <@ array[choice.facet_key]
      group by choice.facet_key, choice.value, evaluated.product_id
    ) product_options
    where case ${availability}::text
      when 'IN_STOCK' then available
      when 'OUT_OF_STOCK' then not available
      else true
    end
    group by facet_key, value
  `;
}
