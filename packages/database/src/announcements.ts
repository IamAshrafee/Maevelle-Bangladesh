import {
  announcementLimits,
  type AnnouncementCopy,
  type AnnouncementMoveInput,
  type AnnouncementOrderInput,
  type AnnouncementPublicationInput,
  type AnnouncementScheduleInput,
} from '@maevelle/contracts';
import { sql, type Kysely } from 'kysely';
import {
  announcementDto,
  announcementReadColumns,
  announcementStatus,
  type AnnouncementRow,
} from './announcement-reads.js';
import type { DatabaseSchema } from './index.js';
import { appendAuditEvent } from './platform.js';

export { getAdminAnnouncement, listAdminAnnouncements } from './announcement-reads.js';
export { getAnnouncementSchedule } from './announcement-schedule.js';

type Db = Kysely<DatabaseSchema>;
type Actor = { organizationId: string; actorId: string };
type Target = Actor & { id: string; version: number };

export class AnnouncementError extends Error {
  constructor(
    readonly code: 'INVALID_INPUT' | 'NOT_FOUND' | 'STALE_VERSION',
    message: string,
  ) {
    super(message);
  }
}

function invalid(message: string): never {
  throw new AnnouncementError('INVALID_INPUT', message);
}

function stale(): never {
  throw new AnnouncementError(
    'STALE_VERSION',
    'This announcement or strip was changed. Reload before saving.',
  );
}

function cleanCopy(copy: AnnouncementCopy): AnnouncementCopy {
  const text = copy.text.trim();
  if (!text || text.length > announcementLimits.text)
    invalid('Enter a valid announcement message.');
  if (!copy.link) return { text, link: null };
  const label = copy.link.label.trim();
  const href = copy.link.href.trim();
  if (
    !label ||
    label.length > announcementLimits.linkLabel ||
    href.length > announcementLimits.href ||
    // eslint-disable-next-line no-control-regex -- Reject controls removed or normalized by URL parsing.
    /[\u0000-\u0020\u007f\\]/u.test(href)
  )
    invalid('Enter a valid link and label.');
  const relative = href.startsWith('/') && !href.startsWith('//');
  const target = URL.parse(href, relative ? 'https://storefront.invalid' : undefined);
  if (
    !target ||
    target.protocol !== 'https:' ||
    target.username ||
    target.password ||
    (relative && target.origin !== 'https://storefront.invalid')
  ) {
    invalid('Use a Storefront path or an HTTPS link.');
  }
  return { text, link: { label, href: relative ? href : target.href } };
}

function audit(db: Db, actor: Actor, action: string, targetId: string, metadata: object) {
  return appendAuditEvent(db, {
    organizationId: actor.organizationId,
    actorId: actor.actorId,
    actorType: 'USER',
    action: `promotions.announcements.${action}`,
    targetType: 'promotions.announcements',
    targetId,
    metadata,
  });
}

async function lockAnnouncement(db: Db, target: Target): Promise<AnnouncementRow> {
  const {
    rows: [row],
  } = await sql<AnnouncementRow>`
    select ${announcementReadColumns}
    from promotions.storefront_announcements
    where organization_id = ${target.organizationId} and id = ${target.id} for update
  `.execute(db);
  if (!row) throw new AnnouncementError('NOT_FOUND', 'Announcement not found.');
  if (row.version !== target.version) stale();
  return row;
}

const touch = (actor: Actor) => sql`
  version = version + 1, updated_at = statement_timestamp(), updated_by = ${actor.actorId}
`;

export async function createAnnouncement(db: Db, actor: Actor, id: string, copy: AnnouncementCopy) {
  const draft = JSON.stringify(cleanCopy(copy));
  const {
    rows: [row],
  } = await sql<AnnouncementRow>`
    insert into promotions.storefront_announcements (id, organization_id, draft, updated_by)
    values (${id}, ${actor.organizationId}, ${draft}::jsonb, ${actor.actorId})
    on conflict (id) do nothing returning ${announcementReadColumns}
  `.execute(db);
  if (row) return announcementDto(row);
  const {
    rows: [existing],
  } = await sql<AnnouncementRow>`
    select ${announcementReadColumns} from promotions.storefront_announcements
    where organization_id = ${actor.organizationId} and id = ${id} and version = 1
      and updated_by = ${actor.actorId} and draft = ${draft}::jsonb
  `.execute(db);
  if (!existing) stale();
  return announcementDto(existing);
}

