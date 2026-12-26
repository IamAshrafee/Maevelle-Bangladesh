import type { ReactNode } from 'react';

export function AccountEmptyState({
  icon,
  title,
  description,
  actions,
}: {
  readonly icon: ReactNode;
  readonly title: string;
  readonly description: string;
  readonly actions?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-surface-container-lowest px-6 py-12 text-center">
      <div
        aria-hidden="true"
        className="mb-4 flex size-12 items-center justify-center rounded-full bg-surface-container-low text-on-surface-variant"
      >
        {icon}
      </div>
      <h2 className="font-serif text-headline-md font-semibold text-on-surface">{title}</h2>
      <p className="mt-1.5 max-w-sm text-body-sm text-on-surface-variant text-pretty">
        {description}
      </p>
      {actions && (
        <div className="mt-5 flex flex-wrap items-center justify-center gap-3">{actions}</div>
      )}
    </div>
  );
}
