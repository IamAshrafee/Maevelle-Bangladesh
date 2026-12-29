import type {
  CheckoutDeliveryInput,
  ShopperAddressDto,
  ShopperProfile,
} from '@maevelle/contracts';
import { addressHasDeliveryDetails } from '@/features/account/addresses/address-card';
import { canonicalizeBdMobileForDisplay } from '@/lib/forms/mobile-form-utils';
import { validateContactFields } from './components/delivery-fields';

export type SignedInLandingDecision = 'payment' | 'delivery' | 'account' | 'auto-select-default';

/**
 * Returns the shopper's default saved address only when it contains complete,
 * checkout-usable Bangladesh delivery details.
 */
export function findUsableDefaultSavedAddress(
  addresses: readonly ShopperAddressDto[],
): ShopperAddressDto | null {
  const defaultAddress = addresses.find(
    (address) => address.isDefault && (address.recipientKind ?? 'PERSONAL') === 'PERSONAL',
  );
  if (!defaultAddress) return null;
  if (!addressHasDeliveryDetails(defaultAddress)) return null;
  if (defaultAddress.addressLine1.trim().length < 3) return null;
  return defaultAddress;
}

/**
 * Fills blank contact fields from the signed-in shopper's profile without
 * overwriting any value the shopper or an existing draft already supplied.
 */
export function buildContactPrefillFromProfile(
  current: CheckoutDeliveryInput,
  profile: ShopperProfile | null | undefined,
): CheckoutDeliveryInput {
  if (!profile) return current;
  const nextName = current.recipientName.trim()
    ? current.recipientName
    : profile.name.trim().slice(0, 120);
  const nextMobile = current.mobile.trim()
    ? current.mobile
    : profile.contactMobile
      ? canonicalizeBdMobileForDisplay(profile.contactMobile)
      : '';
  const nextEmail = current.email?.trim()
    ? current.email
    : profile.email.trim() || null;

  if (
    nextName === current.recipientName &&
    nextMobile === current.mobile &&
    nextEmail === (current.email ?? null)
  ) {
    return current;
  }

  return {
    ...current,
    recipientName: nextName,
    mobile: nextMobile,
    email: nextEmail,
  };
}

/** Returns true when Step 1 contact fields satisfy the exact form validation rules. */
export function hasCompleteContact(
  value: Pick<CheckoutDeliveryInput, 'recipientName' | 'mobile'>,
): boolean {
  return Object.keys(validateContactFields(value)).length === 0;
}

/**
 * Determines the initial Checkout step (or one-shot default-address auto-selection)
 * for a signed-in shopper without ever overriding unsaved local edits or looping.
 */
export function resolveSignedInLandingStep(input: {
  readonly isSignedIn: boolean;
  readonly deliveryDone: boolean;
  readonly hasConfirmedDelivery: boolean;
  readonly hasLocalDraft: boolean;
  readonly hasAttemptedAutoSelect: boolean;
  readonly usableDefaultAddress: ShopperAddressDto | null;
  readonly contact: Pick<CheckoutDeliveryInput, 'recipientName' | 'mobile'>;
}): SignedInLandingDecision {
  if (input.deliveryDone) return 'payment';
  if (!input.isSignedIn) return 'account';

  // Existing delivery that needs review (ineligible, changed, or removed address) goes straight to Step 2.
  if (input.hasConfirmedDelivery) return 'delivery';

  // Never override an unsaved local session draft with automatic default selection.
  if (
    !input.hasLocalDraft &&
    !input.hasAttemptedAutoSelect &&
    input.usableDefaultAddress !== null
  ) {
    return 'auto-select-default';
  }

  return hasCompleteContact(input.contact) ? 'delivery' : 'account';
}
