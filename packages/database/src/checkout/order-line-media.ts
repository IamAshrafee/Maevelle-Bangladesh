import { sql } from 'kysely';

const sha256Pattern = /^[0-9a-f]{64}$/i;

export function formatPublicThumbnailUrl(
  assetId: string | null,
  renditionVersion: string | null,
): string | null {
  if (!assetId) return null;
  const base = `/api/media/public/${encodeURIComponent(assetId)}`;
  return renditionVersion && sha256Pattern.test(renditionVersion)
    ? `${base}?rendition=thumbnail&v=${renditionVersion}`
    : `${base}?rendition=thumbnail`;
}

/**
 * Shared live public thumbnail lookup for an order line.
 * Expects aliases `line` (`orders.order_lines`) and `product` (`catalog.products`) in scope.
 * Requires the product to remain ACTIVE + PUBLISHED and the asset to remain PUBLIC + READY/ARCHIVED
 * so unpublished/archived/deleted items degrade cleanly to null.
 */
export function buildLineMediaLateralSql(alias: 'media' | 'line_media' = 'media') {
  const aliasToken = alias === 'line_media' ? sql`line_media` : sql`media`;
  return sql`
  left join lateral (
    select media_link.asset_id::text as asset_id,
      (
        select rendition.checksum_sha256
        from media.media_renditions rendition
        where rendition.organization_id = asset.organization_id
          and rendition.asset_id = asset.id
          and rendition.source_object_id = asset.current_object_id
          and asset.asset_type = 'IMAGE'
          and rendition.storage_provider <> 'url'
          and rendition.mime_type in ('image/webp', 'image/avif')
          and rendition.rendition_key = 'thumbnail'
        order by rendition.created_at desc
        limit 1
      ) as rendition_version
    from catalog.product_media media_link
    join media.media_assets asset
      on asset.id = media_link.asset_id
      and asset.organization_id = media_link.organization_id
    where product.id is not null
      and media_link.organization_id = line.organization_id
      and media_link.product_id = product.id
      and asset.visibility_class = 'PUBLIC'
      and asset.status in ('READY', 'ARCHIVED')
      and media_link.role in ('GALLERY', 'THUMBNAIL', 'COLOR_GALLERY')
      and (
        media_link.variant_id = line.variant_id
        or (media_link.variant_id is null and media_link.option_value_id is null)
        or (
          media_link.variant_id is null
          and line.variant_id is not null
          and exists (
            select 1 from catalog.variant_option_values selected_option
            where selected_option.organization_id = line.organization_id
              and selected_option.variant_id = line.variant_id
              and selected_option.option_value_id = media_link.option_value_id
          )
        )
      )
    order by
      case
        when media_link.variant_id = line.variant_id then 0
        when media_link.option_value_id is not null and media_link.is_primary then 1
        when media_link.option_value_id is not null then 2
        when media_link.is_primary then 3
        else 4
      end,
      media_link.position asc,
      media_link.id asc
    limit 1
  ) ${aliasToken} on true
`;
}

export const liveLineMediaLateralSql = buildLineMediaLateralSql('media');
