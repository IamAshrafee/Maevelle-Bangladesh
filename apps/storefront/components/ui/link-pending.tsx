'use client';

import { useLinkStatus } from 'next/link';
import { Spinner } from './spinner';

/** Place inside a Next Link to acknowledge a navigation while its route loads. */
export function LinkPending({ label, className }: { label: string; className?: string }) {
  const { pending } = useLinkStatus();
  if (!pending) return null;
  return (
    <span className={className} role="status">
      <Spinner aria-hidden="true" size="sm" />
      <span className="sr-only">{label}</span>
    </span>
  );
}
