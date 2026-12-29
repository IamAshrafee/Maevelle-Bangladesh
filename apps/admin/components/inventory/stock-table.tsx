'use client';

import Link from 'next/link';

import type { InventoryBalanceDto } from '@maevelle/contracts';

import { InventoryConditionBadge, InventoryEmptyState } from './inventory-page-ui';
import { formatInventoryNumber } from '@/lib/inventory/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';

export function StockTable({
  balances,
  isLoading,
  hideLocation = false,
  onAdjust,
}: {
  balances: readonly InventoryBalanceDto[];
  isLoading?: boolean;
  hideLocation?: boolean;
  onAdjust?: (balance: InventoryBalanceDto) => void;
}) {
  if (isLoading) {
    return (
      <div className="space-y-4">
        {[1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="h-12 w-full animate-pulse rounded-md bg-muted" />
        ))}
      </div>
    );
  }

  if (balances.length === 0) {
    return (
      <InventoryEmptyState
        title="No inventory balances"
        description="There is no stock matching your current filters."
      />
    );
  }

  return (
    <>
      {/* Mobile card stack */}
      <div className="grid gap-3 md:hidden">
        {balances.map((balance) => (
          <Card key={`${balance.inventoryItemId}-${balance.locationId}-${balance.condition}`}>
            <CardContent className="space-y-3 p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <Link
                    href={`/inventory/stock/${balance.inventoryItemId}`}
                    className="block truncate font-semibold text-foreground hover:underline"
                  >
                    {balance.productTitle}
                  </Link>
                  {balance.optionSummary ? (
                    <p className="truncate text-xs text-muted-foreground">
                      {balance.optionSummary}
                    </p>
                  ) : null}
                  <Badge variant="outline" className="mt-1 font-mono text-xs">
                    {balance.sku}
                  </Badge>
                </div>
                <InventoryConditionBadge condition={balance.condition} />
              </div>

              {!hideLocation ? (
                <Link
                  href={`/inventory/warehouses/${balance.locationId}`}
                  className="block text-xs font-medium text-muted-foreground hover:text-foreground hover:underline"
                >
                  {balance.locationName}
                </Link>
              ) : null}

              <div className="grid grid-cols-3 gap-2 text-sm tabular-nums">
                <div>
                  <p className="text-xs text-muted-foreground">On Hand</p>
                  <p className="font-mono font-semibold">{formatInventoryNumber(balance.onHand)}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Reserved</p>
                  <p className="font-mono font-semibold text-muted-foreground">
                    {formatInventoryNumber(balance.reserved)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Available</p>
                  <p className="font-mono font-semibold text-success">
                    {formatInventoryNumber(balance.availableToSell)}
                  </p>
                </div>
              </div>

              {onAdjust ? (
                <Button variant="outline" size="sm" className="w-full" onClick={() => onAdjust(balance)}>
                  Adjust
                </Button>
              ) : null}
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Desktop table */}
      <div className="hidden rounded-md border md:block">
        <div className="relative w-full overflow-auto">
          <table className="w-full caption-bottom text-sm">
            <thead className="[&_tr]:border-b">
              <tr className="border-b transition-colors hover:bg-muted/50 data-[state=selected]:bg-muted">
                <th className="h-12 px-4 text-left align-middle font-medium text-muted-foreground">Product</th>
                <th className="h-12 px-4 text-left align-middle font-medium text-muted-foreground">SKU</th>
                {!hideLocation && (
                  <th className="h-12 px-4 text-left align-middle font-medium text-muted-foreground">Location</th>
                )}
                <th className="h-12 px-4 text-left align-middle font-medium text-muted-foreground">Condition</th>
                <th className="h-12 px-4 text-right align-middle font-medium text-muted-foreground">On Hand</th>
                <th className="h-12 px-4 text-right align-middle font-medium text-muted-foreground">Reserved</th>
                <th className="h-12 px-4 text-right align-middle font-medium text-muted-foreground">Available</th>
                {onAdjust ? (
                  <th className="h-12 px-4 text-right align-middle font-medium text-muted-foreground">Actions</th>
                ) : null}
              </tr>
            </thead>
            <tbody className="[&_tr:last-child]:border-0">
              {balances.map((balance) => (
                <tr
                  key={`${balance.inventoryItemId}-${balance.locationId}-${balance.condition}`}
                  className="border-b transition-colors hover:bg-muted/50 data-[state=selected]:bg-muted"
                >
                  <td className="p-4 align-middle">
                    <Link
                      href={`/inventory/stock/${balance.inventoryItemId}`}
                      className="font-medium hover:underline"
                    >
                      {balance.productTitle}
                    </Link>
                    {balance.optionSummary ? (
                      <p className="text-xs text-muted-foreground">{balance.optionSummary}</p>
                    ) : null}
                  </td>
                  <td className="p-4 align-middle">
                    <Badge variant="outline" className="font-mono text-xs">
                      {balance.sku}
                    </Badge>
                  </td>
                  {!hideLocation && (
                    <td className="p-4 align-middle">
                      <Link
                        href={`/inventory/warehouses/${balance.locationId}`}
                        className="hover:underline"
                      >
                        {balance.locationName}
                      </Link>
                    </td>
                  )}
                  <td className="p-4 align-middle">
                    <InventoryConditionBadge condition={balance.condition} />
                  </td>
                  <td className="p-4 text-right align-middle font-mono tabular-nums">
                    {formatInventoryNumber(balance.onHand)}
                  </td>
                  <td className="p-4 text-right align-middle font-mono tabular-nums text-muted-foreground">
                    {formatInventoryNumber(balance.reserved)}
                  </td>
                  <td className="p-4 text-right align-middle font-mono font-semibold tabular-nums text-success">
                    {formatInventoryNumber(balance.availableToSell)}
                  </td>
                  {onAdjust ? (
                    <td className="p-4 text-right align-middle">
                      <Button variant="ghost" size="sm" onClick={() => onAdjust(balance)}>
                        Adjust
                      </Button>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
