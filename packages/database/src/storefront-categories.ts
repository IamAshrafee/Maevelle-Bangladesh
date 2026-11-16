import { sql, type Kysely } from 'kysely';
import type { StorefrontCategoryDto, StorefrontCategoryResolutionDto } from '@maevelle/contracts';
import type { DatabaseSchema } from './index.js';

export function categoryTreeSql(organizationId: string) {
  return sql`
    select id, name, handle, parent_category_id, handle path, 0 depth, position,
      status = 'ACTIVE' visible, array[id] lineage
    from catalog.categories
    where organization_id = ${organizationId} and parent_category_id is null
      and exists (
        select 1 from platform.organizations organization
        where organization.id = ${organizationId} and organization.status = 'ACTIVE'
      )
    union all
    select child.id, child.name, child.handle, child.parent_category_id,
      tree.path || '/' || child.handle, tree.depth + 1, child.position,
      tree.visible and child.status = 'ACTIVE', tree.lineage || child.id
    from catalog.categories child join category_tree tree on tree.id = child.parent_category_id
    where child.organization_id = ${organizationId}
  `;
}

const publicCategoryColumns = sql`id, name, handle, path, parent_category_id "parentId", depth`;

export async function listPublicCategories(db: Kysely<DatabaseSchema>, organizationId: string) {
  const result = await sql<StorefrontCategoryDto>`
    with recursive category_tree as (${categoryTreeSql(organizationId)})
    select ${publicCategoryColumns} from category_tree
    where visible order by position, name, id
  `.execute(db);
  return result.rows;
}

export async function resolvePublicCategory(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  selector: { path: string } | { categoryId: string },
): Promise<StorefrontCategoryResolutionDto | null> {
  const path = 'path' in selector ? selector.path : null;
  const id = 'categoryId' in selector ? selector.categoryId : null;
  const result = await sql<StorefrontCategoryResolutionDto>`
    with recursive category_tree as (${categoryTreeSql(organizationId)}),
    target as (
      select * from category_tree where id = ${id}::uuid or path = ${path}
      union all
      select tree.* from catalog.category_path_history history
      join category_tree tree on tree.id = history.category_id
      where history.organization_id = ${organizationId} and history.old_path = ${path}
        and not exists (select 1 from category_tree where category_tree.path = ${path})
    ), details as (
      select ${publicCategoryColumns} from target where visible
    )
    select to_jsonb(details) category,
      case when details.path <> ${path} then ${path}::text else null end "redirectedFrom",
      array(select to_jsonb(ancestors) from (
        select ${publicCategoryColumns} from category_tree
        where id = any(target.lineage) and id <> target.id
        order by depth
      ) ancestors) ancestors,
      array(select to_jsonb(children) from (
        select ${publicCategoryColumns} from category_tree
        where visible and parent_category_id = target.id
        order by position, name, id
      ) children) children
    from details join target using (id)
  `.execute(db);
  return result.rows[0] ?? null;
}
