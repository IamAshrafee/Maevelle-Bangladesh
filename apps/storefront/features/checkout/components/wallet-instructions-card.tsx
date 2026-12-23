'use client';

import { useState } from 'react';
import {
  getMfsGuide,
  type CheckoutOrderPaymentDto,
  type MfsGuideLanguage,
} from '@maevelle/contracts';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/notice';
import { Money } from '@/components/commerce/price';
import { CheckIcon, CopyIcon } from '@/components/ui/icons';
import {
  accountTypeLabel,
  formatCleanBdtCopyValue,
  formatDhakaDateTime,
  transferActionLabel,
  walletAvailabilityMessage,
  walletAvailabilityMessageBn,
  walletAvailabilityTitle,
  walletAvailabilityTitleBn,
} from '../order-payment-labels';

function CopyableField({
  label,
  value,
  displayValue,
  id,
  copyLabel,
  copiedLabel,
}: {
  label: string;
  value: string;
  displayValue?: React.ReactNode;
  id: string;
  copyLabel: string;
  copiedLabel: string;
}) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
  }

  return (
    <div className="flex items-center justify-between gap-2.5 rounded-xl border border-border-subtle bg-surface-container-lowest p-3">
      <div className="min-w-0">
        <span className="text-xs font-medium text-on-surface-variant">{label}</span>
        <div className="font-mono text-base font-semibold text-on-surface break-all" id={id}>
          {displayValue ?? value}
        </div>
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="min-h-10 shrink-0 rounded-full px-4 text-xs font-semibold"
        onClick={() => void handleCopy()}
        aria-describedby={id}
      >
        {copied ? (
          <>
            <CheckIcon className="mr-1 text-success" size={14} />
            <span>{copiedLabel}</span>
          </>
        ) : (
          <>
            <CopyIcon className="mr-1 text-on-surface-variant" size={14} />
            <span>{copyLabel}</span>
          </>
        )}
      </Button>
    </div>
  );
}

