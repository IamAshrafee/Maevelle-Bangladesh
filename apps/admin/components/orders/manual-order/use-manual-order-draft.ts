'use client';

import * as React from 'react';
import type { ManualOrderCustomerCandidateDto } from '@maevelle/contracts';

import type {
  EditableAdvancePayment,
  EditableDiscount,
  EditableOrderLine,
  ManualOrderDeliveryFormState,
  ManualOrderSalesChannel,
} from './types';

const DRAFT_STORAGE_KEY = 'maevelle.admin.manual-order.draft.v1';
const DRAFT_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export interface ManualOrderDraftSnapshot {
  readonly savedAt: number;
  readonly customerMode: 'existing' | 'inline';
  readonly selectedCustomerId: string;
  readonly selectedCustomerSummary: ManualOrderCustomerCandidateDto | null;
  readonly inlineName: string;
  readonly inlinePhone: string;
  readonly inlineEmail: string;
  readonly salesChannel: ManualOrderSalesChannel;
  readonly deliveryMethod?: 'HOME_DELIVERY' | 'CUSTOMER_PICKUP';
  readonly pickupAddressOverride?: string;
  readonly pickupInstructions?: string;
  readonly pickupRecipientName?: string;
  readonly pickupRecipientPhone?: string;
  readonly locationId: string;
  readonly paymentMethod: string;
  readonly lines: readonly EditableOrderLine[];
  readonly discounts: readonly EditableDiscount[];
  readonly deliveryAddress: ManualOrderDeliveryFormState;
  readonly customDeliveryAmount: string;
  readonly initialNote: string;
  readonly isGift: boolean;
  readonly giftMessage: string;
  readonly hidePricesOnParcel: boolean;
  readonly advancePayment: EditableAdvancePayment;
}

export function loadManualOrderDraft(): ManualOrderDraftSnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ManualOrderDraftSnapshot;
    if (!parsed || typeof parsed.savedAt !== 'number') return null;
    if (Date.now() - parsed.savedAt > DRAFT_MAX_AGE_MS) {
      window.localStorage.removeItem(DRAFT_STORAGE_KEY);
      return null;
    }
    const meaningful =
      Boolean(parsed.selectedCustomerId) ||
      Boolean(parsed.inlineName) ||
      Boolean(parsed.inlinePhone) ||
      (Array.isArray(parsed.lines) && parsed.lines.length > 0) ||
      Boolean(parsed.deliveryAddress?.addressLine1) ||
      Boolean(parsed.initialNote);
    return meaningful ? parsed : null;
  } catch {
    return null;
  }
}

export function clearManualOrderDraft(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(DRAFT_STORAGE_KEY);
  } catch {
    // Ignore storage quota / privacy mode errors.
  }
}

export function useManualOrderDraftAutosave(
  enabled: boolean,
  snapshot: Omit<ManualOrderDraftSnapshot, 'savedAt'>,
) {
  React.useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;
    const timer = setTimeout(() => {
      const meaningful =
        Boolean(snapshot.selectedCustomerId) ||
        Boolean(snapshot.inlineName) ||
        Boolean(snapshot.inlinePhone) ||
        snapshot.lines.length > 0 ||
        Boolean(snapshot.deliveryAddress.addressLine1) ||
        Boolean(snapshot.initialNote);
      if (!meaningful) return;
      try {
        const payload: ManualOrderDraftSnapshot = {
          ...snapshot,
          savedAt: Date.now(),
        };
        window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(payload));
      } catch {
        // Ignore storage quota errors cleanly.
      }
    }, 600);
    return () => clearTimeout(timer);
  }, [enabled, snapshot]);
}
