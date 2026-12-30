'use client';

import * as React from 'react';
import {
  ChevronDown,
  ChevronUp,
  CircleAlert,
  CreditCard,
  Gift,
  History,
  Loader2,
  ShieldAlert,
  Smartphone,
  StickyNote,
  Truck,
  Wallet,
} from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';

import type {
  CreateManualOrderInputDto,
  CustomerAddressDto,
  CustomerDetailDto,
  ManualOrderCustomerCandidateDto,
  ManualOrderVariantOptionDto,
  OrderDetailDto,
} from '@maevelle/contracts';

import { useAdminCapability, useAdminContext } from '@/components/admin-capabilities';
import { ADMIN_MOTION, AnimatePresence, motion } from '@/components/motion/motion-primitives';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ErrorState } from '@/components/ui/page-shell';
import { Textarea } from '@/components/ui/textarea';
import { useUnsavedChangesGuard } from '@/hooks/use-unsaved-changes-guard';
import { fetchApiData } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { DeliveryQuoteSimulation } from './delivery-pricing/types';
import { CustomerSearchCombobox } from './manual-order/customer-search-combobox';
import { DeliveryAddressSection } from './manual-order/delivery-address-section';
import { DiscountsSection } from './manual-order/discounts-section';
import { InlineCustomerSection } from './manual-order/inline-customer-section';
import { LocationPicker } from './manual-order/location-picker';
import { OrderItemsEditor } from './manual-order/order-items-editor';
import { OrderSummaryPanel } from './manual-order/order-summary-panel';
import { SmartPastePanel } from './manual-order/smart-paste-panel';
import {
  cleanBdPhoneInput,
  computeDiscountMinor,
  EMPTY_ADDRESS,
  EMPTY_ADVANCE_PAYMENT,
  formatBdtFromMinor,
  formatDecimal4Plain,
  isLikelyValidBdPhone,
  isValidNonNegativeDecimal,
  multiplyDecimal4Minor,
  normalizeBanglaDigits,
  parseDecimal4,
  SALES_CHANNELS,
  sanitizeDecimalInput,
  type EditableAdvancePayment,
  type EditableDiscount,
  type EditableOrderLine,
  type ManualOrderDeliveryFormState,
  type ManualOrderDiscountType,
  type ManualOrderSalesChannel,
  type ParsedSocialOrder,
} from './manual-order/types';
import { useManualOrderBootstrap } from './manual-order/use-manual-order-bootstrap';
import {
  clearManualOrderDraft,
  loadManualOrderDraft,
  useManualOrderDraftAutosave,
  type ManualOrderDraftSnapshot,
} from './manual-order/use-manual-order-draft';

const DEFAULT_CURRENCY = 'BDT';

function paymentIcon(code: string) {
  if (code === 'COD') return Truck;
  if (code.includes('BKASH') || code.includes('NAGAD')) return Smartphone;
  return CreditCard;
}

function SectionCard({
  step,
  title,
  description,
  headerAction,
  children,
}: {
  readonly step?: number;
  readonly title: string;
  readonly description?: string;
  readonly headerAction?: React.ReactNode;
  readonly children: React.ReactNode;
}) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={ADMIN_MOTION.panel}
      className="rounded-2xl border border-border bg-card shadow-2xs"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border/70 px-4 py-3.5 sm:px-5">
        <div className="flex min-w-0 items-start gap-2.5">
          {step ? (
            <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 font-mono text-xs font-semibold text-primary tabular-nums">
              {step}
            </span>
          ) : null}
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-foreground sm:text-base">{title}</h2>
            {description ? <p className="text-xs text-muted-foreground">{description}</p> : null}
          </div>
        </div>
        {headerAction}
      </div>
      <div className="p-4 sm:p-5">{children}</div>
    </motion.section>
  );
}

