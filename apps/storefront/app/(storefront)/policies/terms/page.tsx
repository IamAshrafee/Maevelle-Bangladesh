import Link from 'next/link';
import {
  ContentPageShell,
  ContentSection,
  POLICY_NAV_LINKS,
} from '@/components/layout/content-page-shell';

export const metadata = {
  title: 'Terms',
  alternates: { canonical: '/policies/terms' },
};

export default function TermsPolicyPage() {
  return (
    <ContentPageShell
      activeHref="/policies/terms"
      eyebrow="Information"
      footerCallout={
        <p className="text-body-sm text-on-surface-variant">
          See how we handle delivery and returns in{' '}
          <Link
            className="font-semibold text-primary underline underline-offset-4 hover:text-primary-hover"
            href="/policies/shipping"
          >
            Shipping &amp; Delivery
          </Link>{' '}
          and{' '}
          <Link
            className="font-semibold text-primary underline underline-offset-4 hover:text-primary-hover"
            href="/policies/returns"
          >
            Returns &amp; Refunds
          </Link>
          . Have a question?{' '}
          <Link
            className="font-semibold text-primary underline underline-offset-4 hover:text-primary-hover"
            href="/contact"
          >
            Contact Us
          </Link>
          .
        </p>
      }
      lead="Authoritative product price, promotion, availability, payment choice, and order total are confirmed before an order is placed."
      navLinks={POLICY_NAV_LINKS}
      title="Terms of Purchase"
    >
      <ContentSection id="product-information" title="Product information">
        <p>
          Maevelle publishes the current product details, available canonical variants, and
          customer-facing size information held by the commerce system.
        </p>
      </ContentSection>

      <ContentSection id="payment" title="Payment">
        <p>
          Cash on delivery and manual mobile payment behave differently. Checkout and confirmation
          explain when payment is due and what information is required.
        </p>
      </ContentSection>

      <ContentSection id="order-changes" title="Order changes">
        <p>
          If stock, price, or promotion truth changes before submission, checkout asks you to
          review the updated order rather than silently accepting stale information.
        </p>
      </ContentSection>
    </ContentPageShell>
  );
}
