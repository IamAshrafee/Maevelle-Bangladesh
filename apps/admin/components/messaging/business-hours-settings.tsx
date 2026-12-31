'use client';

import { Plus, Save, Trash2 } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import type { BusinessHoursView } from '@maevelle/contracts/messaging';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { ErrorState, LoadingState } from '@/components/ui/page-shell';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { toast } from '@/components/ui/toast';
import { ApiRequestError } from '@/lib/api';
import { cn } from '@/lib/utils';
import * as api from './api';
import { formatLocalDateTime } from './format';

const weekdays = [
  ['sun', 'Sunday'],
  ['mon', 'Monday'],
  ['tue', 'Tuesday'],
  ['wed', 'Wednesday'],
  ['thu', 'Thursday'],
  ['fri', 'Friday'],
  ['sat', 'Saturday'],
] as const;

type HoursDraft = Omit<BusinessHoursView, 'id'>;
type HoursLoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; value: BusinessHoursView | null; revision: number };

export function BusinessHoursSettings() {
  const [state, setState] = useState<HoursLoadState>({ status: 'loading' });
  const [refreshing, setRefreshing] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);

  function reload() {
    if (state.status === 'ready') setRefreshing(true);
    else setState({ status: 'loading' });
    setLoadAttempt((attempt) => attempt + 1);
  }

  useEffect(() => {
    const controller = new AbortController();
    void api.getBusinessHours(undefined, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) {
          setState((current) => ({
            status: 'ready',
            value,
            revision: current.status === 'ready' ? current.revision + 1 : 0,
          }));
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setState((current) =>
            current.status === 'ready'
              ? current
              : {
                  status: 'error',
                  message: error instanceof Error ? error.message : 'Try loading the schedule again.',
                },
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setRefreshing(false);
      });
    return () => controller.abort();
  }, [loadAttempt]);

  if (state.status === 'loading') return <LoadingState message="Loading business hours…" />;
  if (state.status === 'error') {
    return <ErrorState title="Business hours unavailable" message={state.message} onRetry={reload} />;
  }
  return (
    <div className={cn(refreshing && 'opacity-75 transition-opacity duration-150')}>
      <BusinessHoursEditor
        key={state.revision}
        initialValue={state.value}
        onReload={reload}
      />
    </div>
  );
}

