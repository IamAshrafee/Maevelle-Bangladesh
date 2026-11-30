'use client';

import {
  AlertCircle,
  Archive,
  Boxes,
  ChevronRight,
  Clock,
  Loader2,
  PackageCheck,
  RotateCcw,
  Search,
  ShieldAlert,
  Truck,
  User,
  Warehouse,
} from 'lucide-react';
import Link from 'next/link';
import React, { useCallback, useEffect, useState } from 'react';

import { CustomerDeliveryRiskCard } from '@/components/delivery/customer-delivery-risk-card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { AdminPage, PageHeader } from '@/components/ui/page-shell';
import { RefreshButton } from '@/components/ui/refresh-button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Stats, StatsCard, StatsTitle, StatsValue } from '@/components/ui/stats';
import { fetchApiData } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { CustomerDeliveryHistoryDto } from '@maevelle/contracts';

/* -------------------------------------------------------------------------- */
/* Interfaces                                                                 */
/* -------------------------------------------------------------------------- */

interface DeliverySummaryItem {
  id: string;
  deliveryNumber: string;
  orderNumber: string;
  operationalStatus: string;
  providerCode: string;
  bookingStatus?: string;
  hasOpenException?: boolean;
}

interface FulfillmentSummaryItem {
  id: string;
  fulfillmentNumber: string;
  orderNumber: string;
  status: string;
  deliveryId?: string | null;
}

interface ReturnSummaryItem {
  id: string;
  return_number: string;
  case_type: 'CUSTOMER_RETURN' | 'RTO';
  case_status: string;
  authorization_status: string;
  transport_status: string;
  receipt_status: string;
  inspection_status: string;
}

interface PathaoStatusSummary {
  accounts: readonly { accountId: string; status: string; environment: string }[];
  stores: readonly unknown[];
}

interface SteadfastStatusSummary {
  accountId: string;
  name: string;
  status: string;
  environment: string;
  connectionStatus: string;
}

