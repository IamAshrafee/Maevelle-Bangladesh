import { describe, expect, it } from 'vitest';
import { renderTransactionalEmail } from '../email-templates.js';
import { normalizeDeliveryContact } from '../customers/delivery-contact.js';

describe('Track 2 gifting & billing email/contact safeguards', () => {
  it('renders gift callout safely with HTML escaping and plain-text parity', () => {
    const rendered = renderTransactionalEmail('order-received', {
      customerName: 'Amina Rahman',
      orderNumber: 'MV-TEST123',
      currencyCode: 'BDT',
      totalAmount: '1500.0000',
      deliveryRecipientName: 'Nadia <Islam>',
      isGift: true,
      hidePricesOnParcel: true,
      giftMessage: 'Happy Birthday! <script>alert(1)</script> & love',
      trackingUrl: 'https://maevelle.bd/orders/track',
      supportEmail: 'concierge@maevelle.bd',
    });

    expect(rendered.html).toContain('Gift order');
    expect(rendered.html).toContain('prices hidden on parcel');
    expect(rendered.html).not.toContain('<script>');
    expect(rendered.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(rendered.text).toContain('Gift order — prices hidden on parcel');
    expect(rendered.text).toContain('This receipt is emailed only to you.');
    expect(rendered.text).toContain('Happy Birthday!');
  });

  it('normalizes valid gift notes and separate billing addresses, and rejects invalid states', () => {
    const valid = normalizeDeliveryContact({
      recipientName: 'Nadia Islam',
      mobile: '০১৮১১২২৩৩৪৪',
      geographyNodeId: '00000000-0000-4000-8000-000000003271',
      addressLine1: 'House 7, Gulshan 2',
      isGift: true,
      giftMessage: 'With love,\nAmina',
      hidePricesOnParcel: true,
      billingSameAsDelivery: false,
      billingAddress: {
        recipientName: 'Amina Rahman',
        mobile: '+8801712345678',
        addressLine1: 'House 12, Banani',
      },
    });

    expect(valid.isGift).toBe(true);
    expect(valid.giftMessage).toBe('With love,\nAmina');
    expect(valid.hidePricesOnParcel).toBe(true);
    expect(valid.billingSameAsDelivery).toBe(false);
    expect(valid.billingAddress?.mobile).toBe('+8801712345678');

    // Non-gift orders strip gift fields cleanly.
    const personal = normalizeDeliveryContact({
      recipientName: 'Amina Rahman',
      mobile: '01712345678',
      geographyNodeId: '00000000-0000-4000-8000-000000003271',
      addressLine1: 'House 12, Banani',
      isGift: false,
      giftMessage: 'Should be cleared',
      hidePricesOnParcel: true,
    });
    expect(personal.giftMessage).toBeNull();
    expect(personal.hidePricesOnParcel).toBe(false);

    // billingSameAsDelivery=false without billingAddress throws validation error.
    expect(() =>
      normalizeDeliveryContact({
        recipientName: 'Amina Rahman',
        mobile: '01712345678',
        geographyNodeId: '00000000-0000-4000-8000-000000003271',
        addressLine1: 'House 12, Banani',
        billingSameAsDelivery: false,
        billingAddress: null,
      }),
    ).toThrow(/billing address/i);

    // Control characters inside gift message are rejected.
    expect(() =>
      normalizeDeliveryContact({
        recipientName: 'Nadia Islam',
        mobile: '01811223344',
        geographyNodeId: '00000000-0000-4000-8000-000000003271',
        addressLine1: 'House 7, Gulshan 2',
        isGift: true,
        giftMessage: 'Hello\u0000World',
      }),
    ).toThrow(/gift message/i);
  });
});
