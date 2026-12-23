import type { ReactNode } from 'react';
import { Container } from '@/components/layout/container';
import { cx } from '@/components/ui/classnames';

export type StateCardTone = 'brand' | 'success' | 'warning' | 'danger' | 'neutral';

const iconTones: Record<StateCardTone, string> = {
  brand: 'bg-surface-container-lowest text-primary shadow-raised',
  success: 'bg-success-subtle text-success',
  warning: 'bg-warning-subtle text-warning',
  danger: 'bg-danger-subtle text-danger',
  neutral: 'bg-surface-container-lowest text-on-surface-variant shadow-raised',
};

export function StatePageCard({
  actions,
  as: Wrapper = 'main',
  children,
  description,
  eyebrow,
  icon,
  meta,
  title,
  tone = 'brand',
}: {
  readonly actions?: ReactNode | undefined;
  readonly as?: 'main' | 'div' | undefined;
  readonly children?: ReactNode | undefined;
  readonly description?: ReactNode | undefined;
  readonly eyebrow?: string | undefined;
  readonly icon?: ReactNode | undefined;
  readonly meta?: ReactNode | undefined;
  readonly title: string;
  readonly tone?: StateCardTone | undefined;
}) {
  return (
    <Wrapper className="py-12 sm:py-20">
      <Container size="narrow">
        <section className="mx-auto flex max-w-lg flex-col items-center space-y-5 rounded-3xl bg-surface-container-low/80 px-6 py-10 text-center sm:px-10 sm:py-14">
          {icon && (
            <span
              aria-hidden="true"
              className={cx(
                'flex size-14 items-center justify-center rounded-full',
                iconTones[tone],
              )}
            >
              {icon}
            </span>
          )}

          <div className="space-y-2">
            {eyebrow && (
              <p className="text-label-sm font-semibold tracking-[0.14em] text-primary/85 uppercase">
                {eyebrow}
              </p>
            )}
            <h1 className="font-serif text-[1.75rem] leading-[1.15] font-semibold tracking-[-0.02em] text-on-surface wrap-anywhere sm:text-[2.125rem]">
              {title}
            </h1>
            {description && (
              <p className="text-body-md leading-relaxed text-on-surface-variant">{description}</p>
            )}
            {meta && <div className="pt-1 text-caption text-on-surface-variant">{meta}</div>}
          </div>

          {children}

          {actions && (
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">{actions}</div>
          )}
        </section>
      </Container>
    </Wrapper>
  );
}
