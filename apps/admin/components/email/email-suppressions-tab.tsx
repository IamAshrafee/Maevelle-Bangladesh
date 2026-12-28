'use client';

import { useState } from 'react';
import {
  Ban,
  ShieldAlert,
  Plus,
  Copy,
  Check,
  AlertTriangle,
  Info,
  CheckCircle2,
  RotateCcw,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { RefreshButton } from '@/components/ui/refresh-button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SearchInput } from '@/components/ui/search-input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { type EmailSuppressionDto, formatDateTime, fetchEmailApi } from './email-types';

interface EmailSuppressionsTabProps {
  readonly suppressions: readonly EmailSuppressionDto[];
  readonly onRefresh: () => void;
}

const reasonExplanations: Record<
  string,
  { label: string; desc: string; severity: 'high' | 'medium' | 'info' }
> = {
  HARD_BOUNCE: {
    label: 'Hard Bounce',
    desc: "The recipient's mail server permanently rejected the address as non-existent or invalid.",
    severity: 'high',
  },
  COMPLAINT: {
    label: 'Spam Complaint',
    desc: 'The recipient actively reported this email as spam in their email client. Clearing may severely hurt sender reputation.',
    severity: 'high',
  },
  ADMINISTRATOR: {
    label: 'Administrator Block',
    desc: 'Manually suppressed by an operator or team member for operational or customer request reasons.',
    severity: 'medium',
  },
  PROVIDER: {
    label: 'Provider Suppression',
    desc: 'Flagged and suppressed directly by Resend or delivery network bounce rules.',
    severity: 'medium',
  },
};

export function EmailSuppressionsTab({ suppressions, onRefresh }: EmailSuppressionsTabProps) {
  const [search, setSearch] = useState('');
  const [filterReason, setFilterReason] = useState('');
  const [filterActive, setFilterActive] = useState('active');

  // Clear suppression dialog state
  const [selectedToClear, setSelectedToClear] = useState<EmailSuppressionDto | null>(null);
  const [clearReason, setClearReason] = useState(
    'Customer confirmed email address is valid and requested delivery resumption',
  );

  // Add suppression dialog state
  const [addDialogOpen, setAddDialogOpen] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [newReason, setNewReason] = useState(
    'Customer requested to be unsubscribed from all transactional emails',
  );

  const [submitting, setSubmitting] = useState(false);
  const [copiedEmail, setCopiedEmail] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const copyEmail = async (email: string) => {
    try {
      await navigator.clipboard.writeText(email);
      setCopiedEmail(email);
      setTimeout(() => setCopiedEmail(null), 2000);
    } catch {
      // ignore
    }
  };

  const handleClear = async () => {
    if (!selectedToClear) return;
    setSubmitting(true);
    setError('');
    setMessage('');
    try {
      await fetchEmailApi('/admin/email/suppressions', {
        method: 'POST',
        body: JSON.stringify({
          email: selectedToClear.normalized_email,
          active: false,
          reason: clearReason.trim(),
        }),
      });
      setMessage(
        `Suppression cleared for ${selectedToClear.normalized_email}. Outbound delivery may now resume.`,
      );
      setSelectedToClear(null);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to clear suppression.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddSuppression = async () => {
    setSubmitting(true);
    setError('');
    setMessage('');
    try {
      await fetchEmailApi('/admin/email/suppressions', {
        method: 'POST',
        body: JSON.stringify({
          email: newEmail.trim().toLowerCase(),
          active: true,
          reason: newReason.trim(),
        }),
      });
      setMessage(`Address ${newEmail.trim()} has been proactively suppressed.`);
      setAddDialogOpen(false);
      setNewEmail('');
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add suppression.');
    } finally {
      setSubmitting(false);
    }
  };

  const filtered = suppressions.filter((s) => {
    if (filterActive === 'active' && !s.active) return false;
    if (filterActive === 'cleared' && s.active) return false;
    if (filterReason && s.reason !== filterReason) return false;
    if (search.trim() && !s.normalized_email.toLowerCase().includes(search.toLowerCase().trim())) {
      return false;
    }
    return true;
  });

  const hasFilters = Boolean(search || filterReason || filterActive !== 'active');

  return (
    <div className="space-y-6">
      {/* Informational Guidance Cards */}
      <div className="grid gap-3 sm:grid-cols-3">
        <Card className="border-rose-500/25 bg-rose-500/5 shadow-2xs">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-semibold flex items-center gap-1.5 text-rose-800 dark:text-rose-300">
              <Ban className="size-3.5 shrink-0" aria-hidden="true" /> Hard Bounces
            </CardTitle>
          </CardHeader>
          <CardContent className="text-[11px] text-muted-foreground leading-snug">
            {reasonExplanations['HARD_BOUNCE']?.desc}
          </CardContent>
        </Card>

        <Card className="border-purple-500/25 bg-purple-500/5 shadow-2xs">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-semibold flex items-center gap-1.5 text-purple-800 dark:text-purple-300">
              <ShieldAlert className="size-3.5 shrink-0" aria-hidden="true" /> Spam Complaints
            </CardTitle>
          </CardHeader>
          <CardContent className="text-[11px] text-muted-foreground leading-snug">
            {reasonExplanations['COMPLAINT']?.desc}
          </CardContent>
        </Card>

        <Card className="border-border shadow-2xs">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-semibold flex items-center gap-1.5 text-foreground">
              <Info className="size-3.5 shrink-0 text-primary" aria-hidden="true" /> Reputation
              Shield
            </CardTitle>
          </CardHeader>
          <CardContent className="text-[11px] text-muted-foreground leading-snug">
            Suppressed addresses preserve mailbox reputation across Gmail and Yahoo, preventing
            account blacklisting.
          </CardContent>
        </Card>
      </div>

      {message ? (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-900 dark:text-emerald-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="size-4 text-emerald-600" aria-hidden="true" />
            <span>{message}</span>
          </div>
          <Button size="sm" variant="ghost" className="h-6 text-xs" onClick={() => setMessage('')}>
            Dismiss
          </Button>
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive"
        >
          {error}
        </div>
      ) : null}

      {/* Suppression Registry Card */}
      <Card className="shadow-2xs">
        <CardHeader className="pb-3 border-b bg-muted/20">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <CardTitle className="text-base">Suppression Registry ({filtered.length})</CardTitle>
              <CardDescription className="text-xs">
                Email addresses excluded from automated and manual transactional delivery
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                onClick={() => setAddDialogOpen(true)}
                className="h-8 text-xs font-semibold"
              >
                <Plus className="mr-1.5 size-3.5" aria-hidden="true" /> Suppress Address
              </Button>
              <RefreshButton
                size="icon-sm"
                variant="ghost"
                onRefresh={onRefresh}
                tooltip="Refresh suppressions"
              />
            </div>
          </div>

          {/* Filters Bar */}
          <div className="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-12 pt-2">
            <div className="sm:col-span-2 lg:col-span-6">
              <SearchInput
                value={search}
                onChange={setSearch}
                onClear={() => setSearch('')}
                placeholder="Search suppressed email addresses…"
                className="h-9 text-xs"
              />
            </div>

            <div className="lg:col-span-3">
              <NativeSelect
                value={filterActive}
                onChange={(e) => setFilterActive(e.target.value)}
                className="w-full h-9"
                aria-label="Filter active status"
              >
                <NativeSelectOption value="active">Active Blocks Only</NativeSelectOption>
                <NativeSelectOption value="cleared">Cleared Historical Blocks</NativeSelectOption>
                <NativeSelectOption value="all">All Suppressions</NativeSelectOption>
              </NativeSelect>
            </div>

            <div className="lg:col-span-3">
              <NativeSelect
                value={filterReason}
                onChange={(e) => setFilterReason(e.target.value)}
                className="w-full h-9"
                aria-label="Filter by reason"
              >
                <NativeSelectOption value="">All Reasons</NativeSelectOption>
                <NativeSelectOption value="HARD_BOUNCE">Hard Bounce</NativeSelectOption>
                <NativeSelectOption value="COMPLAINT">Spam Complaint</NativeSelectOption>
                <NativeSelectOption value="ADMINISTRATOR">Administrator Block</NativeSelectOption>
                <NativeSelectOption value="PROVIDER">Provider Block</NativeSelectOption>
              </NativeSelect>
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          <Table density="comfortable">
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Email Address</TableHead>
                <TableHead>Reason</TableHead>
                <TableHead className="hidden sm:table-cell">Origin / Source</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="hidden md:table-cell">Logged Date</TableHead>
                <TableHead className="pr-4 text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((item) => (
                <TableRow key={item.id} className="hover:bg-muted/30 transition-colors">
                  {/* Email Address with Copy Button */}
                  <TableCell className="pl-4 font-mono font-medium text-xs text-foreground">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate max-w-[140px] sm:max-w-xs">
                        {item.normalized_email}
                      </span>
                      <TooltipProvider delay={100}>
                        <Tooltip>
                          <TooltipTrigger
                            render={
                              <button
                                type="button"
                                onClick={() => copyEmail(item.normalized_email)}
                                className="text-muted-foreground hover:text-foreground p-0.5"
                                aria-label="Copy email address"
                              />
                            }
                          >
                            {copiedEmail === item.normalized_email ? (
                              <Check className="size-3 text-emerald-600" />
                            ) : (
                              <Copy className="size-3" />
                            )}
                          </TooltipTrigger>
                          <TooltipContent side="top" className="text-xs">
                            {copiedEmail === item.normalized_email ? 'Copied!' : 'Copy Email'}
                          </TooltipContent>
                        </Tooltip>
                      </TooltipProvider>
                    </div>
                  </TableCell>

                  {/* Reason Badge */}
                  <TableCell className="whitespace-nowrap">
                    <Badge
                      variant={
                        item.reason === 'COMPLAINT'
                          ? 'destructive'
                          : item.reason === 'HARD_BOUNCE'
                            ? 'outline'
                            : 'secondary'
                      }
                      className="text-[10px]"
                    >
                      {reasonExplanations[item.reason]?.label || item.reason}
                    </Badge>
                  </TableCell>

                  {/* Origin / Source */}
                  <TableCell className="hidden sm:table-cell text-xs text-muted-foreground capitalize whitespace-nowrap">
                    {item.source} {item.provider ? `(${item.provider})` : ''}
                  </TableCell>

                  {/* Active / Cleared Status */}
                  <TableCell className="whitespace-nowrap">
                    {item.active ? (
                      <span className="inline-flex items-center gap-1 text-destructive font-medium text-xs">
                        <Ban className="size-3 shrink-0" aria-hidden="true" /> Active Block
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-muted-foreground font-medium text-xs">
                        <CheckCircle2
                          className="size-3 text-emerald-600 shrink-0"
                          aria-hidden="true"
                        />{' '}
                        Cleared
                      </span>
                    )}
                  </TableCell>

                  {/* Logged Date */}
                  <TableCell className="hidden md:table-cell font-mono text-xs text-muted-foreground whitespace-nowrap tabular-nums">
                    {formatDateTime(item.created_at)}
                    {item.cleared_at ? (
                      <p className="text-[10px] text-muted-foreground">
                        Cleared: {formatDateTime(item.cleared_at)}
                      </p>
                    ) : null}
                  </TableCell>

                  {/* Action */}
                  <TableCell className="pr-4 text-right whitespace-nowrap">
                    {item.active ? (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs"
                        onClick={() => setSelectedToClear(item)}
                      >
                        Clear Block
                      </Button>
                    ) : (
                      <span className="text-[11px] text-muted-foreground italic truncate max-w-[120px] inline-block">
                        {item.clear_reason ? `${item.clear_reason}` : 'Cleared'}
                      </span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>

          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center p-12 text-center text-muted-foreground">
              <CheckCircle2
                className="mb-2 size-8 text-emerald-600 opacity-60"
                aria-hidden="true"
              />
              <p className="font-semibold text-sm text-foreground">
                No matching email suppressions
              </p>
              <p className="mt-1 text-xs max-w-sm">
                {hasFilters
                  ? 'No suppressed email matches your current filter criteria.'
                  : 'Great news! No customer email addresses are currently suppressed in this organization.'}
              </p>
              {hasFilters ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setSearch('');
                    setFilterReason('');
                    setFilterActive('active');
                  }}
                  className="mt-4 text-xs h-8"
                >
                  <RotateCcw className="mr-1.5 size-3" /> Reset Filters
                </Button>
              ) : null}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* Clear Suppression Dialog */}
      <Dialog
        open={Boolean(selectedToClear)}
        onOpenChange={(open) => !open && setSelectedToClear(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Clear Recipient Suppression</DialogTitle>
            <DialogDescription className="text-xs">
              Clearing a suppression will re-allow transactional emails to be dispatched to this
              address.
            </DialogDescription>
          </DialogHeader>

          {selectedToClear ? (
            <div className="space-y-4 py-2 text-xs">
              {selectedToClear.reason === 'COMPLAINT' ? (
                <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive space-y-1">
                  <div className="flex items-center gap-1.5 font-bold">
                    <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
                    Warning: Spam Complaint Origin
                  </div>
                  <p className="leading-relaxed">
                    This recipient previously flagged Maevelle as spam. Resending without explicit,
                    written customer confirmation may damage domain deliverability.
                  </p>
                </div>
              ) : null}

              <div className="rounded-lg bg-muted/40 border p-3 space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Target Email:</span>
                  <span className="font-mono font-medium text-foreground">
                    {selectedToClear.normalized_email}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Original Reason:</span>
                  <span className="font-medium text-foreground">{selectedToClear.reason}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">First Blocked:</span>
                  <span className="font-mono text-muted-foreground tabular-nums">
                    {formatDateTime(selectedToClear.created_at)}
                  </span>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="clear-suppression-reason">
                  Operational Justification (Audited)
                </Label>
                <Input
                  id="clear-suppression-reason"
                  value={clearReason}
                  onChange={(e) => setClearReason(e.target.value)}
                  placeholder="Why is this block being removed?"
                  className="h-9 text-xs"
                />
              </div>
            </div>
          ) : null}

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="outline"
              onClick={() => setSelectedToClear(null)}
              disabled={submitting}
              className="h-9 text-xs"
            >
              Cancel
            </Button>
            <Button
              onClick={handleClear}
              disabled={submitting || !clearReason.trim()}
              className="h-9 text-xs font-semibold"
            >
              {submitting ? 'Clearing…' : 'Confirm & Unblock'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Sheet open={addDialogOpen} onOpenChange={setAddDialogOpen}>
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
          <SheetHeader>
            <SheetTitle>Manually Suppress Email Address</SheetTitle>
            <SheetDescription className="text-xs">
              Proactively prevent future automated transactional emails from reaching this customer
              address.
            </SheetDescription>
          </SheetHeader>

          <div className="space-y-4 px-4 py-2 text-xs">
            <div className="space-y-1.5">
              <Label htmlFor="manual-suppress-email">Email Address</Label>
              <Input
                id="manual-suppress-email"
                type="email"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="customer@example.com"
                className="h-9 text-xs font-mono"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="manual-suppress-reason">Reason for Suppression</Label>
              <Input
                id="manual-suppress-reason"
                value={newReason}
                onChange={(e) => setNewReason(e.target.value)}
                placeholder="Why should this recipient be blocked?"
                className="h-9 text-xs"
              />
            </div>
          </div>

          <SheetFooter className="gap-2 sm:flex-row sm:justify-end">
            <Button
              variant="outline"
              onClick={() => setAddDialogOpen(false)}
              disabled={submitting}
              className="h-9 text-xs"
            >
              Cancel
            </Button>
            <Button
              onClick={handleAddSuppression}
              disabled={submitting || !newEmail.trim() || !newReason.trim()}
              className="h-9 text-xs font-semibold"
            >
              {submitting ? 'Suppressing…' : 'Add to Suppression List'}
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </div>
  );
}
