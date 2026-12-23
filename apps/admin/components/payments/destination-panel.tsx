'use client';

import { useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, ExternalLink, Plus, RefreshCw, Sparkles } from 'lucide-react';
import {
  buildMfsInstructions,
  getMfsGuide,
  mfsAccountTypeOptionSummary,
  mfsAccountTypes,
  type FinancialAccountDto,
  type MfsAccountType,
  type MfsProvider,
  type PaymentPageDto,
  type ReceivingDestinationDto,
  type ReceivingDestinationInputDto,
} from '@maevelle/contracts';
import { useAdminContext } from '../admin-capabilities';
import { usePaymentQuery, usePaymentPermission } from './use-payment-query';
import {
  CopyButton,
  PaymentField,
  PaymentNotice,
  PaymentPager,
  PaymentQueryState,
  paymentLabel,
} from './payment-ui';
import { PaymentCommand } from './payment-command';
import { EmptyState } from '@/components/ui/page-shell';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { StatusBadge } from '@/components/status-badge';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';

const providerNames: Record<MfsProvider, string> = {
  BKASH: 'bKash',
  NAGAD: 'Nagad',
};

function DestinationSetupModal({
  provider,
  canApproveAsOwner,
  eligibleFinanceWallets,
  loadingAccounts,
  viewAccounts,
  onClose,
  onSuccess,
}: {
  provider: MfsProvider;
  canApproveAsOwner: boolean;
  eligibleFinanceWallets: readonly FinancialAccountDto[];
  loadingAccounts: boolean;
  viewAccounts: boolean;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [accountType, setAccountType] = useState<MfsAccountType>('PERSONAL');
  const [recipientName, setRecipientName] = useState('Maevelle');
  const [approveImmediately, setApproveImmediately] = useState(canApproveAsOwner);
  const summary = mfsAccountTypeOptionSummary[accountType];
  const guide = getMfsGuide(provider, accountType, 'en');
  const previewText = buildMfsInstructions(provider, accountType, recipientName);

  return (
    <PaymentCommand
      key={provider}
      title={`Set up manual ${providerNames[provider]}`}
      path="/admin/payments/destinations"
      consequence={
        approveImmediately
          ? 'Saves this wallet and approves it immediately under your Owner authority. Customer instructions and action type are generated automatically.'
          : 'Creates a draft wallet. Customer instructions and transfer action are generated automatically from the account category.'
      }
      onClose={onClose}
      onSuccess={onSuccess}
      build={(f) => {
        const input: ReceivingDestinationInputDto = {
          provider,
          accountType,
          receivingNumber: String(f.get('receivingNumber') ?? '').trim(),
          recipientName: String(f.get('recipientName') ?? '').trim(),
          financialAccountId: String(f.get('financialAccountId') ?? '').trim(),
          ...(canApproveAsOwner && approveImmediately
            ? {
                approveImmediately: true,
                ...(String(f.get('approvalNote') ?? '').trim()
                  ? { approvalNote: String(f.get('approvalNote')).trim() }
                  : {}),
              }
            : {}),
        };
        return input;
      }}
    >
      <label className="grid min-w-0 gap-1.5 text-sm font-medium text-foreground sm:col-span-2">
        <span>Account category</span>
        <NativeSelect
          name="accountType"
          value={accountType}
          onChange={(e) => setAccountType(e.target.value as MfsAccountType)}
          className="w-full bg-card"
        >
          {mfsAccountTypes.map((type) => (
            <option key={type} value={type}>
              {mfsAccountTypeOptionSummary[type].label} —{' '}
              {mfsAccountTypeOptionSummary[type].actionLabel}
            </option>
          ))}
        </NativeSelect>
        <span className="text-xs font-normal text-muted-foreground">
          {summary.description}
        </span>
      </label>

      <PaymentField
        label="Receiving phone number"
        name="receivingNumber"
        pattern="01[3-9][0-9]{8}"
        placeholder="01XXXXXXXXX"
      />

      <label className="grid min-w-0 gap-1.5 text-sm font-medium text-foreground">
        <span>Recipient / Display name</span>
        <Input
          name="recipientName"
          required
          maxLength={160}
          value={recipientName}
          onChange={(e) => setRecipientName(e.target.value)}
          autoComplete="off"
          className="h-9 bg-card"
        />
      </label>

      <PaymentField
        label="Associated BDT Finance wallet"
        name="financialAccountId"
        className="sm:col-span-2"
      >
        <option value="">
          {loadingAccounts
            ? 'Loading Finance wallets…'
            : eligibleFinanceWallets.length === 0
              ? 'No active BDT mobile wallet accounts found'
              : 'Select authorized Finance wallet'}
        </option>
        {eligibleFinanceWallets.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </PaymentField>

      {/* Auto-generated action & instruction preview */}
      <div className="sm:col-span-2 rounded-lg border border-primary/20 bg-primary/5 p-3.5 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
            <Sparkles className="size-3.5 text-primary" aria-hidden="true" />
            Auto-generated customer instructions
          </span>
          <Badge variant="outline" className="border-primary/30 bg-card text-[11px] font-semibold text-primary">
            {guide.actionLabel}
          </Badge>
        </div>
        <p className="text-xs text-muted-foreground leading-relaxed">{previewText}</p>
        <p className="text-[11px] text-muted-foreground">
          Storefront shows both <strong className="text-foreground">English</strong> and{' '}
          <strong className="text-foreground">বাংলা</strong> App / USSD ({guide.ussdCode}) steps
          automatically.
        </p>
      </div>

      {canApproveAsOwner && (
        <div className="sm:col-span-2 rounded-lg border border-border bg-muted/30 p-3 space-y-2.5">
          <label className="flex items-start gap-2.5 cursor-pointer text-xs">
            <input
              type="checkbox"
              checked={approveImmediately}
              onChange={(e) => setApproveImmediately(e.target.checked)}
              className="mt-0.5 size-4 rounded border-border accent-[var(--color-primary)]"
            />
            <span className="space-y-0.5">
              <strong className="block text-foreground font-semibold">
                Approve immediately (Solo Owner setup)
              </strong>
              <span className="block text-muted-foreground">
                Skips the separate draft approval step. Recorded with full audit history.
              </span>
            </span>
          </label>
          {approveImmediately && (
            <PaymentField
              label="Approval note"
              name="approvalNote"
              required={false}
              maxLength={512}
              placeholder={`Owner-verified ${providerNames[provider]} ${summary.label}`}
            />
          )}
        </div>
      )}

      {viewAccounts && !loadingAccounts && eligibleFinanceWallets.length === 0 && (
        <PaymentNotice tone="warning" className="sm:col-span-2">
          No active BDT <strong>Mobile Wallet</strong> account exists in Finance yet.{' '}
          <Link
            href="/finance/accounts"
            className="inline-flex items-center gap-1 underline font-medium text-foreground"
          >
            Create one in Treasury Accounts
            <ExternalLink className="size-3" aria-hidden="true" />
          </Link>{' '}
          first, then return here.
        </PaymentNotice>
      )}
      {!viewAccounts && (
        <PaymentNotice tone="warning" className="sm:col-span-2">
          Finance account viewing permission is required to choose the receiving ledger.
        </PaymentNotice>
      )}
    </PaymentCommand>
  );
}

export function DestinationPanel() {
  const context = useAdminContext();
  const view = usePaymentPermission('payments.destinations.view');
  const edit = usePaymentPermission('payments.destinations.edit');
  const approve = usePaymentPermission('payments.destinations.approve');
  const viewAccounts = usePaymentPermission('finance.accounts.view');
  const canApproveAsOwner = Boolean(context.isOwner && approve);

  const [page, setPage] = useState(1);
  const [create, setCreate] = useState<MfsProvider | null>(null);
  const [selected, select] = useState<ReceivingDestinationDto>();
  const [action, setAction] = useState<'APPROVE' | 'SUSPEND' | 'RETIRE'>();

  const q = usePaymentQuery<PaymentPageDto<ReceivingDestinationDto>>(
    view ? `/admin/payments/destinations?page=${page}` : null,
  );
  const accounts = usePaymentQuery<readonly FinancialAccountDto[]>(
    create && viewAccounts ? '/admin/finance/accounts' : null,
  );

  const eligibleFinanceWallets =
    accounts.data?.filter(
      (a) =>
        a.status === 'ACTIVE' &&
        a.account_type === 'MOBILE_WALLET' &&
        a.currency_code === 'BDT',
    ) ?? [];

  if (!view)
    return <PaymentNotice>Receiving-destination viewing permission is required.</PaymentNotice>;

  const canApproveSelected = (d: ReceivingDestinationDto) =>
    approve &&
    d.state === 'DRAFT' &&
    d.transferAction !== 'UNVERIFIED' &&
    (context.isOwner || d.createdBy !== context.actorId);

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3
            id="receiving-accounts-heading"
            tabIndex={-1}
            className="scroll-mt-24 text-base font-semibold text-foreground"
          >
            Wallet Receiving Accounts
          </h3>
          <p className="text-xs text-muted-foreground">
            bKash and Nagad receiving numbers (Personal, PRA, Merchant, or Agent). Transfer action
            and customer steps are configured automatically.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={q.refresh}>
            <RefreshCw className="size-3.5" />
            Refresh
          </Button>
          {edit && (
            <>
              <Button
                size="sm"
                variant="outline"
                className="gap-1.5"
                onClick={() => setCreate('BKASH')}
              >
                <Plus className="size-3.5" />
                Set up bKash
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="gap-1.5"
                onClick={() => setCreate('NAGAD')}
              >
                <Plus className="size-3.5" />
                Set up Nagad
              </Button>
            </>
          )}
        </div>
      </div>

      <PaymentQueryState query={q}>
        {q.data?.items.length ? (
          <>
            {/* Mobile Card List (< 768px) */}
            <div className="grid gap-3 md:hidden">
              {q.data.items.map((d) => (
                <Card key={d.id} className="overflow-hidden border-border bg-card shadow-2xs">
                  <CardContent className="grid gap-3 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-foreground">
                            {providerNames[d.provider]}
                          </span>
                          <Badge variant="outline" className="text-[11px]">
                            {mfsAccountTypeOptionSummary[d.accountType]?.label ??
                              paymentLabel(d.accountType)}
                          </Badge>
                        </div>
                        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                          <span>Ending in:</span>
                          <strong className="font-mono text-foreground font-semibold">
                            {d.receivingNumber.slice(-4)}
                          </strong>
                          <span>· Rev {d.revision}</span>
                        </div>
                      </div>
                      <StatusBadge status={d.state} />
                    </div>

                    <div className="text-xs text-muted-foreground">
                      <span className="text-foreground font-medium">{d.recipientName}</span> ·{' '}
                      <span className="font-medium text-primary">
                        {paymentLabel(d.transferAction)}
                      </span>
                    </div>

                    <Button
                      size="sm"
                      variant="outline"
                      className="w-full h-9 text-xs font-semibold"
                      onClick={() => select(d)}
                    >
                      Review Details
                    </Button>
                  </CardContent>
                </Card>
              ))}
            </div>

            {/* Desktop Table (>= 768px) */}
            <Card className="hidden md:block">
              <CardContent className="p-0">
                <Table stickyHeader density="compact">
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-[100px]">Provider</TableHead>
                      <TableHead>Account category</TableHead>
                      <TableHead>Receiving number</TableHead>
                      <TableHead>Recipient</TableHead>
                      <TableHead>Customer action</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Revision</TableHead>
                      <TableHead className="text-right">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {q.data.items.map((d) => (
                      <TableRow key={d.id}>
                        <TableCell>
                          <Badge variant="outline" className="font-semibold text-xs">
                            {providerNames[d.provider]}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs">
                          {mfsAccountTypeOptionSummary[d.accountType]?.label ??
                            paymentLabel(d.accountType)}
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1 font-mono text-xs font-semibold">
                            <span>••••••{d.receivingNumber.slice(-4)}</span>
                            <CopyButton value={d.receivingNumber} label="Full Number" />
                          </div>
                        </TableCell>
                        <TableCell className="text-xs font-medium text-foreground">
                          {d.recipientName}
                        </TableCell>
                        <TableCell className="text-xs font-medium text-primary">
                          {paymentLabel(d.transferAction)}
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={d.state} />
                        </TableCell>
                        <TableCell className="text-xs font-mono tabular-nums text-muted-foreground">
                          v{d.revision}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-8 text-xs font-semibold text-primary hover:underline"
                            onClick={() => select(d)}
                          >
                            Review
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </>
        ) : (
          <EmptyState
            title="No receiving wallets registered"
            description="Add bKash or Nagad phone numbers where customers pay. Pick the account category and we configure Send Money, Make Payment, or Cash Out instructions automatically."
          />
        )}
        {q.data ? (
          <PaymentPager page={page} total={q.data.pagination.totalItems} onPage={setPage} />
        ) : null}
      </PaymentQueryState>

      {/* Review Dialog for Selected Destination */}
      {selected && (
        <Dialog open onOpenChange={(open) => !open && select(undefined)}>
          <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
            <DialogHeader>
              <div className="flex items-center justify-between gap-2">
                <DialogTitle className="text-base font-semibold">
                  {providerNames[selected.provider]} Receiving Details
                </DialogTitle>
                <StatusBadge status={selected.state} />
              </div>
              <p className="text-xs text-muted-foreground">
                Revision {selected.revision} ·{' '}
                {mfsAccountTypeOptionSummary[selected.accountType]?.label ??
                  paymentLabel(selected.accountType)}
              </p>
            </DialogHeader>

            <div className="grid gap-3 text-sm">
              <div className="rounded-lg border border-border bg-muted/30 p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-muted-foreground">Full Receiving Number</span>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-sm font-bold tabular-nums text-foreground">
                      {selected.receivingNumber}
                    </span>
                    <CopyButton value={selected.receivingNumber} label="Receiving Number" />
                  </div>
                </div>
                <div className="flex items-center justify-between text-xs gap-2">
                  <span className="text-muted-foreground">Recipient Name</span>
                  <span className="font-semibold text-foreground">{selected.recipientName}</span>
                </div>
                <div className="flex items-center justify-between text-xs gap-2">
                  <span className="text-muted-foreground">Customer Action</span>
                  <span className="font-semibold text-primary">
                    {paymentLabel(selected.transferAction)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs gap-2 border-t border-border/60 pt-2">
                  <span className="text-muted-foreground">Destination ID</span>
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-mono text-[11px] tabular-nums text-foreground truncate max-w-[200px]">
                      {selected.id}
                    </span>
                    <CopyButton value={selected.id} label="Destination ID" />
                  </div>
                </div>
                <div className="flex items-center justify-between text-xs gap-2">
                  <span className="text-muted-foreground">Linked Finance Account ID</span>
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-mono text-[11px] tabular-nums text-foreground truncate max-w-[200px]">
                      {selected.financialAccountId}
                    </span>
                    <CopyButton value={selected.financialAccountId} label="Finance Account ID" />
                  </div>
                </div>
                {selected.providerEvidenceReference && (
                  <div className="flex flex-col gap-0.5 text-xs border-t border-border/60 pt-2">
                    <span className="text-muted-foreground">Approval Reference</span>
                    <span className="font-mono text-[11px] text-foreground break-words">
                      {selected.providerEvidenceReference}
                    </span>
                  </div>
                )}
              </div>

              <div>
                <span className="text-xs font-medium text-muted-foreground">
                  Customer Instructions Snapshot
                </span>
                <p className="mt-1 rounded-md border border-border bg-muted/20 p-2.5 text-xs text-foreground leading-relaxed">
                  {selected.instructions}
                </p>
              </div>

              <div className="rounded-md bg-muted/40 p-2.5 text-xs text-muted-foreground space-y-1">
                <div>
                  Created by:{' '}
                  <strong className="text-foreground">
                    {selected.createdBy === context.actorId ? 'You' : 'Another operator'}
                  </strong>
                </div>
                <div>
                  Approval:{' '}
                  {selected.approvedBy ? (
                    <span className="text-success font-medium">
                      {selected.approvedBy === selected.createdBy
                        ? 'Approved by Owner (solo setup)'
                        : 'Independently approved'}
                    </span>
                  ) : (
                    <span className="text-warning font-medium">Pending approval</span>
                  )}
                </div>
              </div>

              {selected.state === 'DRAFT' && selected.transferAction === 'UNVERIFIED' && (
                <PaymentNotice tone="warning">
                  The transfer action is marked unverified. Create a new wallet entry with a valid
                  account category before approving.
                </PaymentNotice>
              )}

              {!context.isOwner &&
                selected.createdBy === context.actorId &&
                selected.state === 'DRAFT' && (
                  <PaymentNotice tone="warning">
                    An organization Owner or a second authorized operator must approve your draft.
                  </PaymentNotice>
                )}

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-border">
                {approve && selected.state === 'DRAFT' && (
                  <Button
                    size="sm"
                    disabled={!canApproveSelected(selected)}
                    onClick={() => setAction('APPROVE')}
                  >
                    <CheckCircle2 className="size-3.5" aria-hidden="true" />
                    Approve Account
                  </Button>
                )}
                {edit && selected.state !== 'RETIRED' && (
                  <>
                    <Button size="sm" variant="outline" onClick={() => setAction('SUSPEND')}>
                      Suspend Use
                    </Button>
                    <Button size="sm" variant="destructive" onClick={() => setAction('RETIRE')}>
                      Retire Account
                    </Button>
                  </>
                )}
                <Button size="sm" variant="ghost" onClick={() => select(undefined)}>
                  Close
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {/* Creation Modal */}
      {create && (
        <DestinationSetupModal
          provider={create}
          canApproveAsOwner={canApproveAsOwner}
          eligibleFinanceWallets={eligibleFinanceWallets}
          loadingAccounts={accounts.loading}
          viewAccounts={viewAccounts}
          onClose={() => setCreate(null)}
          onSuccess={() => {
            setCreate(null);
            q.refresh();
          }}
        />
      )}

      {/* Transition Action Modal (Approve, Suspend, Retire) */}
      {selected && action && (
        <PaymentCommand
          key={`${selected.id}:${action}`}
          title={`${paymentLabel(action)} destination`}
          path={`/admin/payments/destinations/${selected.id}/transitions`}
          consequence={`${providerNames[selected.provider]} ${selected.receivingNumber}, revision ${selected.revision}. Existing Orders retain their original instructions.`}
          onClose={() => setAction(undefined)}
          onSuccess={() => {
            setAction(undefined);
            select(undefined);
            q.refresh();
          }}
          build={(f) => ({
            expectedRevision: selected.revision,
            action,
            reason: String(f.get('reason')),
            ...(action === 'APPROVE'
              ? { providerEvidenceReference: String(f.get('providerEvidenceReference')) }
              : {}),
          })}
        >
          <PaymentField
            label="Reason for this change"
            name="reason"
            maxLength={512}
            {...(action === 'APPROVE'
              ? { defaultValue: 'Approved receiving wallet for checkout' }
              : {})}
          />
          {action === 'APPROVE' && (
            <PaymentField
              label="Approval reference / note"
              name="providerEvidenceReference"
              maxLength={512}
              {...(context.isOwner
                ? {
                    defaultValue: `Owner-verified ${selected.provider} ${selected.accountType} setup`,
                  }
                : {})}
            />
          )}
        </PaymentCommand>
      )}
    </div>
  );
}
