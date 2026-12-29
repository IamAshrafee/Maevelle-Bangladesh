'use client';

import Link from 'next/link';

import { cx } from '@/components/ui/classnames';
import { ArrowUpIcon, ChatCheckIcon } from '@/components/ui/icons';
import { openStorefrontChat } from '@/features/chat/page-context';
import { PrivacyChoices } from './privacy-choices';

export type MobileFooterProps = {
  className?: string | undefined;
  responsive?: boolean | undefined;
  storeName?: string | undefined;
};

const mobileShopLinks = [
  { href: '/shop', label: 'All Pieces' },
  { href: '/new-arrivals', label: 'New Arrivals' },
  { href: '/collections', label: 'Collections' },
  { href: '/sale', label: 'Sale' },
] as const;

const mobileCareLinks = [
  { href: '/orders/track', label: 'Track Order' },
  { href: '/account/orders', label: 'My Orders' },
  { href: '/contact', label: 'Contact Us' },
  { href: '/policies/shipping', label: 'Shipping' },
  { href: '/policies/returns', label: 'Returns' },
] as const;

const tabletPolicyLinks = [
  { href: '/policies/shipping', label: 'Shipping & Delivery' },
  { href: '/policies/returns', label: 'Returns & Exchanges' },
  { href: '/policies/privacy', label: 'Privacy Policy' },
  { href: '/policies/terms', label: 'Terms of Use' },
] as const;

