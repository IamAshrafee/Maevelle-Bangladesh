import type { FastifyRequest } from 'fastify';
import { describe, expect, it } from 'vitest';
import { strict } from './delivery-input.js';

function fakeRequest(body: unknown): FastifyRequest {
  return { body } as FastifyRequest;
}

describe('delivery-input strict validation for Track 2 fields', () => {
  it('accepts valid gift & separate billing payloads on checkout delivery updates', () => {
    expect(() =>
      strict(
        fakeRequest({
          revision: '1',
          delivery: {
            recipientName: 'Nadia',
            mobile: '01811223344',
            geographyNodeId: '00000000-0000-4000-8000-000000003271',
            addressLine1: 'House 7, Gulshan 2',
            isGift: true,
            giftMessage: 'Happy Birthday!',
            hidePricesOnParcel: true,
            billingSameAsDelivery: false,
            billingAddress: {
              recipientName: 'Amina',
              mobile: '01712345678',
              geographyNodeId: null,
              addressLine1: 'House 12, Banani',
              addressLine2: null,
            },
          },
        }),
        ['revision', 'delivery'],
        'delivery',
      ),
    ).not.toThrow();
  });

  it('rejects unknown nested billing keys and non-boolean gift flags', () => {
    expect(() =>
      strict(
        fakeRequest({
          revision: '1',
          delivery: {
            recipientName: 'Nadia',
            mobile: '01811223344',
            geographyNodeId: '00000000-0000-4000-8000-000000003271',
            addressLine1: 'House 7, Gulshan 2',
            isGift: 'yes',
          },
        }),
        ['revision', 'delivery'],
        'delivery',
      ),
    ).toThrow(/Invalid delivery request/i);

    expect(() =>
      strict(
        fakeRequest({
          revision: '1',
          delivery: {
            recipientName: 'Nadia',
            mobile: '01811223344',
            geographyNodeId: '00000000-0000-4000-8000-000000003271',
            addressLine1: 'House 7, Gulshan 2',
            billingSameAsDelivery: false,
            billingAddress: {
              recipientName: 'Amina',
              mobile: '01712345678',
              addressLine1: 'House 12, Banani',
              extraSneakyField: 'nope',
            },
          },
        }),
        ['revision', 'delivery'],
        'delivery',
      ),
    ).toThrow(/Invalid billing address/i);
  });

  it('rejects gift/billing fields inside saved address book mutations while allowing recipientKind', () => {
    expect(() =>
      strict(
        fakeRequest({
          address: {
            recipientName: 'Mom',
            mobile: '01712345678',
            geographyNodeId: '00000000-0000-4000-8000-000000003271',
            addressLine1: 'Dhanmondi 27',
            recipientKind: 'RECIPIENT',
            isDefault: false,
          },
        }),
        ['address'],
        'address',
      ),
    ).not.toThrow();

    expect(() =>
      strict(
        fakeRequest({
          address: {
            recipientName: 'Mom',
            mobile: '01712345678',
            geographyNodeId: '00000000-0000-4000-8000-000000003271',
            addressLine1: 'Dhanmondi 27',
            giftMessage: 'not allowed on address book',
          },
        }),
        ['address'],
        'address',
      ),
    ).toThrow(/Invalid delivery request/i);
  });
});
