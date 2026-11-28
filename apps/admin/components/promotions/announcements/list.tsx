import type { AdminAnnouncementDto, AdminAnnouncementsDto } from '@maevelle/contracts';
import { Button } from '@/components/ui/button';
import { PagePanel, EmptyState } from '@/components/ui/page-shell';
import { StatusBadge } from '@/components/status-badge';
import type { AnnouncementAction } from './action';
import type { AnnouncementEditorMode } from './editor';
import { formatAnnouncementDate } from './time';

export function AnnouncementDate({ value }: { value: string }) {
  return (
    <time dateTime={value} className="font-mono tabular-nums">
      {formatAnnouncementDate(value)}
    </time>
  );
}

export function AnnouncementList({
  data,
  canEdit,
  canPublish,
  onEditor,
  onAction,
  onPage,
}: {
  data: AdminAnnouncementsDto;
  canEdit: boolean;
  canPublish: boolean;
  onEditor: (mode: AnnouncementEditorMode) => void;
  onAction: (action: AnnouncementAction) => void;
  onPage: (page: number) => void;
}) {
  const { items, visible, page, pageSize, total } = data;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const visibleIds = new Set(visible.map((item) => item.id));
  return (
    <PagePanel>
      {items.length === 0 ? (
        <EmptyState
          title="No announcements here"
          description="Choose another status or create a new announcement."
        />
      ) : (
        <ul aria-label="Announcements" className="divide-y divide-border">
          {items.map((item) => (
            <AnnouncementRow
              key={item.id}
              item={item}
              isVisible={visibleIds.has(item.id)}
              barHidden={data.settings.hidden}
              canEdit={canEdit}
              canPublish={canPublish}
              onEditor={onEditor}
              onAction={onAction}
            />
          ))}
        </ul>
      )}
      {pages > 1 && (
        <nav
          aria-label="Announcement pages"
          className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3"
        >
          <span className="font-mono text-xs tabular-nums text-muted-foreground">
            Page {page} of {pages}
          </span>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={page <= 1} onClick={() => onPage(page - 1)}>
              Previous
            </Button>
            <Button variant="outline" disabled={page >= pages} onClick={() => onPage(page + 1)}>
              Next
            </Button>
          </div>
        </nav>
      )}
    </PagePanel>
  );
}

function AnnouncementRow({
  item,
  isVisible,
  barHidden,
  canEdit,
  canPublish,
  onEditor,
  onAction,
}: {
  item: AdminAnnouncementDto;
  isVisible: boolean;
  barHidden: boolean;
  canEdit: boolean;
  canPublish: boolean;
  onEditor: (mode: AnnouncementEditorMode) => void;
  onAction: (action: AnnouncementAction) => void;
}) {
  const { publication, scheduledPublication } = item;
  const latestPublication = scheduledPublication?.copy ?? publication?.copy ?? item.draft;
  const effective = item.status === 'LIVE' && publication ? publication.copy : latestPublication;
  const hasUnpublishedCopy =
    latestPublication.text !== item.draft.text ||
    latestPublication.link?.label !== item.draft.link?.label ||
    latestPublication.link?.href !== item.draft.link?.href;
  return (
    <li className="flex min-w-0 flex-col gap-3 p-4 lg:flex-row lg:items-start lg:justify-between">
      <div className="min-w-0 space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge
            status={item.status}
            tone={
              isVisible
                ? 'success'
                : item.status === 'SCHEDULED'
                  ? 'info'
                  : item.status === 'PAUSED'
                    ? 'warning'
                    : 'neutral'
            }
          />
          {item.status === 'LIVE' && !isVisible && !barHidden && (
            <span className="text-xs text-muted-foreground">Outside the visible rotation</span>
          )}
          {hasUnpublishedCopy && (
            <span className="text-xs text-muted-foreground">Draft differs from published copy</span>
          )}
          {canPublish && (
            <span className="font-mono text-xs tabular-nums text-muted-foreground">
              Order {item.order}
            </span>
          )}
        </div>
        <p dir="auto" className="text-sm font-medium [overflow-wrap:anywhere]">
          {effective.text}
        </p>
        {effective.link && (
          <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
            {effective.link.label}
          </p>
        )}
        {item.status === 'LIVE' && scheduledPublication && (
          <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
            Scheduled replacement <span dir="auto">{scheduledPublication.copy.text}</span>
          </p>
        )}
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {scheduledPublication && (
            <span>
              Scheduled start <AnnouncementDate value={scheduledPublication.startsAt} />
            </span>
          )}
          {publication?.endsAt && (
            <span>
              Ends <AnnouncementDate value={publication.endsAt} />
            </span>
          )}
          {scheduledPublication?.endsAt && (
            <span>
              Scheduled end <AnnouncementDate value={scheduledPublication.endsAt} />
            </span>
          )}
          <span>
            Edited <AnnouncementDate value={item.updatedAt} />
            {item.updatedByName && ` by ${item.updatedByName}`}
          </span>
        </div>
      </div>
      {(canEdit || canPublish) && (
        <div className="flex shrink-0 flex-wrap gap-1.5">
          <Button
            variant="outline"
            className="min-h-10"
            onClick={() => onEditor({ kind: 'edit', item })}
          >
            {canEdit ? 'Edit' : 'Review draft'}
          </Button>
          {canEdit && (
            <Button
              variant="ghost"
              className="min-h-10"
              onClick={() => onEditor({ kind: 'duplicate', item })}
            >
              Duplicate
            </Button>
          )}
          {canPublish && (
            <Button
              variant="ghost"
              className="min-h-10"
              onClick={() => onAction({ kind: 'order', item })}
            >
              Display order
            </Button>
          )}
          {canPublish &&
            (item.status === 'LIVE' || item.status === 'SCHEDULED' || item.status === 'PAUSED') && (
              <Button
                variant="ghost"
                className="min-h-10"
                onClick={() => onAction({ kind: 'pause', item })}
              >
                {item.status === 'PAUSED' ? 'Resume' : 'Pause'}
              </Button>
            )}
        </div>
      )}
    </li>
  );
}