export function ManualOrderForm({
  initialCustomerId,
  onCancel,
  onCreated,
}: {
  readonly initialCustomerId?: string | undefined;
  readonly onCancel?: (() => void) | undefined;
  readonly onCreated?: ((order: OrderDetailDto) => void) | undefined;
} = {}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const adminContext = useAdminContext();
  const hasOrdersCreate = useAdminCapability('orders.create');
  const canCreateOrder = !adminContext.actorId || adminContext.isOwner || hasOrdersCreate;
  const queryCustomerId = initialCustomerId ?? searchParams.get('customerId') ?? '';

  const {
    locations,
    paymentMethods,
    deliveryRates,
    permissions,
    isLoading,
    bootstrapError,
    defaultLocationId,
    defaultPaymentMethod,
  } = useManualOrderBootstrap();

  const [busy, setBusy] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState('');
  const [pendingDraft, setPendingDraft] = React.useState<ManualOrderDraftSnapshot | null>(null);

  // Reuse the same idempotency key only for retries of the exact same payload.
  const idempotencyRef = React.useRef<{ fingerprint: string; key: string } | null>(null);

  // Customer state
  const [customerMode, setCustomerMode] = React.useState<'existing' | 'inline'>('existing');
  const [selectedCustomerId, setSelectedCustomerId] = React.useState<string>(queryCustomerId);
  const [selectedCustomerSummary, setSelectedCustomerSummary] =
    React.useState<ManualOrderCustomerCandidateDto | null>(null);
  const [selectedCustomerDetail, setSelectedCustomerDetail] =
    React.useState<CustomerDetailDto | null>(null);
  const [loadingCustomerDetail, setLoadingCustomerDetail] = React.useState(false);

  const [inlineName, setInlineName] = React.useState('');
  const [inlinePhone, setInlinePhone] = React.useState('');
  const [inlineEmail, setInlineEmail] = React.useState('');

  // Explicit link flags prevent overwriting intentionally cleared recipient fields.
  const deliveryLinkRef = React.useRef<{ name: boolean; phone: boolean }>({
    name: true,
    phone: true,
  });

  // Order metadata
  const [salesChannel, setSalesChannel] = React.useState<ManualOrderSalesChannel>('FACEBOOK');
  const [deliveryMethod, setDeliveryMethod] = React.useState<'HOME_DELIVERY' | 'CUSTOMER_PICKUP'>(
    'HOME_DELIVERY',
  );
  const [pickupAddressOverride, setPickupAddressOverride] = React.useState('');
  const [pickupInstructions, setPickupInstructions] = React.useState('');
  const [pickupRecipientName, setPickupRecipientName] = React.useState('');
  const [pickupRecipientPhone, setPickupRecipientPhone] = React.useState('');
  const [locationId, setLocationId] = React.useState('');
  const isPickup = deliveryMethod === 'CUSTOMER_PICKUP';
  const [paymentMethod, setPaymentMethod] = React.useState<
    CreateManualOrderInputDto['paymentMethod'] | ''
  >('');

  // Items, Discounts, Delivery
  const [lines, setLines] = React.useState<readonly EditableOrderLine[]>([]);
  const [discounts, setDiscounts] = React.useState<readonly EditableDiscount[]>([]);
  const [deliveryAddress, setDeliveryAddress] =
    React.useState<ManualOrderDeliveryFormState>(EMPTY_ADDRESS);
  const [quotedDeliveryAmount, setQuotedDeliveryAmount] = React.useState<string | null>(null);
  const [quotedDeliveryRuleName, setQuotedDeliveryRuleName] = React.useState<string | null>(null);
  const [quotingDelivery, setQuotingDelivery] = React.useState(false);
  const [customDeliveryAmount, setCustomDeliveryAmount] = React.useState('');

  // Optional extras: advance payment, note, gift
  const [advancePayment, setAdvancePayment] =
    React.useState<EditableAdvancePayment>(EMPTY_ADVANCE_PAYMENT);
  const [extrasOpen, setExtrasOpen] = React.useState(false);
  const [initialNote, setInitialNote] = React.useState('');
  const [isGift, setIsGift] = React.useState(false);
  const [giftMessage, setGiftMessage] = React.useState('');
  const [hidePricesOnParcel, setHidePricesOnParcel] = React.useState(false);

  // Check for saved draft on mount (skip when launching from a specific customer URL)
  React.useEffect(() => {
    if (queryCustomerId) return;
    const saved = loadManualOrderDraft();
    if (saved) setPendingDraft(saved);
  }, [queryCustomerId]);

  // Set default location & payment method once bootstrap finishes
  React.useEffect(() => {
    if (defaultLocationId) setLocationId((current) => current || defaultLocationId);
  }, [defaultLocationId]);

  React.useEffect(() => {
    if (defaultPaymentMethod) setPaymentMethod((current) => current || defaultPaymentMethod);
  }, [defaultPaymentMethod]);

  // Load full customer detail when an existing customer is selected (if permitted)
  React.useEffect(() => {
    if (!selectedCustomerId || !permissions.canViewCustomerDetails) {
      setSelectedCustomerDetail(null);
      return;
    }
    const controller = new AbortController();
    async function fetchDetail() {
      setLoadingCustomerDetail(true);
      try {
        const detail = await fetchApiData<CustomerDetailDto>(
          `/admin/customers/${selectedCustomerId}`,
          { signal: controller.signal },
        );
        setSelectedCustomerDetail(detail);

        const activeRestrictions = (detail.restrictions ?? [])
          .filter((r) => r.status === 'ACTIVE')
          .map((r) => r.restrictionType);

        setSelectedCustomerSummary((prev) =>
          prev && prev.id === detail.id
            ? {
                ...prev,
                activeRestrictions,
                displayReference: detail.displayReference ?? prev.displayReference,
              }
            : {
                id: detail.id,
                customerNumber: detail.customerNumber,
                displayReference: detail.displayReference ?? null,
                displayName: detail.displayName,
                status: detail.status,
                primaryPhone: detail.primaryPhone ?? detail.phones?.[0]?.phone ?? null,
                primaryEmail: detail.primaryEmail ?? detail.emails?.[0]?.email ?? null,
                orderCount: detail.orderCount ?? 0,
                totalSpend: detail.totalSpend ?? '0',
                lastOrderAt: detail.lastOrderAt ?? null,
                activeRestrictions,
                matchReason: 'RECENT',
              },
        );

        const defaultAddress =
          detail.addresses?.find((a) => a.isDefault) ?? detail.addresses?.[0];
        const rawPhone =
          defaultAddress?.phone ||
          detail.phones?.find((p) => p.isPrimary)?.phone ||
          detail.primaryPhone ||
          detail.phones?.[0]?.phone ||
          '';
        // Never copy a masked phone number (e.g. ••••5678 or 017****5678) into the editable input.
        const safePhone =
          permissions.canViewSensitiveCustomers && rawPhone && !/[*•]/.test(rawPhone)
            ? cleanBdPhoneInput(rawPhone)
            : '';

        setDeliveryAddress({
          recipientName: defaultAddress?.recipientName || detail.displayName || '',
          phone: safePhone,
          geographyNodeId: defaultAddress?.geographyNodeId || '',
          geographyNodeLabel: defaultAddress?.geographyName || defaultAddress?.area || '',
          addressLine1: defaultAddress?.addressLine1 || '',
          addressLine2: defaultAddress?.addressLine2 || '',
          instructions: defaultAddress?.instructions || '',
          area: defaultAddress?.area || '',
          city: defaultAddress?.city || '',
          district: defaultAddress?.district || '',
          postalCode: defaultAddress?.postalCode || '',
          saveToCustomer: false,
        });
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
      } finally {
        if (!controller.signal.aborted) setLoadingCustomerDetail(false);
      }
    }
    void fetchDetail();
    return () => controller.abort();
  }, [selectedCustomerId, permissions.canViewCustomerDetails, permissions.canViewSensitiveCustomers]);

  // Live delivery quote simulation whenever geographyNodeId changes (skipped for Customer Pickup)
  React.useEffect(() => {
    const areaId = deliveryAddress.geographyNodeId;
    if (isPickup || !areaId) {
      setQuotedDeliveryAmount(null);
      setQuotedDeliveryRuleName(null);
      setQuotingDelivery(false);
      return;
    }

    const controller = new AbortController();
    async function quote() {
      setQuotingDelivery(true);
      try {
        const result = await fetchApiData<DeliveryQuoteSimulation>(
          '/admin/orders/delivery-pricing-rules/simulate',
          {
            method: 'POST',
            body: JSON.stringify({
              countryCode: 'BD',
              currency: DEFAULT_CURRENCY,
              geographyNodeId: areaId,
            }),
            signal: controller.signal,
          },
        );
        if (result.matched && result.quote) {
          setQuotedDeliveryAmount(result.quote.amount);
          setQuotedDeliveryRuleName(result.quote.ruleName);
        } else {
          setQuotedDeliveryAmount(null);
          setQuotedDeliveryRuleName(null);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setQuotedDeliveryAmount(null);
        setQuotedDeliveryRuleName(null);
      } finally {
        if (!controller.signal.aborted) setQuotingDelivery(false);
      }
    }
    void quote();
    return () => controller.abort();
  }, [isPickup, deliveryAddress.geographyNodeId]);

  // Autosave draft to localStorage while operator works
  useManualOrderDraftAutosave(!busy && !pendingDraft && !isLoading, {
    customerMode,
    selectedCustomerId,
    selectedCustomerSummary,
    inlineName,
    inlinePhone,
    inlineEmail,
    salesChannel,
    deliveryMethod,
    pickupAddressOverride,
    pickupInstructions,
    pickupRecipientName,
    pickupRecipientPhone,
    locationId,
    paymentMethod,
    lines,
    discounts,
    deliveryAddress,
    customDeliveryAmount,
    initialNote,
    isGift,
    giftMessage,
    hidePricesOnParcel,
    advancePayment,
  });

  function restoreDraft(draft: ManualOrderDraftSnapshot) {
    setCustomerMode(draft.customerMode);
    setSelectedCustomerId(draft.selectedCustomerId);
    setSelectedCustomerSummary(draft.selectedCustomerSummary);
    setInlineName(draft.inlineName);
    setInlinePhone(draft.inlinePhone);
    setInlineEmail(draft.inlineEmail);
    setSalesChannel(draft.salesChannel);
    if (draft.deliveryMethod === 'CUSTOMER_PICKUP' || draft.deliveryMethod === 'HOME_DELIVERY') {
      setDeliveryMethod(draft.deliveryMethod);
    }
    setPickupAddressOverride(draft.pickupAddressOverride ?? '');
    setPickupInstructions(draft.pickupInstructions ?? '');
    setPickupRecipientName(draft.pickupRecipientName ?? '');
    setPickupRecipientPhone(draft.pickupRecipientPhone ?? '');
    if (draft.locationId && locations.some((l) => l.id === draft.locationId)) {
      setLocationId(draft.locationId);
    }
    if (draft.paymentMethod) {
      setPaymentMethod(draft.paymentMethod as CreateManualOrderInputDto['paymentMethod']);
    }
    setLines(draft.lines ?? []);
    setDiscounts(draft.discounts ?? []);
    setDeliveryAddress(draft.deliveryAddress ?? EMPTY_ADDRESS);
    setCustomDeliveryAmount(draft.customDeliveryAmount ?? '');
    setInitialNote(draft.initialNote ?? '');
    setIsGift(Boolean(draft.isGift));
    setGiftMessage(draft.giftMessage ?? '');
    setHidePricesOnParcel(Boolean(draft.hidePricesOnParcel));
    setAdvancePayment(draft.advancePayment ?? EMPTY_ADVANCE_PAYMENT);
    if (draft.initialNote || draft.isGift) setExtrasOpen(true);
    setPendingDraft(null);
  }

  // Clean mode switching: switching to New/Social clears previous customer restrictions & address!
  function switchCustomerMode(nextMode: 'existing' | 'inline') {
    if (nextMode === customerMode) return;
    setCustomerMode(nextMode);
    if (nextMode === 'inline') {
      if (selectedCustomerId) {
        setSelectedCustomerId('');
        setSelectedCustomerSummary(null);
        setSelectedCustomerDetail(null);
        setDeliveryAddress(EMPTY_ADDRESS);
        deliveryLinkRef.current = { name: true, phone: true };
      }
    }
  }

  function handleApplySmartPaste(parsed: ParsedSocialOrder) {
    if (parsed.name || parsed.phone) {
      setCustomerMode('inline');
      setSelectedCustomerId('');
      setSelectedCustomerSummary(null);
      setSelectedCustomerDetail(null);
      if (parsed.name) setInlineName(parsed.name);
      if (parsed.phone) setInlinePhone(cleanBdPhoneInput(parsed.phone));
    }
    setDeliveryAddress((prev) => ({
      ...prev,
      ...(parsed.name ? { recipientName: parsed.name } : {}),
      ...(parsed.phone ? { phone: cleanBdPhoneInput(parsed.phone) } : {}),
      ...(parsed.address ? { addressLine1: parsed.address } : {}),
      ...(parsed.geographyNodeId
        ? {
            geographyNodeId: parsed.geographyNodeId,
            geographyNodeLabel: parsed.geographyNodeLabel,
            city: parsed.city,
          }
        : {}),
      ...(parsed.note ? { instructions: parsed.note } : {}),
    }));
    deliveryLinkRef.current = { name: false, phone: false };
  }

  // Line item handlers (duplicate variant automatically increments qty)
  function handleAddVariant(variant: ManualOrderVariantOptionDto) {
    setLines((current) => {
      const existing = current.find((line) => line.variant.id === variant.id);
      if (existing) {
        const nextQty = Math.max(1, (Number.parseInt(existing.quantity, 10) || 0) + 1);
        return current.map((line) =>
          line.key === existing.key ? { ...line, quantity: String(nextQty), variant } : line,
        );
      }
      const catalogPrice = variant.unitPrice
        ? formatDecimal4Plain(parseDecimal4(variant.unitPrice))
        : '';
      return [
        ...current,
        {
          key: crypto.randomUUID(),
          variant,
          quantity: '1',
          unitPrice: catalogPrice,
          catalogUnitPrice: variant.unitPrice,
        },
      ];
    });
  }

  function handleUpdateLine(
    key: string,
    changes: Partial<Pick<EditableOrderLine, 'quantity' | 'unitPrice'>>,
  ) {
    setLines((current) =>
      current.map((line) => (line.key === key ? { ...line, ...changes } : line)),
    );
  }

  function handleRemoveLine(key: string) {
    setLines((current) => current.filter((line) => line.key !== key));
  }

  function handleRefreshVariantsStock(updated: readonly ManualOrderVariantOptionDto[]) {
    const byId = new Map(updated.map((item) => [item.id, item]));
    setLines((current) =>
      current.map((line) => {
        const fresh = byId.get(line.variant.id);
        return fresh ? { ...line, variant: fresh } : line;
      }),
    );
  }

  // Discount handlers
  function handleAddDiscount(preset?: {
    label: string;
    type: ManualOrderDiscountType;
    value: string;
  }) {
    setDiscounts((current) => [
      ...current,
      {
        key: crypto.randomUUID(),
        label: preset?.label ?? '',
        type: preset?.type ?? 'FIXED_AMOUNT',
        value: preset?.value ?? '',
        couponCode: '',
        couponStatus: 'idle',
      },
    ]);
  }

  function handleUpdateDiscount(key: string, changes: Partial<Omit<EditableDiscount, 'key'>>) {
    setDiscounts((current) =>
      current.map((item) => (item.key === key ? { ...item, ...changes } : item)),
    );
  }

  function handleRemoveDiscount(key: string) {
    setDiscounts((current) => current.filter((item) => item.key !== key));
  }

  // Live totals
  const subtotalMinor = React.useMemo(
    () =>
      lines.reduce((sum, line) => {
        if (!isValidNonNegativeDecimal(line.unitPrice)) return sum;
        return sum + multiplyDecimal4Minor(line.quantity || '0', line.unitPrice);
      }, 0n),
    [lines],
  );

  const totalUnits = React.useMemo(
    () => lines.reduce((sum, line) => sum + (Number.parseInt(line.quantity, 10) || 0), 0),
    [lines],
  );

  const totalDiscountMinor = React.useMemo(
    () => discounts.reduce((sum, discount) => sum + computeDiscountMinor(subtotalMinor, discount), 0n),
    [discounts, subtotalMinor],
  );

  const hasCustomDelivery = !isPickup && customDeliveryAmount.trim() !== '';
  const isCustomDeliveryValid =
    isPickup || !hasCustomDelivery || isValidNonNegativeDecimal(customDeliveryAmount);
  const deliveryMinor = isPickup
    ? 0n
    : hasCustomDelivery
      ? isCustomDeliveryValid
        ? parseDecimal4(customDeliveryAmount)
        : 0n
      : quotedDeliveryAmount !== null
        ? parseDecimal4(quotedDeliveryAmount)
        : 0n;
  const deliverySourceLabel = isPickup
    ? 'Pickup (Free)'
    : hasCustomDelivery
      ? !isCustomDeliveryValid
        ? 'Invalid'
        : Number(customDeliveryAmount) === 0
          ? 'Free'
          : 'Custom'
      : quotedDeliveryAmount !== null
        ? 'Rule'
        : 'Pending';

  const grandTotalMinor =
    subtotalMinor - (totalDiscountMinor > subtotalMinor ? subtotalMinor : totalDiscountMinor) +
    deliveryMinor;

  // Derived customer restrictions ONLY apply in existing mode
  const activeCustomerRestrictions = React.useMemo(() => {
    if (customerMode !== 'existing' || !selectedCustomerId) return [];
    return (
      selectedCustomerSummary?.activeRestrictions ??
      selectedCustomerDetail?.restrictions
        ?.filter((r) => r.status === 'ACTIVE')
        .map((r) => r.restrictionType) ??
      []
    );
  }, [customerMode, selectedCustomerId, selectedCustomerSummary, selectedCustomerDetail]);

  const isOrderingBlocked = activeCustomerRestrictions.includes('ORDERING_BLOCKED');
  const isCodRestricted = activeCustomerRestrictions.includes('COD_RESTRICTED');

  const selectedLocation = React.useMemo(
    () => locations.find((loc) => loc.id === locationId) ?? null,
    [locations, locationId],
  );

  // Blockers & warnings
  const { blockers, warnings } = React.useMemo(() => {
    const nextBlockers: string[] = [];
    const nextWarnings: string[] = [];

    if (customerMode === 'existing') {
      if (!selectedCustomerId) nextBlockers.push('Select an existing customer.');
    } else {
      if (!inlineName.trim()) nextBlockers.push('Enter the customer name.');
      if (!inlinePhone.trim()) nextBlockers.push('Enter the customer phone number.');
      else if (!isLikelyValidBdPhone(inlinePhone))
        nextBlockers.push('Enter a valid customer mobile number (e.g. 01712345678).');
    }

    if (isOrderingBlocked) {
      nextBlockers.push('Selected customer is blocked from placing new orders.');
    }
    if (paymentMethod === 'COD' && isCodRestricted) {
      nextBlockers.push('COD is restricted for this customer. Choose bKash or Nagad.');
    }
    if (!locationId) {
      nextBlockers.push('Select a stock-holding warehouse location.');
    } else if (isPickup && selectedLocation && selectedLocation.supportsPickup === false) {
      nextBlockers.push(
        'The selected location does not support Customer Pickup. Enable CUSTOMER_PICKUP on that warehouse or pick another location.',
      );
    }
    if (lines.length === 0) {
      nextBlockers.push('Add at least one product item.');
    }
    for (const line of lines) {
      if (!isValidNonNegativeDecimal(line.unitPrice)) {
        nextBlockers.push(`Enter a valid unit price for ${line.variant.sku}.`);
      }
      const qty = Number.parseInt(line.quantity, 10) || 0;
      if (qty < 1) {
        nextBlockers.push(`Quantity for ${line.variant.sku} must be at least 1.`);
      }
      if (line.variant.availableQuantity !== null && qty > line.variant.availableQuantity) {
        nextBlockers.push(
          `${line.variant.productTitle} (${line.variant.sku}) only has ${line.variant.availableQuantity} available at this location.`,
        );
      }
    }
    for (const discount of discounts) {
      const val = discount.value.trim();
      if (val !== '' && !isValidNonNegativeDecimal(val)) {
        nextBlockers.push(`Discount "${discount.label || 'Manual discount'}" has an invalid amount.`);
      } else if (discount.type === 'PERCENTAGE' && parseDecimal4(val) > 100n * 10_000n) {
        nextBlockers.push('Percentage discount cannot exceed 100%.');
      }
    }
    if (subtotalMinor > 0n && totalDiscountMinor > subtotalMinor) {
      nextBlockers.push('Total discounts exceed the order subtotal.');
    }
    if (!paymentMethod) {
      nextBlockers.push('Select a payment method.');
    }
    if (!isPickup) {
      if (!deliveryAddress.recipientName.trim()) {
        nextBlockers.push('Enter the delivery recipient name.');
      }
      if (!deliveryAddress.phone.trim() || !isLikelyValidBdPhone(deliveryAddress.phone)) {
        nextBlockers.push('Enter a valid delivery mobile number.');
      }
      if (!deliveryAddress.addressLine1.trim()) {
        nextBlockers.push('Enter the detailed delivery address.');
      }
      if (!isCustomDeliveryValid) {
        nextBlockers.push('Enter a valid custom delivery amount.');
      } else if (!hasCustomDelivery && !deliveryAddress.geographyNodeId) {
        nextBlockers.push(
          'Select a delivery area (Inside Dhaka / Outside Dhaka) or set a custom charge.',
        );
      } else if (!hasCustomDelivery && quotedDeliveryAmount === null && !quotingDelivery) {
        nextWarnings.push(
          'No delivery rate matched this area. Set a custom delivery charge if needed.',
        );
      }
    } else if (pickupRecipientPhone.trim() && !isLikelyValidBdPhone(pickupRecipientPhone)) {
      nextBlockers.push('Enter a valid pickup recipient mobile number.');
    }

    if (advancePayment.enabled && advancePayment.customerReference.trim()) {
      if (
        advancePayment.claimedAmount.trim() &&
        !isValidNonNegativeDecimal(advancePayment.claimedAmount)
      ) {
        nextBlockers.push('Enter a valid advance payment amount.');
      }
      if (
        advancePayment.payerReference.trim() &&
        !/^01[3-9]\d{8}$/.test(normalizeBanglaDigits(advancePayment.payerReference.trim()))
      ) {
        nextBlockers.push('Advance sending mobile must be an 11-digit BD number (01XXXXXXXXX).');
      }
    }

    if (
      lines.some(
        (line) =>
          line.variant.availableQuantity !== null &&
          line.variant.availableQuantity <= 5 &&
          line.variant.availableQuantity > 0,
      )
    ) {
      nextWarnings.push('One or more items have low stock (≤5 units) at this location.');
    }

    return { blockers: nextBlockers, warnings: nextWarnings };
  }, [
    customerMode,
    selectedCustomerId,
    inlineName,
    inlinePhone,
    isOrderingBlocked,
    isCodRestricted,
    paymentMethod,
    locationId,
    selectedLocation,
    isPickup,
    pickupRecipientPhone,
    lines,
    discounts,
    subtotalMinor,
    totalDiscountMinor,
    deliveryAddress,
    hasCustomDelivery,
    isCustomDeliveryValid,
    quotedDeliveryAmount,
    quotingDelivery,
    advancePayment,
  ]);

  const selectedChannelLabel =
    SALES_CHANNELS.find((ch) => ch.value === salesChannel)?.label ?? salesChannel;
  const savedAddresses: readonly CustomerAddressDto[] = selectedCustomerDetail?.addresses ?? [];

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || isLoading) return;
    if (blockers.length > 0) {
      setErrorMessage(blockers[0]!);
      return;
    }

    setBusy(true);
    setErrorMessage('');

    const payloadDiscounts = discounts
      .map((discount) => ({
        label: discount.label.trim() || 'Manual discount',
        type: discount.type,
        value: discount.value.trim(),
        ...(discount.couponCode.trim() ? { couponCode: discount.couponCode.trim() } : {}),
      }))
      .filter((discount) => discount.value !== '' && parseDecimal4(discount.value) > 0n);

    const hasAdvancePayment =
      advancePayment.enabled && advancePayment.customerReference.trim().length > 0;

    const payload: CreateManualOrderInputDto = {
      locationId,
      deliveryMethod,
      ...(isPickup
        ? {
            pickupLocationId: locationId,
            pickupDetails: {
              addressOverride: pickupAddressOverride.trim() || null,
              instructions: pickupInstructions.trim() || null,
              recipientName: pickupRecipientName.trim() || null,
              recipientPhone: pickupRecipientPhone.trim()
                ? normalizeBanglaDigits(pickupRecipientPhone.trim())
                : null,
            },
          }
        : {}),
      paymentMethod: paymentMethod as CreateManualOrderInputDto['paymentMethod'],
      salesChannel,
      currency: DEFAULT_CURRENCY,
      ...(customerMode === 'inline'
        ? {
            customer: {
              name: inlineName.trim(),
              phone: normalizeBanglaDigits(inlinePhone.trim()),
              ...(inlineEmail.trim() ? { email: inlineEmail.trim() } : {}),
            },
          }
        : {
            customerId: selectedCustomerId,
          }),
      ...(hasCustomDelivery ? { deliveryAmount: customDeliveryAmount.trim() } : {}),
      ...(payloadDiscounts.length > 0 ? { discounts: payloadDiscounts } : {}),
      ...(initialNote.trim() ? { initialNote: initialNote.trim() } : {}),
      ...(isGift
        ? {
            isGift: true,
            ...(giftMessage.trim() ? { giftMessage: giftMessage.trim() } : {}),
            hidePricesOnParcel,
          }
        : {}),
      ...(hasAdvancePayment
        ? {
            advancePayment: {
              customerReference: advancePayment.customerReference.trim(),
              ...(advancePayment.payerReference.trim()
                ? { payerReference: normalizeBanglaDigits(advancePayment.payerReference.trim()) }
                : {}),
              ...(advancePayment.claimedAmount.trim()
                ? { claimedAmount: advancePayment.claimedAmount.trim() }
                : {}),
            },
          }
        : {}),
      lines: lines.map((line) => ({
        variantId: line.variant.id,
        quantity: String(Math.max(1, Number.parseInt(line.quantity, 10) || 1)),
        unitPrice: line.unitPrice.trim(),
      })),
      ...(isPickup
        ? {}
        : {
            deliveryAddress: {
              recipientName: deliveryAddress.recipientName.trim(),
              phone: normalizeBanglaDigits(deliveryAddress.phone.trim()),
              addressLine1: deliveryAddress.addressLine1.trim(),
              ...(deliveryAddress.addressLine2.trim()
                ? { addressLine2: deliveryAddress.addressLine2.trim() }
                : {}),
              ...(deliveryAddress.geographyNodeId
                ? { geographyNodeId: deliveryAddress.geographyNodeId }
                : {}),
              ...(deliveryAddress.instructions.trim()
                ? { instructions: deliveryAddress.instructions.trim() }
                : {}),
              ...(deliveryAddress.area.trim() ? { area: deliveryAddress.area.trim() } : {}),
              ...(deliveryAddress.city.trim() ? { city: deliveryAddress.city.trim() } : {}),
              ...(deliveryAddress.district.trim()
                ? { district: deliveryAddress.district.trim() }
                : {}),
              ...(deliveryAddress.postalCode.trim()
                ? { postalCode: deliveryAddress.postalCode.trim() }
                : {}),
              countryCode: 'BD',
              saveToCustomer: customerMode === 'existing' && deliveryAddress.saveToCustomer,
            },
          }),
    };

    try {
      const serialized = JSON.stringify(payload);
      if (!idempotencyRef.current || idempotencyRef.current.fingerprint !== serialized) {
        idempotencyRef.current = { fingerprint: serialized, key: crypto.randomUUID() };
      }
      const order = await fetchApiData<OrderDetailDto>('/admin/orders', {
        method: 'POST',
        body: serialized,
        headers: { 'idempotency-key': idempotencyRef.current.key },
      });
      idempotencyRef.current = null;
      clearManualOrderDraft();
      if (onCreated) {
        onCreated(order);
      } else {
        router.push(`/orders/${order.id}`);
      }
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Order could not be created.');
      setBusy(false);
    }
  }

  const isDirty =
    !busy &&
    ((Boolean(selectedCustomerId) && selectedCustomerId !== queryCustomerId) ||
      Boolean(inlineName) ||
      Boolean(inlinePhone) ||
      Boolean(deliveryAddress.addressLine1) ||
      lines.length > 0 ||
      discounts.length > 0 ||
      Boolean(initialNote));

  const { guardDialog } = useUnsavedChangesGuard({ when: isDirty });

  if (!canCreateOrder) {
    return (
      <ErrorState
        title="Permission required"
        message="Your account requires the orders.create capability to create manual orders."
      />
    );
  }

  const customerLabel =
    customerMode === 'existing'
      ? selectedCustomerSummary?.displayName ?? selectedCustomerDetail?.displayName ?? null
      : inlineName.trim() || null;

  const advanceAmountLabel =
    advancePayment.enabled &&
    advancePayment.customerReference.trim() &&
    isValidNonNegativeDecimal(advancePayment.claimedAmount)
      ? formatBdtFromMinor(parseDecimal4(advancePayment.claimedAmount), DEFAULT_CURRENCY)
      : null;

  const displayError = errorMessage || bootstrapError;

  return (
    <div className="space-y-5 pb-20 lg:pb-0">
      {guardDialog}

      {/* Draft Recovery Banner */}
      <AnimatePresence initial={false}>
        {pendingDraft ? (
          <motion.div
            key="draft-banner"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={ADMIN_MOTION.panel}
            className="overflow-hidden"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-info/40 bg-info/10 px-4 py-3 text-sm">
              <div className="flex items-center gap-2.5">
                <History className="size-4 shrink-0 text-info" aria-hidden="true" />
                <div>
                  <p className="font-medium text-foreground">Unsaved manual order draft found</p>
                  <p className="text-xs text-muted-foreground">
                    {pendingDraft.lines.length} item{pendingDraft.lines.length === 1 ? '' : 's'} ·
                    Saved {new Date(pendingDraft.savedAt).toLocaleTimeString('en-BD', { hour: '2-digit', minute: '2-digit' })}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    clearManualOrderDraft();
                    setPendingDraft(null);
                  }}
                >
                  Discard
                </Button>
                <Button type="button" size="sm" onClick={() => restoreDraft(pendingDraft)}>
                  Restore draft
                </Button>
              </div>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* Error Alert */}
      <AnimatePresence initial={false}>
        {displayError ? (
          <motion.div
            key="form-error"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={ADMIN_MOTION.fast}
            className="flex items-start gap-2.5 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
            role="alert"
          >
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <p>{displayError}</p>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <form
        onSubmit={handleSubmit}
        noValidate
        className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start"
      >
        {/* Left column — focused step cards */}
        <div className="min-w-0 space-y-5">
          {/* 1. Customer */}
          <SectionCard
            step={1}
            title="Customer"
            description="Search existing customers by name, phone, or Display ID — or add a new social buyer with live duplicate checks."
            headerAction={
              <div className="flex flex-wrap items-center gap-2">
                <SmartPastePanel onApply={handleApplySmartPaste} disabled={busy} />
                <div
                  role="tablist"
                  aria-label="Customer selection mode"
                  onKeyDown={(event) => {
                    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                      event.preventDefault();
                      switchCustomerMode(customerMode === 'existing' ? 'inline' : 'existing');
                    }
                  }}
                  className="relative flex rounded-lg border border-border bg-muted/40 p-0.5 text-xs"
                >
                  {(['existing', 'inline'] as const).map((mode) => {
                    const active = customerMode === mode;
                    return (
                      <button
                        key={mode}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        tabIndex={active ? 0 : -1}
                        onClick={() => switchCustomerMode(mode)}
                        className={cn(
                          'relative rounded-md px-3 py-1.5 font-medium transition-colors',
                          active ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
                        )}
                      >
                        {active ? (
                          <motion.span
                            layoutId="manual-order-customer-mode-pill"
                            transition={ADMIN_MOTION.spring}
                            className="absolute inset-0 rounded-md bg-card shadow-2xs"
                            aria-hidden="true"
                          />
                        ) : null}
                        <span className="relative z-10">
                          {mode === 'existing' ? 'Existing Customer' : 'New / Social'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            }
          >
            <AnimatePresence mode="wait" initial={false}>
              {customerMode === 'existing' ? (
                <motion.div
                  key="customer-existing"
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={ADMIN_MOTION.fast}
                  className="space-y-2.5"
                >
                  <div className="flex items-center gap-2">
                    <div className="min-w-0 flex-1">
                      <CustomerSearchCombobox
                        selectedId={selectedCustomerId}
                        selectedSummary={selectedCustomerSummary}
                        loadingInitial={loadingCustomerDetail}
                        disabled={busy}
                        onSelect={(customer) => {
                          setSelectedCustomerSummary(customer);
                          setSelectedCustomerId(customer.id);
                        }}
                        onClear={() => {
                          setSelectedCustomerId('');
                          setSelectedCustomerSummary(null);
                          setSelectedCustomerDetail(null);
                          setDeliveryAddress(EMPTY_ADDRESS);
                        }}
                        onSwitchToNew={() => switchCustomerMode('inline')}
                      />
                    </div>
                    {loadingCustomerDetail && selectedCustomerSummary ? (
                      <Loader2 className="size-4 shrink-0 animate-spin text-primary" aria-hidden="true" />
                    ) : null}
                  </div>

                  {activeCustomerRestrictions.length > 0 ? (
                    <div className="flex items-start gap-2 rounded-xl border border-destructive/40 bg-destructive/5 p-3 text-xs text-destructive">
                      <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                      <div className="space-y-0.5">
                        <p className="font-semibold">
                          Active restrictions on this customer account
                        </p>
                        <p>
                          {isOrderingBlocked
                            ? 'This customer is blocked from placing new orders.'
                            : isCodRestricted
                              ? 'Cash on Delivery (COD) is restricted. Select bKash or Nagad to proceed.'
                              : 'Review customer restrictions before confirming.'}
                        </p>
                      </div>
                    </div>
                  ) : null}
                </motion.div>
              ) : (
                <motion.div
                  key="customer-inline"
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={ADMIN_MOTION.fast}
                >
                  <InlineCustomerSection
                    name={inlineName}
                    phone={inlinePhone}
                    email={inlineEmail}
                    canViewSensitiveCustomers={permissions.canViewSensitiveCustomers}
                    disabled={busy}
                    onNameChange={(val) => {
                      setInlineName(val);
                      if (deliveryLinkRef.current.name) {
                        setDeliveryAddress((prev) => ({ ...prev, recipientName: val }));
                      }
                    }}
                    onPhoneChange={(val) => {
                      setInlinePhone(val);
                      if (deliveryLinkRef.current.phone) {
                        setDeliveryAddress((prev) => ({ ...prev, phone: val }));
                      }
                    }}
                    onEmailChange={setInlineEmail}
                    onSelectExisting={(customer) => {
                      setCustomerMode('existing');
                      setSelectedCustomerSummary(customer);
                      setSelectedCustomerId(customer.id);
                    }}
                  />
                </motion.div>
              )}
            </AnimatePresence>
          </SectionCard>

          {/* 2. Sales Channel & Stock Location */}
          <SectionCard
            step={2}
            title="Channel & Stock Location"
            description="Choose where this order came from and which active warehouse fulfills it."
          >
            <div className="grid gap-5 md:grid-cols-2">
              <div className="space-y-2">
                <span className="block text-sm font-medium text-foreground">Sales channel</span>
                <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Sales channel">
                  {SALES_CHANNELS.map((channel) => {
                    const active = salesChannel === channel.value;
                    return (
                      <button
                        key={channel.value}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        disabled={busy}
                        onClick={() => setSalesChannel(channel.value)}
                        className={cn(
                          'rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors',
                          active
                            ? 'border-primary bg-primary text-primary-foreground shadow-2xs'
                            : 'border-border bg-card text-foreground hover:border-primary/40 hover:bg-muted/60',
                        )}
                      >
                        {channel.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <label
                  htmlFor="manual-order-location"
                  className="block text-sm font-medium text-foreground"
                >
                  Stock location
                </label>
                <LocationPicker
                  id="manual-order-location"
                  locations={locations}
                  value={locationId}
                  loading={isLoading}
                  disabled={busy}
                  onChange={setLocationId}
                />
                <p className="text-[11px] text-muted-foreground">
                  Colored dot shows live sellable units available to reserve at each warehouse.
                </p>
              </div>
            </div>
          </SectionCard>

          {/* 3. Order Items */}
          <SectionCard
            step={3}
            title="Order Items"
            description="Search products to add with live stock and auto-filled prices. Edit any unit price directly — no override reason required."
          >
            <OrderItemsEditor
              locationId={locationId}
              locationName={selectedLocation?.name ?? ''}
              currency={DEFAULT_CURRENCY}
              lines={lines}
              disabled={busy}
              onAddVariant={handleAddVariant}
              onUpdateLine={handleUpdateLine}
              onRemoveLine={handleRemoveLine}
              onRefreshVariantsStock={handleRefreshVariantsStock}
              onSwitchLocation={(nextLocationId) => setLocationId(nextLocationId)}
            />
          </SectionCard>

          {/* 4. Fulfillment Method: Home Delivery OR Customer Pickup */}
          <SectionCard
            step={4}
            title={isPickup ? 'Customer Pickup Location' : 'Delivery Address'}
            description={
              isPickup
                ? 'Customer will collect directly from your selected warehouse (৳0 delivery charge).'
                : 'Same delivery fields and zone rates as Storefront Checkout.'
            }
            headerAction={
              <div
                role="radiogroup"
                aria-label="Fulfillment method"
                className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5 text-xs"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={!isPickup}
                  disabled={busy}
                  onClick={() => setDeliveryMethod('HOME_DELIVERY')}
                  className={cn(
                    'rounded-md px-2.5 py-1 font-medium transition-colors',
                    !isPickup
                      ? 'bg-card text-foreground shadow-2xs'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  Home Delivery
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={isPickup}
                  disabled={busy}
                  onClick={() => setDeliveryMethod('CUSTOMER_PICKUP')}
                  className={cn(
                    'rounded-md px-2.5 py-1 font-medium transition-colors',
                    isPickup
                      ? 'bg-primary text-primary-foreground shadow-2xs'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  Customer Pickup
                </button>
              </div>
            }
          >
            {isPickup ? (
              <div className="space-y-4">
                <div className="rounded-xl border border-border bg-muted/30 p-3.5 text-xs">
                  <p className="font-semibold text-foreground">
                    {selectedLocation?.name ?? 'Select a stock location in step 2'}
                  </p>
                  {selectedLocation?.addressSummary ? (
                    <p className="mt-0.5 text-muted-foreground">
                      Default pickup address: {selectedLocation.addressSummary}
                    </p>
                  ) : (
                    <p className="mt-0.5 text-muted-foreground">
                      No address saved on this warehouse yet — enter a custom pickup address below
                      if needed.
                    </p>
                  )}
                  {selectedLocation && selectedLocation.supportsPickup === false && (
                    <p className="mt-1.5 font-medium text-destructive">
                      This location does not have CUSTOMER_PICKUP enabled.
                    </p>
                  )}
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="manual-pickup-address-override">
                      Custom Pickup Address (Optional)
                    </Label>
                    <Input
                      id="manual-pickup-address-override"
                      value={pickupAddressOverride}
                      onChange={(e) => setPickupAddressOverride(e.target.value)}
                      disabled={busy}
                      placeholder="Leave blank to use the warehouse address"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="manual-pickup-recipient-name">
                      Pickup Person Name (Optional)
                    </Label>
                    <Input
                      id="manual-pickup-recipient-name"
                      value={pickupRecipientName}
                      onChange={(e) => setPickupRecipientName(e.target.value)}
                      disabled={busy}
                      placeholder="Defaults to buyer"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="manual-pickup-recipient-phone">
                      Pickup Person Phone (Optional)
                    </Label>
                    <Input
                      id="manual-pickup-recipient-phone"
                      value={pickupRecipientPhone}
                      onChange={(e) => setPickupRecipientPhone(e.target.value)}
                      inputMode="tel"
                      disabled={busy}
                      placeholder="01XXXXXXXXX"
                    />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="manual-pickup-instructions">
                      Pickup Instructions (Optional)
                    </Label>
                    <Textarea
                      id="manual-pickup-instructions"
                      value={pickupInstructions}
                      onChange={(e) => setPickupInstructions(e.target.value)}
                      rows={2}
                      disabled={busy}
                      placeholder="e.g. Call 30 minutes before coming to Kazipara."
                    />
                  </div>
                </div>
              </div>
            ) : (
              <DeliveryAddressSection
                value={deliveryAddress}
                onChange={(changes) => setDeliveryAddress((prev) => ({ ...prev, ...changes }))}
                onManualFieldEdit={(field) => {
                  if (field === 'recipientName') deliveryLinkRef.current.name = false;
                  if (field === 'phone') deliveryLinkRef.current.phone = false;
                }}
                savedAddresses={savedAddresses}
                selectedCustomerId={customerMode === 'existing' ? selectedCustomerId : ''}
                deliveryRates={deliveryRates}
                quotedDeliveryAmount={quotedDeliveryAmount}
                quotedDeliveryRuleName={quotedDeliveryRuleName}
                quotingDelivery={quotingDelivery}
                customDeliveryAmount={customDeliveryAmount}
                onCustomDeliveryAmountChange={setCustomDeliveryAmount}
                paymentMethod={paymentMethod}
                currency={DEFAULT_CURRENCY}
                canViewSensitiveCustomers={permissions.canViewSensitiveCustomers}
                disabled={busy}
              />
            )}
          </SectionCard>

          {/* 5. Discounts */}
          <SectionCard
            step={5}
            title="Discounts"
            description="Apply one or multiple labeled discounts (fixed BDT, percentage, or validated coupon code)."
            headerAction={
              discounts.length > 0 ? (
                <Badge variant="success" className="font-mono text-xs tabular-nums">
                  {discounts.length} applied
                </Badge>
              ) : null
            }
          >
            <DiscountsSection
              discounts={discounts}
              subtotalMinor={subtotalMinor}
              customerId={customerMode === 'existing' ? selectedCustomerId : ''}
              currency={DEFAULT_CURRENCY}
              disabled={busy}
              onAdd={handleAddDiscount}
              onUpdate={handleUpdateDiscount}
              onRemove={handleRemoveDiscount}
            />
          </SectionCard>

          {/* 6. Payment Method & Optional Advance Payment */}
          <SectionCard
            step={6}
            title="Payment Method"
            description="Choose how the customer will pay — optionally record an advance TrxID right away."
          >
            <div className="space-y-4">
              <div role="radiogroup" aria-label="Payment method" className="grid gap-3 sm:grid-cols-3">
                {paymentMethods.map((method) => {
                  const Icon = paymentIcon(method.code);
                  const selected = paymentMethod === method.code;
                  const blockedByCustomer = method.code === 'COD' && isCodRestricted;
                  return (
                    <button
                      key={method.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      disabled={busy}
                      onClick={() =>
                        setPaymentMethod(method.code as CreateManualOrderInputDto['paymentMethod'])
                      }
                      className={cn(
                        'flex min-h-16 items-center gap-3 rounded-xl border p-3.5 text-left transition-colors',
                        selected
                          ? blockedByCustomer
                            ? 'border-destructive bg-destructive/10 ring-1 ring-destructive/30'
                            : 'border-primary bg-primary-subtle/50 ring-1 ring-primary/30'
                          : 'border-border bg-card hover:border-primary/40 hover:bg-muted/40',
                      )}
                    >
                      <div
                        className={cn(
                          'flex size-9 shrink-0 items-center justify-center rounded-lg',
                          selected
                            ? blockedByCustomer
                              ? 'bg-destructive text-destructive-foreground'
                              : 'bg-primary text-primary-foreground'
                            : 'bg-muted text-muted-foreground',
                        )}
                      >
                        <Icon className="size-4" aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-foreground">
                          {method.code === 'COD' && isPickup ? 'Pay at Pickup (Cash)' : method.name}
                        </p>
                        {blockedByCustomer ? (
                          <p className="text-[11px] font-medium text-destructive">
                            Restricted for buyer
                          </p>
                        ) : method.code === 'COD' ? (
                          <p className="text-[11px] text-muted-foreground">
                            {isPickup ? 'Pay in person at pickup' : 'Pay on delivery'}
                          </p>
                        ) : (
                          <p className="text-[11px] text-muted-foreground">Manual verification</p>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Optional Advance / Partial Payment Capture */}
              <div className="overflow-hidden rounded-xl border border-border bg-muted/20">
                <label className="flex min-h-11 cursor-pointer items-center justify-between gap-2 px-4 py-2.5 text-sm">
                  <span className="flex items-center gap-2 font-medium text-foreground">
                    <Wallet className="size-4 text-primary" aria-hidden="true" />
                    Record advance / MFS transaction now{' '}
                    <span className="font-normal text-muted-foreground">(optional)</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={advancePayment.enabled}
                    disabled={busy}
                    onChange={(event) =>
                      setAdvancePayment((prev) => ({ ...prev, enabled: event.target.checked }))
                    }
                    className="size-4 accent-primary"
                  />
                </label>

                <AnimatePresence initial={false}>
                  {advancePayment.enabled ? (
                    <motion.div
                      key="advance-payment"
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={ADMIN_MOTION.fast}
                      className="overflow-hidden"
                    >
                      <div className="grid gap-3 border-t border-border/70 p-4 sm:grid-cols-3">
                        <div className="space-y-1.5">
                          <Label htmlFor="advanceRef" className="text-xs font-medium">
                            TrxID / Reference
                          </Label>
                          <Input
                            id="advanceRef"
                            disabled={busy}
                            value={advancePayment.customerReference}
                            onChange={(event) =>
                              setAdvancePayment((prev) => ({
                                ...prev,
                                customerReference: event.target.value,
                              }))
                            }
                            placeholder="e.g. BL9K28PQ1X"
                            className="h-9 bg-card font-mono text-xs uppercase"
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="advanceAmount" className="text-xs font-medium">
                            Amount ({DEFAULT_CURRENCY})
                          </Label>
                          <Input
                            id="advanceAmount"
                            type="text"
                            inputMode="decimal"
                            disabled={busy}
                            value={advancePayment.claimedAmount}
                            onChange={(event) =>
                              setAdvancePayment((prev) => ({
                                ...prev,
                                claimedAmount: sanitizeDecimalInput(event.target.value, 4),
                              }))
                            }
                            placeholder="e.g. 150"
                            className="h-9 bg-card font-mono text-sm tabular-nums"
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="advanceSender" className="text-xs font-medium">
                            Sender mobile <span className="font-normal text-muted-foreground">(opt.)</span>
                          </Label>
                          <Input
                            id="advanceSender"
                            type="tel"
                            inputMode="tel"
                            disabled={busy}
                            value={advancePayment.payerReference}
                            onChange={(event) =>
                              setAdvancePayment((prev) => ({
                                ...prev,
                                payerReference: normalizeBanglaDigits(
                                  event.target.value.replace(/[^\d]/g, ''),
                                ).slice(0, 11),
                              }))
                            }
                            placeholder="01712345678"
                            className="h-9 bg-card font-mono text-sm tabular-nums"
                          />
                        </div>
                        <p className="text-[11px] text-muted-foreground sm:col-span-3">
                          {paymentMethod === 'COD'
                            ? 'Saved as an internal advance-payment memo on the COD order for finance verification.'
                            : 'Submits a real pending manual payment claim linked to this order for verification in Payments.'}
                        </p>
                      </div>
                    </motion.div>
                  ) : null}
                </AnimatePresence>
              </div>
            </div>
          </SectionCard>

          {/* 7. Collapsible Order Note & Gift Options */}
          <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-2xs">
            <button
              type="button"
              onClick={() => setExtrasOpen((prev) => !prev)}
              aria-expanded={extrasOpen}
              className="flex w-full items-center justify-between px-4 py-3.5 text-left transition-colors hover:bg-muted/30 sm:px-5"
            >
              <div className="flex items-center gap-2.5">
                <StickyNote className="size-4 text-muted-foreground" aria-hidden="true" />
                <div>
                  <p className="text-sm font-semibold text-foreground">
                    Order note &amp; gift options{' '}
                    <span className="font-normal text-muted-foreground">(optional)</span>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Internal operator note, gift message, or hide prices on parcel.
                  </p>
                </div>
              </div>
              {extrasOpen ? (
                <ChevronUp className="size-4 text-muted-foreground" aria-hidden="true" />
              ) : (
                <ChevronDown className="size-4 text-muted-foreground" aria-hidden="true" />
              )}
            </button>

            <AnimatePresence initial={false}>
              {extrasOpen ? (
                <motion.div
                  key="order-extras"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={ADMIN_MOTION.panel}
                  className="overflow-hidden"
                >
                  <div className="space-y-4 border-t border-border/70 p-4 sm:p-5">
                    <div className="space-y-1.5">
                      <label
                        htmlFor="initialNote"
                        className="block text-sm font-medium text-foreground"
                      >
                        Internal order note
                      </label>
                      <Textarea
                        id="initialNote"
                        rows={3}
                        maxLength={4000}
                        disabled={busy}
                        value={initialNote}
                        onChange={(event) => setInitialNote(event.target.value)}
                        placeholder="e.g. Call before 4 PM, Friday delivery preferred…"
                        className="bg-card text-sm"
                      />
                    </div>

                    <div className="space-y-3 rounded-xl border border-border bg-muted/20 p-3.5">
                      <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-foreground">
                        <input
                          type="checkbox"
                          checked={isGift}
                          disabled={busy}
                          onChange={(event) => setIsGift(event.target.checked)}
                          className="size-4 accent-primary"
                        />
                        <Gift className="size-4 text-primary" aria-hidden="true" />
                        <span>Mark this order as a gift</span>
                      </label>

                      <AnimatePresence initial={false}>
                        {isGift ? (
                          <motion.div
                            key="gift-fields"
                            initial={{ opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: 'auto' }}
                            exit={{ opacity: 0, height: 0 }}
                            transition={ADMIN_MOTION.fast}
                            className="overflow-hidden"
                          >
                            <div className="space-y-3 pl-6 pt-1">
                              <div className="space-y-1.5">
                                <label
                                  htmlFor="giftMessage"
                                  className="block text-xs font-medium text-foreground"
                                >
                                  Gift message{' '}
                                  <span className="font-normal text-muted-foreground">
                                    (optional, max 300 chars)
                                  </span>
                                </label>
                                <Textarea
                                  id="giftMessage"
                                  rows={2}
                                  maxLength={300}
                                  disabled={busy}
                                  value={giftMessage}
                                  onChange={(event) => setGiftMessage(event.target.value)}
                                  placeholder="Write a message for the gift slip…"
                                  className="bg-card text-sm"
                                />
                              </div>

                              <label className="flex cursor-pointer items-center gap-2.5 text-xs text-foreground">
                                <input
                                  type="checkbox"
                                  checked={hidePricesOnParcel}
                                  disabled={busy}
                                  onChange={(event) => setHidePricesOnParcel(event.target.checked)}
                                  className="size-4 accent-primary"
                                />
                                <span>Hide prices on packing slip / parcel</span>
                              </label>
                            </div>
                          </motion.div>
                        ) : null}
                      </AnimatePresence>
                    </div>
                  </div>
                </motion.div>
              ) : null}
            </AnimatePresence>
          </section>
        </div>

        {/* Right column — sticky live order summary + mobile bottom bar */}
        <OrderSummaryPanel
          currency={DEFAULT_CURRENCY}
          customerLabel={customerLabel}
          channelLabel={selectedChannelLabel}
          locationName={selectedLocation?.name ?? null}
          lineCount={lines.length}
          totalUnits={totalUnits}
          subtotalMinor={subtotalMinor}
          discounts={discounts}
          totalDiscountMinor={totalDiscountMinor}
          deliveryMinor={deliveryMinor}
          deliverySourceLabel={deliverySourceLabel}
          isPickup={isPickup}
          grandTotalMinor={grandTotalMinor}
          advanceAmountLabel={advanceAmountLabel}
          blockers={blockers}
          warnings={warnings}
          busy={busy}
          isLoading={isLoading}
          onCancel={onCancel ?? (() => router.back())}
        />
      </form>
    </div>
  );
}
