'use client';

import { useEffect, useId, useReducer, useState } from 'react';
import {
  announcementLimits,
  announcementScheduleDays,
  type AnnouncementScheduleDto,
  type AnnouncementScheduleEventDto,
} from '@maevelle/contracts';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { EmptyState, ErrorState, LoadingState, PagePanel } from '@/components/ui/page-shell';
import { RefreshButton } from '@/components/ui/refresh-button';
import { StatusBadge } from '@/components/status-badge';
import { announcementError, type AnnouncementApi } from './api';
import { formatAnnouncementDate } from './time';

// Date-only values are civil dates. UTC arithmetic keeps the browser's zone out of week navigation.
const dateLabel = new Intl.DateTimeFormat('en-BD', { dateStyle: 'medium', timeZone: 'UTC' });
function shiftDate(date: string, days: number) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

type ScheduleResult =
  { key: string; data: AnnouncementScheduleDto } | { key: string; error: string };

export function AnnouncementSchedule({
  api,
  revision,
}: {
  api: AnnouncementApi;
  revision: number;
}) {
  const id = useId();
  const [date, setDate] = useState('');
  const [page, setPage] = useState(1);
  const [refresh, reload] = useReducer((value: number) => value + 1, 0);
  const [result, setResult] = useState<ScheduleResult>();
  const key = `${date}:${page}:${revision}:${refresh}`;
  const current = result?.key === key ? result : null;
  const previous = result && 'data' in result ? result.data : null;
  const data = current && 'data' in current ? current.data : null;
  const startDate = date || previous?.startDate || '';
  const today = previous?.today;
  const previousWeek = startDate ? shiftDate(startDate, -announcementScheduleDays) : '';
  const lastDay = startDate ? shiftDate(startDate, announcementScheduleDays - 1) : null;

  useEffect(() => {
    const controller = new AbortController();
    void api
      .schedule(date, page, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setResult({ key, data });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setResult({
            key,
            error: announcementError(error, 'Could not load the announcement schedule.'),
          });
        }
      });
    return () => controller.abort();
  }, [api, date, key, page]);

  function selectDate(next: string) {
    setDate(next);
    setPage(1);
  }

  return (
    <section aria-label="Announcement schedule" className="space-y-4">
      <PagePanel className="flex flex-wrap items-center justify-between gap-4 p-4">
        <div className="space-y-1">
          <h2 className="font-semibold">Upcoming starts and ends</h2>
          {lastDay && (
            <p className="text-sm text-muted-foreground">
              <span className="font-mono tabular-nums">
                {dateLabel.formatRange(
                  new Date(`${startDate}T00:00:00Z`),
                  new Date(`${lastDay}T00:00:00Z`),
                )}
              </span>
              {' · Bangladesh time'}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1">
            <FieldLabel htmlFor={id}>Week starting</FieldLabel>
            <Input
              id={id}
              type="date"
              className="min-h-10 font-mono tabular-nums"
              value={startDate}
              min={today}
              onChange={(event) => {
                if (!event.target.value || event.target.validity.valid)
                  selectDate(event.target.value);
              }}
            />
          </div>
          <Button
            variant="outline"
            size="icon"
            className="min-h-10 min-w-10"
            aria-label="Previous week"
            disabled={!today || !startDate || startDate <= today}
            onClick={() => selectDate(today && previousWeek < today ? today : previousWeek)}
          >
            <ChevronLeft />
          </Button>
          <Button
            variant="outline"
            size="icon"
            className="min-h-10 min-w-10"
            aria-label="Next week"
            disabled={!startDate}
            onClick={() => selectDate(shiftDate(startDate, announcementScheduleDays))}
          >
            <ChevronRight />
          </Button>
          <Button
            variant="outline"
            className="min-h-10"
            disabled={!today || startDate === today}
            onClick={() => selectDate(today ?? '')}
          >
            Today
          </Button>
          <RefreshButton onRefresh={reload} loading={!current} tooltip="Refresh schedule" />
        </div>
      </PagePanel>
      {!current && <LoadingState message="Loading announcement schedule…" />}
      {current && 'error' in current && (
        <ErrorState title="Schedule unavailable" message={current.error} onRetry={reload} />
      )}
      {data?.hidden && (
        <Alert>
          <AlertDescription>
            The Storefront bar is hidden. This schedule shows the projected rotation when the bar is
            visible.
          </AlertDescription>
        </Alert>
      )}
      {data && data.total === 0 && (
        <EmptyState
          title="No announcements in this period"
          description="Choose another week to see upcoming publication changes."
        />
      )}
      {data && data.total > 0 && <ScheduleTimeline data={data} onPage={setPage} />}
    </section>
  );
}

export function ScheduleTimeline({
  data,
  onPage,
}: {
  data: AnnouncementScheduleDto;
  onPage: (page: number) => void;
}) {
  const times = new Map<string, AnnouncementScheduleEventDto[]>();
  for (const event of data.events) {
    const existing = times.get(event.at);
    if (existing) existing.push(event);
    else times.set(event.at, [event]);
  }
  const pages = Math.max(1, Math.ceil(data.total / data.pageSize));
  return (
    <>
      <ol aria-label="Publication timeline" className="space-y-3">
        {Array.from(times, ([at, events]) => (
          <li key={at}>
            <ScheduleMoment at={at} events={events} />
          </li>
        ))}
      </ol>
      {pages > 1 && (
        <nav
          aria-label="Schedule pages"
          className="flex flex-wrap items-center justify-between gap-2"
        >
          <span className="font-mono text-xs text-muted-foreground tabular-nums">
            Page {data.page} of {pages}
          </span>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              disabled={data.page <= 1}
              onClick={() => onPage(data.page - 1)}
            >
              Previous page
            </Button>
            <Button
              variant="outline"
              disabled={data.page >= pages}
              onClick={() => onPage(data.page + 1)}
            >
              Next page
            </Button>
          </div>
        </nav>
      )}
    </>
  );
}

function ScheduleMoment({
  at,
  events,
}: {
  at: string;
  events: readonly AnnouncementScheduleEventDto[];
}) {
  const projection = events[0]!;
  const overflow = projection.eligibleCount - announcementLimits.visible;
  const visibleIds = new Set(projection.rotation.map(({ id }) => id));
  return (
    <PagePanel className="space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <time dateTime={at} className="font-mono text-sm font-semibold tabular-nums">
          {formatAnnouncementDate(at)}
        </time>
        <span className="text-xs text-muted-foreground">
          <span className="font-mono tabular-nums">{projection.eligibleCount}</span> eligible
        </span>
      </div>
      <ul className="space-y-2">
        {events.map((event) => (
          <li key={event.id} className="flex min-w-0 flex-wrap items-start gap-2">
            <StatusBadge
              status={
                event.kind === 'START' ? 'Starts' : event.kind === 'END' ? 'Ends' : 'Already active'
              }
              tone={event.kind === 'START' ? 'info' : 'neutral'}
            />
            {event.paused && <StatusBadge status="Paused" tone="warning" />}
            {event.text && (
              <span dir="auto" className="min-w-0 text-sm [overflow-wrap:anywhere]">
                {event.text}
              </span>
            )}
            {event.kind === 'START' &&
              !event.paused &&
              !visibleIds.has(event.announcementId ?? '') && (
                <StatusBadge status="Outside rotation" tone="warning" />
              )}
          </li>
        ))}
      </ul>
      {overflow > 0 && (
        <Alert className="border-warning/40 bg-warning/5">
          <AlertTitle>
            {overflow === 1
              ? '1 message falls outside the rotation'
              : `${overflow} messages fall outside the rotation`}
          </AlertTitle>
          <AlertDescription>
            <p>
              Projected until{' '}
              <time dateTime={projection.nextChangeAt} className="font-mono tabular-nums">
                {formatAnnouncementDate(projection.nextChangeAt)}
              </time>
              .
            </p>
            <ol
              aria-label="Projected Storefront rotation"
              className="list-decimal space-y-0.5 pl-5 marker:font-mono marker:tabular-nums"
            >
              {projection.rotation.map((item) => (
                <li key={item.id} dir="auto" className="[overflow-wrap:anywhere]">
                  {item.text}
                </li>
              ))}
            </ol>
          </AlertDescription>
        </Alert>
      )}
    </PagePanel>
  );
}
