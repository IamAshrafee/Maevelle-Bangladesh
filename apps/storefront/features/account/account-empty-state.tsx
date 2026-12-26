import type { ReactNode } from 'react';
import { EmptyState } from '@/components/ui/state-panel';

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
    <EmptyState
      action={actions}
      className="border-dashed border-border"
      description={description}
      icon={icon}
      title={title}
      tone="neutral"
    />
  );
}
