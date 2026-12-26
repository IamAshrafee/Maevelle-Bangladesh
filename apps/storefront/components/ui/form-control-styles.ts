/**
 * Authoritative shared styling tokens for Maevelle storefront form controls.
 *
 * Calm, rounded, luxury-minimal surface hierarchy:
 * - Soft resting hairline (`border-border-subtle`) over elevated porcelain white
 * - Gentle border deepen on hover (`border-border-strong/70`)
 * - Soft berry focus halo (`border-primary` + `ring-3 ring-primary/10`)
 * - Explicit short property transitions (zero `transition-all`)
 * - Touch-safe >= 16px text on coarse pointers / mobile to prevent iOS auto-zoom
 */
export const formControlClassName =
  'w-full min-w-0 scroll-mt-28 scroll-mb-32 rounded-2xl border border-border-subtle bg-surface-container-lowest px-3.5 text-base leading-snug text-on-surface shadow-[0_1px_2px_rgb(30_27_25_/_2%)] transition-[background-color,border-color,box-shadow,color] duration-150 placeholder:text-on-surface-variant/50 hover:border-border-strong/70 focus:border-primary focus:ring-[3px] focus:ring-primary/10 focus:outline-none lg:text-body-sm pointer-coarse:text-base disabled:cursor-not-allowed disabled:bg-surface-container-low disabled:text-on-surface-variant/60 disabled:opacity-70 aria-invalid:border-error aria-invalid:focus:border-error aria-invalid:focus:ring-error/12 read-only:cursor-default read-only:bg-surface-container-low/65';

export const formControlErrorClassName =
  'border-error focus:border-error focus:ring-error/12';

export const formControlValidClassName =
  'border-success/55 focus:border-success focus:ring-success/12';

export const formControlGroupClassName =
  'flex w-full min-w-0 scroll-mt-28 scroll-mb-32 items-center border border-border-subtle bg-surface-container-lowest text-on-surface shadow-[0_1px_2px_rgb(30_27_25_/_2%)] transition-[background-color,border-color,box-shadow,opacity] duration-150 hover:border-border-strong/70 focus-within:border-primary focus-within:ring-[3px] focus-within:ring-primary/10';

export const formControlGroupErrorClassName =
  'border-error hover:border-error focus-within:border-error focus-within:ring-error/12';

export const formControlGroupValidClassName =
  'border-success/55 hover:border-success/75 focus-within:border-success focus-within:ring-success/12';
