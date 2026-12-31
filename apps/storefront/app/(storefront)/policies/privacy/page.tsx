import Link from 'next/link';
import {
  ContentPageShell,
  ContentSection,
  POLICY_NAV_LINKS,
} from '@/components/layout/content-page-shell';
import { PrivacyChoices } from '@/components/layout/privacy-choices';
import { Surface } from '@/components/ui/surface';
import { Heading, Text } from '@/components/ui/typography';

export const metadata = {
  title: 'Privacy',
  alternates: { canonical: '/policies/privacy' },
};

export default function PrivacyPolicyPage() {
  return (
    <ContentPageShell
      activeHref="/policies/privacy"
      eyebrow="Information"
      footerCallout={
        <p className="text-body-sm text-on-surface-variant">
          Looking for order details? Visit{' '}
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
      lead="Maevelle uses customer information to run the store and to deliver, secure, and support your orders."
      navLinks={POLICY_NAV_LINKS}
      title="Privacy"
    >
      <Surface
        aria-labelledby="optional-privacy"
        as="section"
        className="space-y-4 rounded-2xl border border-border-subtle p-5 sm:p-6"
        variant="raised"
      >
        <Heading id="optional-privacy">Optional measurement</Heading>
        <Text size="body-lg">
          You can shop, check out, and get order support with optional measurement off.
        </Text>
        <PrivacyChoices />
        <Text size="body-lg">
          If you allow analytics, Maevelle counts selected interactions, such as opening your bag,
          to understand how the store is used. These records use a private reference so the store
          can check your current choice. They exclude contact details, delivery addresses, payment
          references, and secure order credentials.
        </Text>
        <Text size="body-lg">
          Signed-in choices apply to both your account and this browser. Both need to allow
          analytics for it to run. Guest choices apply to the browser where you make them. You can
          check when your choice expires or change it any time under Privacy choices.
        </Text>
        <Text size="body-lg">
          Third-party advertising measurement and advanced matching are currently off. Turning off
          analytics stops future optional collection under Maevelle’s control. Previously shared
          information may remain with its recipients. Maevelle keeps order, payment, and audit
          records for operational and legal responsibilities.
        </Text>
      </Surface>

      <ContentSection id="information-provided" title="Information you provide">
        <p>
          Checkout can include your name, mobile number, email, delivery address, and a payment
          reference when your payment method requires one.
        </p>
      </ContentSection>

      <ContentSection id="secure-order-access" title="Order tracking and privacy">
        <p>
          You can view order progress and courier updates with your order number and phone number.
          Public order tracking omits your full street address, email, and payment credentials.
          Signed-in shoppers can view complete order records inside My Orders.
        </p>
      </ContentSection>

      <ContentSection id="facebook-messenger" title="Facebook Messenger support">
        <p>
          When you message the Maevelle Bangladesh Facebook Page, Meta sends Maevelle the message,
          any attachments, a sender identifier associated with our Page, and conversation activity
          such as delivery and read events. Authorized Maevelle staff use this information to read
          and reply to your messages and keep a record of your support conversation.
        </p>
        <p>
          Replies from Maevelle are sent through Meta back to your Messenger conversation. Meta also
          handles your information under its own{' '}
          <a
            className="font-semibold text-primary underline underline-offset-4 hover:text-primary-hover"
            href="https://www.facebook.com/privacy/policy/"
          >
            privacy policy
          </a>
          .
        </p>
      </ContentSection>

      <ContentSection id="data-deletion" title="Request deletion of Messenger data">
        <p>
          To ask Maevelle to delete information it received through Messenger, use{' '}
          <Link
            className="font-semibold text-primary underline underline-offset-4 hover:text-primary-hover"
            href="/contact"
          >
            Contact Us
          </Link>
          . Include the approximate date of your conversation and an email address where we can
          reply. We may ask you to confirm that the conversation belongs to you before we act on the
          request. Some order, payment, or audit records may need to be kept for operational or
          legal responsibilities.
        </p>
      </ContentSection>
    </ContentPageShell>
  );
}
