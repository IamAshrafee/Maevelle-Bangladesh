import Link from 'next/link';
import { RotateCcwIcon, TruckIcon } from '@/components/ui/icons';

export interface PdpTrustGridProps {
  readonly className?: string;
}

/**
 * Quiet, factual reassurance grounded in Maevelle's published policies.
 * Avoids unsupported courier timelines, fees, or payment claims.
 */
export function PdpTrustGrid({ className = '' }: PdpTrustGridProps) {
  return (
    <div
      className={`rounded-2xl border border-border-subtle bg-surface-container-low/80 px-4 py-3 ${className}`}
    >
      <ul className="m-0 flex list-none flex-col gap-2.5 p-0 text-body-sm text-on-surface-variant">
        <li className="flex items-start gap-2.5">
          <TruckIcon aria-hidden="true" className="mt-0.5 shrink-0 text-primary" size={16} />
          <p className="m-0 leading-snug">
            Delivery availability and any charge are confirmed before you place your order.{' '}
            <Link
              className="rounded-xs font-medium text-on-surface underline decoration-border-strong underline-offset-2 press-link hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              href="/policies/shipping"
            >
              Shipping details
            </Link>
          </p>
        </li>
        <li className="flex items-start gap-2.5 border-t border-border-subtle/80 pt-2.5">
          <RotateCcwIcon aria-hidden="true" className="mt-0.5 shrink-0 text-primary" size={16} />
          <p className="m-0 leading-snug">
            Return eligibility is verified against your original order and item condition.{' '}
            <Link
              className="rounded-xs font-medium text-on-surface underline decoration-border-strong underline-offset-2 press-link hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              href="/policies/returns"
            >
              Returns policy
            </Link>
          </p>
        </li>
      </ul>
    </div>
  );
}
