import type { Metadata } from 'next';
import { EmailChangeConfirmation } from '@/features/account/profile/email-change-confirmation';
import { profileConfirmationHref } from '@/features/account/account-routes';

export const metadata: Metadata = {
  title: 'Confirm email change',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ request?: string }>;
}) {
  const { request } = await searchParams;
  return (
    <EmailChangeConfirmation requestId={profileConfirmationHref(request) ? request : undefined} />
  );
}
