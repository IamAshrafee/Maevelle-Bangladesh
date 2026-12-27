import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/status-badge';
import type { IntegrityRepairReceiptDto } from '@/lib/integrity/types';

export function RepairOutcome({ receipt }: { receipt: IntegrityRepairReceiptDto }) {
  const status = receipt.status;
  let copy: { label: string; detail: string; tone: 'success' | 'warning' | 'danger' | 'info' };
  if (status === 'SUCCEEDED') {
    copy = {
      label: 'Verified and resolved',
      detail: 'The verification scan did not detect this finding again.',
      tone: 'success',
    };
  } else if (status === 'RUNNING') {
    copy = {
      label: 'Rebuild in progress',
      detail: 'Check again for the recorded result.',
      tone: 'info',
    };
  } else if (status === 'FAILED' || status === 'STALE_PRECONDITION') {
    copy = {
      label: 'Rebuild could not finish',
      detail: 'Review the finding before previewing another rebuild.',
      tone: 'danger',
    };
  } else if (receipt.verificationOutcome === 'STILL_DETECTED') {
    copy = {
      label: 'Discrepancy still detected',
      detail: 'Verification finished and detected this finding again. Continue the investigation.',
      tone: 'warning',
    };
  } else if (receipt.verificationOutcome === 'CHECK_INCOMPLETE') {
    copy = {
      label: 'Verification incomplete',
      detail:
        'The rebuild finished. The verification check did not return a completed assessment, so the finding remains active.',
      tone: 'warning',
    };
  } else {
    copy = {
      label: 'Rebuild unverified',
      detail: 'Review the verification scan and the current finding status.',
      tone: 'warning',
    };
  }

  return (
    <div className="space-y-2" role="status">
      <StatusBadge status={copy.label} tone={copy.tone} />
      <p className="text-sm text-muted-foreground">{copy.detail}</p>
      {receipt.verificationRunId ? (
        <Button
          variant="outline"
          render={
            <Link
              href={`/integrity?tab=scans&run=${encodeURIComponent(receipt.verificationRunId)}`}
            >
              View verification scan
            </Link>
          }
        />
      ) : null}
    </div>
  );
}
