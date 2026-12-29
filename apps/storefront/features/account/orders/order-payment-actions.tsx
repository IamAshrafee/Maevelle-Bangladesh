'use client';

import { useEffect, useRef, useState } from 'react';
import type { SubmitCheckoutPaymentClaimDto } from '@maevelle/contracts';
import { StorefrontClientApiError } from '@/lib/api/client/http';
import { Button } from '@/components/ui/button';
import { orderPaymentApi } from '@/features/checkout/order-payment-api';
import {
  EMPTY_ORDER_PAYMENT,
  type ClaimSubmissionIntent,
} from '@/features/checkout/order-payment-types';
import { WalletInstructionsCard } from '@/features/checkout/components/wallet-instructions-card';
import { ManualClaimForm } from '@/features/checkout/components/manual-claim-form';
import { ClaimReviewTracker } from '@/features/checkout/components/claim-review-tracker';
import { accountReadCache } from '../account-read-cache';
import { isOrderSessionError } from './order-api';

export function OrderPaymentActions({
  checkoutId,
  partition,
  onSessionChange,
}: {
  checkoutId: string;
  partition: string;
  onSessionChange: () => void;
}) {
  const [projection, setProjection] = useState(EMPTY_ORDER_PAYMENT);
  const pending = useRef<AbortController | null>(null);
  const owner = { kind: 'ACCOUNT', partition } as const;
  useEffect(() => () => pending.current?.abort(), []);

  async function request(intent?: ClaimSubmissionIntent) {
    if (pending.current) return;
    const abort = new AbortController();
    pending.current = abort;
    setProjection((state) => ({ ...state, phase: intent ? 'submitting' : 'loading', issue: null }));
    let submitted = false;
    try {
      const claim = intent
        ? await orderPaymentApi.submitClaim(
            checkoutId,
            owner,
            intent.body,
            intent.key,
            abort.signal,
          )
        : null;
      submitted = Boolean(claim);
      if (submitted && !abort.signal.aborted) {
        accountReadCache().invalidateKey('overview');
        accountReadCache().invalidatePrefix('orders:');
        accountReadCache().invalidatePrefix('order:');
        setProjection((state) => ({ ...state, pendingClaim: null, submittedClaim: claim }));
      }
      const data = await orderPaymentApi.getPayment(checkoutId, owner, abort.signal);
      if (!abort.signal.aborted)
        setProjection((state) => ({ ...state, data, phase: 'ready', issue: null }));
    } catch (error) {
      if (abort.signal.aborted) return;
      if (isOrderSessionError(error)) {
        setProjection(EMPTY_ORDER_PAYMENT);
        onSessionChange();
        return;
      }
      const uncertain = Boolean(
        intent &&
        !submitted &&
        (!(error instanceof StorefrontClientApiError) ||
          error.status >= 500 ||
          error.status === 408 ||
          error.status === 429),
      );
      setProjection((state) => ({
        ...state,
        phase: 'error',
        pendingClaim: uncertain && intent ? intent : null,
        issue: {
          message: error instanceof Error ? error.message : 'Payment details could not be checked.',
          code: 'REQUEST_FAILED',
          retryAt: 0,
          retryable: uncertain,
        },
      }));
    } finally {
      if (!abort.signal.aborted) pending.current = null;
    }
  }

  const { data, phase, issue, pendingClaim } = projection;
  const busy = phase === 'loading' || phase === 'submitting';
  return (
    <div className="mt-4 grid gap-3">
      <Button
        type="button"
        disabled={busy || Boolean(pendingClaim)}
        variant="outline"
        onClick={() => void request()}
      >
        {busy ? 'Checking payment…' : data ? 'Refresh payment options' : 'View payment options'}
      </Button>
      {data && !busy && phase !== 'error' && <WalletInstructionsCard payment={data} />}
      {data && <ClaimReviewTracker payment={data} />}
      {projection.submittedClaim && data?.latestClaim?.id !== projection.submittedClaim?.id && (
        <p role="status">Your transaction reference was submitted for verification.</p>
      )}
      {data && (data.claimAvailability === 'AVAILABLE' || pendingClaim) ? (
        <ManualClaimForm
          payment={data}
          projection={projection}
          actions={{
            submit: (body: SubmitCheckoutPaymentClaimDto) =>
              pendingClaim
                ? request(pendingClaim)
                : request({
                    body,
                    owner,
                    draftId: checkoutId,
                    key: crypto.randomUUID(),
                    createdAt: Date.now(),
                  }),
            retry: () => (pendingClaim ? request(pendingClaim) : Promise.resolve()),
          }}
        />
      ) : (
        issue && (
          <p role="alert" className="text-sm">
            {issue.message}
          </p>
        )
      )}
    </div>
  );
}
