'use client';

import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';

/** A reference remains visible when clipboard access is unavailable. */
export function CopyReference({
  value,
  label,
}: {
  readonly value: string;
  readonly label: string;
}) {
  const [message, setMessage] = useState('');
  async function copy(event: React.MouseEvent<HTMLButtonElement>) {
    event.preventDefault();
    event.stopPropagation();
    try {
      await navigator.clipboard.writeText(value);
      setMessage('Copied');
    } catch {
      setMessage('Copy failed. Select the reference to copy it.');
    }
  }
  return (
    <span className="inline-flex items-center gap-1">
      <span className="font-mono tabular-nums">{value}</span>
      <Button type="button" variant="ghost" size="sm" aria-label={`Copy ${label}`} onClick={copy}>
        {message === 'Copied' ? (
          <Check aria-hidden="true" className="size-4" />
        ) : (
          <Copy aria-hidden="true" className="size-4" />
        )}
      </Button>
      <span className="sr-only" role="status">
        {message}
      </span>
    </span>
  );
}
