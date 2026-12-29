import type { Metadata } from 'next';
import { safeAccountReturn } from '@/features/account/account-routes';
import { storefrontSeoPolicy } from '@/lib/seo/route-policy';
import { ShopperAccount } from '@/features/account/shopper-account';

export const metadata: Metadata = {
  title: 'Your account',
  description: 'Manage your Maevelle sign-in and account access.',
  robots: {
    index: storefrontSeoPolicy.SHOPPER_ACCOUNT.index,
    follow: storefrontSeoPolicy.SHOPPER_ACCOUNT.follow,
  },
  referrer: 'no-referrer',
};

export default async function AccountPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; returnTo?: string; notice?: string }>;
}) {
  const { view, returnTo, notice } = await searchParams;
  return (
    <ShopperAccount
      returnTo={safeAccountReturn(returnTo)}
      notice={
        notice === 'email-verified'
          ? 'Email verified. Sign in to continue.'
          : notice === 'email-changed'
            ? 'Email changed. Sign in with your new email address.'
            : notice === 'password-changed'
              ? 'Password changed. Sign in with your new password.'
              : undefined
      }
      initialMode={
        view === 'register' || view === 'forgot' || view === 'verification' ? view : 'sign-in'
      }
    />
  );
}
