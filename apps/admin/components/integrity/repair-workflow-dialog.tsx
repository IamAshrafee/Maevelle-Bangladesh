'use client';

import * as React from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ErrorState, LoadingState, PagePanel } from '@/components/ui/page-shell';
import { StatusBadge } from '@/components/status-badge';
import { ApiRequestError } from '@/lib/api';
import { executeFindingRepair, previewFindingRepair } from '@/lib/integrity/api';
import type {
  IntegrityFindingListItemDto,
  IntegrityRepairPreviewDto,
  IntegrityRepairReceiptDto,
} from '@/lib/integrity/types';
import { RepairOutcome } from './repair-outcome';

interface RepairWorkflowDialogProps {
  finding: Pick<IntegrityFindingListItemDto, 'id' | 'summary'> | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRepairCompleted: () => void;
}

export function RepairWorkflowDialog({
  finding,
  open,
  onOpenChange,
  onRepairCompleted,
}: RepairWorkflowDialogProps) {
  if (!finding || !open) return null;
  return (
    <RepairAttempt
      key={finding.id}
      finding={finding}
      onClose={() => onOpenChange(false)}
      onRepairCompleted={onRepairCompleted}
    />
  );
}

function RepairAttempt({
  finding,
  onClose,
  onRepairCompleted,
}: {
  finding: NonNullable<RepairWorkflowDialogProps['finding']>;
  onClose: () => void;
  onRepairCompleted: () => void;
}) {
  const [preview, setPreview] = React.useState<IntegrityRepairPreviewDto | null>(null);
  const [previewError, setPreviewError] = React.useState<string | null>(null);
  const [reload, reloadPreview] = React.useReducer((value: number) => value + 1, 0);
  const [receipt, setReceipt] = React.useState<IntegrityRepairReceiptDto | null>(null);
  const [executionError, setExecutionError] = React.useState<{
    message: string;
    reloadPreview: boolean;
  } | null>(null);
  const [sending, setSending] = React.useState(false);
  const inFlight = React.useRef(false);

  React.useEffect(() => {
    let active = true;
    setPreview(null);
    setPreviewError(null);
    previewFindingRepair(finding.id)
      .then((data) => {
        if (active) setPreview(data);
      })
      .catch((error: unknown) => {
        if (active)
          setPreviewError(
            error instanceof Error ? error.message : 'The repair preview could not be loaded.',
          );
      });
    return () => {
      active = false;
    };
  }, [finding.id, reload]);

  async function submit() {
    if (!preview || inFlight.current) return;
    inFlight.current = true;
    setSending(true);
    setExecutionError(null);
    try {
      const result = await executeFindingRepair(finding.id, {
        findingVersion: preview.findingVersion,
        repairKey: preview.key,
      });
      setReceipt(result);
      if (result.status !== 'RUNNING') onRepairCompleted();
    } catch (error) {
      setExecutionError({
        message: error instanceof Error ? error.message : 'The repair result could not be loaded.',
        reloadPreview:
          error instanceof ApiRequestError && [403, 404, 409, 422].includes(error.status),
      });
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  }

  const confirm = preview && !receipt && !executionError && !sending;
  return (
    <Dialog
      open
      onOpenChange={(show) => {
        if (!show && !inFlight.current) onClose();
      }}
    >
      <DialogContent className="sm:max-w-lg" showCloseButton={!sending}>
        <DialogHeader className="pr-8">
          <DialogTitle>Projection rebuild</DialogTitle>
          <DialogDescription>{finding.summary}</DialogDescription>
        </DialogHeader>
        {sending ? (
          <LoadingState message="Waiting for the rebuild and verification result…" />
        ) : null}
        {!sending && executionError ? (
          <ErrorState
            title="Could not confirm the repair result"
            message={executionError.message}
          />
        ) : null}
        {!sending && receipt && !executionError ? <RepairOutcome receipt={receipt} /> : null}
        {!sending && !receipt && !executionError ? (
          previewError ? (
            <ErrorState
              title="Preview unavailable"
              message={previewError}
              onRetry={reloadPreview}
            />
          ) : preview ? (
            <RepairPreview preview={preview} />
          ) : (
            <LoadingState message="Loading repair preview…" />
          )
        ) : null}
        <DialogFooter>
          {!sending ? (
            <Button variant="outline" onClick={onClose}>
              Back to finding
            </Button>
          ) : null}
          {confirm ? <Button onClick={submit}>Confirm rebuild</Button> : null}
          {!sending && executionError?.reloadPreview ? (
            <Button
              onClick={() => {
                setExecutionError(null);
                setPreview(null);
                setReceipt(null);
                reloadPreview();
              }}
            >
              Reload preview
            </Button>
          ) : null}
          {!sending &&
          (executionError ? !executionError.reloadPreview : receipt?.status === 'RUNNING') ? (
            <Button onClick={submit}>Check result</Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function RepairPreview({ preview }: { preview: IntegrityRepairPreviewDto }) {
  return (
    <div className="space-y-3">
      <PagePanel className="space-y-2 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">Rebuild target</h3>
          <StatusBadge
            status={`${preview.risk} risk`}
            tone={
              preview.risk === 'HIGH'
                ? 'danger'
                : preview.risk === 'MODERATE'
                  ? 'warning'
                  : 'neutral'
            }
          />
        </div>
        {preview.target?.scope === 'PRODUCT' && preview.target.entityId ? (
          <Link
            className="break-all text-primary underline underline-offset-4"
            href={`/products/${encodeURIComponent(preview.target.entityId)}`}
          >
            View affected product
          </Link>
        ) : preview.target?.scope === 'ORGANIZATION' ? (
          <p>Organization Analytics</p>
        ) : null}
        <p className="text-muted-foreground">{preview.description}</p>
        <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
          {preview.effects.map((effect) => (
            <li key={effect}>{effect}</li>
          ))}
        </ul>
      </PagePanel>
      <PagePanel className="space-y-2 p-4">
        <h3 className="text-sm font-semibold">How it will be verified</h3>
        <p className="text-muted-foreground">{preview.verification}</p>
        {preview.preconditions.map((condition) => (
          <p key={condition} className="text-xs text-muted-foreground">
            {condition}
          </p>
        ))}
      </PagePanel>
    </div>
  );
}
