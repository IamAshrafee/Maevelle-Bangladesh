import { Container } from '@/components/layout/container';
import { PrivacyChoices } from '@/components/layout/privacy-choices';
import { Surface } from '@/components/ui/surface';
import { Heading, Text } from '@/components/ui/typography';

export const metadata = { title: 'Privacy', alternates: { canonical: '/policies/privacy' } };

export default function PrivacyPolicyPage() {
  return (
    <main className="py-10 sm:py-16">
      <Container className="space-y-8" size="narrow">
        <header className="space-y-3">
          <Heading level={1} variant="display">
            Privacy
          </Heading>
          <Text size="lead">
            Maevelle uses customer information to run the store and to deliver, secure, and support
            your orders.
          </Text>
        </header>
        <Surface
          aria-labelledby="optional-privacy"
          as="section"
          className="space-y-3 p-4 sm:p-6"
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
        <section className="space-y-2">
          <Heading>Information you provide</Heading>
          <Text size="body-lg">
            Checkout can include your name, mobile number, email, delivery address, and a payment
            reference when your payment method requires one.
          </Text>
        </section>
        <section className="space-y-2">
          <Heading>Secure order access</Heading>
          <Text size="body-lg">
            Order confirmation, tracking, reviews, and returns use secure credentials. Only share a
            secure link with someone who should have access to the order.
          </Text>
        </section>
      </Container>
    </main>
  );
}
