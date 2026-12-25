import type { ComponentProps, ReactNode } from 'react';
import Link from 'next/link';

import { cx } from '@/components/ui/classnames';
import { ChevronRightIcon } from '@/components/ui/icons';
import { InlineTokenSkeleton } from '@/components/ui/inline-token-skeleton';

export interface BreadcrumbItemDef {
  readonly label: string;
  readonly href?: string;
  readonly current?: boolean;
  /** Renders a metric-matched inline token inside the segment while still resolving. */
  readonly loading?: boolean;
}

export interface BreadcrumbProps extends ComponentProps<'nav'> {
  readonly items?: readonly BreadcrumbItemDef[];
  readonly separator?: ReactNode;
  readonly children?: ReactNode;
}

/**
 * Single-line height-locked breadcrumb trail.
 *
 * Ancestor segments stay `shrink-0 whitespace-nowrap` while the final/current
 * segment truncates cleanly (`min-w-0 truncate`) so even very long product titles
 * on 360px–390px viewports never wrap to a second line and push the hero downward.
 */
export function Breadcrumb({
  items,
  separator = <ChevronRightIcon size={12} className="opacity-60" />,
  className,
  children,
  ...props
}: BreadcrumbProps) {
  return (
    <nav aria-label="Breadcrumb" className={cx('min-w-0 w-full', className)} {...props}>
      <ol className="flex min-h-[1.25rem] flex-nowrap items-center gap-1.5 overflow-hidden whitespace-nowrap text-[12px] font-normal leading-[1.25rem] text-on-surface-variant sm:text-[13px]">
        {items
          ? items.map((item, index) => {
              const isLast = index === items.length - 1;
              const isCurrent = item.current ?? isLast;
              return (
                <li
                  key={`${item.label}-${index}`}
                  className={cx(
                    'inline-flex items-center gap-1.5',
                    isCurrent ? 'min-w-0 flex-1' : 'shrink-0',
                  )}
                >
                  {index > 0 && (
                    <span
                      aria-hidden="true"
                      className="flex shrink-0 items-center text-outline-variant select-none"
                    >
                      {separator}
                    </span>
                  )}
                  {item.loading ? (
                    <span
                      aria-current={isCurrent ? 'page' : undefined}
                      className="inline-flex min-w-0 items-center font-medium text-on-surface"
                    >
                      <InlineTokenSkeleton
                        preset={isCurrent ? 'title' : 'label'}
                        srLabel={isCurrent ? 'Loading page title' : 'Loading section'}
                      />
                    </span>
                  ) : isCurrent || !item.href ? (
                    <span
                      aria-current="page"
                      className="min-w-0 truncate font-medium text-on-surface"
                      title={item.label}
                    >
                      {item.label}
                    </span>
                  ) : (
                    <Link
                      href={item.href}
                      className="shrink-0 whitespace-nowrap rounded-xs text-on-surface-variant press-link hover:text-primary focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-primary"
                    >
                      {item.label}
                    </Link>
                  )}
                </li>
              );
            })
          : children}
      </ol>
    </nav>
  );
}

export function BreadcrumbList({ className, ...props }: ComponentProps<'ol'>) {
  return (
    <ol
      className={cx(
        'flex min-h-[1.25rem] flex-nowrap items-center gap-1.5 overflow-hidden whitespace-nowrap text-[12px] font-normal leading-[1.25rem] text-on-surface-variant sm:text-[13px]',
        className,
      )}
      {...props}
    />
  );
}

export function BreadcrumbItem({ className, ...props }: ComponentProps<'li'>) {
  return <li className={cx('inline-flex min-w-0 items-center gap-1.5', className)} {...props} />;
}

export type BreadcrumbLinkProps = ComponentProps<typeof Link>;

export function BreadcrumbLink({ className, href, children, ...props }: BreadcrumbLinkProps) {
  return (
    <Link
      href={href}
      className={cx(
        'shrink-0 whitespace-nowrap rounded-xs text-on-surface-variant transition-colors duration-150 hover:text-primary focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-primary',
        className,
      )}
      {...props}
    >
      {children}
    </Link>
  );
}

export function BreadcrumbCurrent({ className, children, ...props }: ComponentProps<'span'>) {
  return (
    <span
      aria-current="page"
      className={cx('min-w-0 truncate font-medium text-on-surface', className)}
      {...props}
    >
      {children}
    </span>
  );
}

export function BreadcrumbSeparator({
  className,
  children = <ChevronRightIcon size={12} className="opacity-60" />,
  ...props
}: ComponentProps<'span'>) {
  return (
    <span
      aria-hidden="true"
      className={cx('shrink-0 text-outline-variant flex items-center select-none', className)}
      {...props}
    >
      {children}
    </span>
  );
}

Breadcrumb.List = BreadcrumbList;
Breadcrumb.Item = BreadcrumbItem;
Breadcrumb.Link = BreadcrumbLink;
Breadcrumb.Current = BreadcrumbCurrent;
Breadcrumb.Page = BreadcrumbCurrent;
Breadcrumb.Separator = BreadcrumbSeparator;