export function saveAnnouncementDraft(db: Db, target: Target, copy: AnnouncementCopy) {
  const draft = cleanCopy(copy);
  return db.transaction().execute(async (tx) => {
    const row = await lockAnnouncement(tx, target);
    const {
      rows: [updated],
    } = await sql<AnnouncementRow>`
      update promotions.storefront_announcements set draft = ${JSON.stringify(draft)}::jsonb, ${touch(target)}
      where id = ${row.id} returning ${announcementReadColumns}
    `.execute(tx);
    return announcementDto(updated!);
  });
}

export function duplicateAnnouncement(db: Db, source: Target, id: string) {
  return db.transaction().execute(async (tx) => {
    const row = await lockAnnouncement(tx, source);
    return createAnnouncement(tx, source, id, row.draft);
  });
}

export function publishAnnouncement(db: Db, target: Target, input: AnnouncementPublicationInput) {
  return db.transaction().execute(async (tx) => {
    const row = await lockAnnouncement(tx, target);
    const starts = input.startsAt === null ? row.evaluated_at : new Date(input.startsAt);
    const ends = input.endsAt === null ? null : new Date(input.endsAt);
    if ((input.startsAt !== null && !(starts > row.evaluated_at)) || (ends && !(ends > starts))) {
      invalid('Choose a future start and an end after the start.');
    }
    const copy = JSON.stringify(cleanCopy(row.draft));
    const scheduledStarted = row.scheduled_starts_at && row.scheduled_starts_at <= row.evaluated_at;
    const previous = scheduledStarted ? row.scheduled : row.published;
    const release =
      input.startsAt === null
        ? sql`published = ${copy}::jsonb, starts_at = ${starts}, ends_at = ${ends},
          scheduled = null, scheduled_starts_at = null, scheduled_ends_at = null, paused = false`
        : sql`published = ${previous ? JSON.stringify(previous) : null}::jsonb,
          starts_at = ${scheduledStarted ? row.scheduled_starts_at : row.starts_at},
          ends_at = ${scheduledStarted ? row.scheduled_ends_at : row.ends_at},
          scheduled = ${copy}::jsonb, scheduled_starts_at = ${starts}, scheduled_ends_at = ${ends}`;
    const {
      rows: [updated],
    } = await sql<AnnouncementRow>`
      update promotions.storefront_announcements set ${release}, ${touch(target)}
      where id = ${row.id} returning ${announcementReadColumns}
    `.execute(tx);
    await audit(tx, target, input.startsAt === null ? 'publish' : 'schedule', row.id, {
      version: updated!.version,
      startsAt: starts.toISOString(),
      endsAt: ends?.toISOString() ?? null,
    });
    return announcementDto(updated!);
  });
}

export function setAnnouncementPaused(db: Db, target: Target, paused: boolean) {
  return db.transaction().execute(async (tx) => {
    const row = await lockAnnouncement(tx, target);
    if (!row.published && !row.scheduled) invalid('Publish or schedule this announcement first.');
    if (row.paused === paused) return announcementDto(row);
    const {
      rows: [updated],
    } = await sql<AnnouncementRow>`
      update promotions.storefront_announcements set paused = ${paused}, ${touch(target)}
      where id = ${row.id} returning ${announcementReadColumns}
    `.execute(tx);
    await audit(tx, target, paused ? 'pause' : 'resume', row.id, { version: updated!.version });
    return announcementDto(updated!);
  });
}

export function changeAnnouncementSchedule(
  db: Db,
  target: Target,
  input: Omit<AnnouncementScheduleInput, 'version'> | null,
) {
  return db.transaction().execute(async (tx) => {
    const row = await lockAnnouncement(tx, target);
    if (!row.scheduled_starts_at || row.scheduled_starts_at <= row.evaluated_at) stale();
    const starts = input ? new Date(input.startsAt) : null;
    const ends = input?.endsAt ? new Date(input.endsAt) : null;
    if (starts && (!(starts > row.evaluated_at) || (ends && !(ends > starts)))) {
      invalid('Choose a future start and an end after the start.');
    }
    const change = starts
      ? sql`scheduled_starts_at = ${starts}, scheduled_ends_at = ${ends}`
      : sql`scheduled = null, scheduled_starts_at = null, scheduled_ends_at = null,
          paused = paused and published is not null`;
    const {
      rows: [updated],
    } = await sql<AnnouncementRow>`
      update promotions.storefront_announcements set ${change}, ${touch(target)}
      where id = ${row.id} and scheduled_starts_at > clock_timestamp()
      returning ${announcementReadColumns}
    `.execute(tx);
    if (!updated) stale();
    await audit(tx, target, starts ? 'reschedule' : 'cancel_schedule', row.id, {
      version: updated.version,
      previousStartsAt: row.scheduled_starts_at.toISOString(),
      startsAt: starts?.toISOString() ?? null,
      endsAt: ends?.toISOString() ?? null,
    });
    return announcementDto(updated);
  });
}