export function WalletInstructionsCard({
  payment,
  lang = 'en',
  compactGuide = false,
}: {
  payment: CheckoutOrderPaymentDto;
  lang?: MfsGuideLanguage;
  compactGuide?: boolean;
}) {
  const [channel, setChannel] = useState<'app' | 'ussd'>('app');
  const isAvailable = payment.transferAvailability === 'AVAILABLE' && payment.instructions !== null;
  const isBn = lang === 'bn';

  if (!isAvailable) {
    const title = isBn
      ? walletAvailabilityTitleBn[payment.transferAvailability]
      : walletAvailabilityTitle[payment.transferAvailability];
    const message = isBn
      ? walletAvailabilityMessageBn[payment.transferAvailability]
      : walletAvailabilityMessage[payment.transferAvailability];
    const variant =
      payment.transferAvailability === 'CLAIM_UNDER_REVIEW'
        ? 'info'
        : payment.transferAvailability === 'PAYMENT_ALREADY_SETTLED'
          ? 'success'
          : 'warning';

    return (
      <Notice variant={variant} title={title}>
        {message}
      </Notice>
    );
  }

  const instructions = payment.instructions!;
  const guide = getMfsGuide(instructions.provider, instructions.accountType, lang);
  const deadline = formatDhakaDateTime(payment.submissionDeadline);
  const cleanAmount = formatCleanBdtCopyValue(payment.outstanding);
  const steps = channel === 'app' ? guide.appSteps : guide.ussdSteps;

  return (
    <div className="space-y-3.5 rounded-2xl border border-border-subtle bg-surface-container-lowest p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-white">
            1
          </span>
          <div className="min-w-0">
            <h4 className="font-serif text-headline-md leading-snug font-semibold text-on-surface">
              {isBn
                ? `${guide.providerLabel}-এ পেমেন্ট পাঠান`
                : `Pay via ${guide.providerLabel}`}
            </h4>
            <p className="text-caption text-on-surface-variant">
              {accountTypeLabel(instructions.accountType, lang)}
              {instructions.accountName ? ` · ${instructions.accountName}` : ''}
            </p>
          </div>
        </div>
        <span className="inline-flex shrink-0 items-center rounded-full bg-primary-fixed/40 px-3 py-1 text-xs font-semibold text-primary">
          {transferActionLabel(instructions.transferAction, lang)}
        </span>
      </div>

      <div className="grid gap-2.5 sm:grid-cols-2">
        <CopyableField
          id="receiving-account-number"
          label={
            isBn
              ? `${guide.providerLabel} রিসিভিং নাম্বার`
              : `${guide.providerLabel} Receiving Number`
          }
          value={instructions.accountNumber}
          copyLabel={isBn ? 'কপি' : 'Copy'}
          copiedLabel={isBn ? 'কপি হয়েছে' : 'Copied!'}
        />

        <CopyableField
          id="exact-payable-amount"
          label={isBn ? 'সঠিক টাকার পরিমাণ' : 'Exact Amount to Pay'}
          value={cleanAmount}
          displayValue={
            <Money amount={payment.outstanding} currency={payment.currency} precision="exact" />
          }
          copyLabel={isBn ? 'কপি' : 'Copy'}
          copiedLabel={isBn ? 'কপি হয়েছে' : 'Copied!'}
        />

        <div className="sm:col-span-2">
          <CopyableField
            id="payment-order-reference"
            label={guide.referenceLabel}
            value={payment.orderNumber}
            copyLabel={isBn ? 'কপি' : 'Copy'}
            copiedLabel={isBn ? 'কপি হয়েছে' : 'Copied!'}
          />
        </div>
      </div>

      {/* App vs USSD step-by-step guide — collapsible on desktop so claim form stays above the fold */}
      <details
        className="group rounded-xl border border-border-subtle bg-surface-container-low/65"
        open={!compactGuide}
      >
        <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2 text-xs font-semibold text-on-surface hover:text-primary [&::-webkit-details-marker]:hidden">
          <span>
            {isBn ? 'কীভাবে পেমেন্ট করবেন (ধাপগুলো দেখুন)' : 'How to pay (step-by-step guide)'}
          </span>
          <span className="text-caption font-medium text-primary group-open:hidden">
            {isBn ? 'দেখুন' : 'Show'}
          </span>
          <span className="hidden text-caption font-medium text-primary group-open:inline">
            {isBn ? 'লুকান' : 'Hide'}
          </span>
        </summary>
        <div className="space-y-3 border-t border-border-subtle px-3.5 pt-3 pb-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-caption text-on-surface-variant">
              {isBn ? 'মাধ্যম বেছে নিন:' : 'Choose method:'}
            </span>
            <div
              role="group"
              aria-label={isBn ? 'পেমেন্ট মাধ্যম' : 'Payment guide method'}
              className="inline-flex items-center rounded-full border border-border-subtle bg-surface-container-lowest p-0.5"
            >
              <button
                type="button"
                aria-pressed={channel === 'app'}
                onClick={() => setChannel('app')}
                className={`min-h-8 rounded-full px-3 text-xs font-semibold transition-colors duration-150 ${
                  channel === 'app'
                    ? 'bg-primary text-white'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                {isBn ? 'অ্যাপ' : 'App'}
              </button>
              <button
                type="button"
                aria-pressed={channel === 'ussd'}
                onClick={() => setChannel('ussd')}
                className={`min-h-8 rounded-full px-3 text-xs font-semibold transition-colors duration-150 ${
                  channel === 'ussd'
                    ? 'bg-primary text-white'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                {guide.ussdCode}
              </button>
            </div>
          </div>

          <ol className="space-y-1.5 text-xs leading-relaxed text-on-surface-variant">
            {steps.map((step, index) => (
              <li key={step} className="flex items-start gap-2">
                <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-surface-container-lowest text-[11px] font-semibold text-on-surface">
                  {index + 1}
                </span>
                <span>{step}</span>
              </li>
            ))}
          </ol>

          <p className="text-caption leading-relaxed text-on-surface-variant">{guide.feeNote}</p>
        </div>
      </details>

      {deadline && (
        <p className="text-xs font-medium text-warning">
          {isBn ? 'পেমেন্ট জমা দেওয়ার শেষ সময়: ' : 'Payment window closes: '}
          <strong>{deadline}</strong> {isBn ? '(বাংলাদেশ সময়)' : '(Bangladesh Time)'}
        </p>
      )}
    </div>
  );
}
