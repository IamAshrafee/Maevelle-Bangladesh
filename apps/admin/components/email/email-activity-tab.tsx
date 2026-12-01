'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  Filter,
  Eye,
  ExternalLink,
  ChevronLeft,
  ChevronRight,
  Copy,
  Check,
  RotateCcw,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { RefreshButton } from '@/components/ui/refresh-button';
import { Badge } from '@/components/ui/badge';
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
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { EmailStatusBadge } from './email-status-badge';
import { type EmailNotificationRowDto, formatDateTime, eventDisplayLabels } from './email-types';

interface EmailActivityTabProps {
  readonly emails: readonly EmailNotificationRowDto[];
  readonly totalItems: number;
  readonly page: number;
  readonly pageSize: number;
  readonly statusFilter: string;
  readonly eventFilter: string;
  readonly triggerFilter: string;
  readonly searchQuery: string;
  readonly loading: boolean;
  readonly onSearchChange: (search: string) => void;
  readonly onStatusFilterChange: (status: string) => void;
  readonly onEventFilterChange: (event: string) => void;
  readonly onTriggerFilterChange: (trigger: string) => void;
  readonly onPageChange: (page: number) => void;
  readonly onInspectEmail: (email: EmailNotificationRowDto) => void;
  readonly onRefresh: () => void;
}

