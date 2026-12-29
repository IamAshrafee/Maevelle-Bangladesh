'use client';

import { useEffect, useState } from 'react';
import type { ShopperProfile } from '@maevelle/contracts';
import { TopProgressActivity } from '@/components/navigation/navigation-progress-store';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/notice';
import { ProfileSkeleton } from '../account-loading';
import { accountReadCache } from '../account-read-cache';
import { profilePath } from '../account-routes';
import { AccountSupportButton } from '../account-support-button';
import { isOrderSessionError } from '../orders/order-api';
import { ShopperAccountAccess } from '../shopper-account-access';
import { profileRequest } from './profile-api';
import { EmailSettings, PasswordSettings, ProfileDetails } from './profile-forms';
import { ProfileSessions } from './profile-sessions';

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
      <TopProgressActivity
        active={refreshing && Boolean(profile)}
        activeLabel="Checking your profile…"
      />
      <h1 className="mb-6 hidden font-serif text-headline-lg font-semibold text-on-surface lg:block">
        Profile &amp; Security
      </h1>
      {passwordUpdated && (
        <Notice className="mb-5" variant="success">
          Password changed. Your other sessions were signed out.
        </Notice>
      )}
      {!profile &&
        (failure ? (
          <Notice
            variant="danger"
            action={
              <Button
                size="sm"
                variant="outline"
                className="rounded-full"
                onClick={() => {
                  setFailure('');
                  setRefreshing(true);
                  setRetry((value) => value + 1);
                }}
              >
                Try again
              </Button>
            }
          >
            {failure}
          </Notice>
        ) : (
          <ProfileSkeleton label="Loading your profile…" />
        ))}
      {profile && (
        <div className="grid min-w-0 gap-8">
          {failure && (
            <Notice
              variant="danger"
              action={
                <Button
                  size="sm"
                  variant="outline"
                  className="rounded-full"
                  onClick={() => {
                    setFailure('');
                    setRefreshing(true);
                    setRetry((value) => value + 1);
                  }}
                >
                  Try again
                </Button>
              }
            >
              {failure}
            </Notice>
          )}
          <ProfileDetails
            key={`details-${profile.revision}`}
            partition={partition}
            profile={profile}
            onUpdated={(value) => {
              accountReadCache().invalidateKey('profile');
              accountReadCache().invalidateKey('overview');
              accountReadCache().write(partition, 'profile', value, accountReadCache().ticket());
              setProfile(value);
            }}
          />
          <EmailSettings
            key={`email-${profile.revision}`}
            partition={partition}
            profile={profile}
            onUpdated={(value) => {
              accountReadCache().invalidateKey('profile');
              accountReadCache().invalidateKey('overview');
              accountReadCache().write(partition, 'profile', value, accountReadCache().ticket());
              setProfile(value);
            }}
          />
          <PasswordSettings partition={partition} />
        </div>
      )}
      <div className="mt-8 border-t border-border-subtle pt-8">
        <ProfileSessions partition={partition} />
        <div className="mt-6 lg:hidden">
          <AccountSupportButton />
        </div>
      </div>
    </>
  );
}
