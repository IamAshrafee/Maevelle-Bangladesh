'use client';

import { useState, useSyncExternalStore } from 'react';

import type {
  ApiEnvelope,
  InventoryValuationPostingOutcomeDto,
  PostedInventoryValuationDto,
} from '@maevelle/contracts';
import { Button } from '@/components/ui/button';
import { useAdminContext } from '@/components/admin-capabilities';
import { PagePanel } from '@/components/ui/page-shell';
import { supplyRequest } from '@/lib/supply/api';

const change = 'maevelle:stock-valuation-posting';
const memory = new Map<string, string | null>();

function subscribe(notify: () => void) {
  window.addEventListener(change, notify);
  return () => window.removeEventListener(change, notify);
}

export function useUnconfirmedValuationPost(positionId: string) {
  const { organizationId, actorId } = useAdminContext();
  const key = `maevelle:valuation-post:${organizationId}:${actorId}:${positionId}`;
  const idempotencyKey = useSyncExternalStore(
    subscribe,
    () => {
      if (memory.has(key)) return memory.get(key) ?? null;
      try {
        return window.sessionStorage.getItem(key);
      } catch {
        return null;
      }
    },
    () => null,
  );
  function remember(value: string | null) {
    try {
      if (value) window.sessionStorage.setItem(key, value);
      else window.sessionStorage.removeItem(key);
      memory.delete(key);
    } catch {
      memory.set(key, value);
    }
    window.dispatchEvent(new Event(change));
  }
  return { idempotencyKey, remember };
}

export function ValuationPostRecovery({
  positionId,
  requestKey,
  onPosted,
  onAbandoned,
}: {
  positionId: string;
  requestKey: string;
  onPosted: (record: PostedInventoryValuationDto) => void;
  onAbandoned: () => void;
}) {
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState('');

  async function recover(abandon: boolean) {
    setWorking(true);
    setMessage('');
    try {
      const { data } = await supplyRequest<ApiEnvelope<InventoryValuationPostingOutcomeDto>>(
        `/admin/costing/valuation-queue/${encodeURIComponent(positionId)}/posts/${encodeURIComponent(requestKey)}${abandon ? '/abandon' : ''}`,
        { method: abandon ? 'POST' : 'GET', cache: 'no-store' },
      );
      if (data.status === 'POSTED') onPosted(data.valuation);
      else if (data.status === 'ABANDONED') onAbandoned();
      else
        setMessage(
          'The server has no confirmed result yet. Check again or close this posting attempt.',
        );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'The posting status is unavailable.');
    } finally {
      setWorking(false);
    }
  }

  return (
    <PagePanel className="space-y-3 p-4 text-sm">
      <p className="font-medium">Check an unconfirmed valuation</p>
      <p className="text-muted-foreground">
        Recover the posting result. Closing the attempt prevents a late request from posting and
        still returns any valuation that already posted.
      </p>
      {message && <p role="status">{message}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={working} onClick={() => void recover(false)}>
          Check posting status
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={working}
          onClick={() => void recover(true)}
        >
          Close posting attempt
        </Button>
      </div>
    </PagePanel>
  );
}

export function RetryCostVerification({ path, onQueued }: { path: string; onQueued: () => void }) {
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  async function retry() {
    setWorking(true);
    setError('');
    try {
      await supplyRequest(path, { method: 'POST' });
      onQueued();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Verification could not be queued.');
    } finally {
      setWorking(false);
    }
  }
  return (
    <div className="w-full space-y-2">
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={working}
        onClick={() => void retry()}
      >
        {working ? 'Queuing…' : 'Retry verification'}
      </Button>
      {error && (
        <p className="text-destructive" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function RetryValuationVerification({
  valuationId,
  onQueued,
}: {
  valuationId: string;
  onQueued: () => void;
}) {
  return (
    <RetryCostVerification
      path={`/admin/costing/existing-valuations/${encodeURIComponent(valuationId)}/retry-verification`}
      onQueued={onQueued}
    />
  );
}
