'use client';

import Link from 'next/link';

import { cx } from '@/components/ui/classnames';
import { ArrowUpIcon, ChatCheckIcon, MailIcon } from '@/components/ui/icons';
import { openStorefrontChat } from '@/features/chat/page-context';
import { PrivacyChoices } from './privacy-choices';

export type DesktopFooterProps = {
  className?: string | undefined;
  responsive?: boolean | undefined;
  storeName?: string | undefined;
};

const shopLinks = [
  { href: '/shop', label: 'All Pieces' },
  { href: '/new-arrivals', label: 'New Arrivals' },
  { href: '/collections', label: 'Collections' },
  { href: '/categories', label: 'Categories' },
  { href: '/sale', label: 'Sale' },
] as const;

const orderLinks = [
  { href: '/orders/track', label: 'Track Order' },
  { href: '/account/orders', label: 'My Orders' },
  { href: '/account', label: 'My Account' },
  { href: '/cart', label: 'Shopping Bag' },
  { href: '/contact', label: 'Contact Us' },
] as const;

const policyLinks = [
  { href: '/policies/shipping', label: 'Shipping & Delivery' },
  { href: '/policies/returns', label: 'Returns & Exchanges' },
  { href: '/policies/privacy', label: 'Privacy Policy' },
  { href: '/policies/terms', label: 'Terms of Use' },
] as const;

export function DesktopFooter({
  className,
  responsive = true,
  storeName = 'Maevelle',
}: DesktopFooterProps) {
  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <footer
      aria-label="Desktop site footer"
      className={cx(
        'border-t border-border-subtle bg-surface text-on-surface',
        responsive && 'hidden lg:block',
        className,
      )}
    >
      <div className="mx-auto max-w-7xl px-6 py-10 lg:px-8">
        {/* MAIN COMPACT 4-COLUMN GRID */}
        <div className="grid grid-cols-12 gap-8 pb-8">
          <div className="col-span-4 space-y-3 pr-6">
            <Link
              aria-label={`Shop ${storeName}`}
              className="group inline-flex flex-col select-none"
              href="/shop"
            >
              <span className="font-serif text-[1.5rem] leading-none font-semibold tracking-tight text-primary transition-colors duration-150 group-hover:text-primary-hover">
                {storeName}
              </span>
              <span className="mt-1 text-[9.5px] font-medium tracking-[0.28em] text-on-surface-variant/75 uppercase">
                Bangladesh
              </span>
            </Link>
            <p className="max-w-xs text-xs leading-relaxed text-on-surface-variant">
              Curated fashion, jewelry, and everyday pieces delivered across all 64 districts of
              Bangladesh.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => openStorefrontChat()}
                className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border border-border-subtle bg-surface-container-low/70 px-3.5 text-xs font-medium text-on-surface transition-colors duration-150 hover:border-primary/40 hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              >
                <ChatCheckIcon aria-hidden="true" size={14} className="text-primary" />
                <span>Need help? Live chat</span>
              </button>
              <Link
                href="/contact"
                className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border-subtle bg-surface-container-low/70 px-3.5 text-xs font-medium text-on-surface transition-colors duration-150 hover:border-primary/40 hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              >
                <MailIcon aria-hidden="true" size={14} className="text-primary" />
                <span>Contact us</span>
              </Link>
            </div>
          </div>

          <nav aria-label="Shop links" className="col-span-2 space-y-2.5">
            <h2 className="text-[11px] font-semibold tracking-[0.14em] text-on-surface uppercase">
              Shop
            </h2>
            <ul className="space-y-1.5 text-xs text-on-surface-variant">
              {shopLinks.map((item) => (
                <li key={item.href}>
                  <Link
                    className="inline-block py-0.5 press-link hover:text-primary"
                    href={item.href}
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <nav aria-label="Order links" className="col-span-3 space-y-2.5">
            <h2 className="text-[11px] font-semibold tracking-[0.14em] text-on-surface uppercase">
              Orders
            </h2>
            <ul className="space-y-1.5 text-xs text-on-surface-variant">
              {orderLinks.map((item) => (
                <li key={item.href}>
                  <Link
                    className="inline-block py-0.5 press-link hover:text-primary"
                    href={item.href}
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <nav aria-label="Legal policies" className="col-span-3 space-y-2.5">
            <h2 className="text-[11px] font-semibold tracking-[0.14em] text-on-surface uppercase">
              Policies
            </h2>
            <ul className="space-y-1.5 text-xs text-on-surface-variant">
              {policyLinks.map((item) => (
                <li key={item.href}>
                  <Link
                    className="inline-block py-0.5 press-link hover:text-primary"
                    href={item.href}
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>

        {/* BOTTOM HAIRLINE BAR */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-border-subtle pt-5 text-xs text-on-surface-variant">
          <div className="flex items-center gap-2.5">
            <span>
              © {new Date().getFullYear()} {storeName} Bangladesh
            </span>
            <span aria-hidden="true" className="text-border">
              ·
            </span>
            <span className="text-[11px] text-on-surface-variant/80">৳ BDT</span>
          </div>

          <div
            aria-label="Accepted payment methods"
            className="flex items-center gap-1.5 text-[11px]"
          >
            <span className="rounded-full border border-border-subtle bg-surface-container-low px-2.5 py-0.5 text-on-surface-variant">
              Cash on Delivery
            </span>
            <span className="rounded-full border border-border-subtle bg-surface-container-low px-2.5 py-0.5 font-medium text-primary">
              bKash
            </span>
            <span className="rounded-full border border-border-subtle bg-surface-container-low px-2.5 py-0.5 font-medium text-on-surface-variant">
              Nagad
            </span>
          </div>

          <div className="flex items-center gap-4">
            <PrivacyChoices className="min-h-8" />
            <span aria-hidden="true" className="h-3 w-px bg-border" />
            <button
              aria-label="Scroll back to top of page"
              className="group inline-flex min-h-8 cursor-pointer items-center gap-1 text-xs font-medium text-on-surface-variant transition-colors duration-150 hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              onClick={scrollToTop}
              type="button"
            >
              <span>Top</span>
              <ArrowUpIcon
                className="transition-transform duration-150 group-hover:-translate-y-0.5"
                size={12}
              />
            </button>
          </div>
        </div>
      </div>
    </footer>
  );
}
