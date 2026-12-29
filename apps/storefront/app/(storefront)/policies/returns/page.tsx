import Link from 'next/link';
import {
  ContentPageShell,
  ContentSection,
  POLICY_NAV_LINKS,
} from '@/components/layout/content-page-shell';

export const metadata = {
  title: 'Returns and refunds',
  alternates: { canonical: '/policies/returns' },
};

export default function ReturnsPolicyPage() {
  return (
    <ContentPageShell
      activeHref="/policies/returns"
      eyebrow="Customer care"
      footerCallout={
        <p className="text-body-sm text-on-surface-variant">
          Need help with a recent purchase? Review your order in{' '}
          <Link
            className="font-semibold text-primary underline underline-offset-4 hover:text-primary-hover"
            href="/account/orders"
          >
            My Orders
          </Link>{' '}
          or read{' '}
          <Link
            className="font-semibold text-primary underline underline-offset-4 hover:text-primary-hover"
            href="/policies/terms"
          >
            Terms of Purchase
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
      lead="Return eligibility is checked against the original order and item. A secure order or return link is required; an order number alone is not enough."
      navLinks={POLICY_NAV_LINKS}
      title="Returns & Refunds"
    >
      <ContentSection id="starting-a-return" title="Starting a return">
        <p>
          Use the secure customer flow supplied for an eligible purchase. Maevelle records the
          requested quantity and reason before operations review the return.
        </p>
      </ContentSection>

      <ContentSection id="receiving-inspection" title="Receiving and inspection">
        <p>
          A requested return is not automatically a completed refund. Returned items are received
          and assessed through the authoritative operations workflow.
        </p>
      </ContentSection>

      <ContentSection id="refund-progress" title="Refund progress">
        <p>
          Where a refund applies, its status remains separate from physical receipt and can be
          tracked through the secure customer context.
        </p>
      </ContentSection>
    </ContentPageShell>
  );
}
