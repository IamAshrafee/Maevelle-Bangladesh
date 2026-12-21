'use client';

import { useEffect, useState } from 'react';
import type { ShopperProfile } from '@maevelle/contracts';
import { AccountSupportButton } from '../account-support-button';
import { AccountLoading } from '../account-loading';
import { accountReadCache } from '../account-read-cache';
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
  const [profile, setProfile] = useState<ShopperProfile | undefined>(() =>
    accountReadCache().read<ShopperProfile>(partition, 'profile'),
  );
  const [refreshing, setRefreshing] = useState(true);
  const [failure, setFailure] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    const ticket = accountReadCache().ticket();
    void profileRequest<ShopperProfile>(partition, '', { signal: abort.signal })
      .then((data) => {
        if (!abort.signal.aborted) {
          accountReadCache().write(partition, 'profile', data, ticket);
          setProfile(data);
        }
      })
      .catch((error: unknown) => {
        if (abort.signal.aborted) return;
        if (isOrderSessionError(error)) recheck();
        else setFailure('Your profile could not be loaded.');
      })
      .finally(() => {
        if (!abort.signal.aborted) setRefreshing(false);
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
                setRefreshing(true);
                setRetry((value) => value + 1);
              }}
            >
              Try again
            </Button>
          </div>
        ) : (
          <AccountLoading label="Loading your profile…" />
        ))}
      {profile && (
        <>
          {refreshing && (
            <p role="status" className="mb-4 text-sm">
              Checking your profile…
            </p>
          )}
          {failure && (
            <div role="alert" className="mb-4">
              <p>{failure}</p>
              <Button
                variant="outline"
                onClick={() => {
                  setFailure('');
                  setRefreshing(true);
                  setRetry((value) => value + 1);
                }}
              >
                Try again
              </Button>
            </div>
          )}
          <fieldset disabled={refreshing || Boolean(failure)} className="grid min-w-0 gap-4">
            <ProfileDetails
              key={profile.revision}
              partition={partition}
              profile={profile}
              onUpdated={(value) => {
                accountReadCache().invalidate();
                setProfile(value);
              }}
            />
            <EmailSettings
              key={profile.revision}
              partition={partition}
              profile={profile}
              onUpdated={(value) => {
                accountReadCache().invalidate();
                setProfile(value);
              }}
            />
            <PasswordSettings partition={partition} />
          </fieldset>
        </>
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
