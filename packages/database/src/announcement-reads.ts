import {
  announcementLimits,
  type AdminAnnouncementDto,
  type AdminAnnouncementsDto,
  type AnnouncementBarSettingsDto,
  type AnnouncementCopy,
  type AnnouncementStatus,
  type PublicAnnouncementDto,
} from '@maevelle/contracts';
import { sql, type Kysely, type RawBuilder } from 'kysely';
import type { DatabaseSchema } from './index.js';

export interface AnnouncementRow {
  id: string;
  version: number;
  display_order: number;
  draft: AnnouncementCopy;
  published: AnnouncementCopy | null;
  starts_at: Date | null;
  ends_at: Date | null;
  scheduled: AnnouncementCopy | null;
  scheduled_starts_at: Date | null;
  scheduled_ends_at: Date | null;
  paused: boolean;
  updated_at: Date;
  updated_by: string | null;
  updated_by_name: string | null;
  status: AnnouncementStatus;
  evaluated_at: Date;
  rotation_position?: number;
  rotation_count?: number;
}

const scheduledHasStarted = sql`scheduled_starts_at <= statement_timestamp()`;
const effectiveStart = sql`case when ${scheduledHasStarted} then scheduled_starts_at else starts_at end`;
const effectiveEnd = sql`case when ${scheduledHasStarted} then scheduled_ends_at else ends_at end`;
const effectiveCopy = sql`case when ${scheduledHasStarted} then scheduled else published end`;

export const announcementStatus = sql`case
  when paused then 'PAUSED'
  when ${effectiveStart} is not null and (${effectiveEnd} is null or ${effectiveEnd} > statement_timestamp())
    then 'LIVE'
  when scheduled_starts_at > statement_timestamp() then 'SCHEDULED'
  when ${effectiveStart} is not null then 'EXPIRED'
  else 'DRAFT' end`;

export const announcementReadColumns = sql`*, ${announcementStatus} as status,
  statement_timestamp() as evaluated_at,
  (select name from iam.users where id = storefront_announcements.updated_by::uuid) as updated_by_name`;

export function announcementDto(row: AnnouncementRow): AdminAnnouncementDto {
  const upcoming = row.scheduled_starts_at && row.scheduled_starts_at > row.evaluated_at;
  const effective =
    row.scheduled_starts_at && !upcoming
      ? { copy: row.scheduled, start: row.scheduled_starts_at, end: row.scheduled_ends_at }
      : { copy: row.published, start: row.starts_at, end: row.ends_at };
  return {
    id: row.id,
    version: row.version,
    status: row.status,
    order: row.display_order,
    draft: row.draft,
    publication:
      effective.copy && effective.start
        ? {
            copy: effective.copy,
            startsAt: effective.start.toISOString(),
            endsAt: effective.end?.toISOString() ?? null,
            paused: row.paused,
          }
        : null,
    scheduledPublication:
      upcoming && row.scheduled && row.scheduled_starts_at
        ? {
            copy: row.scheduled,
            startsAt: row.scheduled_starts_at.toISOString(),
            endsAt: row.scheduled_ends_at?.toISOString() ?? null,
          }
        : null,
    updatedAt: row.updated_at.toISOString(),
    updatedBy: row.updated_by,
    updatedByName: row.updated_by_name,
    ...(row.rotation_position !== undefined && row.rotation_count !== undefined
      ? {
          movement: {
            up: row.rotation_position > 1,
            down: row.rotation_position < row.rotation_count,
          },
        }
      : {}),
  };
}

/** Embedded in the existing Storefront context query; only active public fields leave PostgreSQL. */
export function publicAnnouncements(organization: RawBuilder<unknown>) {
  return sql<PublicAnnouncementDto[]>`(
    select coalesce(jsonb_agg(
      jsonb_build_object('id', id, 'text', copy->>'text', 'link', copy->'link', 'endsAt', ends_at)
      order by display_order, id
    ), '[]'::jsonb)
    from (
      select id, display_order, ${effectiveCopy} as copy,
        least(${effectiveEnd},
          case when scheduled_starts_at > statement_timestamp() then scheduled_starts_at end
        ) as ends_at
      from promotions.storefront_announcements
      where organization_id = ${organization}
        and (published is not null or scheduled is not null) and not paused
        and not exists (
          select 1 from promotions.storefront_announcement_bars
          where organization_id = ${organization} and hidden
        )
        and ${effectiveStart} is not null
        and (${effectiveEnd} is null or ${effectiveEnd} > statement_timestamp())
      order by display_order, id
      limit ${announcementLimits.visible}
    ) visible
  )`;
}

export async function getAdminAnnouncement(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  id: string,
) {
  const {
    rows: [row],
  } = await sql<AnnouncementRow>`
    select ${announcementReadColumns}
    from promotions.storefront_announcements where organization_id = ${organizationId} and id = ${id}
  `.execute(db);
  return row ? announcementDto(row) : null;
}

export async function listAdminAnnouncements(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  query: { page: number; pageSize: number; status?: AnnouncementStatus; sort?: 'rotation' },
): Promise<AdminAnnouncementsDto> {
  const org = sql`${organizationId}::uuid`;
  const filter = query.status ? sql`and ${announcementStatus} = ${query.status}` : sql``;
  const rotation = query.sort === 'rotation';
  const movement = rotation
    ? sql`, (row_number() over(order by display_order, id))::integer as rotation_position,
        (count(*) over())::integer as rotation_count`
    : sql``;
  const order = rotation ? sql`display_order, id` : sql`updated_at desc, id`;
  return db
    .transaction()
    .setIsolationLevel('repeatable read')
    .execute(async (tx) => {
      const { rows } = await sql<AnnouncementRow>`
      select ${announcementReadColumns} ${movement}
      from promotions.storefront_announcements
      where organization_id = ${org} ${filter}
      order by ${order} limit ${query.pageSize} offset ${(query.page - 1) * query.pageSize}
    `.execute(tx);
      const {
        rows: [summary],
      } = await sql<{
        total: number;
        settings: AnnouncementBarSettingsDto | null;
        visible: PublicAnnouncementDto[];
        next_start_at: Date | null;
      }>`
      select (select count(*)::integer from promotions.storefront_announcements
          where organization_id = ${org} ${filter}) as total,
        (select jsonb_build_object('hidden', hidden, 'version', version)
          from promotions.storefront_announcement_bars where organization_id = ${org}) as settings,
        ${publicAnnouncements(org)} as visible,
        (select min(scheduled_starts_at) from promotions.storefront_announcements
          where organization_id = ${org} and not paused
            and scheduled_starts_at > statement_timestamp()) as next_start_at
    `.execute(tx);
      return {
        items: rows.map(announcementDto),
        page: query.page,
        pageSize: query.pageSize,
        total: summary!.total,
        settings: summary!.settings ?? { hidden: false, version: 0 },
        visible: summary!.visible,
        nextStartAt: summary!.next_start_at?.toISOString() ?? null,
      };
    });
}
