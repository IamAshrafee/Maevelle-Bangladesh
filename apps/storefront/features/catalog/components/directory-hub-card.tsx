import { IntentPrefetchLink } from '@/components/navigation/intent-prefetch-link';
import { ArrowRightIcon } from '@/components/ui/icons';
import { InlineTokenSkeleton, Skeleton } from '@/components/ui/skeleton';
import { StorefrontImage } from '@/components/ui/storefront-image';
import { publicMediaPath } from '@/lib/media/url';
import { formatPieceCount } from './listing-layout';

export type DirectoryChildLink = {
  readonly href: string;
  readonly id: string;
  readonly label: string;
};

export type DirectoryHubCardProps = {
  readonly childLinks?: readonly DirectoryChildLink[];
  readonly count?: number | undefined;
  readonly description?: string | null | undefined;
  readonly eagerImage?: boolean;
  readonly href: string;
  readonly imageAlt?: string | null | undefined;
  readonly imageAssetId?: string | null | undefined;
  readonly imageVersion?: string | undefined;
  readonly title: string;
};

export const directoryHubGridClass =
  'grid min-w-0 grid-cols-1 gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-3 lg:gap-x-6 lg:gap-y-10';

export function DirectoryHubCard({
  childLinks,
  count,
  description,
  eagerImage = false,
  href,
  imageAlt,
  imageAssetId,
  imageVersion,
  title,
}: DirectoryHubCardProps) {
  const imageUrl = imageAssetId ? publicMediaPath(imageAssetId, 'card', imageVersion) : null;
  const monogram = title.trim().charAt(0).toUpperCase() || 'M';

  return (
    <article className="group relative flex h-full min-w-0 flex-col">
      {/* 4:3 visual media frame distinguishes browse hubs from 3:4 product cards. */}
      <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl bg-surface-container-low">
        {imageUrl ? (
          <StorefrontImage
            alt={imageAlt?.trim() || title}
            className="size-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
            priority={eagerImage}
            height={480}
            sizes="(min-width: 64rem) 380px, (min-width: 40rem) 46vw, 94vw"
            src={imageUrl}
            width={640}
            fallback={
              <div
                aria-hidden="true"
                className="flex size-full items-center justify-center bg-gradient-to-br from-surface-container-low via-surface-container to-surface-container-high"
              >
                <span className="font-serif text-[4.5rem] leading-none font-semibold text-primary/20 select-none">
                  {monogram}
                </span>
              </div>
            }
          />
        ) : (
          <div
            aria-hidden="true"
            className="flex size-full items-center justify-center bg-gradient-to-br from-surface-container-low via-surface-container to-surface-container-high"
          >
            <span className="font-serif text-[4.5rem] leading-none font-semibold text-primary/20 select-none transition-transform duration-300 ease-out group-hover:scale-105 motion-reduce:transition-none">
              {monogram}
            </span>
          </div>
        )}

        {count !== undefined && (
          <span className="absolute bottom-3 left-3 rounded-full bg-surface-container-lowest/92 px-2.5 py-1 text-[11px] font-semibold tabular-nums text-on-surface backdrop-blur-sm">
            {formatPieceCount(count)}
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col pt-3.5">
        <div className="flex items-start justify-between gap-3">
          <h2 className="min-w-0 font-serif text-[1.375rem] leading-snug font-semibold text-on-surface wrap-anywhere transition-colors duration-150 group-hover:text-primary">
            <IntentPrefetchLink
              className="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus after:absolute after:inset-0 after:rounded-2xl"
              href={href}
            >
              {title}
            </IntentPrefetchLink>
          </h2>
          <span
            aria-hidden="true"
            className="mt-1 inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-surface-container-low text-primary transition-[background-color,color,transform] duration-150 group-hover:translate-x-0.5 group-hover:bg-primary group-hover:text-white"
          >
            <ArrowRightIcon size={15} />
          </span>
        </div>

        {description && (
          <p className="mt-1 line-clamp-2 text-body-sm leading-relaxed text-on-surface-variant">
            {description}
          </p>
        )}

        {childLinks && childLinks.length > 0 && (
          <ul
            aria-label={`${title} subcategories`}
            className="relative z-10 mt-3 flex flex-wrap gap-1.5"
          >
            {childLinks.slice(0, 5).map((child) => (
              <li className="min-w-0" key={child.id}>
                <IntentPrefetchLink
                  className="inline-flex min-h-8 max-w-full items-center rounded-full bg-surface-container-low px-3 text-label-sm font-medium text-on-surface-variant wrap-anywhere transition-colors duration-150 hover:bg-surface-container hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus pointer-coarse:min-h-9"
                  href={child.href}
                >
                  <span>{child.label}</span>
                </IntentPrefetchLink>
              </li>
            ))}
            {childLinks.length > 5 && (
              <li>
                <span className="inline-flex min-h-8 items-center px-1.5 text-label-sm font-medium text-on-surface-variant/80 pointer-coarse:min-h-9">
                  +{childLinks.length - 5} more
                </span>
              </li>
            )}
          </ul>
        )}
      </div>
    </article>
  );
}

/**
 * 1:1 metric-matched directory hub skeleton matching `DirectoryHubCard`'s
 * `aspect-[4/3]` media frame, `font-serif text-[1.375rem] leading-snug` title box,
 * `size-8` arrow medallion, and `min-h-8` child link pills.
 */
export function DirectoryHubGridSkeleton({ count = 6 }: { readonly count?: number }) {
  return (
    <div aria-hidden="true" className={directoryHubGridClass}>
      {Array.from({ length: count }, (_, index) => (
        <div className="flex min-w-0 flex-col" key={index}>
          <Skeleton className="aspect-[4/3] w-full animate-none rounded-2xl" />
          <div className="flex flex-1 flex-col pt-3.5">
            <div className="flex items-start justify-between gap-3">
              <h2 className="min-w-0 font-serif text-[1.375rem] leading-snug font-semibold text-on-surface">
                <InlineTokenSkeleton preset="label" widthClassName="w-[14ch]" />
              </h2>
              <Skeleton variant="circular" className="mt-1 size-8 shrink-0 animate-none" />
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              <Skeleton variant="button" className="h-8 w-20 animate-none rounded-full" />
              <Skeleton variant="button" className="h-8 w-24 animate-none rounded-full" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
