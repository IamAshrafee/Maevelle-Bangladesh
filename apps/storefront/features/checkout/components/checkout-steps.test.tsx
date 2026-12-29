import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { CheckoutStepper } from './checkout-stepper';
import { CheckoutStepAccount } from './checkout-step-account';
import { CheckoutStepSummaryChip } from './checkout-step-summary-chip';
import { QuotePanel } from './quote-panel';
import { blankDelivery } from './delivery-fields';
import { EMPTY_REVIEW, type ReviewSnapshot } from '../foundation-types';
import { sampleQuote } from '../quote-test-fixture';

vi.mock('@/features/chat/page-context', () => ({
  openStorefrontChat: vi.fn(),
}));

describe('Stepped Checkout components', () => {
  it('renders CheckoutStepper progress and marks completed steps', () => {
    const markup = renderToStaticMarkup(
      <CheckoutStepper
        activeStep="payment"
        completedSteps={new Set(['account', 'delivery'])}
        onSelectStep={vi.fn()}
      />,
    );

    expect(markup).toContain('Step 3 of 3');
    expect(markup).toContain('Account');
    expect(markup).toContain('Delivery');
    expect(markup).toContain('Payment');
    expect(markup).toContain('100%');
    expect(markup).toContain('origin-left');
    expect(markup).toContain('style="transform:none"');
  });

  it('renders guest vs sign-in toggle and minimal contact fields in Step 1', () => {
    const markup = renderToStaticMarkup(
      <CheckoutStepAccount
        isSignedIn={false}
        value={blankDelivery}
        email=""
        onChange={vi.fn()}
        onEmailChange={vi.fn()}
        onContinue={vi.fn()}
      />,
    );

    expect(markup).toContain('Guest checkout');
    expect(markup).toContain('Sign in');
    expect(markup).toContain('Full name');
    expect(markup).toContain('Mobile number');
    expect(markup).toContain('Email address');
    expect(markup).toContain('Continue to delivery');
  });

  it('renders signed-in state without guest/sign-in tabs or optional guest email', () => {
    const markup = renderToStaticMarkup(
      <CheckoutStepAccount
        isSignedIn
        value={{ ...blankDelivery, recipientName: 'Amina', mobile: '01712345678' }}
        email=""
        onChange={vi.fn()}
        onEmailChange={vi.fn()}
        onContinue={vi.fn()}
      />,
    );

    expect(markup).toContain('Signed in to your Maevelle account');
    expect(markup).not.toContain('Guest checkout');
    expect(markup).not.toContain('Email address');
  });

  it('shows buyer receipt email and prefill hint for signed-in Step 1', () => {
    const markup = renderToStaticMarkup(
      <CheckoutStepAccount
        isSignedIn
        accountEmail="amina@example.com"
        prefilledFromAccount
        value={{ ...blankDelivery, recipientName: 'Amina', mobile: '01712345678' }}
        email="amina@example.com"
        onChange={vi.fn()}
        onEmailChange={vi.fn()}
        onContinue={vi.fn()}
      />,
    );

    expect(markup).toContain('Order updates &amp; receipt go to amina@example.com');
    expect(markup).toContain('Prefilled from your account');
    expect(markup).toContain('Deliver to someone else / This is a gift');
  });

  it('relabels contact fields for gift orders in Step 1', () => {
    const markup = renderToStaticMarkup(
      <CheckoutStepAccount
        isSignedIn
        accountEmail="amina@example.com"
        value={{ ...blankDelivery, isGift: true, hidePricesOnParcel: true }}
        email="amina@example.com"
        onChange={vi.fn()}
        onEmailChange={vi.fn()}
        onContinue={vi.fn()}
      />,
    );

    expect(markup).toContain('Recipient&#x27;s full name');
    expect(markup).toContain('Recipient&#x27;s mobile number');
    expect(markup).toContain('Receipt &amp; updates will still go to amina@example.com');
  });

  it('renders collapsed summary chip with Edit links for Step 3', () => {
    const markup = renderToStaticMarkup(
      <CheckoutStepSummaryChip
        delivery={{
          ...blankDelivery,
          recipientName: 'Amina Rahman',
          mobile: '01712345678',
          addressLine1: 'House 12, Road 4, Banani',
          geographyNodeId: '00000000-0000-4000-8000-000000003271',
        }}
        onEditAccount={vi.fn()}
        onEditDelivery={vi.fn()}
      />,
    );

    expect(markup).toContain('Amina Rahman');
    expect(markup).toContain('01712345678');
    expect(markup).toContain('House 12, Road 4, Banani');
    expect(markup).toContain('Inside Dhaka City');
    expect(markup).toContain('Edit');
  });

  it('renders saved address label, account email, delivery note, and Change action in summary chip', () => {
    const markup = renderToStaticMarkup(
      <CheckoutStepSummaryChip
        delivery={{
          ...blankDelivery,
          recipientName: 'Amina Rahman',
          mobile: '01712345678',
          addressLine1: 'House 12, Road 4, Banani',
          geographyNodeId: '00000000-0000-4000-8000-000000003271',
          instructions: 'Call before arriving',
        }}
        accountEmail="amina@example.com"
        addressLabel="Home"
        hasSavedAddresses
        onEditAccount={vi.fn()}
        onEditDelivery={vi.fn()}
      />,
    );

    expect(markup).toContain('Confirmation email: amina@example.com');
    expect(markup).toContain('Home');
    expect(markup).toContain('Note: Call before arriving');
    expect(markup).toContain('Change');
  });

  it('renders gift badge, gift message, and separate billing address in summary chip', () => {
    const markup = renderToStaticMarkup(
      <CheckoutStepSummaryChip
        delivery={{
          ...blankDelivery,
          recipientName: 'Nadia Islam',
          mobile: '01811223344',
          addressLine1: 'House 7, Gulshan 2',
          geographyNodeId: '00000000-0000-4000-8000-000000003271',
          isGift: true,
          hidePricesOnParcel: true,
          giftMessage: 'Happy Birthday!',
          billingSameAsDelivery: false,
          billingAddress: {
            recipientName: 'Amina Rahman',
            mobile: '01712345678',
            addressLine1: 'House 12, Banani',
          },
        }}
        accountEmail="amina@example.com"
        onEditAccount={vi.fn()}
        onEditDelivery={vi.fn()}
      />,
    );

    expect(markup).toContain('Delivering gift to');
    expect(markup).toContain('Gift · No prices');
    expect(markup).toContain('Happy Birthday!');
    expect(markup).toContain('Billing');
    expect(markup).toContain('House 12, Banani');
  });

  function buildReview(
    overrides?: Partial<ReviewSnapshot['quote']> & {
      draftRevision?: string;
      deliveryPhase?: ReviewSnapshot['delivery']['phase'];
    },
  ): ReviewSnapshot {
    const draftId = crypto.randomUUID();
    const now = Date.now();
    const prev = sampleQuote(draftId, '2');
    const curr = {
      ...prev,
      id: crypto.randomUUID(),
      draftRevision: '3',
      previousQuoteId: prev.id,
      changes: [] as const,
      expiresAt: new Date(now + 600_000).toISOString(),
    };
    return {
      ...EMPTY_REVIEW,
      phase: 'ready',
      draft: {
        id: draftId,
        implementationVersion: 2,
        revision: overrides?.draftRevision ?? '3',
        ownerKind: 'GUEST',
        status: 'ACTIVE',
        expiresAt: new Date(now + 3_600_000).toISOString(),
        currency: 'BDT',
        sourceReviewRequired: false,
        source: { kind: 'BUY_NOW' },
        lines: [
          {
            id: curr.facts.lines[0]!.id,
            variantId: curr.facts.lines[0]!.variantId,
            quantity: '1',
            sourceCartLineId: null,
          },
        ],
        purchaseAvailable: false,
      },
      delivery: {
        ...EMPTY_REVIEW.delivery,
        phase: overrides?.deliveryPhase ?? 'ready',
        confirmed: {
          draftId,
          revision: overrides?.draftRevision ?? '3',
          draftStatus: 'ACTIVE',
          expiresAt: new Date(now + 3_600_000).toISOString(),
          delivery: {
            ...blankDelivery,
            recipientName: 'Amina Rahman',
            mobile: '+8801712345678',
            geographyNodeId: '00000000-0000-4000-8000-000000003271',
            countryCode: 'BD',
            addressLine1: 'House 12, Road 4, Banani',
          },
          savedAddress: null,
          eligibility: {
            status: 'ELIGIBLE',
            configurationRevision: 'cfg-1',
            tariff: {
              ruleId: crypto.randomUUID(),
              revision: '1',
              amount: '60.0000',
              currency: 'BDT',
              final: false,
            },
            courierCompatibility: 'NOT_EVALUATED',
          },
          configurationChanged: false,
          reviewRequired: false,
          quoteAvailable: false,
          purchaseAvailable: false,
        },
      },
      quote: {
        ...EMPTY_REVIEW.quote,
        phase: 'ready',
        current: curr,
        previous: prev,
        observedRevision: '3',
        ...overrides,
      },
    };
  }

  it('keeps QuotePanel calm with no warning, diff card, or Update total when nothing changed', () => {
    const markup = renderToStaticMarkup(
      <QuotePanel review={buildReview()} clock={Date.now()} products={{}} autoSync={false} />,
    );

    expect(markup).not.toContain('Please review your updated total');
    expect(markup).not.toContain('What changed');
    expect(markup).not.toContain('The amounts stayed the same');
    expect(markup).not.toContain('Update total');
  });

  it('keeps QuotePanel calm while refreshing an un-synced revision', () => {
    const markup = renderToStaticMarkup(
      <QuotePanel
        review={buildReview({ observedRevision: null, draftRevision: '4' })}
        clock={Date.now()}
        products={{}}
        autoSync={false}
      />,
    );

    expect(markup).not.toContain('Please review your updated total');
    expect(markup).not.toContain('Update total');
    expect(markup).toContain('Confirming your latest total');
  });

  it('shows What changed and warning in QuotePanel when shipping or prices actually changed', () => {
    const base = buildReview();
    const review: ReviewSnapshot = {
      ...base,
      quote: {
        ...base.quote,
        current: {
          ...base.quote.current!,
          changes: ['DELIVERY', 'SHIPPING'],
          status: 'INVALIDATED',
          issues: ['CONFIGURATION_CHANGED'],
          facts: {
            ...base.quote.current!.facts,
            shipping: '100.0000',
            evaluatedTotal: '200.0000',
          },
        },
      },
    };
    const markup = renderToStaticMarkup(
      <QuotePanel review={review} clock={Date.now()} products={{}} autoSync={false} />,
    );

    expect(markup).toContain('Please review your updated total');
    expect(markup).toContain('What changed');
    expect(markup).toContain('Update total');
  });

  it('shows specific expired copy and Refresh total button when quote expired', () => {
    const base = buildReview();
    const review: ReviewSnapshot = {
      ...base,
      quote: {
        ...base.quote,
        current: {
          ...base.quote.current!,
          expiresAt: new Date(Date.now() - 10_000).toISOString(),
        },
      },
    };
    const markup = renderToStaticMarkup(
      <QuotePanel review={review} clock={Date.now()} products={{}} autoSync={false} />,
    );

    expect(markup).toContain('Your quote expired');
    expect(markup).toContain('Refresh total');
    expect(markup).not.toContain('Your delivery or prices changed');
  });
});
