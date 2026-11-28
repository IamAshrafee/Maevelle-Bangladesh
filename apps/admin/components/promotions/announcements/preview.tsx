import type { AnnouncementCopy } from '@maevelle/contracts';
import { Smartphone, Monitor, Sparkles, X } from 'lucide-react';
import { Noto_Sans_Bengali, Plus_Jakarta_Sans } from 'next/font/google';
import { cn } from '@/lib/utils';

const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  display: 'swap',
  preload: false,
  variable: '--font-plus-jakarta',
});
const bengali = Noto_Sans_Bengali({
  subsets: ['bengali'],
  display: 'swap',
  preload: false,
  variable: '--font-noto-bengali',
});

export function AnnouncementPreview({ copy }: { copy: AnnouncementCopy }) {
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold">Storefront preview</h3>
      <div className="flex flex-col gap-3">
        <PreviewFrame label="Phone" icon={Smartphone} copy={copy} />
        <PreviewFrame label="Desktop" icon={Monitor} copy={copy} />
      </div>
    </div>
  );
}

function PreviewFrame({
  label,
  icon: Icon,
  copy,
}: {
  label: string;
  icon: typeof Smartphone;
  copy: AnnouncementCopy;
}) {
  return (
    <figure
      className={`min-w-0 overflow-hidden rounded-lg border border-border bg-card ${label === 'Phone' ? 'w-full max-w-[360px]' : ''}`}
    >
      <figcaption className="flex items-center gap-1.5 border-b border-border bg-muted px-2.5 py-2 text-xs text-muted-foreground">
        <Icon className="size-3.5" aria-hidden="true" />
        {label}
      </figcaption>
      <div
        className={cn(
          'grid min-h-11 grid-cols-[minmax(0,1fr)_auto] items-center bg-announcement-strip px-2 text-center font-announcement-strip text-announcement-strip font-medium text-announcement-strip-foreground',
          jakarta.variable,
          bengali.variable,
          label === 'Desktop' && 'px-4',
        )}
      >
        <div className="flex min-w-0 items-center justify-center gap-1.5 px-2 py-2">
          <Sparkles aria-hidden="true" className="size-[13px] shrink-0" />
          <span dir="auto" className="min-w-0 [overflow-wrap:anywhere]">
            {copy.text.trim() || 'Your announcement'}
            {copy.link?.label.trim() && (
              <>
                {' '}
                <span className="inline-flex min-h-6 items-center underline underline-offset-2">
                  {copy.link.label}
                </span>
              </>
            )}
          </span>
        </div>
        <span
          aria-hidden="true"
          className="inline-flex min-h-11 min-w-11 items-center justify-center"
        >
          <X className="size-3.5" />
        </span>
      </div>
      <div aria-hidden="true" className="h-4 border-t border-border bg-card" />
    </figure>
  );
}
