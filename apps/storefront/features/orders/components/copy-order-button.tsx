'use client';

import { useEffect, useState } from 'react';
import { CheckIcon, CopyIcon } from '@/components/ui/icons';

export function CopyOrderButton({ orderNumber }: { readonly orderNumber: string }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(timer);
  }, [copied]);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(orderNumber);
      setCopied(true);
    } catch {
      // Clipboard may be unavailable in restricted contexts; ignore silently.
    }
  }

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      aria-label={copied ? 'Order number copied' : `Copy order number ${orderNumber}`}
      className="inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-full border border-border-subtle bg-surface-container-low/80 px-3.5 py-1 text-caption font-semibold text-on-surface transition-colors duration-150 hover:border-primary/40 hover:bg-surface-container focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
    >
      <span className="font-mono tabular-nums" translate="no">
        Order {orderNumber}
      </span>
      <span className="inline-flex items-center gap-1 text-primary">
        {copied ? (
          <>
            <CheckIcon aria-hidden="true" size={13} strokeWidth="2.5" />
            <span>Copied</span>
          </>
        ) : (
          <CopyIcon aria-hidden="true" size={13} />
        )}
      </span>
    </button>
  );
}