export function moveAnnouncement(db: Db, target: Target, input: AnnouncementMoveInput) {
  return db.transaction().execute(async (tx) => {
    // Lock in UUID order, matching the existing order updates, then read positions from that set.
    const { rows } = await sql<
      Pick<AnnouncementRow, 'id' | 'version' | 'display_order' | 'status'>
    >`
      select id, version, display_order, ${announcementStatus} as status
      from promotions.storefront_announcements
      where organization_id = ${target.organizationId} order by id for update
    `.execute(tx);
    const item = rows.find(({ id }) => id === target.id.toLowerCase());
    if (!item) throw new AnnouncementError('NOT_FOUND', 'Announcement not found.');
    if (item.version !== target.version || (input.status && item.status !== input.status)) stale();
    // Stable sort preserves UUID order when positions tie.
    rows.sort((a, b) => a.display_order - b.display_order);
    const displayed = input.status ? rows.filter((row) => row.status === input.status) : rows;
    const position = displayed.indexOf(item);
    const neighbor = displayed[position + (input.direction === 'up' ? -1 : 1)];
    if (!neighbor) stale();
    const a = rows.indexOf(item);
    const b = rows.indexOf(neighbor);
    const tied = rows.some(
      (row, index) => index > 0 && row.display_order === rows[index - 1]?.display_order,
    );
    const slots = tied ? rows.map((_, index) => index) : rows.map((row) => row.display_order);
    rows[a] = neighbor;
    rows[b] = item;
    const changes = rows.flatMap((row, index) =>
      row !== item && row !== neighbor && row.display_order === slots[index]
        ? []
        : [{ id: row.id, order: slots[index]! }],
    );
    await sql`
      update promotions.storefront_announcements
      set display_order = moved.position, ${touch(target)}
      from unnest(${changes.map(({ id }) => id)}::uuid[], ${changes.map(({ order }) => order)}::integer[]) moved(item_id, position)
      where organization_id = ${target.organizationId} and id = moved.item_id
    `.execute(tx);
    await audit(tx, target, 'move', item.id, {
      direction: input.direction,
      neighborId: neighbor.id,
    });
    return { id: item.id };
  });
}

export function reorderAnnouncements(
  db: Db,
  actor: Actor,
  items: readonly AnnouncementOrderInput[],
) {
  if (new Set(items.map((item) => item.id.toLowerCase())).size !== items.length) {
    invalid('Each announcement can appear only once in an order update.');
  }
  return db.transaction().execute(async (tx) => {
    const updated: { id: string; version: number; order: number }[] = [];
    for (const item of [...items].sort((a, b) =>
      a.id.toLowerCase().localeCompare(b.id.toLowerCase()),
    )) {
      const row = await lockAnnouncement(tx, { ...actor, ...item });
      const {
        rows: [change],
      } = await sql<{ id: string; version: number; order: number }>`
        update promotions.storefront_announcements set display_order = ${item.order}, ${touch(actor)}
        where id = ${row.id} returning id, version, display_order as "order"
      `.execute(tx);
      updated.push(change!);
    }
    await audit(tx, actor, 'reorder', actor.organizationId, { items: updated });
    return updated;
  });
}

export function setAnnouncementBarHidden(db: Db, actor: Actor, version: number, hidden: boolean) {
  return db.transaction().execute(async (tx) => {
    const {
      rows: [row],
    } =
      version === 0
        ? await sql<{ hidden: boolean; version: number }>`
          insert into promotions.storefront_announcement_bars (organization_id, hidden, version)
          values (${actor.organizationId}, ${hidden}, 1)
          on conflict (organization_id) do nothing returning hidden, version
        `.execute(tx)
        : await sql<{ hidden: boolean; version: number }>`
          update promotions.storefront_announcement_bars set hidden = ${hidden}, version = version + 1
          where organization_id = ${actor.organizationId} and version = ${version}
          returning hidden, version
        `.execute(tx);
    if (!row) stale();
    await audit(tx, actor, hidden ? 'hide_bar' : 'show_bar', actor.organizationId, row);
    return row;
  });
}
