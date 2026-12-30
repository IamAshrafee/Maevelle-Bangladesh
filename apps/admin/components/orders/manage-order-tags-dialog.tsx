'use client';

import { Check, CircleAlert, Loader2, Plus, Tag, X } from 'lucide-react';
import { useMemo, useState } from 'react';

import type { OrderDetailDto, OrderTagDto } from '@maevelle/contracts';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import { toast } from '@/components/ui/toast';
import { fetchApiData } from '@/lib/api';

const PRESET_COLORS = [
  '#3b82f6',
  '#10b981',
  '#f59e0b',
  '#ef4444',
  '#8b5cf6',
  '#ec4899',
  '#6b7280',
];

export function ManageOrderTagsDialog({
  order,
  onCompleted,
}: {
  readonly order: OrderDetailDto;
  readonly onCompleted: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [availableTags, setAvailableTags] = useState<readonly OrderTagDto[]>([]);
  const [loadingTags, setLoadingTags] = useState(false);
  const [busyTagId, setBusyTagId] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [message, setMessage] = useState('');

  const [newTagName, setNewTagName] = useState('');
  const [newTagColor, setNewTagColor] = useState(PRESET_COLORS[0]);
  const [creatingTag, setCreatingTag] = useState(false);

  async function loadTags() {
    setLoadingTags(true);
    try {
      const tags = await fetchApiData<OrderTagDto[]>('/admin/orders/tags');
      setAvailableTags(tags ?? []);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Failed to load tags.');
    } finally {
      setLoadingTags(false);
    }
  }

  function handleOpenChange(nextOpen: boolean) {
    if (nextOpen) {
      void loadTags();
      setMessage('');
      setFilter('');
    }
    setOpen(nextOpen);
  }

  const assignedTags = order.tags ?? [];
  const assignedTagIds = new Set(assignedTags.map((t) => t.id));
  const displayRef = order.displayReference ?? order.orderNumber;

  const filteredTags = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return availableTags;
    return availableTags.filter((tag) => (tag.label ?? tag.name ?? '').toLowerCase().includes(q));
  }, [availableTags, filter]);

  async function toggleTag(tag: { id: string; label?: string | null; name?: string | null }) {
    if (busyTagId) return;
    setBusyTagId(tag.id);
    setMessage('');
    const removing = assignedTagIds.has(tag.id);
    try {
      await fetchApiData(
        `/admin/orders/${encodeURIComponent(order.id)}/tags/${encodeURIComponent(tag.id)}`,
        { method: removing ? 'DELETE' : 'POST' },
      );
      toast.add({
        title: removing ? 'Tag removed' : 'Tag assigned',
        description: tag.label ?? tag.name ?? undefined,
        type: 'success',
      });
      onCompleted();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Failed to update tag assignment.');
    } finally {
      setBusyTagId(null);
    }
  }

  async function handleCreateTag(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!newTagName.trim() || creatingTag) return;
    setCreatingTag(true);
    setMessage('');
    try {
      const created = await fetchApiData<OrderTagDto>('/admin/orders/tags', {
        method: 'POST',
        body: JSON.stringify({
          label: newTagName.trim(),
          color: newTagColor,
        }),
      });
      setNewTagName('');
      await fetchApiData(
        `/admin/orders/${encodeURIComponent(order.id)}/tags/${encodeURIComponent(created.id)}`,
        { method: 'POST' },
      );
      toast.add({ title: `Created & assigned "${created.label ?? created.name}"`, type: 'success' });
      await loadTags();
      onCompleted();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Failed to create tag.');
    } finally {
      setCreatingTag(false);
    }
  }

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetTrigger render={<Button size="sm" variant="outline" className="h-7 gap-1.5 px-2.5 text-xs" />}>
        <Tag className="size-3.5" aria-hidden="true" /> Manage tags
      </SheetTrigger>

      <SheetContent side="right" className="sm:max-w-md">
        <SheetHeader className="border-b border-border">
          <SheetTitle className="flex items-center gap-2">
            <Tag className="size-4 text-primary" aria-hidden="true" />
            Manage Order Tags
          </SheetTitle>
          <SheetDescription>
            Categorize order <span className="font-mono">{displayRef}</span> for filtering and
            operations.
          </SheetDescription>
        </SheetHeader>

        <SheetBody className="space-y-5 px-5 py-4">
          {message ? (
            <div
              className="flex items-start gap-2 rounded-xl border border-destructive/35 bg-destructive/10 px-3 py-2.5 text-xs text-destructive"
              role="alert"
            >
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <p>{message}</p>
            </div>
          ) : null}

          <div className="space-y-2">
            <Label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Assigned ({assignedTags.length})
            </Label>
            <div className="flex min-h-10 flex-wrap gap-1.5 rounded-xl border border-border bg-muted/20 p-2.5">
              {assignedTags.length === 0 ? (
                <span className="text-xs italic text-muted-foreground">No tags assigned.</span>
              ) : (
                assignedTags.map((t) => (
                  <Badge
                    key={t.id}
                    variant="outline"
                    className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium"
                    style={
                      t.color
                        ? {
                            borderColor: `${t.color}66`,
                            backgroundColor: `${t.color}14`,
                            color: t.color,
                          }
                        : undefined
                    }
                  >
                    <span
                      className="size-1.5 rounded-full bg-current opacity-85"
                      aria-hidden="true"
                    />
                    <span>{t.label ?? t.name}</span>
                    <button
                      type="button"
                      disabled={Boolean(busyTagId)}
                      onClick={() => void toggleTag(t)}
                      aria-label={`Remove tag ${t.label ?? t.name}`}
                      className="ml-0.5 rounded-full p-0.5 hover:bg-foreground/10 cursor-pointer"
                    >
                      <X className="size-3" aria-hidden="true" />
                    </button>
                  </Badge>
                ))
              )}
            </div>
          </div>

          <form
            onSubmit={handleCreateTag}
            className="space-y-3 rounded-xl border border-border bg-muted/25 p-3.5"
          >
            <Label
              htmlFor="new-order-tag-name"
              className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
            >
              Create & Assign New Tag
            </Label>
            <div className="flex gap-2">
              <Input
                id="new-order-tag-name"
                placeholder="e.g. Urgent, Wholesale, VIP"
                value={newTagName}
                onChange={(e) => setNewTagName(e.target.value)}
                className="text-xs"
              />
              <Button
                type="submit"
                size="sm"
                className="shrink-0"
                disabled={creatingTag || !newTagName.trim()}
              >
                {creatingTag ? (
                  <Loader2 className="mr-1 size-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Plus className="mr-1 size-3.5" aria-hidden="true" />
                )}
                Add
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted-foreground">Color:</span>
              <div className="flex flex-wrap gap-2">
                {PRESET_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setNewTagColor(c)}
                    className={`size-6 rounded-full border border-border transition-transform cursor-pointer ${
                      newTagColor === c ? 'scale-115 ring-2 ring-ring ring-offset-2 ring-offset-popover' : ''
                    }`}
                    style={{ backgroundColor: c }}
                    aria-label={`Select color ${c}`}
                  />
                ))}
              </div>
            </div>
          </form>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <Label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                All Tags ({availableTags.length})
              </Label>
            </div>
            {availableTags.length > 6 ? (
              <Input
                placeholder="Filter tags…"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                className="h-8 text-xs"
                aria-label="Filter organization tags"
              />
            ) : null}

            <div className="space-y-1 rounded-xl border border-border p-1.5">
              {loadingTags ? (
                <div className="flex items-center justify-center py-6 text-xs text-muted-foreground">
                  <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
                  Loading tags…
                </div>
              ) : filteredTags.length === 0 ? (
                <p className="py-4 text-center text-xs text-muted-foreground">
                  {availableTags.length === 0
                    ? 'No tags yet. Create your first tag above.'
                    : 'No tags match your filter.'}
                </p>
              ) : (
                filteredTags.map((tag) => {
                  const isAssigned = assignedTagIds.has(tag.id);
                  const isBusy = busyTagId === tag.id;
                  return (
                    <button
                      key={tag.id}
                      type="button"
                      disabled={Boolean(busyTagId)}
                      onClick={() => void toggleTag(tag)}
                      className={`flex min-h-10 w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm transition-colors cursor-pointer ${
                        isAssigned
                          ? 'bg-primary-subtle font-medium text-foreground'
                          : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="size-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: tag.color ?? 'var(--muted-foreground)' }}
                          aria-hidden="true"
                        />
                        <span className="truncate">{tag.label ?? tag.name}</span>
                      </span>
                      <span className="shrink-0">
                        {isBusy ? (
                          <Loader2 className="size-4 animate-spin text-muted-foreground" />
                        ) : isAssigned ? (
                          <Check className="size-4 text-primary" aria-hidden="true" />
                        ) : (
                          <span className="text-xs text-muted-foreground">Assign</span>
                        )}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </SheetBody>

        <SheetFooter>
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>
            Done
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