export function MobileFooter({
  className,
  responsive = true,
  storeName = 'Maevelle',
}: MobileFooterProps) {
  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <footer
      aria-label="Mobile and tablet site footer"
      className={cx(
        'border-t border-border-subtle bg-surface text-on-surface',
        'px-4 pt-6 pb-6 sm:px-6 sm:py-8',
        responsive && 'lg:hidden',
        className,
      )}
    >
      <div className="mx-auto max-w-md space-y-5 sm:max-w-3xl">
        {/* MOBILE VIEW (< 640px): COMPACT, THUMB-FRIENDLY, LUXURY */}
        <div className="space-y-5 sm:hidden">
          {/* Top bar: Brand left, Back to top pill right */}
          <div className="flex items-start justify-between gap-3">
            <Link
              aria-label={`Shop ${storeName}`}
              className="inline-flex flex-col select-none"
              href="/shop"
            >
              <span className="font-serif text-[1.4375rem] leading-none font-semibold tracking-tight text-primary">
                {storeName}
              </span>
              <span className="mt-1 text-[9px] font-medium tracking-[0.26em] text-on-surface-variant/75 uppercase">
                Bangladesh
              </span>
            </Link>

            <button
              aria-label="Scroll back to top of page"
              className="inline-flex min-h-9 shrink-0 cursor-pointer select-none items-center gap-1 rounded-full border border-border-subtle bg-surface-container-low/80 px-3.5 text-caption font-medium text-on-surface-variant press-chip hover:border-primary/40 hover:text-primary"
              onClick={scrollToTop}
              type="button"
            >
              <span>Top</span>
              <ArrowUpIcon aria-hidden="true" size={12} />
            </button>
          </div>

          <p className="text-caption leading-relaxed text-on-surface-variant">
            Curated fashion, jewelry, and everyday pieces delivered across Bangladesh.
          </p>

          {/* Clean 2-column organized link grid (no messy dot wrapping) */}
          <div className="grid grid-cols-2 gap-6 border-y border-border-subtle py-4">
            <nav aria-label="Shop links" className="space-y-1.5">
              <h2 className="text-[11px] font-semibold tracking-[0.14em] text-on-surface uppercase">
                Shop
              </h2>
              <ul className="space-y-0.5 text-body-sm text-on-surface-variant">
                {mobileShopLinks.map((item) => (
                  <li key={item.href}>
                    <Link
                      className="flex min-h-9 items-center press-link hover:text-primary"
                      href={item.href}
                    >
                      {item.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>

            <nav aria-label="Customer care links" className="space-y-1.5">
              <h2 className="text-[11px] font-semibold tracking-[0.14em] text-on-surface uppercase">
                Care
              </h2>
              <ul className="space-y-0.5 text-body-sm text-on-surface-variant">
                {mobileCareLinks.map((item) => (
                  <li key={item.href}>
                    <Link
                      className="flex min-h-9 items-center press-link hover:text-primary"
                      href={item.href}
                    >
                      {item.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          </div>

          {/* Honest payments + real Live chat */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              aria-label="Accepted payment methods"
              className="flex flex-wrap items-center gap-1.5 text-[11px]"
            >
              <span className="rounded-full border border-border-subtle bg-surface-container-low px-2.5 py-0.5 text-on-surface-variant">
                COD
              </span>
              <span className="rounded-full border border-border-subtle bg-surface-container-low px-2.5 py-0.5 font-medium text-primary">
                bKash
              </span>
              <span className="rounded-full border border-border-subtle bg-surface-container-low px-2.5 py-0.5 font-medium text-on-surface-variant">
                Nagad
              </span>
            </div>

            <button
              type="button"
              onClick={() => openStorefrontChat()}
              className="inline-flex min-h-9 cursor-pointer select-none items-center gap-1.5 rounded-full border border-border-subtle bg-surface-container-low/70 px-3 text-caption font-medium text-on-surface press-chip hover:border-primary/40 hover:text-primary"
            >
              <ChatCheckIcon aria-hidden="true" size={13} className="text-primary" />
              <span>Live chat</span>
            </button>
          </div>

          {/* Legal + copyright */}
          <div className="space-y-1.5 pt-1 text-caption text-on-surface-variant/85">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <Link
                className="inline-flex min-h-8 items-center transition-colors hover:text-primary"
                href="/policies/privacy"
              >
                Privacy
              </Link>
              <span aria-hidden="true" className="text-border">
                ·
              </span>
              <Link
                className="inline-flex min-h-8 items-center transition-colors hover:text-primary"
                href="/policies/terms"
              >
                Terms
              </Link>
              <span aria-hidden="true" className="text-border">
                ·
              </span>
              <PrivacyChoices className="min-h-8" />
            </div>
            <p className="text-[11px] text-on-surface-variant/75">
              © {new Date().getFullYear()} {storeName} Bangladesh · ৳ BDT
            </p>
          </div>
        </div>

        {/* TABLET VIEW (640px – 1023px): CLEAN 3-COLUMN SPREAD */}
        <div className="hidden gap-8 pb-2 sm:grid sm:grid-cols-3">
          <div className="space-y-2.5">
            <Link
              aria-label={`Shop ${storeName}`}
              className="inline-flex flex-col select-none"
              href="/shop"
            >
              <span className="font-serif text-[1.375rem] leading-none font-semibold text-primary">
                {storeName}
              </span>
              <span className="mt-1 text-[9px] font-medium tracking-[0.26em] text-on-surface-variant/75 uppercase">
                Bangladesh
              </span>
            </Link>
            <p className="text-xs leading-relaxed text-on-surface-variant">
              Curated fashion, jewelry, and everyday pieces delivered across Bangladesh.
            </p>
            <button
              type="button"
              onClick={() => openStorefrontChat()}
              className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border border-border-subtle bg-surface-container-low/70 px-3 text-xs font-medium text-on-surface transition-colors hover:border-primary/40 hover:text-primary"
            >
              <ChatCheckIcon aria-hidden="true" size={13} className="text-primary" />
              <span>Live chat</span>
            </button>
          </div>

          <nav aria-label="Shop and orders links" className="space-y-2">
            <h2 className="text-[11px] font-semibold tracking-[0.14em] text-on-surface uppercase">
              Shop &amp; Orders
            </h2>
            <ul className="space-y-1 text-xs text-on-surface-variant">
              {mobileShopLinks.map((item) => (
                <li key={item.href}>
                  <Link
                    className="inline-flex min-h-8 items-center transition-colors hover:text-primary"
                    href={item.href}
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
              <li>
                <Link
                  className="inline-flex min-h-8 items-center transition-colors hover:text-primary"
                  href="/orders/track"
                >
                  Track Order
                </Link>
              </li>
              <li>
                <Link
                  className="inline-flex min-h-8 items-center transition-colors hover:text-primary"
                  href="/contact"
                >
                  Contact Us
                </Link>
              </li>
            </ul>
          </nav>

          <nav aria-label="Policy links" className="space-y-2">
            <h2 className="text-[11px] font-semibold tracking-[0.14em] text-on-surface uppercase">
              Policies
            </h2>
            <ul className="space-y-1 text-xs text-on-surface-variant">
              {tabletPolicyLinks.map((item) => (
                <li key={item.href}>
                  <Link
                    className="inline-flex min-h-8 items-center transition-colors hover:text-primary"
                    href={item.href}
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>

        {/* TABLET BOTTOM BAR */}
        <div className="hidden min-w-0 flex-wrap items-center justify-between gap-3 border-t border-border-subtle pt-4 text-xs text-on-surface-variant sm:flex">
          <div className="flex items-center gap-2">
            <span>
              © {new Date().getFullYear()} {storeName} Bangladesh
            </span>
            <span aria-hidden="true" className="text-border">
              ·
            </span>
            <span className="text-[11px]">৳ BDT</span>
          </div>

          <div
            aria-label="Accepted payment methods"
            className="flex items-center gap-1.5 text-[11px]"
          >
            <span className="rounded-full border border-border-subtle bg-surface-container-low px-2 py-0.5">
              COD
            </span>
            <span className="rounded-full border border-border-subtle bg-surface-container-low px-2 py-0.5 font-medium text-primary">
              bKash
            </span>
            <span className="rounded-full border border-border-subtle bg-surface-container-low px-2 py-0.5 font-medium">
              Nagad
            </span>
          </div>

          <div className="flex items-center gap-3">
            <PrivacyChoices className="min-h-8" />
            <span aria-hidden="true" className="h-3 w-px bg-border" />
            <button
              aria-label="Scroll back to top of page"
              className="inline-flex min-h-8 cursor-pointer items-center gap-1 text-xs font-medium text-on-surface-variant transition-colors hover:text-primary"
              onClick={scrollToTop}
              type="button"
            >
              <span>Top</span>
              <ArrowUpIcon aria-hidden="true" size={12} />
            </button>
          </div>
        </div>
      </div>
    </footer>
  );
}
