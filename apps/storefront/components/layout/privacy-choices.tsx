'use client';

import { cx } from '@/components/ui/classnames';

export const privacyDialogId = 'storefront-privacy-choices';
export const openPrivacyChoicesEvent = 'maevelle:open-consent';

export function PrivacyChoices({ className }: { readonly className?: string | undefined }) {
  return (
    <button
      type="button"
      data-privacy-entry
      aria-controls={privacyDialogId}
      aria-haspopup="dialog"
      className={cx(
        'inline-flex min-h-10 cursor-pointer items-center rounded-sm text-xs text-on-surface-variant underline-offset-4 transition-colors duration-150 hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
        className,
      )}
      onClick={(event) => {
        event.currentTarget.focus({ preventScroll: true });
        window.dispatchEvent(new Event(openPrivacyChoicesEvent));
      }}
    >
      Privacy choices
    </button>
  );
}