export function DeliveryOperationsConsole() {
  const [deliveries, setDeliveries] = useState<readonly DeliverySummaryItem[]>([]);
  const [fulfillments, setFulfillments] = useState<readonly FulfillmentSummaryItem[]>([]);
  const [returns, setReturns] = useState<readonly ReturnSummaryItem[]>([]);
  const [pathaoData, setPathaoData] = useState<PathaoStatusSummary | null>(null);
  const [steadfastData, setSteadfastData] = useState<SteadfastStatusSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Customer Risk Lookup tool
  const [customerSearch, setCustomerSearch] = useState('');
  const [searchingCustomer, setSearchingCustomer] = useState(false);
  const [customerRiskData, setCustomerRiskData] = useState<CustomerDeliveryHistoryDto | null>(null);
  const [customerMeta, setCustomerMeta] = useState<{
    customerName?: string | undefined;
    phone?: string | undefined;
  }>({});
  const [riskError, setRiskError] = useState('');

  const loadOperations = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [delRes, fulRes, retRes, pthRes, sfRes] = await Promise.all([
        fetchApiData<{ items?: readonly DeliverySummaryItem[] } | readonly DeliverySummaryItem[]>(
          '/admin/deliveries?pageSize=100',
        ).catch(() => []),
        fetchApiData<
          { items?: readonly FulfillmentSummaryItem[] } | readonly FulfillmentSummaryItem[]
        >('/admin/fulfillments?pageSize=100').catch(() => []),
        fetchApiData<{ items?: readonly ReturnSummaryItem[] }>('/admin/returns?pageSize=100').catch(
          () => ({ items: [] }),
        ),
        fetchApiData<PathaoStatusSummary>('/admin/integrations/pathao').catch(() => null),
        fetchApiData<
          { data?: readonly SteadfastStatusSummary[] } | readonly SteadfastStatusSummary[]
        >('/admin/integrations/steadfast').catch(() => []),
      ]);

      const delList = Array.isArray(delRes)
        ? delRes
        : ((delRes as { items?: readonly DeliverySummaryItem[] })?.items ?? []);
      const fulList = Array.isArray(fulRes)
        ? fulRes
        : ((fulRes as { items?: readonly FulfillmentSummaryItem[] })?.items ?? []);
      const retList = retRes?.items ?? [];

      const sfList = Array.isArray(sfRes)
        ? sfRes
        : ((sfRes as { data?: readonly SteadfastStatusSummary[] })?.data ?? []);

      setDeliveries(delList);
      setFulfillments(fulList);
      setReturns(retList);
      setPathaoData(pthRes);
      setSteadfastData(sfList[0] ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load delivery operations overview');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOperations();
  }, [loadOperations]);

  // Operational Queues
  const fulfillmentsReadyForBooking = fulfillments.filter(
    (f) => f.status === 'READY_FOR_DISPATCH' || f.status === 'PACKED',
  );
  const deliveriesInTransit = deliveries.filter(
    (d) => d.operationalStatus === 'IN_TRANSIT' || d.operationalStatus === 'OUT_FOR_DELIVERY',
  );
  const deliveryFailures = deliveries.filter(
    (d) => d.operationalStatus === 'FAILED' || d.operationalStatus === 'CANCELLED',
  );
  const unknownOutcomeDeliveries = deliveries.filter(
    (d) => d.bookingStatus === 'UNKNOWN_OUTCOME' || d.operationalStatus === 'UNKNOWN_OUTCOME',
  );
  const customerReturnsPendingAuth = returns.filter(
    (r) =>
      r.case_type === 'CUSTOMER_RETURN' &&
      (r.authorization_status === 'PENDING' || r.case_status === 'REQUESTED'),
  );
  const rtoReturning = returns.filter(
    (r) => r.case_type === 'RTO' && r.transport_status === 'IN_TRANSIT',
  );
  const rtoArrivedAwaitingReceipt = returns.filter(
    (r) =>
      r.case_type === 'RTO' &&
      r.transport_status === 'DELIVERED' &&
      r.receipt_status !== 'RECEIVED',
  );
  const returnsAwaitingInspection = returns.filter(
    (r) => r.receipt_status === 'RECEIVED' && r.inspection_status === 'PENDING',
  );

  const handleSearchCustomerRisk = async (e: React.FormEvent) => {
    e.preventDefault();
    const query = customerSearch.trim();
    if (!query) return;

    setSearchingCustomer(true);
    setRiskError('');
    setCustomerRiskData(null);

    try {
      const isPhone = /^01\d{9}$/.test(query) || /^\+?8801\d{9}$/.test(query);
      const paramKey = isPhone ? 'phone' : 'customerId';

      const data = await fetchApiData<CustomerDeliveryHistoryDto>(
        `/admin/delivery-intelligence/customer-risk?${paramKey}=${encodeURIComponent(query)}`,
      );
      setCustomerRiskData(data);
      setCustomerMeta({
        phone: isPhone ? query : undefined,
        customerName: isPhone ? undefined : query,
      });
    } catch (err) {
      setRiskError(err instanceof Error ? err.message : 'Failed to look up customer delivery risk');
    } finally {
      setSearchingCustomer(false);
    }
  };

  return (
    <AdminPage variant="wide">
      <PageHeader
        eyebrow="Operations / Delivery"
        title="Delivery Operations"
        badge={
          <Badge variant="outline" className="font-mono text-xs">
            COMMAND CENTER
          </Badge>
        }
        description="Real-time fulfillment, dispatch, in-transit parcels, failed deliveries, RTO queues, and warehouse return receiving."
        actions={
          <>
            <RefreshButton
              loading={loading}
              onRefresh={() => void loadOperations()}
              tooltip="Refresh delivery operations"
            />
            <Link
              href="/deliveries"
              className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'h-9 gap-1.5')}
            >
              <Truck className="size-4" />
              Shipments Register
            </Link>
            <Link
              href="/fulfillments"
              className={cn(buttonVariants({ variant: 'default', size: 'sm' }), 'h-9 gap-1.5')}
            >
              <PackageCheck className="size-4" />
              Go to Fulfillments
            </Link>
          </>
        }
      />

      {error && (
        <Alert variant="destructive">
          <AlertCircle className="size-4" />
          <AlertDescription className="text-sm">{error}</AlertDescription>
        </Alert>
      )}

      {/* KPI Overview */}
      <Stats>
        <Link
          href="/deliveries?status=READY"
          className="block rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <StatsCard className="cursor-pointer hover:border-primary/40 transition-colors duration-120 h-full">
            <StatsTitle>Ready for Dispatch</StatsTitle>
            <StatsValue className="font-mono tabular-nums">
              {fulfillmentsReadyForBooking.length}
            </StatsValue>
          </StatsCard>
        </Link>
        <Link
          href="/deliveries?status=ACTIVE_TRANSIT"
          className="block rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <StatsCard className="cursor-pointer hover:border-primary/40 transition-colors duration-120 h-full">
            <StatsTitle>Parcels in Transit</StatsTitle>
            <StatsValue className="font-mono tabular-nums text-info">
              {deliveriesInTransit.length}
            </StatsValue>
          </StatsCard>
        </Link>
        <Link
          href="/deliveries?status=ISSUES_RTO"
          className="block rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <StatsCard className="cursor-pointer hover:border-primary/40 transition-colors duration-120 h-full">
            <StatsTitle>Delivery Failures</StatsTitle>
            <StatsValue
              className={cn(
                'font-mono tabular-nums',
                deliveryFailures.length > 0 ? 'text-destructive' : '',
              )}
            >
              {deliveryFailures.length}
            </StatsValue>
          </StatsCard>
        </Link>
        <Link
          href="/rto"
          className="block rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <StatsCard className="cursor-pointer hover:border-primary/40 transition-colors duration-120 h-full">
            <StatsTitle>RTO Returning</StatsTitle>
            <StatsValue className="font-mono tabular-nums text-warning">
              {rtoReturning.length}
            </StatsValue>
          </StatsCard>
        </Link>
        <Link
          href="/returns"
          className="block rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <StatsCard className="cursor-pointer hover:border-primary/40 transition-colors duration-120 h-full">
            <StatsTitle>Stock Awaiting Inspection</StatsTitle>
            <StatsValue
              className={cn(
                'font-mono tabular-nums',
                returnsAwaitingInspection.length > 0 ? 'text-warning' : '',
              )}
            >
              {returnsAwaitingInspection.length}
            </StatsValue>
          </StatsCard>
        </Link>
      </Stats>

      {/* ------------------------------------------------------------------ */}
      {/* OPERATIONAL QUEUES ("What needs my attention right now?")           */}
      {/* ------------------------------------------------------------------ */}
      <div className="space-y-4">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-foreground">
            Operational Attention Queues
          </h2>
          <p className="text-xs text-muted-foreground">
            Direct action items requiring merchant intervention across the delivery lifecycle.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {/* Queue 1: Unknown Outcome Courier Bookings */}
          <Card
            className={`border transition-colors duration-120 ${
              unknownOutcomeDeliveries.length > 0
                ? 'border-warning/30 bg-warning/10'
                : 'border-border'
            }`}
          >
            <CardHeader className="p-4 pb-2">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm font-semibold flex items-center gap-2">
                  <Clock className="size-4 text-warning" />
                  Unknown Courier Bookings
                </CardTitle>
                <Badge
                  variant={unknownOutcomeDeliveries.length > 0 ? 'destructive' : 'secondary'}
                  className="text-xs font-mono tabular-nums"
                >
                  {unknownOutcomeDeliveries.length}
                </Badge>
              </div>
              <CardDescription className="text-xs">
                Carrier booking timed out; verify outcome with provider dashboard before retry.
              </CardDescription>
            </CardHeader>
            <CardFooter className="p-4 pt-2">
              <Link
                href="/deliveries?status=BOOKING"
                className={cn(
                  buttonVariants({ variant: 'outline', size: 'sm' }),
                  'w-full text-xs h-8',
                )}
              >
                Reconcile Bookings
                <ChevronRight className="size-3.5 ml-1" />
              </Link>
            </CardFooter>
          </Card>

          {/* Queue 2: Delivery Failures & Exceptions */}
          <Card
            className={`border transition-colors duration-120 ${
              deliveryFailures.length > 0
                ? 'border-destructive/30 bg-destructive/10'
                : 'border-border'
            }`}
          >
            <CardHeader className="p-4 pb-2">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm font-semibold flex items-center gap-2">
                  <ShieldAlert className="size-4 text-destructive" />
                  Delivery Failures
                </CardTitle>
                <Badge
                  variant={deliveryFailures.length > 0 ? 'destructive' : 'secondary'}
                  className="text-xs font-mono tabular-nums"
                >
                  {deliveryFailures.length}
                </Badge>
              </div>
              <CardDescription className="text-xs">
                Parcels where customer was unreachable, rejected parcel, or carrier failed delivery.
              </CardDescription>
            </CardHeader>
            <CardFooter className="p-4 pt-2">
              <Link
                href="/deliveries?status=ISSUES_RTO"
                className={cn(
                  buttonVariants({ variant: 'outline', size: 'sm' }),
                  'w-full text-xs h-8',
                )}
              >
                Review Failed Shipments
                <ChevronRight className="size-3.5 ml-1" />
              </Link>
            </CardFooter>
          </Card>

          {/* Queue 3: RTO Awaiting Physical Receipt */}
          <Card
            className={`border transition-colors duration-120 ${
              rtoArrivedAwaitingReceipt.length > 0 ? 'border-info/30 bg-info/10' : 'border-border'
            }`}
          >
            <CardHeader className="p-4 pb-2">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm font-semibold flex items-center gap-2">
                  <Warehouse className="size-4 text-info" />
                  RTO Awaiting Receipt
                </CardTitle>
                <Badge
                  variant={rtoArrivedAwaitingReceipt.length > 0 ? 'default' : 'secondary'}
                  className="text-xs font-mono tabular-nums"
                >
                  {rtoArrivedAwaitingReceipt.length}
                </Badge>
              </div>
              <CardDescription className="text-xs">
                Parcels returned by courier to warehouse facility awaiting physical unboxing.
              </CardDescription>
            </CardHeader>
            <CardFooter className="p-4 pt-2">
              <Link
                href="/rto"
                className={cn(
                  buttonVariants({ variant: 'outline', size: 'sm' }),
                  'w-full text-xs h-8',
                )}
              >
                Post Warehouse Receipt
                <ChevronRight className="size-3.5 ml-1" />
              </Link>
            </CardFooter>
          </Card>

          {/* Queue 4: Returns Stock Awaiting Condition Inspection */}
          <Card
            className={`border transition-colors duration-120 ${
              returnsAwaitingInspection.length > 0
                ? 'border-warning/30 bg-warning/10'
                : 'border-border'
            }`}
          >
            <CardHeader className="p-4 pb-2">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm font-semibold flex items-center gap-2">
                  <Archive className="size-4 text-warning" />
                  Inspection &amp; Disposition
                </CardTitle>
                <Badge
                  variant={returnsAwaitingInspection.length > 0 ? 'default' : 'secondary'}
                  className="text-xs font-mono tabular-nums"
                >
                  {returnsAwaitingInspection.length}
                </Badge>
              </div>
              <CardDescription className="text-xs">
                Physically received items in quarantine hold awaiting sellable restock or damage
                disposition.
              </CardDescription>
            </CardHeader>
            <CardFooter className="p-4 pt-2">
              <Link
                href="/returns"
                className={cn(
                  buttonVariants({ variant: 'outline', size: 'sm' }),
                  'w-full text-xs h-8',
                )}
              >
                Inspect Stock
                <ChevronRight className="size-3.5 ml-1" />
              </Link>
            </CardFooter>
          </Card>

          {/* Queue 5: Customer Returns Awaiting Authorization */}
          <Card className="border">
            <CardHeader className="p-4 pb-2">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm font-semibold flex items-center gap-2">
                  <RotateCcw className="size-4 text-primary" />
                  Returns Awaiting Approval
                </CardTitle>
                <Badge variant="secondary" className="text-xs font-mono tabular-nums">
                  {customerReturnsPendingAuth.length}
                </Badge>
              </div>
              <CardDescription className="text-xs">
                New buyer return requests submitted that require commercial review and
                authorization.
              </CardDescription>
            </CardHeader>
            <CardFooter className="p-4 pt-2">
              <Link
                href="/returns?tab=customer"
                className={cn(
                  buttonVariants({ variant: 'outline', size: 'sm' }),
                  'w-full text-xs h-8',
                )}
              >
                Authorize Requests
                <ChevronRight className="size-3.5 ml-1" />
              </Link>
            </CardFooter>
          </Card>

          {/* Queue 6: Fulfillments Ready for Courier Booking */}
          <Card className="border">
            <CardHeader className="p-4 pb-2">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm font-semibold flex items-center gap-2">
                  <Boxes className="size-4 text-success" />
                  Ready for Courier Booking
                </CardTitle>
                <Badge variant="secondary" className="text-xs font-mono tabular-nums">
                  {fulfillmentsReadyForBooking.length}
                </Badge>
              </div>
              <CardDescription className="text-xs">
                Orders picked and packed in warehouse ready to be assigned to Pathao or manual
                courier.
              </CardDescription>
            </CardHeader>
            <CardFooter className="p-4 pt-2">
              <Link
                href="/deliveries?status=READY"
                className={cn(
                  buttonVariants({ variant: 'outline', size: 'sm' }),
                  'w-full text-xs h-8',
                )}
              >
                Book Couriers
                <ChevronRight className="size-3.5 ml-1" />
              </Link>
            </CardFooter>
          </Card>
        </div>
      </div>

      {/* ------------------------------------------------------------------ */}
      {/* 2-COLUMN LOWER SECTION: BUYER COD RELIABILITY LOOKUP & CARRIER HEALTH*/}
      {/* ------------------------------------------------------------------ */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Buyer Delivery Risk Intelligence Tool (7 cols) */}
        <div className="lg:col-span-7 space-y-4">
          <Card>
            <CardHeader className="pb-3 border-b">
              <CardTitle className="text-base font-semibold flex items-center gap-2">
                <User className="size-4 text-primary" />
                Buyer Delivery Reliability &amp; COD Risk Intelligence
              </CardTitle>
              <CardDescription className="text-xs">
                Check historical delivery completion and RTO rates across past orders before paying
                carrier booking fees or dispatching high-value COD parcels.
              </CardDescription>
            </CardHeader>

            <CardContent className="p-4 space-y-4">
              <form onSubmit={handleSearchCustomerRisk} className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="absolute left-2.5 top-2.5 size-3.5 text-muted-foreground" />
                  <Input
                    placeholder="Enter customer phone (e.g. 017...) or name"
                    value={customerSearch}
                    onChange={(e) => setCustomerSearch(e.target.value)}
                    className="pl-8 h-9 text-xs"
                  />
                </div>
                <Button type="submit" size="sm" disabled={searchingCustomer} className="h-9">
                  {searchingCustomer ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    'Check Reliability'
                  )}
                </Button>
              </form>

              {riskError && (
                <Alert variant="destructive" className="py-2 text-xs">
                  <AlertCircle className="size-3.5" />
                  <AlertDescription>{riskError}</AlertDescription>
                </Alert>
              )}

              {customerRiskData && (
                <div className="pt-2">
                  <CustomerDeliveryRiskCard
                    history={customerRiskData}
                    customerName={customerMeta.customerName}
                    phone={customerMeta.phone}
                  />
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right Column: Courier Integration Health & Setup (5 cols) */}
        <div className="lg:col-span-5 space-y-4">
          <Card>
            <CardHeader className="py-3 px-4 border-b flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-sm font-semibold flex items-center gap-2">
                  <Truck className="size-4 text-primary" />
                  Courier Integration Health
                </CardTitle>
                <CardDescription className="text-[11px]">
                  Carrier API gateway &amp; store status
                </CardDescription>
              </div>

              <Link
                href="/delivery/couriers"
                className={cn(
                  buttonVariants({ variant: 'ghost', size: 'sm' }),
                  'h-7 text-xs text-primary',
                )}
              >
                Manage
                <ChevronRight className="size-3.5 ml-0.5" />
              </Link>
            </CardHeader>

            <CardContent className="p-4 space-y-3 text-xs">
              {/* Pathao Status */}
              <div className="p-3 rounded-lg border bg-card flex items-center justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-foreground">Pathao Courier</span>
                    {pathaoData?.accounts?.[0] ? (
                      <Badge
                        variant="outline"
                        className={
                          pathaoData.accounts[0].status === 'ACTIVE'
                            ? 'bg-success/10 text-success border-success/30 text-[10px]'
                            : 'text-[10px]'
                        }
                      >
                        {pathaoData.accounts[0].status}
                      </Badge>
                    ) : (
                      <Badge
                        variant="outline"
                        className="text-[10px] text-warning border-warning/30"
                      >
                        Not Configured
                      </Badge>
                    )}
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    {pathaoData?.stores?.length ?? 0} pickup stores mapped
                  </p>
                </div>

                <Link
                  href="/delivery/couriers"
                  className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'h-7 text-xs')}
                >
                  Settings
                </Link>
              </div>

              {/* Steadfast Status */}
              <div className="p-3 rounded-lg border bg-card flex items-center justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-foreground">Steadfast Courier</span>
                    {steadfastData ? (
                      <Badge
                        variant="outline"
                        className={
                          steadfastData.status === 'ACTIVE'
                            ? 'bg-success/10 text-success border-success/30 text-[10px]'
                            : 'text-[10px]'
                        }
                      >
                        {steadfastData.status}
                      </Badge>
                    ) : (
                      <Badge
                        variant="outline"
                        className="text-[10px] text-warning border-warning/30"
                      >
                        Not Configured
                      </Badge>
                    )}
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    {steadfastData
                      ? `${steadfastData.environment} mode • 64 districts nationwide`
                      : 'Nationwide door-to-door courier'}
                  </p>
                </div>

                <Link
                  href="/delivery/couriers"
                  className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'h-7 text-xs')}
                >
                  {steadfastData ? 'Settings' : 'Configure'}
                </Link>
              </div>

              {/* In-House Driver Fleet */}
              <div className="p-3 rounded-lg border bg-card flex items-center justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-foreground">In-House Fleet</span>
                    <Badge
                      variant="outline"
                      className="bg-info/10 text-info border-info/30 text-[10px]"
                    >
                      Active
                    </Badge>
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    Self-delivered &amp; retail pickup points
                  </p>
                </div>

                <Link
                  href="/deliveries"
                  className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'h-7 text-xs')}
                >
                  Deliveries
                </Link>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </AdminPage>
  );
}
