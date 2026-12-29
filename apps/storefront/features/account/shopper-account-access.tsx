'use client';

import { useCallback, type ReactNode } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import {
  AccountLayout,
  useHasPersistentAccountFrame,
  type AccountSection,
} from './account-layout';
import { AccountChecking, AccountCheckingContent } from './account-checking';
import { useShopperAuthority } from '@/lib/auth/use-shopper-authority';

export function ShopperAccountAccess({
  title,
  purpose,
  path,
  section,
  checkingVariant,
  mobileBackHref,
  mobileBackLabel,
  mobileAction,
  children,
}: {
  title: string;
  purpose: string;
  path: string;
  section: AccountSection;
  checkingVariant?: 'order-detail' | undefined;
  mobileBackHref?: string | undefined;
  mobileBackLabel?: string | undefined;
  mobileAction?: ReactNode;
  children: (partition: string, recheck: () => void) => ReactNode;
}) {
  const { scope, check } = useShopperAuthority();
  const hasPersistentFrame = useHasPersistentAccountFrame();
  const recheck = useCallback(() => {
    void check();
  }, [check]);
  if (scope.status === 'account') {
    const content = children(scope.partition, recheck);
    return hasPersistentFrame ? (
      <>{content}</>
    ) : (
      <AccountLayout
        section={section}
        partition={scope.partition}
        mobileTitle={title}
        mobileBackHref={mobileBackHref}
        mobileBackLabel={mobileBackLabel}
        mobileAction={mobileAction}
        key={scope.partition}
      >
        {content}
      </AccountLayout>
    );
  }
  if (scope.status === 'checking') {
    return hasPersistentFrame ? (
      <AccountCheckingContent section={section} title={title} variant={checkingVariant} />
    ) : (
      <AccountChecking section={section} title={title} variant={checkingVariant} />
    );
  }
  return (
    <main className="mx-auto min-h-[65svh] max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
      <>
        <Link href="/account" className="inline-flex min-h-12 items-center text-primary underline">
          Your account
        </Link>
        <h1 className="mt-4 font-serif text-headline-lg-mobile font-semibold sm:text-headline-lg">
          {title}
        </h1>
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
