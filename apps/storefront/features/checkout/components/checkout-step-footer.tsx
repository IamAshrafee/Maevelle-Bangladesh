'use client';

import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { ArrowLeftIcon, ChatCheckIcon } from '@/components/ui/icons';
import { openStorefrontChat } from '@/features/chat/page-context';

/**
 * Consistent bottom action bar shared by every checkout step so the shopper's
 * eye and thumb always find Back (left) and the primary CTA (right) in the exact
 * same spot.
 */
export function CheckoutStepFooter({
  onBack,
  backLabel = 'Back',
  backDisabled = false,
  hidePrimaryOnMobile = false,
  primary,
  helperNote,
}: {
  readonly onBack?: () => void;
  readonly backLabel?: string;
  readonly backDisabled?: boolean;
  /** Hide duplicate in-card CTA on mobile while the sticky bottom bar shows it. */
  readonly hidePrimaryOnMobile?: boolean;
  readonly primary: ReactNode;
  readonly helperNote?: ReactNode;
}) {
  return (
    <div className="space-y-3 border-t border-border-subtle pt-4">
      <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center justify-between gap-3 sm:justify-start">
          {onBack ? (
            <Button
              type="button"
              variant="ghost"
              size="md"
              disabled={backDisabled}
              onClick={onBack}
              className="min-h-11 rounded-full px-4 text-on-surface-variant hover:text-on-surface"
            >
              <ArrowLeftIcon aria-hidden="true" size={15} />
              <span>{backLabel}</span>
            </Button>
          ) : (
            <span className="hidden sm:inline-block" />
          )}

          <button
            type="button"
            onClick={() => openStorefrontChat()}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-full px-2.5 text-caption font-medium text-on-surface-variant transition-colors duration-150 hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus sm:hidden"
          >
            <ChatCheckIcon aria-hidden="true" size={14} className="text-primary" />
            <span>Need help?</span>
          </button>
        </div>

        <div className={hidePrimaryOnMobile ? 'hidden lg:block' : 'w-full sm:w-auto'}>
          {primary}
        </div>
      </div>

      {helperNote && (
        <div
          className={
            hidePrimaryOnMobile
              ? 'text-center text-caption text-on-surface-variant lg:text-right'
              : 'text-center text-caption text-on-surface-variant sm:text-right'
          }
        >
          {helperNote}
        </div>
      )}
    </div>
  );
}
