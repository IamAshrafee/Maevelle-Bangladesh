'use client';

import * as React from 'react';
import type {
  CreateManualOrderInputDto,
  ManualOrderBootstrapDto,
  ManualOrderDeliveryRateSummaryDto,
  ManualOrderLocationOptionDto,
  PaymentMethodDto,
} from '@maevelle/contracts';

import { fetchApiData } from '@/lib/api';

const DEFAULT_PERMISSIONS: ManualOrderBootstrapDto['permissions'] = {
  canViewSensitiveCustomers: true,
  canViewCustomerDetails: true,
  canViewCosts: false,
  hasLocationScope: false,
};

export interface ManualOrderDeliveryRates {
  readonly dhaka: ManualOrderDeliveryRateSummaryDto | null;
  readonly nationwide: ManualOrderDeliveryRateSummaryDto | null;
}

export function useManualOrderBootstrap() {
  const [locations, setLocations] = React.useState<readonly ManualOrderLocationOptionDto[]>([]);
  const [paymentMethods, setPaymentMethods] = React.useState<readonly PaymentMethodDto[]>([]);
  const [deliveryRates, setDeliveryRates] = React.useState<ManualOrderDeliveryRates>({
    dhaka: null,
    nationwide: null,
  });
  const [permissions, setPermissions] =
    React.useState<ManualOrderBootstrapDto['permissions']>(DEFAULT_PERMISSIONS);
  const [isLoading, setIsLoading] = React.useState(true);
  const [bootstrapError, setBootstrapError] = React.useState('');

  React.useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const data = await fetchApiData<ManualOrderBootstrapDto>('/admin/orders/manual/bootstrap', {
          signal: controller.signal,
        });
        setLocations(data.locations ?? []);
        setPaymentMethods((data.paymentMethods ?? []).filter((method) => method.status === 'ACTIVE'));
        setDeliveryRates(data.deliveryRates ?? { dhaka: null, nationwide: null });
        setPermissions(data.permissions ?? DEFAULT_PERMISSIONS);
        setBootstrapError('');
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        setBootstrapError(
          error instanceof Error ? error.message : 'Order choices could not be loaded.',
        );
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, []);

  const defaultLocationId = locations[0]?.id ?? '';
  const defaultPaymentMethod: CreateManualOrderInputDto['paymentMethod'] | '' = React.useMemo(() => {
    const cod = paymentMethods.find((method) => method.code === 'COD');
    if (cod) return 'COD';
    return (paymentMethods[0]?.code as CreateManualOrderInputDto['paymentMethod']) ?? '';
  }, [paymentMethods]);

  return {
    locations,
    paymentMethods,
    deliveryRates,
    permissions,
    isLoading,
    bootstrapError,
    defaultLocationId,
    defaultPaymentMethod,
  };
}
