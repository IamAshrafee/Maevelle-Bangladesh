'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Banknote,
  CheckCircle,
  Fingerprint,
  Repeat,
  ShoppingCart,
  UserCheck,
  Users,
  UserX,
} from 'lucide-react';
import type { CrmAnalyticsDto } from '@maevelle/contracts';

import { fetchApiData } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { RefreshButton } from '@/components/ui/refresh-button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import {
  AdminPage,
  ErrorState,
  PageHeader,
  PagePanel,
  PageSection,
} from '@/components/ui/page-shell';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Stats, StatsCard, StatsDescription, StatsTitle, StatsValue } from '@/components/ui/stats';

function formatBdt(value: string | number): string {
  return new Intl.NumberFormat('en-BD', {
    style: 'currency',
    currency: 'BDT',
    maximumFractionDigits: 2,
  }).format(Number(value));
}

export function CrmAnalyticsConsole() {
  const [data, setData] = useState<CrmAnalyticsDto | null>(null);
  const [error, setError] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [lifecycle, setLifecycle] = useState('ALL');
  const [source, setSource] = useState('ALL');
  const [filters, setFilters] = useState({ from: '', to: '', lifecycle: 'ALL', source: 'ALL' });

  const load = useCallback(async () => {
    setError('');
    try {
      const params = new URLSearchParams();
      if (filters.from) params.set('from', new Date(`${filters.from}T00:00:00`).toISOString());
      if (filters.to) params.set('to', new Date(`${filters.to}T23:59:59.999`).toISOString());
      if (filters.lifecycle !== 'ALL') params.set('lifecycleStage', filters.lifecycle);
      if (filters.source !== 'ALL') params.set('source', filters.source);
      setData(
        await fetchApiData<CrmAnalyticsDto>(
          `/admin/crm/analytics${params.size ? `?${params.toString()}` : ''}`,
        ),
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'CRM analytics could not be loaded.');
    }
  }, [filters]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <AdminPage variant="wide">
      <PageHeader
        eyebrow="Customer 360"
        title="CRM analytics"
        description="Authoritative identity coverage, lifecycle distribution, and cohort performance metrics."
        actions={<RefreshButton onRefresh={() => void load()} tooltip="Refresh CRM analytics" />}
      />

      {/* Filter Toolbar */}
      <form
        className="grid gap-3 rounded-xl border border-border bg-card p-3.5 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_1fr_auto] lg:items-end shadow-2xs"
        onSubmit={(event) => {
          event.preventDefault();
          setFilters({ from, to, lifecycle, source });
        }}
      >
        <div className="space-y-1">
          <Label htmlFor="analytics-from" className="text-xs">
            Customer created from
          </Label>
          <Input
            id="analytics-from"
            type="date"
            value={from}
            onChange={(event) => setFrom(event.target.value)}
            className="h-8 text-xs"
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="analytics-to" className="text-xs">
            Customer created through
          </Label>
          <Input
            id="analytics-to"
            type="date"
            value={to}
            onChange={(event) => setTo(event.target.value)}
            className="h-8 text-xs"
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="analytics-lifecycle" className="text-xs">
            Lifecycle
          </Label>
          <NativeSelect
            id="analytics-lifecycle"
            value={lifecycle}
            onChange={(event) => setLifecycle(event.target.value)}
            className="h-8 text-xs"
          >
            {[
              'ALL',
              'NEW_CONTACT',
              'PROSPECT',
              'ENGAGED_PROSPECT',
              'FIRST_TIME_BUYER',
              'REPEAT_CUSTOMER',
              'LOYAL_CUSTOMER',
              'INACTIVE_CUSTOMER',
              'RE_ENGAGED_CUSTOMER',
            ].map((value) => (
              <NativeSelectOption key={value} value={value}>
                {value === 'ALL' ? 'All lifecycle stages' : value.replaceAll('_', ' ')}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        <div className="space-y-1">
          <Label htmlFor="analytics-source" className="text-xs">
            Source
          </Label>
          <NativeSelect
            id="analytics-source"
            value={source}
            onChange={(event) => setSource(event.target.value)}
            className="h-8 text-xs"
          >
            {[
              'ALL',
              'STOREFRONT',
              'MANUAL_ORDER',
              'FACEBOOK',
              'INSTAGRAM',
              'WHATSAPP',
              'PHONE',
              'IMPORT',
              'ADMIN_CREATED',
              'EXTERNAL_API',
            ].map((value) => (
              <NativeSelectOption key={value} value={value}>
                {value === 'ALL' ? 'All sources' : value.replaceAll('_', ' ')}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        <Button type="submit" size="sm" className="h-8 text-xs">
          Apply
        </Button>
      </form>

      {error ? (
        <ErrorState message={error} onRetry={() => void load()} />
      ) : !data ? (
        <div className="space-y-6" aria-busy="true">
          <Stats className="grid-cols-2 lg:grid-cols-4">
            {[1, 2, 3, 4].map((i) => (
              <StatsCard key={i} className="space-y-2 py-3 px-4">
                <Skeleton className="h-3 w-20" />
                <Skeleton className="h-7 w-24" />
                <Skeleton className="h-2.5 w-32" />
              </StatsCard>
            ))}
          </Stats>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Identity & Contact Stats */}
          <section className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Identity & Contact Coverage
            </h3>
            <Stats className="grid-cols-2 lg:grid-cols-4">
              <StatsCard>
                <StatsTitle className="flex items-center justify-between text-muted-foreground">
                  <span>Customer Profiles</span>
                  <Users className="size-3.5 opacity-70 text-primary" />
                </StatsTitle>
                <StatsValue>{data.totalCustomers.toLocaleString()}</StatsValue>
                <StatsDescription>Registered buyer accounts</StatsDescription>
              </StatsCard>

              <StatsCard>
                <StatsTitle className="flex items-center justify-between text-muted-foreground">
                  <span>Verified Contacts</span>
                  <UserCheck className="size-3.5 opacity-70 text-emerald-600" />
                </StatsTitle>
                <StatsValue className="text-emerald-700 dark:text-emerald-400">
                  {data.verifiedCustomers.toLocaleString()}
                </StatsValue>
                <StatsDescription>Confirmed phone / email</StatsDescription>
              </StatsCard>

              <StatsCard>
                <StatsTitle className="flex items-center justify-between text-muted-foreground">
                  <span>Identity Coverage</span>
                  <Fingerprint className="size-3.5 opacity-70 text-blue-600" />
                </StatsTitle>
                <StatsValue>{data.identityCoveragePercent}%</StatsValue>
                <StatsDescription>Profiles with verified channels</StatsDescription>
              </StatsCard>

              <StatsCard>
                <StatsTitle className="flex items-center justify-between text-muted-foreground">
                  <span>Unlinked Contacts</span>
                  <UserX className="size-3.5 opacity-70 text-amber-600" />
                </StatsTitle>
                <StatsValue className="text-amber-700 dark:text-amber-400">
                  {data.unlinkedChannelContacts.toLocaleString()}
                </StatsValue>
                <StatsDescription>Social channels without profile</StatsDescription>
              </StatsCard>
            </Stats>
          </section>

          {/* Commerce & Retention Stats */}
          <section className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Commerce & Retention Performance
            </h3>
            <Stats className="grid-cols-2 lg:grid-cols-4">
              <StatsCard>
                <StatsTitle className="flex items-center justify-between text-muted-foreground">
                  <span>Repeat Buyer Rate</span>
                  <Repeat className="size-3.5 opacity-70 text-primary" />
                </StatsTitle>
                <StatsValue className="text-primary">
                  {data.commerce.repeatBuyerRatePercent}%
                </StatsValue>
                <StatsDescription>
                  {data.commerce.repeatBuyers} repeat / {data.commerce.firstTimeBuyers} first-time
                </StatsDescription>
              </StatsCard>

              <StatsCard>
                <StatsTitle className="flex items-center justify-between text-muted-foreground">
                  <span>Net Completed Revenue</span>
                  <Banknote className="size-3.5 opacity-70 text-emerald-600" />
                </StatsTitle>
                <StatsValue>{formatBdt(data.commerce.netCompletedRevenueBdt)}</StatsValue>
                <StatsDescription>
                  Gross: {formatBdt(data.commerce.completedRevenueBdt)}
                </StatsDescription>
              </StatsCard>

              <StatsCard>
                <StatsTitle className="flex items-center justify-between text-muted-foreground">
                  <span>Average Order Value</span>
                  <ShoppingCart className="size-3.5 opacity-70 text-blue-600" />
                </StatsTitle>
                <StatsValue>{formatBdt(data.commerce.averageOrderValueBdt)}</StatsValue>
                <StatsDescription>Per completed order</StatsDescription>
              </StatsCard>

              <StatsCard>
                <StatsTitle className="flex items-center justify-between text-muted-foreground">
                  <span>Completed Orders / Buyer</span>
                  <CheckCircle className="size-3.5 opacity-70 text-emerald-600" />
                </StatsTitle>
                <StatsValue>{data.commerce.averageCompletedOrdersPerBuyer}</StatsValue>
                <StatsDescription>
                  {data.commerce.completedOrderCount} total completed orders
                </StatsDescription>
              </StatsCard>
            </Stats>
          </section>

          {/* Lifecycle & Data Quality */}
          <div className="grid gap-6 lg:grid-cols-2">
            <PageSection
              title="Lifecycle distribution"
              description="Distribution of customers across sales engagement stages."
            >
              <PagePanel className="space-y-2.5 p-4">
                {data.lifecycleDistribution.map((item) => (
                  <div
                    key={item.stage}
                    className="flex items-center justify-between gap-3 border-b border-border/60 pb-2 text-xs last:border-0 last:pb-0"
                  >
                    <span className="font-medium text-foreground">
                      {item.stage.replaceAll('_', ' ')}
                    </span>
                    <span className="font-mono tabular-nums font-semibold text-foreground">
                      {item.count.toLocaleString()}
                    </span>
                  </div>
                ))}
              </PagePanel>
            </PageSection>

            <PageSection
              title="Data quality & review tasks"
              description="Profile integrity indicators and pending relationship tasks."
            >
              <PagePanel className="space-y-2.5 p-4">
                {[
                  ['Missing phone and email', data.dataQuality.missingContactCount],
                  ['Contact present but unverified', data.dataQuality.unverifiedContactCount],
                  ['No relationship owner assigned', data.dataQuality.profilesWithoutOwnerCount],
                  ['Open duplicate candidate pairs', data.openDuplicateCandidates],
                  ['Overdue follow-up reminders', data.overdueFollowUps],
                ].map(([label, value]) => (
                  <div
                    key={String(label)}
                    className="flex items-center justify-between gap-3 border-b border-border/60 pb-2 text-xs last:border-0 last:pb-0"
                  >
                    <span className="text-muted-foreground">{String(label)}</span>
                    <span className="font-mono tabular-nums font-semibold text-foreground">
                      {String(value)}
                    </span>
                  </div>
                ))}
              </PagePanel>
            </PageSection>
          </div>

          {/* 12-Month Acquisition Cohorts */}
          <PageSection
            title="12-month acquisition cohorts"
            description="Customers grouped by profile creation month. Converted means at least one completed order; repeat means at least two completed orders."
          >
            <PagePanel className="p-0 overflow-hidden shadow-2xs">
              <Table density="compact" stickyHeader containerClassName="w-full">
                <TableHeader>
                  <TableRow>
                    <TableHead>Acquisition Month</TableHead>
                    <TableHead className="text-right">New Profiles</TableHead>
                    <TableHead className="text-right">Converted Buyers</TableHead>
                    <TableHead className="text-right">Repeat Buyers</TableHead>
                    <TableHead className="text-right">Conversion Rate</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.acquisitionCohorts.map((cohort) => {
                    const conversionRate = cohort.newCustomers
                      ? Math.round(
                          (cohort.customersWithCompletedOrders / cohort.newCustomers) * 100,
                        )
                      : 0;

                    return (
                      <TableRow key={cohort.month} className="hover:bg-muted/40 transition-colors">
                        <TableCell className="font-mono font-medium tabular-nums text-foreground">
                          {cohort.month}
                        </TableCell>
                        <TableCell className="text-right font-mono tabular-nums">
                          {cohort.newCustomers.toLocaleString()}
                        </TableCell>
                        <TableCell className="text-right font-mono tabular-nums font-medium text-foreground">
                          {cohort.customersWithCompletedOrders.toLocaleString()}
                        </TableCell>
                        <TableCell className="text-right font-mono tabular-nums text-primary font-semibold">
                          {cohort.repeatBuyers.toLocaleString()}
                        </TableCell>
                        <TableCell className="text-right font-mono tabular-nums font-bold">
                          {conversionRate}%
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </PagePanel>
          </PageSection>
        </div>
      )}
    </AdminPage>
  );
}
