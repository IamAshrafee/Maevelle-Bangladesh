import Link from 'next/link';
import {
  ContentPageShell,
  ContentSection,
  POLICY_NAV_LINKS,
} from '@/components/layout/content-page-shell';

export const metadata = {
  title: 'Shipping and delivery',
  alternates: { canonical: '/policies/shipping' },
};

export default function ShippingPolicyPage() {
  return (
    <ContentPageShell
      activeHref="/policies/shipping"
      eyebrow="Customer care"
      footerCallout={
        <p className="text-body-sm text-on-surface-variant">
          Checking an existing order? Visit{' '}
          <Link
            className="font-semibold text-primary underline underline-offset-4 hover:text-primary-hover"
            href="/account/orders"
          >
            My Orders
          </Link>{' '}
          or{' '}
          <Link
            className="font-semibold text-primary underline underline-offset-4 hover:text-primary-hover"
            href="/orders/track"
          >
            Order Help &amp; Tracking
          </Link>
          , or{' '}
          <Link
            className="font-semibold text-primary underline underline-offset-4 hover:text-primary-hover"
            href="/contact"
          >
            Contact Us
          </Link>
          .
        </p>
      }
      lead="Delivery availability, timing, and any charge are confirmed for your order. Maevelle does not show a courier promise until it is supported by the configured delivery flow."
      navLinks={POLICY_NAV_LINKS}
      title="Shipping & Delivery"
    >
      <ContentSection id="after-you-order" title="After you order">
        <p>
          Track your order anytime with your order number and phone number on our{' '}
          <Link
            className="font-semibold text-primary underline underline-offset-4 hover:text-primary-hover"
            href="/orders/track"
          >
            Track Order
          </Link>{' '}
          page to see preparation, dispatch, transit, and delivery updates as they are recorded.
        </p>
      </ContentSection>

      <ContentSection id="address-details" title="Address and contact details">
        <p>
          Check your recipient name, mobile number, and delivery address before placing the order.
          Contact Maevelle operations if a correction is needed after confirmation.
        </p>
      </ContentSection>

      <ContentSection id="delivery-issues" title="Delivery issues">
        <p>
          If a delivery attempt cannot be completed, the order’s secure tracking view will reflect
          the latest supported status.
        </p>
      </ContentSection>
    </ContentPageShell>
  );
}