export function BusinessHoursEditor({
  initialValue,
  onReload,
}: {
  initialValue: BusinessHoursView | null;
  onReload: () => void;
}) {
  const [saved, setSaved] = useState<HoursDraft>(() => initialValue ?? {
    connectionId: null,
    timezone: 'Asia/Dhaka',
    weeklySchedule: {},
    exceptions: [],
    offlineAcceptsMessages: true,
    manualClosureUntil: null,
    version: '0',
  });
  const [value, onChange] = useState(saved);
  const [exceptionDialogOpen, setExceptionDialogOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [hasConflict, setHasConflict] = useState(false);
  const timezoneId = useId();

  function updateDay(day: string, part: 'enabled' | 'start' | 'end', input: boolean | string) {
    const [current = { start: '09:00', end: '18:00' }, ...remaining] = value.weeklySchedule[day] ?? [];
    const intervals =
      part === 'enabled' ? (input ? [current] : []) : [{ ...current, [part]: input }, ...remaining];
    onChange({ ...value, weeklySchedule: { ...value.weeklySchedule, [day]: intervals } });
  }

  function removeException(localDate: string) {
    onChange({
      ...value,
      exceptions: value.exceptions.filter((e) => e.localDate !== localDate),
    });
  }

  return (
    <fieldset className="min-w-0 space-y-6" disabled={saving}>
      {saved.version === '0' ? (
        <p className="text-sm text-muted-foreground">
          No schedule has been saved. Set your support hours and save to apply them.
        </p>
      ) : null}
      {hasConflict ? (
        <ErrorState
          title="Business hours changed"
          message="Reload the saved schedule before editing again. Reloading discards this draft."
          onRetry={onReload}
        />
      ) : null}
      {/* Timezone & Weekly Schedule */}
      <Card className="shadow-2xs border-border">
        <CardHeader>
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <CardTitle className="text-base font-semibold">Weekly Operating Schedule</CardTitle>
              <CardDescription className="text-xs">
                Active customer support hours during the week. When closed, offline behavior is
                enforced.
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <label htmlFor={timezoneId} className="text-xs text-muted-foreground font-medium">Timezone</label>
              <Input
                id={timezoneId}
                value={value.timezone}
                onChange={(event) => onChange({ ...value, timezone: event.target.value })}
                className="h-8 font-mono text-xs w-44"
              />
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          {/* Desktop weekly table */}
          <div className="hidden rounded-lg border border-border overflow-hidden md:block">
            <Table density="compact" containerClassName="border-0 shadow-none">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-36">Day of Week</TableHead>
                  <TableHead className="w-32">Status</TableHead>
                  <TableHead>Open Time</TableHead>
                  <TableHead>Close Time</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {weekdays.map(([day, label]) => {
                  const interval = value.weeklySchedule[day]?.[0];
                  const isOpen = Boolean(interval);

                  return (
                    <TableRow key={day}>
                      <TableCell className="font-medium text-xs">{label}</TableCell>
                      <TableCell>
                        <label className="flex items-center gap-2 text-xs cursor-pointer">
                          <Checkbox
                            aria-label={`${label} support hours`}
                            checked={isOpen}
                            onCheckedChange={(checked) =>
                              updateDay(day, 'enabled', Boolean(checked))
                            }
                          />
                          <span
                            className={cn(
                              isOpen ? 'text-foreground font-medium' : 'text-muted-foreground',
                            )}
                          >
                            {isOpen ? 'Open' : 'Closed'}
                          </span>
                        </label>
                      </TableCell>
                      <TableCell>
                        {isOpen && interval ? (
                          <Input
                            type="time"
                            aria-label={`${label} opening time`}
                            value={interval.start}
                            onChange={(event) => updateDay(day, 'start', event.target.value)}
                            className="h-7 w-28 text-xs font-mono"
                          />
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      <TableCell>
                        {isOpen && interval ? (
                          <Input
                            type="time"
                            aria-label={`${label} closing time`}
                            value={interval.end}
                            onChange={(event) => updateDay(day, 'end', event.target.value)}
                            className="h-7 w-28 text-xs font-mono"
                          />
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>

          {/* Mobile weekly rows */}
          <div className="divide-y divide-border rounded-lg border border-border md:hidden">
            {weekdays.map(([day, label]) => {
              const interval = value.weeklySchedule[day]?.[0];
              const isOpen = Boolean(interval);

              return (
                <div key={day} className="space-y-2 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-foreground">{label}</span>
                    <label className="flex items-center gap-2 text-xs cursor-pointer">
                      <Checkbox
                        aria-label={`${label} support hours`}
                        checked={isOpen}
                        onCheckedChange={(checked) => updateDay(day, 'enabled', Boolean(checked))}
                      />
                      <span
                        className={cn(
                          isOpen ? 'text-foreground font-medium' : 'text-muted-foreground',
                        )}
                      >
                        {isOpen ? 'Open' : 'Closed'}
                      </span>
                    </label>
                  </div>
                  {isOpen && interval ? (
                    <div className="grid grid-cols-2 gap-2">
                      <label className="space-y-1 text-[11px] text-muted-foreground">
                        <span>Open</span>
                        <Input
                          type="time"
                          aria-label={`${label} opening time`}
                          value={interval.start}
                          onChange={(event) => updateDay(day, 'start', event.target.value)}
                          className="h-8 w-full font-mono text-xs tabular-nums"
                        />
                      </label>
                      <label className="space-y-1 text-[11px] text-muted-foreground">
                        <span>Close</span>
                        <Input
                          type="time"
                          aria-label={`${label} closing time`}
                          value={interval.end}
                          onChange={(event) => updateDay(day, 'end', event.target.value)}
                          className="h-8 w-full font-mono text-xs tabular-nums"
                        />
                      </label>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>

          <div className="pt-2">
            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
              <Checkbox
                checked={value.offlineAcceptsMessages}
                onCheckedChange={(checked) =>
                  onChange({ ...value, offlineAcceptsMessages: Boolean(checked) })
                }
              />
              Accept customer messages during closed hours
            </label>
          </div>
        </CardContent>
      </Card>

      {/* Temporary Manual Closure */}
      <Card className="shadow-2xs border-border">
        <CardHeader>
          <CardTitle className="text-base font-semibold">Temporary Manual Closure</CardTitle>
          <CardDescription className="text-xs">
            Immediately override the regular weekly schedule and mark chat as closed until a
            specific date and time.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap items-center gap-3">
            <label className="space-y-1 text-xs font-medium">
              <span>Closed until</span>
              <Input
                type="datetime-local"
                value={
                  value.manualClosureUntil
                    ? formatLocalDateTime(new Date(value.manualClosureUntil))
                    : ''
                }
                onChange={(event) =>
                  onChange({
                    ...value,
                    manualClosureUntil: event.target.value
                      ? new Date(event.target.value).toISOString()
                      : null,
                  })
                }
                className="h-8 text-xs font-mono tabular-nums w-60"
              />
            </label>
            {value.manualClosureUntil ? (
              <Button
                variant="outline"
                size="sm"
                className="mt-5 h-8 text-xs"
                onClick={() => onChange({ ...value, manualClosureUntil: null })}
              >
                Clear manual closure
              </Button>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {/* Holiday & Date Exceptions */}
      <Card className="shadow-2xs border-border">
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between pb-3">
          <div>
            <CardTitle className="text-base font-semibold">
              Holiday & Special Date Exceptions
            </CardTitle>
            <CardDescription className="text-xs">
              Configured special days (e.g. Eid holidays, system maintenance) with custom operating
              hours.
            </CardDescription>
          </div>
          <Button
            size="sm"
            onClick={() => setExceptionDialogOpen(true)}
            className="gap-1.5 h-8 text-xs self-start sm:self-auto shrink-0"
          >
            <Plus className="size-4" /> Add Date Exception
          </Button>
        </CardHeader>

        <CardContent>
          <Table density="comfortable" containerClassName="border border-border">
            <TableHeader>
              <TableRow>
                <TableHead className="w-36">Date</TableHead>
                <TableHead>Occasion / Label</TableHead>
                <TableHead>Operating Hours</TableHead>
                <TableHead className="w-24 text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {value.exceptions.map((exc) => (
                <TableRow key={exc.localDate}>
                  <TableCell className="font-mono text-xs tabular-nums font-semibold">
                    {exc.localDate}
                  </TableCell>
                  <TableCell className="text-xs font-medium">
                    {exc.label || (
                      <span className="text-muted-foreground italic">Special schedule</span>
                    )}
                  </TableCell>
                  <TableCell className="text-xs">
                    {exc.isClosed ? (
                      <Badge variant="destructive" className="text-[10px]">
                        Closed all day
                      </Badge>
                    ) : (
                      <span className="font-mono text-xs tabular-nums text-foreground">
                        {exc.intervals.map((i) => `${i.start}–${i.end}`).join(', ')}
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="size-7 text-muted-foreground hover:text-destructive"
                      onClick={() => removeException(exc.localDate)}
                      aria-label={`Remove exception for ${exc.localDate}`}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
              {!value.exceptions.length ? (
                <TableRow>
                  <TableCell colSpan={4} className="py-8 text-center text-xs text-muted-foreground">
                    No holiday or date exceptions configured.
                  </TableCell>
                </TableRow>
              ) : null}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <div className="flex justify-end pt-2">
        <Button
          disabled={saving || hasConflict || value === saved}
          onClick={async () => {
            setSaving(true);
            try {
              const updated = await api.updateBusinessHours(value);
              setSaved(updated);
              onChange(updated);
              toast.add({ title: 'Business hours saved successfully', type: 'success' });
            } catch (error) {
              if (error instanceof ApiRequestError && error.code === 'STALE_VERSION') {
                setHasConflict(true);
              }
              toast.add({
                title: 'Could not save business hours',
                description: error instanceof Error ? error.message : 'Please try again.',
                type: 'error',
              });
            } finally {
              setSaving(false);
            }
          }}
          className="gap-1.5"
        >
          <Save className="size-4" />
          {saving ? 'Saving…' : 'Save all hours & exceptions'}
        </Button>
      </div>

      {/* Add Exception Modal Dialog */}
      <AddExceptionDialog
        open={exceptionDialogOpen}
        onOpenChange={setExceptionDialogOpen}
        onAdd={(newException) => {
          onChange({
            ...value,
            exceptions: [
              ...value.exceptions.filter((e) => e.localDate !== newException.localDate),
              newException,
            ],
          });
        }}
      />
    </fieldset>
  );
}

function AddExceptionDialog({
  open,
  onOpenChange,
  onAdd,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdd: (exception: BusinessHoursView['exceptions'][number]) => void;
}) {
  const [date, setDate] = useState('');
  const [label, setLabel] = useState('');
  const [isClosed, setIsClosed] = useState(true);
  const [start, setStart] = useState('10:00');
  const [end, setEnd] = useState('16:00');

  function submit() {
    if (!date) return;
    onAdd({
      id: crypto.randomUUID(),
      localDate: date,
      label: label.trim() || null,
      isClosed,
      intervals: isClosed ? [] : [{ start, end }],
    });
    setDate('');
    setLabel('');
    setIsClosed(true);
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add Holiday or Date Exception</DialogTitle>
          <DialogDescription>
            Specify custom operating hours or full closure on a specific holiday or date.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <label className="block space-y-1.5 text-sm font-medium">
            <span>Exception date</span>
            <Input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="font-mono text-xs"
            />
          </label>

          <label className="block space-y-1.5 text-sm font-medium">
            <span>Occasion label</span>
            <Input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g. Eid-ul-Fitr, Pahela Baishakh, Maintenance"
            />
          </label>

          <div className="pt-1">
            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
              <Checkbox
                checked={isClosed}
                onCheckedChange={(checked) => setIsClosed(Boolean(checked))}
              />
              Fully closed all day (no standard live support)
            </label>
          </div>

          {!isClosed ? (
            <div className="grid grid-cols-2 gap-3 pt-2">
              <label className="block space-y-1.5 text-xs font-medium">
                <span>Open from</span>
                <Input
                  type="time"
                  value={start}
                  onChange={(e) => setStart(e.target.value)}
                  className="font-mono text-xs"
                />
              </label>
              <label className="block space-y-1.5 text-xs font-medium">
                <span>Close at</span>
                <Input
                  type="time"
                  value={end}
                  onChange={(e) => setEnd(e.target.value)}
                  className="font-mono text-xs"
                />
              </label>
            </div>
          ) : null}
        </div>

        <DialogFooter className="sm:flex-row sm:justify-end gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={!date} onClick={submit}>
            Add exception
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
