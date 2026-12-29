import { describe, expect, it } from 'vitest';
import {
  checkoutDeliveryAreas,
  type CheckoutDeliveryInput,
  type ShopperAddressDto,
  type ShopperProfile,
} from '@maevelle/contracts';
import {
  buildContactPrefillFromProfile,
  findUsableDefaultSavedAddress,
  hasCompleteContact,
  resolveSignedInLandingStep,
} from './signed-in-checkout';

const blankContact: CheckoutDeliveryInput = {
  recipientName: '',
  mobile: '',
  email: null,
  geographyNodeId: '',
  addressLine1: '',
  addressLine2: null,
  instructions: null,
};

const baseProfile: ShopperProfile = {
  name: 'Nadia Rahman',
  contactMobile: '+8801712345678',
  email: 'nadia@example.com',
  revision: '1',
  pendingEmailChange: null,
  emailChangeAvailable: true,
};

const baseAddress: ShopperAddressDto = {
  id: '01950000-0000-7000-8000-000000000010',
  revision: '1',
  recipientName: 'Nadia Rahman',
  mobile: '01712345678',
  countryCode: 'BD',
  geographyNodeId: checkoutDeliveryAreas.dhaka.id,
  addressLine1: 'House 12, Road 4, Banani',
  addressLine2: 'Flat 4B',
  instructions: 'Call before arriving',
  label: 'Home',
  isDefault: true,
};

describe('signed-in checkout helpers', () => {
  it('selects only a complete default saved BD address', () => {
    expect(findUsableDefaultSavedAddress([baseAddress])).toEqual(baseAddress);
    expect(findUsableDefaultSavedAddress([{ ...baseAddress, isDefault: false }])).toBeNull();
    expect(findUsableDefaultSavedAddress([{ ...baseAddress, mobile: null }])).toBeNull();
    expect(findUsableDefaultSavedAddress([{ ...baseAddress, geographyNodeId: null }])).toBeNull();
    expect(findUsableDefaultSavedAddress([{ ...baseAddress, countryCode: 'US' }])).toBeNull();
    expect(findUsableDefaultSavedAddress([{ ...baseAddress, addressLine1: 'ab' }])).toBeNull();
    expect(findUsableDefaultSavedAddress([{ ...baseAddress, recipientKind: 'RECIPIENT' }])).toBeNull();
    const personalAddress = { ...baseAddress, recipientKind: 'PERSONAL' as const };
    expect(findUsableDefaultSavedAddress([personalAddress])).toEqual(personalAddress);
  });

  it('prefills only blank profile fields and normalizes Bangladesh mobile numbers', () => {
    const prefilled = buildContactPrefillFromProfile(blankContact, baseProfile);
    expect(prefilled.recipientName).toBe('Nadia Rahman');
    expect(prefilled.mobile).toBe('01712345678');
    expect(prefilled.email).toBe('nadia@example.com');
    expect(hasCompleteContact(prefilled)).toBe(true);

    const partialDraft: CheckoutDeliveryInput = {
      ...blankContact,
      recipientName: 'Gift Recipient',
      mobile: '01811223344',
    };
    const merged = buildContactPrefillFromProfile(partialDraft, baseProfile);
    expect(merged.recipientName).toBe('Gift Recipient');
    expect(merged.mobile).toBe('01811223344');
    expect(merged.email).toBe('nadia@example.com');
  });

  it('resolves landing step cleanly across all signed-in and guest edge cases', () => {
    expect(
      resolveSignedInLandingStep({
        isSignedIn: true,
        deliveryDone: true,
        hasConfirmedDelivery: true,
        hasLocalDraft: false,
        hasAttemptedAutoSelect: false,
        usableDefaultAddress: baseAddress,
        contact: blankContact,
      }),
    ).toBe('payment');

    expect(
      resolveSignedInLandingStep({
        isSignedIn: false,
        deliveryDone: false,
        hasConfirmedDelivery: false,
        hasLocalDraft: false,
        hasAttemptedAutoSelect: false,
        usableDefaultAddress: null,
        contact: blankContact,
      }),
    ).toBe('account');

    expect(
      resolveSignedInLandingStep({
        isSignedIn: true,
        deliveryDone: false,
        hasConfirmedDelivery: false,
        hasLocalDraft: false,
        hasAttemptedAutoSelect: false,
        usableDefaultAddress: baseAddress,
        contact: blankContact,
      }),
    ).toBe('auto-select-default');

    // Never override an unsaved local draft with auto-selection.
    expect(
      resolveSignedInLandingStep({
        isSignedIn: true,
        deliveryDone: false,
        hasConfirmedDelivery: false,
        hasLocalDraft: true,
        hasAttemptedAutoSelect: false,
        usableDefaultAddress: baseAddress,
        contact: { recipientName: 'Other Person', mobile: '01811223344' },
      }),
    ).toBe('delivery');

    // Never loop after one auto-select attempt.
    expect(
      resolveSignedInLandingStep({
        isSignedIn: true,
        deliveryDone: false,
        hasConfirmedDelivery: false,
        hasLocalDraft: false,
        hasAttemptedAutoSelect: true,
        usableDefaultAddress: baseAddress,
        contact: blankContact,
      }),
    ).toBe('account');

    // Existing confirmed delivery that needs review goes straight to Step 2.
    expect(
      resolveSignedInLandingStep({
        isSignedIn: true,
        deliveryDone: false,
        hasConfirmedDelivery: true,
        hasLocalDraft: false,
        hasAttemptedAutoSelect: false,
        usableDefaultAddress: baseAddress,
        contact: blankContact,
      }),
    ).toBe('delivery');

    // Missing mobile keeps shopper on Step 1 even with profile name/email.
    expect(
      resolveSignedInLandingStep({
        isSignedIn: true,
        deliveryDone: false,
        hasConfirmedDelivery: false,
        hasLocalDraft: false,
        hasAttemptedAutoSelect: false,
        usableDefaultAddress: null,
        contact: { recipientName: 'Nadia Rahman', mobile: '' },
      }),
    ).toBe('account');

    // Complete profile contact without default address lands straight on Step 2.
    expect(
      resolveSignedInLandingStep({
        isSignedIn: true,
        deliveryDone: false,
        hasConfirmedDelivery: false,
        hasLocalDraft: false,
        hasAttemptedAutoSelect: false,
        usableDefaultAddress: null,
        contact: { recipientName: 'Nadia Rahman', mobile: '01712345678' },
      }),
    ).toBe('delivery');
  });
});
