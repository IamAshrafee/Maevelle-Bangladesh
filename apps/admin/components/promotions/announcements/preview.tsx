import type { AnnouncementCopy } from '@maevelle/contracts';
import { Smartphone, Monitor } from 'lucide-react';

export function AnnouncementPreview({ copy }: { copy: AnnouncementCopy }) {
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold">Storefront preview</h3>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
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
    <figure className="min-w-0 overflow-hidden rounded-lg border border-border bg-card">
      <figcaption className="flex items-center gap-1.5 border-b border-border bg-muted px-2.5 py-2 text-xs text-muted-foreground">
        <Icon className="size-3.5" aria-hidden="true" />
        {label}
      </figcaption>
      <div className="flex min-h-11 items-center justify-center bg-primary px-2.5 py-2 text-center text-xs font-medium text-primary-foreground">
        <span dir="auto" className="[overflow-wrap:anywhere]">
          {copy.text.trim() || 'Your announcement'}
          {copy.link?.label.trim() && (
            <>
              {' '}
              <span className="underline underline-offset-2">{copy.link.label}</span>
            </>
          )}
        </span>
      </div>
      <div aria-hidden="true" className="h-4 border-t border-border bg-card" />
    </figure>
  );
}
