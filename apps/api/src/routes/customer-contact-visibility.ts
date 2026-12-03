import type { CustomerDetailView } from '@maevelle/database/customers';

export function maskCustomerPhone(value: string | null | undefined): string | null {
  return value ? '••••' + value.slice(-4) : null;
}

export function maskCustomerEmail(value: string | null | undefined): string | null {
  if (!value) return null;
  const [local = '', domain = ''] = value.split('@');
  return `${local.slice(0, 1) || '•'}•••@${domain || '•••'}`;
}

export function maskCustomerDetail(detail: CustomerDetailView): CustomerDetailView {
  const account = detail.account;
  return {
    ...detail,
    primaryEmail: maskCustomerEmail(detail.primaryEmail),
    primaryPhone: maskCustomerPhone(detail.primaryPhone),
    phones: detail.phones.map((phone) => ({
      ...phone,
      phone: maskCustomerPhone(phone.phone) ?? '',
    })),
    emails: detail.emails.map((email) => ({
      ...email,
      email: maskCustomerEmail(email.email) ?? '',
    })),
    addresses: detail.addresses.map((address) => ({
      ...address,
      phone: maskCustomerPhone(address.phone),
    })),
    ...(account?.user
      ? {
          account: {
            ...account,
            user: {
              ...account.user,
              email: maskCustomerEmail(account.user.email) ?? '',
            },
          },
        }
      : {}),
  };
}
