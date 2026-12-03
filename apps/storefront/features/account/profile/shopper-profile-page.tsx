'use client';

import { useEffect, useState } from 'react';
import type { ShopperProfile } from '@maevelle/contracts';
import { AccountSupportButton } from '../account-support-button';
import { Button } from '@/components/ui/button';
import { isOrderSessionError } from '../orders/order-api';
import { ShopperAccountAccess } from '../shopper-account-access';
import { profilePath } from '../account-routes';
import { EmailSettings, PasswordSettings, ProfileDetails } from './profile-forms';
import { ProfileSessions } from './profile-sessions';
import { profileRequest } from './profile-api';

export const profileCard =
  'min-w-0 rounded-2xl border border-border bg-surface-container-lowest p-5 sm:p-6';

export function ShopperProfilePage({ passwordUpdated }: { passwordUpdated: boolean }) {
  return (
    <ShopperAccountAccess
      title="Profile & Security"
      purpose="manage your account"
      path={profilePath}
      section="profile"
    >
      {(partition, recheck) => (
        <ProfileContent partition={partition} passwordUpdated={passwordUpdated} recheck={recheck} />
      )}
    </ShopperAccountAccess>
  );
}

function ProfileContent({
  partition,
  passwordUpdated,
  recheck,
}: {
  partition: string;
  passwordUpdated: boolean;
  recheck: () => void;
}) {
  const [profile, setProfile] = useState<ShopperProfile>();
  const [failure, setFailure] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    void profileRequest<ShopperProfile>(partition, '', { signal: abort.signal })
      .then((data) => {
        if (!abort.signal.aborted) setProfile(data);
      })
      .catch((error: unknown) => {
        if (abort.signal.aborted) return;
        if (isOrderSessionError(error)) recheck();
        else setFailure('Your profile could not be loaded.');
      });
    return () => abort.abort();
  }, [partition, recheck, retry]);

  return (
    <>
      <h1 className="mb-5 font-serif text-4xl font-semibold">Profile &amp; Security</h1>
      {passwordUpdated && (
        <p className="mb-4 rounded-lg bg-primary-subtle p-3" role="status">
          Password changed. Your other sessions were signed out.
        </p>
      )}
      {!profile &&
        (failure ? (
          <div role="alert" className={profileCard}>
            <p>{failure}</p>
            <Button
              className="mt-3"
              onClick={() => {
                setFailure('');
                setRetry((value) => value + 1);
              }}
            >
              Try again
            </Button>
          </div>
        ) : (
          <p role="status">Loading your profile…</p>
        ))}
      {profile && (
        <div className="grid gap-4">
          <ProfileDetails partition={partition} profile={profile} onUpdated={setProfile} />
          <EmailSettings partition={partition} profile={profile} onUpdated={setProfile} />
          <PasswordSettings partition={partition} />
        </div>
      )}
      <div className="mt-4">
        <ProfileSessions partition={partition} />
        <div className="mt-4">
          <AccountSupportButton />
        </div>
      </div>
    </>
  );
}
