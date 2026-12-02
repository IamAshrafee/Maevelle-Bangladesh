import type { ReactNode } from 'react';
import Link from 'next/link';
import { cx } from '@/components/ui/classnames';
import { accountPath, addressesPath, ordersPath, profilePath } from './account-routes';

const sections = [
  { id: 'overview', label: 'Overview', href: accountPath },
  { id: 'orders', label: 'My Orders', href: ordersPath },
  { id: 'addresses', label: 'Saved Addresses', href: addressesPath },
  { id: 'profile', label: 'Profile & Security', href: profilePath },
] as const;

export type AccountSection = (typeof sections)[number]['id'];

export function AccountLayout({
  section,
  children,
}: {
  section: AccountSection;
  children: ReactNode;
}) {
  return (
    <main className="mx-auto min-h-[65vh] max-w-6xl px-4 py-7 sm:px-6 sm:py-12">
      <div className="grid gap-6 lg:grid-cols-[12rem_minmax(0,1fr)] lg:gap-10">
        <nav aria-label="Your account" className="min-w-0">
          <ul className="grid grid-cols-2 sm:grid-cols-4 border-b border-border lg:grid-cols-1 lg:gap-1 lg:border-b-0">
            {sections.map(({ id, label, href }) => (
              <li key={id} className="min-w-0">
                <Link
                  href={href}
                  aria-current={section === id ? 'location' : undefined}
                  className={cx(
                    'flex min-h-12 items-center justify-center border-b-2 px-2 text-center text-sm font-semibold focus-visible:outline-2 focus-visible:outline-focus sm:px-4 lg:justify-start lg:rounded-r-lg lg:border-b-0 lg:border-l-2 lg:text-start',
                    section === id
                      ? 'border-primary bg-primary-subtle text-primary'
                      : 'border-transparent text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface',
                  )}
                >
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="min-w-0">{children}</div>
      </div>
    </main>
  );
}
