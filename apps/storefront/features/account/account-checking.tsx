import { AccountLayout, type AccountSection } from './account-layout';
import {
  AccountOverviewSkeleton,
  AddressListSkeleton,
  OrderDetailSkeleton,
  OrderListSkeleton,
  ProfileSkeleton,
} from './account-loading';

/** Keep the public account frame stable with exact Chrome-First skeletons without rendering unverified private data. */
export function AccountChecking({
  section,
  title,
  variant,
}: {
  readonly section: AccountSection;
  readonly title: string;
  readonly variant?: 'order-detail' | undefined;
}) {
  return (
    <AccountLayout section={section} mobileTitle={title}>
      <div aria-busy="true" role="status">
        <p className="sr-only">Checking your session…</p>
        {variant !== 'order-detail' && (
          <h1 className="mb-5 font-serif text-headline-lg-mobile font-semibold text-on-surface sm:text-headline-lg">
            {title}
          </h1>
        )}
        {section === 'overview' && <AccountOverviewSkeleton label="Checking your session…" />}
        {section === 'orders' &&
          (variant === 'order-detail' ? (
            <OrderDetailSkeleton label="Checking your session…" />
          ) : (
            <OrderListSkeleton label="Checking your session…" />
          ))}
        {section === 'addresses' && <AddressListSkeleton label="Checking your session…" />}
        {section === 'profile' && <ProfileSkeleton label="Checking your session…" />}
      </div>
    </AccountLayout>
  );
}
