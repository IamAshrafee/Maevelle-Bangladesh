import type { ReactNode } from 'react';
import { Container } from '@/components/layout/container';
import { IntentPrefetchLink } from '@/components/navigation/intent-prefetch-link';
import { Breadcrumb, type BreadcrumbItemDef } from '@/components/ui/breadcrumb';
import { categoryPillClass } from '@/components/ui/chip';
import { cx } from '@/components/ui/classnames';

export type ContentNavLink = {
  readonly href: string;
  readonly label: string;
};

export const POLICY_NAV_LINKS: readonly ContentNavLink[] = [
  { href: '/policies/shipping', label: 'Shipping & Delivery' },
  { href: '/policies/returns', label: 'Returns & Refunds' },
  { href: '/policies/privacy', label: 'Privacy' },
  { href: '/policies/terms', label: 'Terms of Purchase' },
  { href: '/contact', label: 'Contact Us' },
];

export function ContentPageShell({
  activeHref,
  breadcrumbs,
  children,
  eyebrow,
  footerCallout,
  lead,
  navLabel = 'Information pages',
  navLinks,
  title,
}: {
  readonly activeHref?: string | undefined;
  readonly breadcrumbs?: readonly BreadcrumbItemDef[] | undefined;
  readonly children: ReactNode;
  readonly eyebrow?: string | undefined;
  readonly footerCallout?: ReactNode | undefined;
  readonly lead?: string | undefined;
  readonly navLabel?: string | undefined;
  readonly navLinks?: readonly ContentNavLink[] | undefined;
  readonly title: string;
}) {
  const hasNav = Boolean(navLinks && navLinks.length > 0);

  return (
    <main className="py-6 sm:py-10 md:py-14">
      <Container size={hasNav ? 'main' : 'narrow'}>
        <header
          className={cx(
            'space-y-2.5 pb-6 sm:pb-8',
            !hasNav && 'text-center',
            hasNav && 'max-w-2xl',
          )}
        >
          {breadcrumbs && breadcrumbs.length > 0 && (
            <Breadcrumb
              className={cx(!hasNav && 'mx-auto w-auto [&_ol]:justify-center')}
              items={[...breadcrumbs, { label: title }]}
            />
          )}
          {eyebrow && (
            <p className="text-label-sm font-semibold tracking-[0.14em] text-primary/85 uppercase">
              {eyebrow}
            </p>
          )}
          <h1 className="font-serif text-[2rem] leading-[1.12] font-semibold tracking-[-0.02em] text-on-surface wrap-anywhere sm:text-[2.5rem] md:text-[2.75rem]">
            {title}
          </h1>
          {lead && (
            <p className="text-body-md leading-relaxed text-on-surface-variant sm:text-body-lg">
              {lead}
            </p>
          )}
        </header>

        {/* Mobile/tablet horizontal pill navigation across sibling pages */}
        {hasNav && navLinks && (
          <nav
            aria-label={navLabel}
            className="-mx-gutter mb-6 flex items-center gap-2 overflow-x-auto overscroll-x-contain px-gutter py-1 no-scrollbar md:-mx-gutter-desktop md:px-gutter-desktop lg:hidden"
          >
            {navLinks.map((link) => {
              const active = activeHref === link.href;
              return (
                <IntentPrefetchLink
                  aria-current={active ? 'page' : undefined}
                  className={categoryPillClass({ active })}
                  href={link.href}
                  key={link.href}
                >
                  {link.label}
                </IntentPrefetchLink>
              );
            })}
          </nav>
        )}

        <div
          className={cx(
            hasNav && 'grid gap-8 lg:grid-cols-[13.5rem_minmax(0,1fr)] lg:gap-12',
          )}
        >
          {/* Desktop sticky side navigation */}
          {hasNav && navLinks && (
            <aside className="hidden lg:block">
              <nav aria-label={navLabel} className="sticky top-20 space-y-1">
                <p className="mb-2 px-3 text-label-sm font-semibold tracking-[0.12em] text-on-surface-variant uppercase">
                  Customer care
                </p>
                <ul className="space-y-1">
                  {navLinks.map((link) => {
                    const active = activeHref === link.href;
                    return (
                      <li key={link.href}>
                        <IntentPrefetchLink
                          aria-current={active ? 'page' : undefined}
                          className={cx(
                            'flex min-h-10 items-center rounded-full px-3.5 text-label-md transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
                            active
                              ? 'bg-primary font-semibold text-white'
                              : 'font-medium text-on-surface-variant hover:bg-surface-container-low hover:text-primary',
                          )}
                          href={link.href}
                        >
                          {link.label}
                        </IntentPrefetchLink>
                      </li>
                    );
                  })}
                </ul>
              </nav>
            </aside>
          )}

          <div className="min-w-0 max-w-2xl space-y-8">
            <article className="space-y-8">{children}</article>
            {footerCallout && (
              <div className="border-t border-border-subtle pt-6">{footerCallout}</div>
            )}
          </div>
        </div>
      </Container>
    </main>
  );
}

export function ContentSection({
  children,
  id,
  title,
}: {
  readonly children: ReactNode;
  readonly id?: string | undefined;
  readonly title: string;
}) {
  return (
    <section aria-labelledby={id} className="scroll-mt-24 space-y-2.5">
      <h2
        className="font-serif text-[1.375rem] leading-snug font-semibold text-on-surface sm:text-[1.5rem]"
        id={id}
      >
        {title}
      </h2>
      <div className="space-y-3 text-body-md leading-relaxed text-on-surface-variant sm:text-body-lg">
        {children}
      </div>
    </section>
  );
}
