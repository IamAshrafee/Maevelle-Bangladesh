import type { ReactNode } from 'react';

import { cx } from '@/components/ui/classnames';
import { AlertOctagonIcon, SparklesIcon } from '@/components/ui/icons';

export type StatePanelTone = 'neutral' | 'brand' | 'danger';

export type StatePanelProps = {
  action?: ReactNode;
  className?: string;
  compact?: boolean;
  description?: ReactNode;
  icon?: ReactNode;
  secondaryAction?: ReactNode;
  title: ReactNode;
  tone?: StatePanelTone;
};

const iconRingTone: Record<StatePanelTone, string> = {
  neutral: 'bg-surface-container-low text-on-surface-variant',
  brand: 'bg-primary-fixed/40 text-primary',
  danger: 'bg-error-container/60 text-error',
};

const containerTone: Record<StatePanelTone, string> = {
  neutral: 'border-border-subtle bg-surface-container-lowest',
  brand: 'border-primary/15 bg-primary-fixed/10',
  danger: 'border-error/25 bg-error-container/15',
};

function StatePanel({
  action,
  className,
  compact = false,
  description,
  icon,
  secondaryAction,
  title,
  tone = 'neutral',
}: StatePanelProps) {
  return (
    <div
      className={cx(
        'flex w-full flex-col items-center justify-center rounded-3xl border text-center',
        compact ? 'px-5 py-8 sm:px-6' : 'px-6 py-12 sm:px-10 sm:py-16',
        containerTone[tone],
        className,
      )}
      role={tone === 'danger' ? 'alert' : 'status'}
    >
      {icon ? (
        <div
          aria-hidden="true"
          className={cx(
            'mb-4 flex items-center justify-center rounded-full',
            compact ? 'size-11' : 'size-14',
            iconRingTone[tone],
          )}
        >
          {icon}
        </div>
      ) : null}

      <h3
        className={cx(
          'm-0 font-serif font-semibold text-on-surface text-balance',
          compact ? 'text-headline-sm' : 'text-headline-md sm:text-headline-lg-mobile',
        )}
      >
        {title}
      </h3>

      {description ? (
        <p className="m-0 mt-2 max-w-md text-body-sm leading-relaxed text-on-surface-variant text-pretty">
          {description}
        </p>
      ) : null}

      {action || secondaryAction ? (
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
          {action}
          {secondaryAction}
        </div>
      ) : null}
    </div>
  );
}

export function EmptyState({
  icon = <SparklesIcon size={22} />,
  tone = 'brand',
  ...props
}: StatePanelProps) {
  return <StatePanel icon={icon} tone={tone} {...props} />;
}

export function ErrorState({
  icon = <AlertOctagonIcon size={22} />,
  tone = 'danger',
  ...props
}: StatePanelProps) {
  return <StatePanel icon={icon} tone={tone} {...props} />;
}
