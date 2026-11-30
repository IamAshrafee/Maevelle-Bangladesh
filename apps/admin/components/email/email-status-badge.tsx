'use client';

import {
  CheckCircle2,
  Clock,
  ClockAlert,
  XCircle,
  Undo2,
  ShieldAlert,
  Ban,
  MailX,
  Hand,
  MinusCircle,
  RefreshCw,
  Send,
  Eye,
} from 'lucide-react';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { statusExplanations, type EmailNotificationStatus } from './email-types';

interface EmailStatusBadgeProps {
  readonly status: string;
  readonly className?: string;
  readonly showTooltip?: boolean;
  readonly size?: 'sm' | 'default';
}

interface StatusItemConfig {
  label: string;
  icon: typeof CheckCircle2;
  classes: string;
  iconClasses?: string;
}

const statusConfig: Record<string, StatusItemConfig> = {
  DELIVERED: {
    label: 'Delivered',
    icon: CheckCircle2,
    classes:
      'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 dark:border-emerald-500/20',
  },
  SENT: {
    label: 'Accepted by Provider',
    icon: Send,
    classes:
      'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-400 dark:border-sky-500/20',
  },
  ACCEPTED: {
    label: 'Accepted by Provider',
    icon: Send,
    classes:
      'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-400 dark:border-sky-500/20',
  },
  QUEUED: {
    label: 'Queued',
    icon: Clock,
    classes:
      'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400 dark:border-amber-500/20',
  },
  PROCESSING: {
    label: 'Processing',
    icon: RefreshCw,
    classes:
      'border-primary/30 bg-primary-subtle text-primary dark:text-primary dark:border-primary/25',
    iconClasses: 'animate-spin',
  },
  DELIVERY_DELAYED: {
    label: 'Delivery Delayed',
    icon: ClockAlert,
    classes:
      'border-amber-600/30 bg-amber-600/10 text-amber-800 dark:text-amber-300 dark:border-amber-600/20',
  },
  FAILED: {
    label: 'Failed',
    icon: XCircle,
    classes:
      'border-destructive/30 bg-destructive/10 text-destructive dark:text-destructive dark:border-destructive/20',
  },
  REJECTED: {
    label: 'Rejected',
    icon: XCircle,
    classes:
      'border-destructive/30 bg-destructive/10 text-destructive dark:text-destructive dark:border-destructive/20',
  },
  BOUNCED: {
    label: 'Bounced',
    icon: Undo2,
    classes:
      'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-400 dark:border-rose-500/20',
  },
  COMPLAINED: {
    label: 'Spam Complaint',
    icon: ShieldAlert,
    classes:
      'border-purple-500/30 bg-purple-500/10 text-purple-700 dark:text-purple-400 dark:border-purple-500/20',
  },
  SUPPRESSED: {
    label: 'Suppressed',
    icon: Ban,
    classes: 'border-border bg-muted text-muted-foreground',
  },
  SKIPPED_NO_EMAIL: {
    label: 'No Email (Skipped)',
    icon: MailX,
    classes: 'border-border bg-muted/60 text-muted-foreground',
  },
  PENDING_MANUAL: {
    label: 'Manual Pending',
    icon: Hand,
    classes:
      'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400 dark:border-amber-500/20',
  },
  NOT_APPLICABLE: {
    label: 'Not Applicable',
    icon: MinusCircle,
    classes: 'border-border bg-muted/60 text-muted-foreground',
  },
  READ: {
    label: 'Read',
    icon: Eye,
    classes: 'border-border bg-muted text-foreground',
  },
};

export function EmailStatusBadge({
  status,
  className,
  showTooltip = true,
  size = 'default',
}: EmailStatusBadgeProps) {
  const normalized = (status || '').toUpperCase();
  const config = statusConfig[normalized] ?? {
    label: (status || 'UNKNOWN').replaceAll('_', ' '),
    icon: Clock,
    classes: 'border-border bg-muted/50 text-foreground',
  };

  const explanation =
    statusExplanations[normalized as EmailNotificationStatus] ?? 'Email delivery status.';
  const Icon = config.icon;

  const isSmall = size === 'sm';
  const badgeElement = (
    <span
      className={cn(
        'inline-flex items-center rounded-full border font-medium tracking-tight select-none transition-colors duration-150',
        isSmall ? 'gap-1 px-2 py-0.5 text-[10px]' : 'gap-1.5 px-2.5 py-0.5 text-xs',
        config.classes,
        className,
      )}
      role="status"
      aria-label={`Status: ${config.label}`}
    >
      <Icon
        className={cn(isSmall ? 'size-3 shrink-0' : 'size-3.5 shrink-0', config.iconClasses)}
        aria-hidden="true"
      />
      <span className="whitespace-nowrap">{config.label}</span>
    </span>
  );

  if (!showTooltip) return badgeElement;

  return (
    <TooltipProvider delay={150}>
      <Tooltip>
        <TooltipTrigger render={<span className="inline-block cursor-help">{badgeElement}</span>} />
        <TooltipContent side="top" className="max-w-xs text-xs">
          <p className="font-semibold text-foreground">{config.label}</p>
          <p className="text-muted-foreground mt-0.5 leading-snug">{explanation}</p>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
