'use client';

import * as React from 'react';
import {
  Check,
  ChevronRight,
  Copy,
  ExternalLink,
  Eye,
  LayoutGrid,
  List,
  Phone,
  RotateCcw,
} from 'lucide-react';
import Link from 'next/link';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { StatusBadge } from '@/components/status-badge';
import {
  ReturnAuthStatusBadge,
  ReturnCaseStatusBadge,
  ReturnInspectionStatusBadge,
  ReturnReceiptStatusBadge,
  ReturnTransportStatusBadge,
} from '@/components/delivery/delivery-status-badges';
import { TableSkeletonRows, CardSkeletonStack } from '@/components/ui/table-skeleton';
import { EmptyState } from '@/components/ui/page-shell';
import type { ReturnCaseListItem, ReturnCaseType } from './types';
import { formatReturnReason, getReturnReasonDescription } from './types';

interface ReturnsTableProps {
  readonly cases: readonly ReturnCaseListItem[];
  readonly loading: boolean;
  readonly activeTab: ReturnCaseType;
  readonly selectedId?: string | null | undefined;
  readonly onSelectCase: (caseItem: ReturnCaseListItem) => void;
  readonly onClearFilters?: (() => void) | undefined;
}

export function ReturnsTable({
  cases,
  loading,
  activeTab,
  selectedId,
  onSelectCase,
  onClearFilters,
}: ReturnsTableProps) {
  const [copiedId, setCopiedId] = React.useState<string | null>(null);
  const [viewMode, setViewMode] = React.useState<'table' | 'cards'>('table');

  const copyToClipboard = (text: string, id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    navigator.clipboard.writeText(text).then(() => {
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    });
  };

  const isCustomer = activeTab === 'CUSTOMER_RETURN';

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="hidden md:block">
          <Table density="compact">
            <TableHeader>
              <TableRow>
                <TableHead className="w-36">Return Case</TableHead>
                <TableHead className="w-48">Order & Customer</TableHead>
                <TableHead>Return Reason</TableHead>
                <TableHead className="w-36">Authorization</TableHead>
                <TableHead className="w-36">Courier Transit</TableHead>
                <TableHead className="w-36">Physical Receipt</TableHead>
                <TableHead className="w-32 text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableSkeletonRows columns={7} rows={6} />
            </TableBody>
          </Table>
        </div>
        <div className="md:hidden">
          <CardSkeletonStack count={4} />
        </div>
      </div>
    );
  }

  if (cases.length === 0) {
    return (
      <EmptyState
        icon={RotateCcw}
        title={isCustomer ? 'No customer returns found' : 'No RTO cases found'}
        description={
          isCustomer
            ? 'No return requests match the selected filters. Use "New Customer Return" to register a buyer return request.'
            : 'No Return to Origin records found. Initiate an RTO from a failed delivery to begin reverse tracking.'
        }
        action={
          onClearFilters ? (
            <Button variant="outline" size="sm" onClick={onClearFilters}>
              Clear Filters
            </Button>
          ) : undefined
        }
      />
    );
  }

  return (
    <TooltipProvider delay={150}>
      <div className="space-y-3">
        {/* Mobile View Mode Switcher */}
        <div className="flex md:hidden items-center justify-end gap-1 pb-1">
          <span className="text-[11px] text-muted-foreground mr-1">View:</span>
          <Button
            variant={viewMode === 'cards' ? 'secondary' : 'ghost'}
            size="sm"
            className="h-7 px-2 text-xs gap-1"
            onClick={() => setViewMode('cards')}
          >
            <LayoutGrid className="size-3.5" />
            <span>Cards</span>
          </Button>
          <Button
            variant={viewMode === 'table' ? 'secondary' : 'ghost'}
            size="sm"
            className="h-7 px-2 text-xs gap-1"
            onClick={() => setViewMode('table')}
          >
            <List className="size-3.5" />
            <span>Table</span>
          </Button>
        </div>

        {/* 1. Desktop & Horizontal Scroll Table */}
        <div className={viewMode === 'cards' ? 'hidden md:block' : 'block'}>
          <Table density="compact" stickyHeader>
            <TableHeader>
              <TableRow>
                <TableHead className="min-w-[130px]">Return #</TableHead>
                <TableHead className="min-w-[180px]">Order & Customer</TableHead>
                <TableHead className="min-w-[170px]">Return Reason</TableHead>
                {isCustomer && <TableHead className="min-w-[120px]">Auth Status</TableHead>}
                <TableHead className="min-w-[130px]">Reverse Courier</TableHead>
                <TableHead className="min-w-[130px]">Warehouse Receipt</TableHead>
                <TableHead className="min-w-[120px]">Inspection</TableHead>
                <TableHead className="w-24 text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {cases.map((item) => {
                const isSelected = selectedId === item.id;
                const formattedDate = item.created_at
                  ? new Intl.DateTimeFormat('en-BD', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    }).format(new Date(item.created_at))
                  : '—';

                return (
                  <TableRow
                    key={item.id}
                    data-selected={isSelected ? 'true' : undefined}
                    onClick={() => onSelectCase(item)}
                    className={`cursor-pointer transition-colors duration-120 hover:bg-muted/50 ${
                      isSelected ? 'bg-primary/5 font-medium' : ''
                    }`}
                  >
                    {/* Return Number & Case Status */}
                    <TableCell className="align-top py-2.5">
                      <div className="space-y-1">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-xs font-bold text-foreground">
                            #{item.return_number}
                          </span>
                          <Tooltip>
                            <TooltipTrigger
                              render={
                                <button
                                  type="button"
                                  aria-label="Copy return number"
                                  onClick={(e) => copyToClipboard(item.return_number, item.id, e)}
                                  className="text-muted-foreground hover:text-foreground transition-colors p-0.5"
                                >
                                  {copiedId === item.id ? (
                                    <Check className="size-3 text-success" />
                                  ) : (
                                    <Copy className="size-3" />
                                  )}
                                </button>
                              }
                            />
                            <TooltipContent side="top" className="text-[11px]">
                              {copiedId === item.id ? 'Copied!' : 'Copy return #'}
                            </TooltipContent>
                          </Tooltip>
                        </div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <ReturnCaseStatusBadge status={item.case_status} />
                          {item.origin_channel === 'STOREFRONT_ACCOUNT' && (
                            <StatusBadge status="Self-service" tone="info" />
                          )}
                        </div>
                        <span className="block text-[11px] font-mono text-muted-foreground">
                          {formattedDate}
                        </span>
                      </div>
                    </TableCell>

                    {/* Order & Customer */}
                    <TableCell className="align-top py-2.5">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-1">
                          <Link
                            href={`/orders?q=${encodeURIComponent(item.order_number)}`}
                            onClick={(e) => e.stopPropagation()}
                            className="font-mono text-xs text-primary hover:underline font-semibold flex items-center gap-1"
                          >
                            #{item.order_display_reference ?? item.order_number}
                            <ExternalLink className="size-2.5 opacity-60" />
                          </Link>
                        </div>
                        <p className="text-xs font-medium text-foreground truncate max-w-[180px]">
                          {item.customer_name || 'Guest Buyer'}
                        </p>
                        {item.customer_phone && (
                          <div className="flex items-center gap-1 text-[11px] font-mono text-muted-foreground">
                            <Phone className="size-3 shrink-0 opacity-60" />
                            <span>{item.customer_phone}</span>
                          </div>
                        )}
                      </div>
                    </TableCell>

                    {/* Return Reason */}
                    <TableCell className="align-top py-2.5">
                      <Tooltip>
                        <TooltipTrigger
                          render={
                            <div className="max-w-[200px] text-left">
                              <span className="text-xs font-medium text-foreground block truncate">
                                {formatReturnReason(item.reason_code)}
                              </span>
                              <span className="text-[11px] text-muted-foreground line-clamp-1">
                                {getReturnReasonDescription(item.reason_code)}
                              </span>
                            </div>
                          }
                        />
                        <TooltipContent side="top" className="text-xs max-w-xs">
                          <p className="font-semibold">{formatReturnReason(item.reason_code)}</p>
                          <p className="text-[11px] text-muted-foreground mt-0.5">
                            {getReturnReasonDescription(item.reason_code)}
                          </p>
                        </TooltipContent>
                      </Tooltip>
                    </TableCell>

                    {/* Authorization Status (Customer Returns only) */}
                    {isCustomer && (
                      <TableCell className="align-top py-2.5">
                        <ReturnAuthStatusBadge status={item.authorization_status} />
                      </TableCell>
                    )}

                    {/* Courier Transit Status */}
                    <TableCell className="align-top py-2.5">
                      <ReturnTransportStatusBadge status={item.transport_status} />
                    </TableCell>

                    {/* Warehouse Physical Receipt */}
                    <TableCell className="align-top py-2.5">
                      <ReturnReceiptStatusBadge status={item.receipt_status} />
                    </TableCell>

                    {/* Inspection & Disposition */}
                    <TableCell className="align-top py-2.5">
                      <ReturnInspectionStatusBadge status={item.inspection_status} />
                    </TableCell>

                    {/* Actions Column */}
                    <TableCell className="align-top py-2.5 text-right">
                      <Tooltip>
                        <TooltipTrigger
                          render={
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-7 px-2 text-xs gap-1 border-border/80 hover:bg-primary/10 hover:text-primary hover:border-primary/40"
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelectCase(item);
                              }}
                            >
                              <Eye className="size-3.5 text-primary" />
                              <span className="hidden lg:inline">Inspect</span>
                            </Button>
                          }
                        />
                        <TooltipContent side="left" className="text-xs">
                          Open operational drawer & actions
                        </TooltipContent>
                      </Tooltip>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>

        {/* 2. Mobile Responsive Touch Cards View */}
        <div className={viewMode === 'cards' ? 'space-y-3 md:hidden' : 'hidden'}>
          {cases.map((item) => {
            const isSelected = selectedId === item.id;
            const formattedDate = item.created_at
              ? new Intl.DateTimeFormat('en-BD', {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                }).format(new Date(item.created_at))
              : '—';

            return (
              <div
                key={item.id}
                role="button"
                tabIndex={0}
                onClick={() => onSelectCase(item)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') onSelectCase(item);
                }}
                className={`w-full text-left p-3.5 rounded-xl border bg-card transition-colors duration-120 hover:bg-muted/40 cursor-pointer space-y-2.5 ${
                  isSelected ? 'ring-2 ring-primary border-primary bg-primary/5' : 'border-border'
                }`}
              >
                {/* Header Row: Return #, Date, Case Status */}
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-sm font-bold text-foreground">
                        #{item.return_number}
                      </span>
                      <button
                        type="button"
                        aria-label="Copy return number"
                        onClick={(e) => copyToClipboard(item.return_number, item.id, e)}
                        className="text-muted-foreground p-0.5"
                      >
                        {copiedId === item.id ? (
                          <Check className="size-3 text-success" />
                        ) : (
                          <Copy className="size-3" />
                        )}
                      </button>
                    </div>
                    <span className="text-[11px] font-mono text-muted-foreground">
                      {formattedDate}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap justify-end">
                    {item.origin_channel === 'STOREFRONT_ACCOUNT' && (
                      <StatusBadge status="Self-service" tone="info" />
                    )}
                    <ReturnCaseStatusBadge status={item.case_status} />
                  </div>
                </div>

                {/* Middle Row: Customer & Order */}
                <div className="flex items-center justify-between text-xs pt-1 border-t border-border/50">
                  <div className="min-w-0 pr-2">
                    <p className="font-medium text-foreground truncate">
                      {item.customer_name || 'Guest Buyer'}
                    </p>
                    {item.customer_phone && (
                      <p className="text-[11px] font-mono text-muted-foreground">
                        {item.customer_phone}
                      </p>
                    )}
                  </div>
                  <div className="text-right shrink-0">
                    <span className="text-[11px] text-muted-foreground block">Order:</span>
                    <Link
                      href={`/orders?q=${encodeURIComponent(item.order_number)}`}
                      onClick={(e) => e.stopPropagation()}
                      className="font-mono text-xs text-primary font-semibold hover:underline"
                    >
                      #{item.order_display_reference ?? item.order_number}
                    </Link>
                  </div>
                </div>

                {/* Reason Row */}
                <div className="bg-muted/40 p-2 rounded-lg text-xs">
                  <span className="font-semibold text-foreground block">
                    {formatReturnReason(item.reason_code)}
                  </span>
                  <span className="text-[11px] text-muted-foreground block line-clamp-1">
                    {getReturnReasonDescription(item.reason_code)}
                  </span>
                </div>

                {/* Status Badges Matrix */}
                <div className="grid grid-cols-2 gap-2 pt-1">
                  {isCustomer && (
                    <div className="space-y-0.5">
                      <span className="text-[10px] text-muted-foreground block uppercase">
                        Auth:
                      </span>
                      <ReturnAuthStatusBadge status={item.authorization_status} />
                    </div>
                  )}
                  <div className="space-y-0.5">
                    <span className="text-[10px] text-muted-foreground block uppercase">
                      Courier:
                    </span>
                    <ReturnTransportStatusBadge status={item.transport_status} />
                  </div>
                  <div className="space-y-0.5">
                    <span className="text-[10px] text-muted-foreground block uppercase">
                      Receipt:
                    </span>
                    <ReturnReceiptStatusBadge status={item.receipt_status} />
                  </div>
                  <div className="space-y-0.5">
                    <span className="text-[10px] text-muted-foreground block uppercase">
                      QC Inspection:
                    </span>
                    <ReturnInspectionStatusBadge status={item.inspection_status} />
                  </div>
                </div>

                {/* Touch Action Button */}
                <div className="pt-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full h-8 text-xs font-medium justify-between border-primary/30 text-primary hover:bg-primary/10"
                    onClick={() => onSelectCase(item)}
                  >
                    <span>Inspect Case & Take Actions</span>
                    <ChevronRight className="size-4" />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </TooltipProvider>
  );
}
