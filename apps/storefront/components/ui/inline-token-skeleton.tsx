import type { ComponentProps } from 'react';
import { cx } from '@/components/ui/classnames';

export type InlineTokenPreset =
  | 'count'
  | 'count-phrase'
  | 'price'
  | 'price-sm'
  | 'date'
  | 'label'
  | 'title'
  | 'name'
  | 'sku';

const presetWidthClasses: Record<InlineTokenPreset, string> = {
  count: 'w-[3ch]',
  'count-phrase': 'w-[9ch]',
  price: 'w-[8ch]',
  'price-sm': 'w-[6ch]',
  date: 'w-[11ch]',
  label: 'w-[12ch]',
  title: 'w-[18ch]',
  name: 'w-[14ch]',
  sku: 'w-[10ch]',
};

export interface InlineTokenSkeletonProps extends ComponentProps<'span'> {
  /** Semantic `ch`-unit width preset matching typical resolved content length. */
  readonly preset?: InlineTokenPreset | undefined;
  /** Optional custom width class (e.g., `w-[15ch]` or `w-4/5`) overriding the preset. */
  readonly widthClassName?: string | undefined;
  /** Screen-reader label announced for the loading value (defaults to silent visual token). */
  readonly srLabel?: string | undefined;
}

/**
 * Value-only inline skeleton designed to sit **inside** the exact typography element
 * (`<p>`, `<span>`, `<h1>`, `<li>`, `<td>`, `<dd>`) that holds the real text.
 *
 * - Uses `h-[0.9em]` + `align-[-0.1em]` so the parent line box computes the exact same
 *   `line-height` before and after data arrives (0px vertical snap).
 * - Uses `ch`-based widths so adjacent labels and right-aligned columns stay calm.
 * - Uses `tabular-nums`-compatible proportions and respects `prefers-reduced-motion: reduce`.
 */
export function InlineTokenSkeleton({
  className,
  preset = 'label',
  widthClassName,
  srLabel,
  ...props
}: InlineTokenSkeletonProps) {
  return (
    <>
      <span
        aria-hidden="true"
        data-inline-token-skeleton={preset}
        className={cx(
          'inline-block h-[0.88em] max-w-full align-[-0.1em] rounded-[0.35em] bg-surface-container-high/75 animate-pulse motion-reduce:animate-none motion-reduce:bg-surface-container-high/60',
          widthClassName ?? presetWidthClasses[preset],
          className,
        )}
        {...props}
      />
      {srLabel ? <span className="sr-only">{srLabel}</span> : null}
    </>
  );
}

/**
 * Right-aligned numeric slot that guarantees `tabular-nums` and a stable minimum width
 * across loading skeletons and resolved prices/counts.
 */
export function NumericValueSlot({
  children,
  className,
  loading = false,
  minWidthClassName = 'min-w-[8ch]',
  preset = 'price',
  srLabel = 'Loading value',
}: {
  readonly children?: React.ReactNode;
  readonly className?: string | undefined;
  readonly loading?: boolean | undefined;
  readonly minWidthClassName?: string | undefined;
  readonly preset?: InlineTokenPreset | undefined;
  readonly srLabel?: string | undefined;
}) {
  return (
    <span
      className={cx(
        'inline-flex items-baseline justify-end text-right tabular-nums lining-nums',
        minWidthClassName,
        className,
      )}
    >
      {loading ? <InlineTokenSkeleton preset={preset} srLabel={srLabel} /> : children}
    </span>
  );
}
