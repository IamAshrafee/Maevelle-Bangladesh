'use client';

import Link from 'next/link';
import { ChatCheckIcon, RotateCcwIcon, TruckIcon } from '@/components/ui/icons';
import { openStorefrontChat } from '@/features/chat/page-context';

export function ContactQuickCare({
  showLiveChatCta,
  showSelfServiceLinks,
}: {
  readonly showLiveChatCta: boolean;
  readonly showSelfServiceLinks: boolean;
}) {
  if (!showLiveChatCta && !showSelfServiceLinks) return null;

  return (
    <div className="mb-6 flex flex-wrap items-center gap-2.5 sm:mb-8">
      {showLiveChatCta && (
        <button
          className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-full border border-primary/30 bg-primary-fixed/25 px-4 text-label-md font-semibold text-primary transition-colors duration-150 hover:bg-primary-fixed/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          onClick={() => openStorefrontChat()}
          type="button"
        >
          <ChatCheckIcon aria-hidden="true" size={15} />
          <span>Live chat for quick help</span>
        </button>
      )}
      {showSelfServiceLinks && (
        <>
          <Link
            className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-border-subtle bg-surface px-4 text-label-md font-medium text-on-surface transition-colors duration-150 hover:border-primary/40 hover:text-primary"
            href="/orders/track"
          >
            <TruckIcon aria-hidden="true" size={15} className="text-on-surface-variant" />
            <span>Track order</span>
          </Link>
          <Link
            className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-border-subtle bg-surface px-4 text-label-md font-medium text-on-surface transition-colors duration-150 hover:border-primary/40 hover:text-primary"
            href="/policies/shipping"
          >
            <span>Shipping info</span>
          </Link>
          <Link
            className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-border-subtle bg-surface px-4 text-label-md font-medium text-on-surface transition-colors duration-150 hover:border-primary/40 hover:text-primary"
            href="/policies/returns"
          >
            <RotateCcwIcon aria-hidden="true" size={15} className="text-on-surface-variant" />
            <span>Returns &amp; exchanges</span>
          </Link>
        </>
      )}
    </div>
  );
}
