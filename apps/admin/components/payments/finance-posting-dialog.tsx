'use client';

import { useId, useState } from 'react';
import type { FinancialAccountDto, PaymentDto, RefundDto } from '@maevelle/contracts';
import { AccountPicker } from '@/components/finance/account-picker';
import { Label } from '@/components/ui/label';
import { PaymentCommand } from './payment-command';
import { PaymentMoney } from './payment-ui';

export type PaymentPostingTarget =
  | { readonly kind: 'payment'; readonly item: PaymentDto }
  | { readonly kind: 'refund'; readonly item: RefundDto };

export function FinancePostingDialog({
  target,
  onClose,
  onRefresh,
}: {
  readonly target: PaymentPostingTarget;
  readonly onClose: () => void;
  readonly onRefresh: () => void;
}) {
  const accountFieldId = useId();
  const [account, setAccount] = useState<FinancialAccountDto | null>(null);
  const isCod = target.kind === 'payment' && target.item.method === 'COD';
  const accountLabel = isCod
    ? 'Courier holding account'
    : target.kind === 'payment'
      ? 'Receiving account'
      : 'Refund payout account';
  const recordNumber =
    target.kind === 'payment' ? target.item.paymentNumber : target.item.refundNumber;

  return (
    <PaymentCommand
      title={`Record treasury posting for ${recordNumber}`}
      path={`/admin/finance/${target.kind}s/${target.item.id}/posting`}
      consequence={
        isCod
          ? 'Post the collected cash to the courier holding account. Record the remittance separately when the courier pays it.'
          : 'Use the account that received or paid the funds. Saving creates an immutable treasury entry.'
      }
      onClose={onClose}
      onSuccess={() => {
        onClose();
        onRefresh();
      }}
      build={(form) => ({ accountId: String(form.get('accountId')) })}
      context={
        <PaymentMoney
          label="Posting amount"
          value={target.item.amount}
          currency={target.item.currency}
        />
      }
    >
      <div className="grid gap-2 sm:col-span-2">
        <Label htmlFor={accountFieldId}>{accountLabel}</Label>
        <AccountPicker
          id={accountFieldId}
          name="accountId"
          label={accountLabel}
          currency={target.item.currency}
          selected={account}
          onSelect={setAccount}
        />
      </div>
    </PaymentCommand>
  );
}