export function EmailActivityTab({
  emails,
  totalItems,
  page,
  pageSize,
  statusFilter,
  eventFilter,
  triggerFilter,
  searchQuery,
  loading,
  onSearchChange,
  onStatusFilterChange,
  onEventFilterChange,
  onTriggerFilterChange,
  onPageChange,
  onInspectEmail,
  onRefresh,
}: EmailActivityTabProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [localSearch, setLocalSearch] = useState(searchQuery);

  useEffect(() => {
    setLocalSearch(searchQuery);
  }, [searchQuery]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (localSearch !== searchQuery) {
        onSearchChange(localSearch);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [localSearch, searchQuery, onSearchChange]);

  const copyToClipboard = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // ignore
    }
  };

  const totalPages = Math.ceil(totalItems / pageSize) || 1;
  const hasActiveFilters = Boolean(searchQuery || statusFilter || eventFilter || triggerFilter);

  const clearAllFilters = () => {
    setLocalSearch('');
    onSearchChange('');
    onStatusFilterChange('');
    onEventFilterChange('');
    onTriggerFilterChange('');
  };

  return (
    <Card className="shadow-2xs">
      <CardHeader className="pb-3 border-b bg-muted/20">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <CardTitle className="text-lg">Email Activity & Stream</CardTitle>
            <CardDescription className="text-xs">
              Chronological transactional communication stream with deliverability lifecycles and
              webhook verification
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            {hasActiveFilters ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={clearAllFilters}
                className="h-8 text-xs text-muted-foreground hover:text-foreground"
              >
                <RotateCcw className="mr-1.5 size-3" /> Clear Filters
              </Button>
            ) : null}
            <RefreshButton
              size="icon-sm"
              loading={loading}
              onRefresh={onRefresh}
              tooltip="Refresh email stream"
            />
          </div>
        </div>

        {/* Filter Controls Bar */}
        <div className="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-12 pt-2">
          {/* Search Input */}
          <div className="sm:col-span-2 lg:col-span-5">
            <SearchInput
              value={localSearch}
              onChange={(val) => setLocalSearch(val)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  onSearchChange(localSearch);
                }
              }}
              onClear={() => {
                setLocalSearch('');
                onSearchChange('');
              }}
              placeholder="Search by recipient email, order ID, or provider ID…"
              className="h-9 text-xs"
            />
          </div>

          {/* Status Filter */}
          <div className="lg:col-span-3">
            <NativeSelect
              value={statusFilter}
              onChange={(e) => onStatusFilterChange(e.target.value)}
              className="w-full h-9"
              aria-label="Filter by delivery status"
            >
              <NativeSelectOption value="">All Statuses</NativeSelectOption>
              <NativeSelectOption value="DELIVERED">Delivered</NativeSelectOption>
              <NativeSelectOption value="SENT">Accepted by Provider</NativeSelectOption>
              <NativeSelectOption value="QUEUED">Queued</NativeSelectOption>
              <NativeSelectOption value="PROCESSING">Processing</NativeSelectOption>
              <NativeSelectOption value="DELIVERY_DELAYED">Delivery Delayed</NativeSelectOption>
              <NativeSelectOption value="FAILED">Failed</NativeSelectOption>
              <NativeSelectOption value="BOUNCED">Bounced</NativeSelectOption>
              <NativeSelectOption value="COMPLAINED">Spam Complaint</NativeSelectOption>
              <NativeSelectOption value="SUPPRESSED">Suppressed</NativeSelectOption>
              <NativeSelectOption value="PENDING_MANUAL">Pending Manual</NativeSelectOption>
              <NativeSelectOption value="SKIPPED_NO_EMAIL">Skipped (No Email)</NativeSelectOption>
            </NativeSelect>
          </div>

          {/* Event Filter */}
          <div className="lg:col-span-2">
            <NativeSelect
              value={eventFilter}
              onChange={(e) => onEventFilterChange(e.target.value)}
              className="w-full h-9"
              aria-label="Filter by business event"
            >
              <NativeSelectOption value="">All Events</NativeSelectOption>
              <NativeSelectOption value="SHOPPER_ACCOUNT_VERIFICATION">Shopper account verification</NativeSelectOption>
              <NativeSelectOption value="SHOPPER_PASSWORD_RESET">Shopper password reset</NativeSelectOption>
              <NativeSelectOption value="ORDER_PLACED">Order Received</NativeSelectOption>
              <NativeSelectOption value="ORDER_CONFIRMED">Order Confirmed</NativeSelectOption>
              <NativeSelectOption value="PAYMENT_VERIFIED">Payment Confirmed</NativeSelectOption>
              <NativeSelectOption value="ORDER_DISPATCHED">Order Shipped</NativeSelectOption>
              <NativeSelectOption value="DELIVERY_COMPLETED">Order Delivered</NativeSelectOption>
              <NativeSelectOption value="ORDER_CANCELLED">Order Cancelled</NativeSelectOption>
              <NativeSelectOption value="REFUND_COMPLETED">Refund Completed</NativeSelectOption>
            </NativeSelect>
          </div>

          {/* Trigger Filter */}
          <div className="lg:col-span-2">
            <NativeSelect
              value={triggerFilter}
              onChange={(e) => onTriggerFilterChange(e.target.value)}
              className="w-full h-9"
              aria-label="Filter by trigger origin"
            >
              <NativeSelectOption value="">All Triggers</NativeSelectOption>
              <NativeSelectOption value="AUTOMATIC">Automatic Event</NativeSelectOption>
              <NativeSelectOption value="MANUAL">Manual Staff Send</NativeSelectOption>
              <NativeSelectOption value="TEST">Safe Test Send</NativeSelectOption>
              <NativeSelectOption value="RESEND">Customer Resend</NativeSelectOption>
            </NativeSelect>
          </div>
        </div>
      </CardHeader>

      <CardContent className="p-0">
        {/* Table View */}
        <Table density="comfortable">
          <TableHeader>
            <TableRow>
              <TableHead className="w-36 pl-4">Created</TableHead>
              <TableHead>Event & Template</TableHead>
              <TableHead>Recipient</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="hidden md:table-cell">Trigger</TableHead>
              <TableHead className="hidden lg:table-cell">Provider Message ID</TableHead>
              <TableHead className="pr-4 text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {emails.map((row) => {
              const isRedirected =
                row.effective_recipient &&
                row.intended_recipient &&
                row.effective_recipient.toLowerCase() !== row.intended_recipient.toLowerCase();

              return (
                <TableRow
                  key={row.id}
                  className="cursor-pointer hover:bg-muted/30 transition-colors group"
                  onClick={() => onInspectEmail(row)}
                >
                  {/* Created Date */}
                  <TableCell className="pl-4 font-mono text-xs text-muted-foreground whitespace-nowrap tabular-nums">
                    {formatDateTime(row.created_at)}
                  </TableCell>

                  {/* Event & Template */}
                  <TableCell>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-medium text-xs text-foreground">
                        {eventDisplayLabels[row.notification_type] || row.notification_type}
                      </span>
                      {row.template_version ? (
                        <Badge variant="outline" className="text-[10px] py-0 px-1 font-mono">
                          v{row.template_version}
                        </Badge>
                      ) : null}
                    </div>
                    {row.rendered_subject ? (
                      <p className="text-[11px] text-muted-foreground truncate max-w-xs md:max-w-sm mt-0.5">
                        {row.rendered_subject}
                      </p>
                    ) : null}
                  </TableCell>

                  {/* Recipient */}
                  <TableCell>
                    <div className="flex flex-col">
                      <span className="font-mono text-xs text-foreground font-medium truncate max-w-[200px] sm:max-w-xs">
                        {row.intended_recipient || row.skip_reason || 'No email on file'}
                      </span>
                      {isRedirected ? (
                        <span className="text-[10px] text-blue-600 dark:text-blue-400 font-mono truncate max-w-[200px]">
                          ↳ Dev redirect: {row.effective_recipient}
                        </span>
                      ) : null}
                    </div>
                  </TableCell>

                  {/* Status Badge */}
                  <TableCell className="whitespace-nowrap">
                    <EmailStatusBadge status={row.status} size="sm" />
                  </TableCell>

                  {/* Trigger Origin */}
                  <TableCell className="hidden md:table-cell whitespace-nowrap">
                    <Badge
                      variant={
                        row.trigger_type === 'TEST'
                          ? 'outline'
                          : row.trigger_type === 'MANUAL'
                            ? 'secondary'
                            : 'default'
                      }
                      className="text-[10px] font-mono uppercase"
                    >
                      {row.trigger_type}
                    </Badge>
                  </TableCell>

                  {/* Provider Message ID */}
                  <TableCell className="hidden lg:table-cell font-mono text-xs text-muted-foreground whitespace-nowrap">
                    {row.provider_message_id ? (
                      <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                        <span className="truncate max-w-[130px]">{row.provider_message_id}</span>
                        <TooltipProvider delay={100}>
                          <Tooltip>
                            <TooltipTrigger
                              render={
                                <button
                                  type="button"
                                  onClick={() => copyToClipboard(row.provider_message_id!, row.id)}
                                  className="text-muted-foreground hover:text-foreground transition-colors p-0.5"
                                  aria-label="Copy provider message ID"
                                />
                              }
                            >
                              {copiedId === row.id ? (
                                <Check className="size-3 text-emerald-600" />
                              ) : (
                                <Copy className="size-3" />
                              )}
                            </TooltipTrigger>
                            <TooltipContent side="top" className="text-xs">
                              {copiedId === row.id ? 'Copied!' : 'Copy Provider ID'}
                            </TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                      </div>
                    ) : (
                      '—'
                    )}
                  </TableCell>

                  {/* Actions */}
                  <TableCell className="pr-4 text-right whitespace-nowrap">
                    <div
                      className="inline-flex items-center gap-1"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-8 px-2 text-xs"
                        onClick={() => onInspectEmail(row)}
                      >
                        <Eye className="size-3.5 mr-1" aria-hidden="true" /> Inspect
                      </Button>
                      {row.source_domain === 'orders.order' && row.source_id ? (
                        <TooltipProvider delay={150}>
                          <Tooltip>
                            <TooltipTrigger
                              render={
                                <Link
                                  href={`/orders/${row.source_id}`}
                                  className="inline-flex items-center justify-center rounded-md h-8 w-8 text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                                  aria-label="Open associated order"
                                />
                              }
                            >
                              <ExternalLink className="size-3.5" aria-hidden="true" />
                            </TooltipTrigger>
                            <TooltipContent side="left" className="text-xs">
                              Open Order Details
                            </TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                      ) : null}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>

        {/* Empty State */}
        {emails.length === 0 && !loading ? (
          <div className="flex flex-col items-center justify-center p-12 text-center text-muted-foreground">
            <Filter className="mb-2 size-8 opacity-30" aria-hidden="true" />
            <p className="font-semibold text-sm text-foreground">No matching email notifications</p>
            <p className="mt-1 text-xs max-w-sm">
              {hasActiveFilters
                ? 'Try clearing active search terms or status filters to view records.'
                : 'Transactional emails will appear here as orders, payments, and fulfillments trigger customer communications.'}
            </p>
            {hasActiveFilters ? (
              <Button
                size="sm"
                variant="outline"
                onClick={clearAllFilters}
                className="mt-4 text-xs h-8"
              >
                Reset All Filters
              </Button>
            ) : null}
          </div>
        ) : null}

        {/* Pagination Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t p-3 pl-4 pr-4 bg-muted/10 text-xs text-muted-foreground">
          <div className="font-mono tabular-nums">
            Showing <strong>{emails.length > 0 ? (page - 1) * pageSize + 1 : 0}</strong> to{' '}
            <strong>{Math.min(page * pageSize, totalItems)}</strong> of{' '}
            <strong>{totalItems}</strong> notifications
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              size="sm"
              variant="outline"
              className="h-8 text-xs font-medium"
              disabled={page <= 1}
              onClick={() => onPageChange(page - 1)}
            >
              <ChevronLeft className="mr-1 size-3.5" aria-hidden="true" /> Previous
            </Button>
            <span className="px-2 font-medium font-mono text-foreground">
              Page {page} of {totalPages}
            </span>
            <Button
              size="sm"
              variant="outline"
              className="h-8 text-xs font-medium"
              disabled={page >= totalPages}
              onClick={() => onPageChange(page + 1)}
            >
              Next <ChevronRight className="ml-1 size-3.5" aria-hidden="true" />
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
