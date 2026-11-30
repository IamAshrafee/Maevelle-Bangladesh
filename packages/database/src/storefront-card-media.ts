import { sql } from 'kysely';

/** Called only for the bounded result page; never selects media for an unrelated variant. */
export function storefrontCardMediaSql(organizationId: string, preferSelection: boolean) {
  return sql`
    select array_agg(cover.asset_id order by cover.priority, cover.position, cover.id) assets,
      array_agg(cover.alt_text order by cover.priority, cover.position, cover.id) alt_texts
    from (
      select link.asset_id, link.position, link.id,
        coalesce(nullif(btrim(link.alt_text_override), ''), nullif(btrim(asset.alt_text), '')) alt_text,
        case
          when link.variant_id = page_rows.variant_id then 0
          when ${preferSelection} and value.id is not null then 1
          when link.option_value_id is null and link.is_primary then 2
          when value.id is not null and link.is_primary then 3
          when value.id is not null then 4
          else 5
        end priority
      from catalog.product_media link
      join media.media_assets asset on asset.id = link.asset_id
        and asset.organization_id = link.organization_id
      left join catalog.product_option_values value
        on value.organization_id = link.organization_id and value.id = link.option_value_id
        and value.id = any(selection.option_ids)
      where link.organization_id = ${organizationId} and link.product_id = page_rows.product_id
        and asset.visibility_class = 'PUBLIC' and asset.status in ('READY', 'ARCHIVED')
        and link.role in ('GALLERY', 'THUMBNAIL', 'COLOR_GALLERY')
        and (link.variant_id = page_rows.variant_id
          or (link.variant_id is null and (link.option_value_id is null or value.id is not null)))
      order by priority, link.position, link.id
      limit 2
    ) cover
  `;
}
