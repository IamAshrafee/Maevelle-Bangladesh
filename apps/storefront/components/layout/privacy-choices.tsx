'use client';

export const privacyDialogId = 'storefront-privacy-choices';
export const openPrivacyChoicesEvent = 'maevelle:open-consent';

export function PrivacyChoices() {
  return (
    <button
      type="button"
      data-privacy-entry
      aria-controls={privacyDialogId}
      aria-haspopup="dialog"
      className="inline-flex min-h-12 items-center rounded-sm text-sm text-on-surface-variant underline underline-offset-4 transition-colors duration-150 hover:text-primary"
      onClick={(event) => {
        event.currentTarget.focus({ preventScroll: true });
        window.dispatchEvent(new Event(openPrivacyChoicesEvent));
      }}
    >
      Privacy choices
    </button>
  );
}
