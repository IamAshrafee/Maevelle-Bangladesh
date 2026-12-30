'use client';

import { HelpCircle } from 'lucide-react';

import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

interface InfoHintProps {
  readonly text: string;
  readonly label?: string | undefined;
  readonly side?: 'top' | 'bottom' | 'left' | 'right' | undefined;
}

/**
 * Accessible inline help hint usable with mouse hover, keyboard focus, and touch tap.
 * Replaces native HTML `title=` attributes which are invisible on mobile devices.
 */
export function InfoHint({ text, label = 'More information', side = 'top' }: InfoHintProps) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label={label}
            className="inline-flex size-4 shrink-0 items-center justify-center rounded-full text-muted-foreground/75 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
          >
            <HelpCircle className="size-3" aria-hidden="true" />
          </button>
        }
      />
      <TooltipContent side={side} className="max-w-xs text-xs leading-relaxed">
        {text}
      </TooltipContent>
    </Tooltip>
  );
}
