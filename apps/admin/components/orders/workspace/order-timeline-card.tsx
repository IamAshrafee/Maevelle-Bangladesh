'use client';

import { useMemo, useState } from 'react';
import {
  ArrowDownUp,
  ChevronDown,
  ChevronRight,
  CreditCard,
  History,
  MessageSquare,
  Package,
  PhoneCall,
  RotateCcw,
  ShoppingBag,
  Truck,
} from 'lucide-react';

import type { OrderWorkspaceTimelineEvent } from '@maevelle/contracts';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

import { formatOrderDateTime } from './order-formatters';

type FilterCategory = 'ALL' | OrderWorkspaceTimelineEvent['category'];

const CATEGORY_TABS: readonly { value: FilterCategory; label: string }[] = [
  { value: 'ALL', label: 'All' },
  { value: 'ORDER', label: 'Order' },
  { value: 'PAYMENT', label: 'Payment' },
  { value: 'FULFILLMENT', label: 'Fulfillment' },
  { value: 'DELIVERY', label: 'Delivery' },
  { value: 'RETURN', label: 'Returns' },
  { value: 'VERIFICATION', label: 'Verify' },
  { value: 'NOTE', label: 'Notes' },
];

function categoryIcon(category: OrderWorkspaceTimelineEvent['category']) {
  switch (category) {
    case 'PAYMENT':
      return CreditCard;
    case 'FULFILLMENT':
      return Package;
    case 'DELIVERY':
      return Truck;
    case 'RETURN':
      return RotateCcw;
    case 'VERIFICATION':
      return PhoneCall;
    case 'NOTE':
      return MessageSquare;
    default:
      return ShoppingBag;
  }
}

export function OrderTimelineCard({
  timeline,
}: {
  readonly timeline: readonly OrderWorkspaceTimelineEvent[];
}) {
  const [category, setCategory] = useState<FilterCategory>('ALL');
  const [search, setSearch] = useState('');
  const [newestFirst, setNewestFirst] = useState(true);
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(new Set());

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = timeline.filter((event) => {
      if (category !== 'ALL' && event.category !== category) return false;
      if (!q) return true;
      return (
        event.title.toLowerCase().includes(q) ||
        (event.description?.toLowerCase().includes(q) ?? false) ||
        (event.actorName?.toLowerCase().includes(q) ?? false) ||
        event.eventType.toLowerCase().includes(q)
      );
    });
    return [...list].sort((a, b) =>
      newestFirst
        ? Date.parse(b.occurredAt) - Date.parse(a.occurredAt)
        : Date.parse(a.occurredAt) - Date.parse(b.occurredAt),
    );
  }, [timeline, category, search, newestFirst]);

  function toggleExpand(id: string) {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <section
      id="section-timeline"
      className="scroll-mt-32 rounded-2xl border border-border bg-card shadow-2xs"
      aria-labelledby="timeline-heading"
    >
      <div className="space-y-3 border-b border-border px-5 py-4 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <History className="size-4 text-muted-foreground" aria-hidden="true" />
            <h2 id="timeline-heading" className="text-base font-semibold text-foreground">
              Timeline & Audit Log
            </h2>
            <Badge variant="secondary" className="font-mono tabular-nums">
              {filtered.length}
            </Badge>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setNewestFirst((prev) => !prev)}
            className="text-xs"
          >
            <ArrowDownUp className="mr-1.5 size-3.5" aria-hidden="true" />
            {newestFirst ? 'Newest first' : 'Oldest first'}
          </Button>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="flex flex-1 items-center gap-1 overflow-x-auto pb-1 sm:pb-0">
            {CATEGORY_TABS.map((tab) => {
              const active = tab.value === category;
              const count =
                tab.value === 'ALL'
                  ? timeline.length
                  : timeline.filter((e) => e.category === tab.value).length;
              if (tab.value !== 'ALL' && count === 0) return null;
              return (
                <button
                  key={tab.value}
                  type="button"
                  onClick={() => setCategory(tab.value)}
                  className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                    active
                      ? 'border-primary/30 bg-primary-subtle text-primary'
                      : 'border-border bg-card text-muted-foreground hover:bg-muted/60 hover:text-foreground'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className="font-mono text-[10px] tabular-nums opacity-75">{count}</span>
                </button>
              );
            })}
          </div>
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter timeline..."
            aria-label="Filter timeline events"
            className="h-8 w-full sm:w-48 text-xs"
          />
        </div>
      </div>

      <div className="p-5 sm:p-6">
        {filtered.length > 0 ? (
          <ol className="relative space-y-4 border-l border-border pl-5">
            {filtered.map((event) => {
              const Icon = categoryIcon(event.category);
              const metaEntries = Object.entries(event.metadata ?? {}).filter(
                ([, value]) => value !== null && value !== undefined && value !== '',
              );
              const expanded = expandedIds.has(event.id);
              return (
                <li key={event.id} className="relative">
                  <span
                    className="absolute -left-[29px] top-0.5 flex size-5 items-center justify-center rounded-full border border-border bg-card text-muted-foreground"
                    aria-hidden="true"
                  >
                    <Icon className="size-3" />
                  </span>
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="text-sm font-medium text-foreground">{event.title}</p>
                      <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                        {formatOrderDateTime(event.occurredAt)}
                      </span>
                    </div>
                    {event.description ? (
                      <p className="whitespace-pre-wrap text-xs text-muted-foreground">
                        {event.description}
                      </p>
                    ) : null}
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                      <Badge variant="outline" className="text-[10px] font-normal">
                        {event.actorType}
                      </Badge>
                      {event.actorName ? <span>{event.actorName}</span> : null}
                      {metaEntries.length > 0 ? (
                        <button
                          type="button"
                          onClick={() => toggleExpand(event.id)}
                          className="inline-flex items-center gap-0.5 text-primary hover:underline cursor-pointer"
                        >
                          {expanded ? (
                            <ChevronDown className="size-3" aria-hidden="true" />
                          ) : (
                            <ChevronRight className="size-3" aria-hidden="true" />
                          )}
                          Details
                        </button>
                      ) : null}
                    </div>
                    {expanded && metaEntries.length > 0 ? (
                      <dl className="mt-1.5 grid grid-cols-1 gap-1 rounded-lg bg-muted/40 p-2.5 text-[11px] sm:grid-cols-2">
                        {metaEntries.map(([k, v]) => (
                          <div key={k} className="flex gap-1.5 min-w-0">
                            <dt className="shrink-0 font-mono text-muted-foreground">{k}:</dt>
                            <dd className="truncate font-mono text-foreground">
                              {typeof v === 'object' ? JSON.stringify(v) : String(v)}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="text-xs italic text-muted-foreground">
            No timeline events match the current filter.
          </p>
        )}
      </div>
    </section>
  );
}
