'use client';

import { AlertTriangle, CheckCircle2, Download, Plus, Printer, Tag, X } from 'lucide-react';
import { useState } from 'react';

import type {
  OrderBulkActionResultDto,
  OrderBulkActionResultItemDto,
  OrderSummaryDto,
  OrderTagDto,
} from '@maevelle/contracts';

import { ActionDialog } from '@/components/ui/action-dialog';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

import { safeTagHexColor } from './order-list-constants';

export function OrdersBulkBar({
  selectedOrders,
  tags,
  canManageOrders,
  busy,
  onClear,
  onConfirm,
  onTag,
  onCreateAndTag,
  onExportSelected,
}: {
  readonly selectedOrders: readonly OrderSummaryDto[];
  readonly tags: readonly OrderTagDto[];
  readonly canManageOrders: boolean;
  readonly busy: boolean;
  readonly onClear: () => void;
  readonly onConfirm: (reason?: string) => Promise<OrderBulkActionResultDto | null>;
  readonly onTag: (tagId: string, operation: 'ASSIGN' | 'REMOVE') => Promise<void>;
  readonly onCreateAndTag: (label: string, color?: string) => Promise<void>;
  readonly onExportSelected: () => void;
}) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmReason, setConfirmReason] = useState('');
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [failedItems, setFailedItems] = useState<readonly OrderBulkActionResultItemDto[]>([]);

  const [newTagOpen, setNewTagOpen] = useState(false);
  const [newTagLabel, setNewTagLabel] = useState('');
  const [newTagError, setNewTagError] = useState<string | null>(null);

  if (selectedOrders.length === 0 && failedItems.length === 0) return null;

  const eligiblePending = selectedOrders.filter(
    (order) => order.status === 'PENDING' && typeof order.version === 'number',
  );
  const hasHighRisk = eligiblePending.some(
    (order) => order.riskLevel === 'ELEVATED' || order.riskLevel === 'MODERATE',
  );
  const printHref = `/admin/orders/print?ids=${encodeURIComponent(
    selectedOrders.map((order) => order.id).join(','),
  )}`;

  return (
    <>
      {selectedOrders.length > 0 ? (
        <div
          role="region"
          aria-label="Bulk order actions"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/30 bg-primary-subtle/50 px-3.5 py-2.5"
        >
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-foreground font-mono tabular-nums">
              {selectedOrders.length} selected
            </span>
            <Button type="button" variant="ghost" size="sm" onClick={onClear} disabled={busy}>
              <X className="mr-1 size-3.5" aria-hidden="true" />
              Clear
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canManageOrders ? (
              <Button
                type="button"
                size="sm"
                disabled={busy || eligiblePending.length === 0}
                onClick={() => {
                  setConfirmError(null);
                  setConfirmOpen(true);
                }}
              >
                <CheckCircle2 className="mr-1.5 size-3.5" aria-hidden="true" />
                Confirm ({eligiblePending.length})
              </Button>
            ) : null}

            {canManageOrders ? (
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button type="button" variant="outline" size="sm" disabled={busy}>
                      <Tag className="mr-1.5 size-3.5" aria-hidden="true" />
                      Tags
                    </Button>
                  }
                />
                <DropdownMenuContent align="end" className="w-56">
                  <DropdownMenuItem
                    onClick={() => {
                      setNewTagError(null);
                      setNewTagOpen(true);
                    }}
                  >
                    <Plus className="size-3.5" aria-hidden="true" />
                    New tag &amp; apply…
                  </DropdownMenuItem>
                  {tags.length > 0 ? (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuLabel>Add tag</DropdownMenuLabel>
                      {tags.map((tag) => {
                        const hex = safeTagHexColor(tag.color);
                        return (
                          <DropdownMenuItem
                            key={`add-${tag.id}`}
                            onClick={() => void onTag(tag.id, 'ASSIGN')}
                          >
                            <span
                              className="size-2 rounded-full shrink-0 bg-muted-foreground"
                              style={hex ? { backgroundColor: hex } : undefined}
                              aria-hidden="true"
                            />
                            <span className="truncate">{tag.label ?? tag.name}</span>
                          </DropdownMenuItem>
                        );
                      })}
                      <DropdownMenuSeparator />
                      <DropdownMenuLabel>Remove tag</DropdownMenuLabel>
                      {tags.map((tag) => {
                        const hex = safeTagHexColor(tag.color);
                        return (
                          <DropdownMenuItem
                            key={`rm-${tag.id}`}
                            onClick={() => void onTag(tag.id, 'REMOVE')}
                          >
                            <span
                              className="size-2 rounded-full shrink-0 bg-muted-foreground"
                              style={hex ? { backgroundColor: hex } : undefined}
                              aria-hidden="true"
                            />
                            <span className="truncate">Remove {tag.label ?? tag.name}</span>
                          </DropdownMenuItem>
                        );
                      })}
                    </>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}

            <Button
              render={<a href={printHref} target="_blank" rel="noopener noreferrer" />}
              nativeButton={false}
              variant="outline"
              size="sm"
            >
              <Printer className="mr-1.5 size-3.5" aria-hidden="true" />
              Print ({selectedOrders.length})
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={onExportSelected}
            >
              <Download className="mr-1.5 size-3.5" aria-hidden="true" />
              Export selected
            </Button>
          </div>
        </div>
      ) : null}

      {failedItems.length > 0 ? (
        <div
          role="alert"
          className="rounded-xl border border-warning/40 bg-warning/10 p-3 text-xs text-foreground space-y-1.5"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="size-4 text-warning shrink-0" aria-hidden="true" />
              <span>{failedItems.length} order(s) could not be confirmed</span>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="size-6"
              aria-label="Dismiss failure details"
              onClick={() => setFailedItems([])}
            >
              <X className="size-3.5" aria-hidden="true" />
            </Button>
          </div>
          <ul className="space-y-1 pl-5 list-disc text-muted-foreground">
            {failedItems.map((item) => (
              <li key={item.orderId}>
                <span className="font-mono tabular-nums font-medium text-foreground">
                  {item.orderReference ?? item.orderId.slice(0, 8)}
                </span>
                {item.code ? ` (${item.code})` : ''}
                {item.message ? `: ${item.message}` : ''}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <ActionDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={`Confirm ${eligiblePending.length} pending order${eligiblePending.length === 1 ? '' : 's'}?`}
        description={
          hasHighRisk
            ? 'Warning: one or more selected orders have Moderate or Elevated risk. Please review risk signals before confirming.'
            : 'Each selected PENDING order will transition to CONFIRMED with full version, audit, and outbox checks.'
        }
        error={confirmError}
        submitLabel={`Confirm ${eligiblePending.length}`}
        busyLabel="Confirming…"
        busy={busy}
        onSubmit={async (e) => {
          e.preventDefault();
          setConfirmError(null);
          try {
            const result = await onConfirm(confirmReason);
            if (result) {
              setFailedItems(result.results.filter((r) => !r.ok));
              setConfirmReason('');
              setConfirmOpen(false);
            }
          } catch (err) {
            setConfirmError(
              err instanceof Error ? err.message : 'Unable to confirm selected orders.',
            );
          }
        }}
      >
        <div className="space-y-1.5">
          <Label htmlFor="bulk-confirm-reason" className="text-xs">
            Reason or note (optional)
          </Label>
          <Input
            id="bulk-confirm-reason"
            value={confirmReason}
            onChange={(e) => setConfirmReason(e.target.value)}
            placeholder="e.g. Verified via phone call batch"
            maxLength={500}
          />
        </div>
      </ActionDialog>

      <ActionDialog
        open={newTagOpen}
        onOpenChange={setNewTagOpen}
        title={`Create & apply tag to ${selectedOrders.length} order${selectedOrders.length === 1 ? '' : 's'}`}
        description="Creates the tag if it does not already exist and assigns it to every selected order."
        error={newTagError}
        submitLabel="Create & apply"
        busyLabel="Applying…"
        busy={busy}
        submitDisabled={!newTagLabel.trim()}
        onSubmit={async (e) => {
          e.preventDefault();
          setNewTagError(null);
          try {
            await onCreateAndTag(newTagLabel);
            setNewTagLabel('');
            setNewTagOpen(false);
          } catch (err) {
            setNewTagError(err instanceof Error ? err.message : 'Unable to create tag.');
          }
        }}
      >
        <div className="space-y-1.5">
          <Label htmlFor="bulk-new-tag-label" className="text-xs">
            Tag label
          </Label>
          <Input
            id="bulk-new-tag-label"
            value={newTagLabel}
            onChange={(e) => setNewTagLabel(e.target.value)}
            placeholder="e.g. Priority Dispatch"
            maxLength={60}
          />
        </div>
      </ActionDialog>
    </>
  );
}
