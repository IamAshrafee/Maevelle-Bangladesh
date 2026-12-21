'use client';

import { useCallback, type ReactNode } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { AccountLayout, type AccountSection } from './account-layout';
import { AccountChecking } from './account-checking';
import { useShopperAuthority } from '@/lib/auth/use-shopper-authority';

export function ShopperAccountAccess({
  title,
  purpose,
  path,
  section,
  children,
}: {
  title: string;
  purpose: string;
  path: string;
  section: AccountSection;
  children: (partition: string, recheck: () => void) => ReactNode;
}) {
  const { scope, check } = useShopperAuthority();
  const recheck = useCallback(() => {
    void check();
  }, [check]);
  if (scope.status === 'account')
    return (
      <AccountLayout section={section} key={scope.partition}>
        {children(scope.partition, recheck)}
      </AccountLayout>
    );
  if (scope.status === 'checking') return <AccountChecking section={section} title={title} />;
  return (
    <main className="mx-auto min-h-[65vh] max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
      <>
        <Link href="/account" className="inline-flex min-h-12 items-center text-primary underline">
          Your account
        </Link>
        <h1 className="mt-4 font-serif text-3xl font-semibold">{title}</h1>
        {scope.status === 'unavailable' ? (
          <div className="mt-5 space-y-3">
            <p role="alert">Your account could not be checked.</p>
            <Button onClick={() => void check()}>Try again</Button>
          </div>
        ) : (
          <div className="mt-5 space-y-3">
            <p>
              {scope.status === 'expired'
                ? `Your session expired. Sign in again to ${purpose}.`
                : `Sign in to ${purpose}.`}
            </p>
            <Link
              className="inline-flex min-h-12 items-center font-semibold text-primary underline"
              href={`/account?returnTo=${encodeURIComponent(path)}`}
            >
              Sign in
            </Link>
          </div>
        )}
      </>
    </main>
  );
}
