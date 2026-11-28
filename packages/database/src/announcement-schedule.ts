import {
  announcementLimits,
  announcementScheduleDays,
  type AnnouncementScheduleDto,
} from '@maevelle/contracts';
import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from './index.js';

/** A paginated projection of the current publication plan, in Bangladesh civil time. */
export async function getAnnouncementSchedule(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  query: { date?: string; page: number; pageSize: number },
): Promise<AnnouncementScheduleDto> {
  const {
    rows: [result],
  } = await sql<Omit<AnnouncementScheduleDto, 'page' | 'pageSize'>>`
    with local_day as (
      select (statement_timestamp() at time zone 'Asia/Dhaka')::date as today
    ),
    dates as (
      select today, greatest(today, coalesce(${query.date ?? null}::date, today)) as start_date
      from local_day
    ),
    bounds as (
      select today, start_date, start_date + ${announcementScheduleDays}::integer as end_date,
        greatest(start_date::timestamp at time zone 'Asia/Dhaka', statement_timestamp()) as begins,
        (start_date + ${announcementScheduleDays}::integer)::timestamp at time zone 'Asia/Dhaka' as ends
      from dates
    ),
    windows as materialized (
      select announcement.id, announcement.display_order, announcement.paused,
        release.copy->>'text' as message, release.starts_at, release.ends_at, release.slot
      from promotions.storefront_announcements announcement
      cross join lateral (
        values
          ('published', announcement.published, announcement.starts_at,
            least(announcement.ends_at, announcement.scheduled_starts_at)),
          ('scheduled', announcement.scheduled, announcement.scheduled_starts_at, announcement.scheduled_ends_at)
      ) release(slot, copy, starts_at, ends_at)
      cross join bounds
      where announcement.organization_id = ${organizationId}
        and release.copy is not null
        and release.starts_at < bounds.ends
        and (release.ends_at is null or release.ends_at >= bounds.begins)
    ),
    changes as (
      select windows.id as announcement_id, windows.message, windows.paused, windows.slot,
        boundary.at, boundary.kind
      from windows
      cross join lateral (
        values (windows.starts_at, 'START'), (windows.ends_at, 'END')
      ) boundary(at, kind)
      cross join bounds
      where boundary.at >= bounds.begins and boundary.at < bounds.ends
    ),
    events as materialized (
      select * from changes
      union all
      select null, null, false, '', bounds.begins, 'CARRY_IN'
      from bounds
      where exists (select 1 from windows where not paused and starts_at < bounds.begins
        and (ends_at is null or ends_at > bounds.begins))
        and not exists (select 1 from changes where at = bounds.begins)
    ),
    boundaries as (
      select at, lead(at, 1, bounds.ends) over(order by at) as next_at
      from (select distinct at from events) times cross join bounds
    ),
    page as materialized (
      select events.*, boundaries.next_at
      from events join boundaries using (at)
      order by at, kind, announcement_id, slot
      limit ${query.pageSize} offset ${(query.page - 1) * query.pageSize}
    ),
    rotations as (
      select instants.at, rotation.eligible_count, rotation.visible
      from (select distinct at from page) instants
      cross join lateral (
        select coalesce(max(active.total), 0)::integer as eligible_count,
          coalesce(jsonb_agg(jsonb_build_object('id', active.id, 'text', active.message)
            order by active.display_order, active.id), '[]'::jsonb) as visible
        from (
          select windows.id, windows.message, windows.display_order, count(*) over() as total
          from windows
          where not paused and starts_at <= instants.at and (ends_at is null or ends_at > instants.at)
          order by display_order, id limit ${announcementLimits.visible}
        ) active
      ) rotation
    )
    select today::text as today, start_date::text as "startDate", end_date::text as "endDateExclusive",
      coalesce((select hidden from promotions.storefront_announcement_bars
        where organization_id = ${organizationId}), false) as hidden,
      (select count(*)::integer from events) as total,
      coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', concat_ws(':', page.announcement_id, page.slot, page.kind, page.at),
          'at', page.at, 'kind', page.kind, 'announcementId', page.announcement_id,
          'text', page.message, 'paused', page.paused, 'nextChangeAt', page.next_at,
          'eligibleCount', rotations.eligible_count, 'rotation', rotations.visible
        ) order by page.at, page.kind, page.announcement_id, page.slot)
        from page join rotations using (at)
      ), '[]'::jsonb) as events
    from bounds
  `.execute(db);
  return { ...result!, page: query.page, pageSize: query.pageSize };
}
