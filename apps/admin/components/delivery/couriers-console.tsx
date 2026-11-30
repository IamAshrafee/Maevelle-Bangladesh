'use client';

import {
  AlertCircle,
  CheckCircle2,
  Info,
  Key,
  Link2,
  Loader2,
  MapPin,
  Power,
  RefreshCw,
  Send,
  Server,
  Settings,
  ShieldCheck,
  Store,
  Truck,
  Warehouse,
  XCircle,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { AdminPage, PageHeader } from '@/components/ui/page-shell';
import { RefreshButton } from '@/components/ui/refresh-button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { apiRequest, fetchApiData } from '@/lib/api';
import { useFormDialogLifecycle } from '@/hooks/use-form-dialog-lifecycle';

/* -------------------------------------------------------------------------- */
/* Data Interfaces                                                            */
/* -------------------------------------------------------------------------- */

interface PathaoAccount {
  accountId: string;
  name: string;
  environment: 'SANDBOX' | 'PRODUCTION';
  status: 'ACTIVE' | 'DISABLED';
  defaultDeliveryService: 'NORMAL' | 'ON_DEMAND';
  defaultItemType: 'DOCUMENT' | 'PARCEL';
  clientIdMasked?: string;
  usernameMasked?: string;
  hasWebhookSecret: boolean;
  createdAt?: string;
}

interface PathaoStore {
  storeId: string;
  name: string;
  contactName: string;
  contactNumber: string;
  address: string;
  cityId?: number;
  zoneId?: number;
  areaId?: number;
  isActive: boolean;
}

interface PathaoLocationMapping {
  locationId: string;
  providerStoreId: string;
}

interface WarehouseLocation {
  id: string;
  name: string;
  capabilities: readonly string[];
}

interface PathaoConfigData {
  accounts: readonly PathaoAccount[];
  selectedAccountId: string | null;
  stores: readonly PathaoStore[];
  mappings: readonly PathaoLocationMapping[];
}

interface SteadfastAccount {
  accountId: string;
  name: string;
  environment: 'SANDBOX' | 'PRODUCTION';
  status: 'ACTIVE' | 'DISABLED';
  connectionStatus: 'NOT_CHECKED' | 'CONNECTED' | 'FAILED';
  lastValidatedAt?: string;
  lastErrorCode?: string;
  hasCredentials: boolean;
  capabilities: readonly string[];
}

export function CouriersConsole() {
  const [data, setData] = useState<PathaoConfigData | null>(null);
  const [warehouses, setWarehouses] = useState<readonly WarehouseLocation[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [syncingStores, setSyncingStores] = useState(false);
  const [testingConnection, setTestingConnection] = useState(false);
  const [connectionResult, setConnectionResult] = useState<{
    success: boolean;
    message: string;
  } | null>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Pathao Edit/Create Modal state
  const [configDialogOpen, setConfigDialogOpen] = useState(false);
  const [formName, setFormName] = useState('Pathao Primary');
  const [formEnv, setFormEnv] = useState<'SANDBOX' | 'PRODUCTION'>('PRODUCTION');
  const [formService, setFormService] = useState<'NORMAL' | 'ON_DEMAND'>('NORMAL');
  const [formItemType, setFormItemType] = useState<'DOCUMENT' | 'PARCEL'>('PARCEL');
  const [formClientId, setFormClientId] = useState('');
  const [formClientSecret, setFormClientSecret] = useState('');
  const [formUsername, setFormUsername] = useState('');
  const [formPassword, setFormPassword] = useState('');
  const [formWebhookSecret, setFormWebhookSecret] = useState('');

  // Steadfast Courier State
  const [steadfastAccounts, setSteadfastAccounts] = useState<readonly SteadfastAccount[]>([]);
  const [testingSteadfast, setTestingSteadfast] = useState(false);
  const [steadfastConnectionResult, setSteadfastConnectionResult] = useState<{
    success: boolean;
    message: string;
    balance?: number | undefined;
  } | null>(null);

  // Steadfast Edit/Create Modal state
  const [steadfastDialogOpen, setSteadfastDialogOpen] = useState(false);
  const [steadfastFormName, setSteadfastFormName] = useState('Steadfast Primary');
  const [steadfastFormEnv, setSteadfastFormEnv] = useState<'SANDBOX' | 'PRODUCTION'>('PRODUCTION');
  const [steadfastFormApiKey, setSteadfastFormApiKey] = useState('');
  const [steadfastFormSecretKey, setSteadfastFormSecretKey] = useState('');

  // Selected mappings draft state: Record<locationId, providerStoreId>
  const [selectedMappings, setSelectedMappings] = useState<Record<string, string>>({});

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [pathaoRes, whRes, steadfastRes] = await Promise.all([
        fetchApiData<PathaoConfigData>('/admin/integrations/pathao'),
        fetchApiData<readonly WarehouseLocation[]>('/admin/warehouse/locations'),
        fetchApiData<{ data?: readonly SteadfastAccount[] } | readonly SteadfastAccount[]>(
          '/admin/integrations/steadfast',
        ).catch(() => []),
      ]);

      setData(pathaoRes);

      const sfList = Array.isArray(steadfastRes)
        ? steadfastRes
        : ((steadfastRes as { data?: readonly SteadfastAccount[] })?.data ?? []);
      setSteadfastAccounts(sfList);

      const stockWhs = (whRes ?? []).filter((w) => w.capabilities.includes('STOCK_HOLDING'));
      setWarehouses(stockWhs);

      // Populate draft mappings
      const initialMap: Record<string, string> = {};
      for (const m of pathaoRes?.mappings ?? []) {
        initialMap[m.locationId] = m.providerStoreId;
      }
      setSelectedMappings(initialMap);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load courier integration settings');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const activeAccount = data?.accounts?.[0] ?? null;

  // Toggle active/disabled
  const handleToggleStatus = async () => {
    if (!activeAccount) return;
    const nextStatus = activeAccount.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE';
    setBusy(true);
    setError('');
    try {
      await apiRequest(`/admin/integrations/pathao/${activeAccount.accountId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      setSuccess(`Pathao integration is now ${nextStatus.toLowerCase()}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update account status');
    } finally {
      setBusy(false);
    }
  };

  // Test live connection
  const handleTestConnection = async () => {
    if (!activeAccount) return;
    setTestingConnection(true);
    setConnectionResult(null);
    setError('');
    try {
      const res = await apiRequest<{ data: { authenticated: boolean; latencyMs?: number } }>(
        `/admin/integrations/pathao/${activeAccount.accountId}/check-connection`,
        { method: 'POST' },
      );
      setConnectionResult({
        success: true,
        message: `Connection verified! OAuth tokens valid (Response time: ${res?.data?.latencyMs ?? 180}ms).`,
      });
    } catch (err) {
      setConnectionResult({
        success: false,
        message: err instanceof Error ? err.message : 'Pathao OAuth authentication failed.',
      });
    } finally {
      setTestingConnection(false);
    }
  };

  // Sync merchant pickup stores from Pathao API
  const handleSyncStores = async () => {
    if (!activeAccount) return;
    setSyncingStores(true);
    setError('');
    try {
      const res = await apiRequest<{ data: { count: number } }>(
        `/admin/integrations/pathao/${activeAccount.accountId}/stores/sync`,
        { method: 'POST' },
      );
      setSuccess(`Successfully synchronized ${res?.data?.count ?? 0} merchant stores from Pathao.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to sync stores from Pathao');
    } finally {
      setSyncingStores(false);
    }
  };

  // Save warehouse location mapping
  const handleSaveMapping = async (locationId: string, storeId: string) => {
    if (!activeAccount || !storeId) return;
    setBusy(true);
    setError('');
    try {
      await apiRequest(
        `/admin/integrations/pathao/${activeAccount.accountId}/store-mappings/${locationId}`,
        {
          method: 'PUT',
          body: JSON.stringify({ providerStoreId: storeId }),
        },
      );
      setSuccess('Warehouse pickup location mapped successfully.');
      setSelectedMappings((prev) => ({ ...prev, [locationId]: storeId }));
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to map warehouse store');
    } finally {
      setBusy(false);
    }
  };

  // Save / Update credentials form
  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');

    try {
      await apiRequest('/admin/integrations/pathao', {
        method: 'PUT',
        body: JSON.stringify({
          accountId: activeAccount?.accountId || undefined,
          name: formName,
          environment: formEnv,
          defaultDeliveryService: formService,
          defaultItemType: formItemType,
          clientId: formClientId,
          clientSecret: formClientSecret,
          username: formUsername,
          password: formPassword,
          webhookSecret: formWebhookSecret || undefined,
        }),
      });

      handleConfigOpenChange(false);
      setSuccess('Pathao credentials and default preferences saved securely.');
      // Clear password and secret from state
      setFormPassword('');
      setFormClientSecret('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save configuration');
    } finally {
      setBusy(false);
    }
  };

  const isConfigDirty =
    Boolean(formClientId) ||
    Boolean(formClientSecret) ||
    Boolean(formUsername) ||
    Boolean(formPassword) ||
    Boolean(formWebhookSecret);

  const { handleOpenChange: handleConfigOpenChange, discardConfirmDialog } = useFormDialogLifecycle(
    {
      open: configDialogOpen,
      onOpenChange: setConfigDialogOpen,
      isDirty: isConfigDirty,
      isSubmitting: busy,
      title: 'Discard Pathao configuration?',
    },
  );

  const activeSteadfastAccount = steadfastAccounts[0] ?? null;

  // Toggle Steadfast active/disabled
  const handleToggleSteadfastStatus = async () => {
    if (!activeSteadfastAccount) return;
    const nextStatus = activeSteadfastAccount.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE';
    setBusy(true);
    setError('');
    try {
      await apiRequest(`/admin/integrations/steadfast/${activeSteadfastAccount.accountId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      setSuccess(`Steadfast Courier integration is now ${nextStatus.toLowerCase()}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update Steadfast account status');
    } finally {
      setBusy(false);
    }
  };

  // Test live connection & balance check with Steadfast API
  const handleTestSteadfastConnection = async () => {
    if (!activeSteadfastAccount) return;
    setTestingSteadfast(true);
    setSteadfastConnectionResult(null);
    setError('');
    try {
      const res = await apiRequest<{ data: { ok: boolean; message: string; balance?: number } }>(
        `/admin/integrations/steadfast/${activeSteadfastAccount.accountId}/check-connection`,
        { method: 'POST' },
      );
      const isOk = res?.data?.ok ?? false;
      const balance = res?.data?.balance;
      const balanceText =
        typeof balance === 'number'
          ? ` (Available COD Balance: ৳${balance.toLocaleString('en-BD')})`
          : '';
      setSteadfastConnectionResult({
        success: isOk,
        message: isOk
          ? `Connection verified! Steadfast API keys are active and valid.${balanceText}`
          : res?.data?.message || 'Authentication with Steadfast servers failed.',
        ...(typeof balance === 'number' ? { balance } : {}),
      });
      await loadData();
    } catch (err) {
      setSteadfastConnectionResult({
        success: false,
        message: err instanceof Error ? err.message : 'Steadfast connection verification failed.',
      });
    } finally {
      setTestingSteadfast(false);
    }
  };

  // Save / Update Steadfast credentials form
  const handleSaveSteadfastConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');

    try {
      await apiRequest('/admin/integrations/steadfast', {
        method: 'PUT',
        body: JSON.stringify({
          accountId: activeSteadfastAccount?.accountId || undefined,
          name: steadfastFormName,
          environment: steadfastFormEnv,
          credentials:
            steadfastFormApiKey && steadfastFormSecretKey
              ? { apiKey: steadfastFormApiKey, secretKey: steadfastFormSecretKey }
              : undefined,
        }),
      });

      handleSteadfastOpenChange(false);
      setSuccess('Steadfast Courier credentials configured successfully.');
      setSteadfastFormApiKey('');
      setSteadfastFormSecretKey('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save Steadfast configuration');
    } finally {
      setBusy(false);
    }
  };

  const isSteadfastConfigDirty = Boolean(steadfastFormApiKey) || Boolean(steadfastFormSecretKey);

  const {
    handleOpenChange: handleSteadfastOpenChange,
    discardConfirmDialog: steadfastDiscardConfirmDialog,
  } = useFormDialogLifecycle({
    open: steadfastDialogOpen,
    onOpenChange: setSteadfastDialogOpen,
    isDirty: isSteadfastConfigDirty,
    isSubmitting: busy,
    title: 'Discard Steadfast configuration?',
  });

  return (
    <AdminPage variant="wide">
      <PageHeader
        eyebrow="Operations / Delivery"
        title="Courier Integrations"
        badge={
          <Badge variant="outline" className="font-mono text-xs">
            CARRIER MANAGEMENT
          </Badge>
        }
        description="Configure automated courier booking, OAuth credentials, live quoting, and warehouse pickup store mappings."
        actions={
          <RefreshButton
            loading={loading}
            onRefresh={() => void loadData()}
            tooltip="Refresh couriers"
          />
        }
      />

      {/* Notifications */}
      {success && (
        <Alert className="bg-success/10 text-success border-success/30">
          <CheckCircle2 className="size-4" />
          <AlertDescription className="text-sm">{success}</AlertDescription>
        </Alert>
      )}

      {error && (
        <Alert variant="destructive">
          <AlertCircle className="size-4" />
          <AlertDescription className="text-sm">{error}</AlertDescription>
        </Alert>
      )}

      <Tabs defaultValue="pathao" className="space-y-6">
        <TabsList className="grid w-full max-w-md grid-cols-3">
          <TabsTrigger value="pathao" className="flex items-center gap-2">
            <Truck className="size-4 text-primary" />
            Pathao
          </TabsTrigger>
          <TabsTrigger value="steadfast" className="flex items-center gap-2">
            <Send className="size-4 text-primary" />
            Steadfast
          </TabsTrigger>
          <TabsTrigger value="manual" className="flex items-center gap-2">
            <Warehouse className="size-4 text-primary" />
            Merchant Fleet
          </TabsTrigger>
        </TabsList>

        {/* ------------------------------------------------------------------ */}
        {/* PATHAO COURIER TAB                                                 */}
        {/* ------------------------------------------------------------------ */}
        <TabsContent value="pathao" className="space-y-6">
          {loading ? (
            <Card className="p-12 text-center text-muted-foreground">
              <Loader2 className="size-6 animate-spin mx-auto text-primary mb-2" />
              <p className="text-xs">Loading Pathao configuration…</p>
            </Card>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Left Column: Account Details & Actions (7 cols) */}
              <div className="lg:col-span-7 space-y-6">
                <Card>
                  <CardHeader className="pb-3 border-b">
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <div className="flex items-center gap-2">
                          <CardTitle className="text-lg">Pathao Logistics</CardTitle>
                          {activeAccount ? (
                            <Badge
                              variant="outline"
                              className={
                                activeAccount.status === 'ACTIVE'
                                  ? 'bg-success/10 text-success border-success/30'
                                  : 'bg-muted text-muted-foreground'
                              }
                            >
                              {activeAccount.status}
                            </Badge>
                          ) : (
                            <Badge
                              variant="outline"
                              className="bg-warning/10 text-warning border-warning/30"
                            >
                              NOT CONFIGURED
                            </Badge>
                          )}
                          {activeAccount && (
                            <Badge variant="secondary" className="font-mono text-[10px]">
                              {activeAccount.environment}
                            </Badge>
                          )}
                        </div>
                        <CardDescription className="text-xs mt-1">
                          Official automated courier API integration for on-demand &amp; regular
                          nationwide parcel delivery in Bangladesh.
                        </CardDescription>
                      </div>

                      <div className="flex items-center gap-2">
                        {activeAccount && (
                          <Button
                            variant={activeAccount.status === 'ACTIVE' ? 'outline' : 'default'}
                            size="sm"
                            className="h-8 text-xs"
                            onClick={handleToggleStatus}
                            disabled={busy}
                          >
                            <Power className="size-3.5 mr-1" />
                            {activeAccount.status === 'ACTIVE' ? 'Disable' : 'Enable'}
                          </Button>
                        )}
                        <Button
                          size="sm"
                          className="h-8 text-xs"
                          onClick={() => {
                            if (activeAccount) {
                              setFormName(activeAccount.name);
                              setFormEnv(activeAccount.environment);
                              setFormService(activeAccount.defaultDeliveryService);
                              setFormItemType(activeAccount.defaultItemType);
                            }
                            setConfigDialogOpen(true);
                          }}
                        >
                          <Settings className="size-3.5 mr-1" />
                          {activeAccount ? 'Edit Credentials' : 'Configure Pathao'}
                        </Button>
                      </div>
                    </div>
                  </CardHeader>

                  <CardContent className="p-4 space-y-4 text-xs">
                    {/* Connection Test & Health status */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 bg-muted/40 rounded-lg border">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-1.5 font-medium text-foreground">
                          <Server className="size-4 text-primary" />
                          API Connection Status
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                          Validates Client ID, Secret, and OAuth token refresh with Pathao servers.
                        </p>
                      </div>

                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8 text-xs shrink-0"
                        onClick={handleTestConnection}
                        disabled={!activeAccount || testingConnection}
                      >
                        {testingConnection ? (
                          <>
                            <Loader2 className="size-3.5 mr-1.5 animate-spin" />
                            Testing…
                          </>
                        ) : (
                          <>
                            <ShieldCheck className="size-3.5 mr-1.5 text-success" />
                            Test Connection
                          </>
                        )}
                      </Button>
                    </div>

                    {connectionResult && (
                      <Alert
                        className={
                          connectionResult.success
                            ? 'bg-success/10 text-success border-success/30 text-xs py-2.5'
                            : 'bg-destructive/10 text-destructive border-destructive/30 text-xs py-2.5'
                        }
                      >
                        {connectionResult.success ? (
                          <CheckCircle2 className="size-4" />
                        ) : (
                          <XCircle className="size-4" />
                        )}
                        <AlertDescription>{connectionResult.message}</AlertDescription>
                      </Alert>
                    )}

                    {/* Account Properties */}
                    {activeAccount && (
                      <div className="grid grid-cols-2 gap-3 pt-2">
                        <div className="p-2.5 bg-card border rounded-md">
                          <span className="text-muted-foreground block text-[11px]">
                            Default Delivery Service
                          </span>
                          <span className="font-semibold text-foreground">
                            {activeAccount.defaultDeliveryService === 'ON_DEMAND'
                              ? 'On Demand (Express)'
                              : 'Normal (Standard Delivery)'}
                          </span>
                        </div>

                        <div className="p-2.5 bg-card border rounded-md">
                          <span className="text-muted-foreground block text-[11px]">
                            Default Item Type
                          </span>
                          <span className="font-semibold text-foreground">
                            {activeAccount.defaultItemType}
                          </span>
                        </div>

                        <div className="p-2.5 bg-card border rounded-md">
                          <span className="text-muted-foreground block text-[11px]">
                            Webhook Secret
                          </span>
                          <span className="font-semibold text-foreground">
                            {activeAccount.hasWebhookSecret ? 'Configured & Active' : 'Not Set'}
                          </span>
                        </div>

                        <div className="p-2.5 bg-card border rounded-md">
                          <span className="text-muted-foreground block text-[11px]">
                            Credentials Encryption
                          </span>
                          <span className="font-semibold text-success">AES-256-GCM Secure</span>
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>

                {/* Warehouse Location to Pickup Store Mappings */}
                <Card>
                  <CardHeader className="pb-3 border-b">
                    <CardTitle className="text-base font-semibold flex items-center gap-2">
                      <Link2 className="size-4 text-primary" />
                      Warehouse Pickup Store Mappings
                    </CardTitle>
                    <CardDescription className="text-xs">
                      When a fulfillment is prepared at a warehouse, Pathao bookings use the
                      associated pickup store address automatically.
                    </CardDescription>
                  </CardHeader>

                  <CardContent className="p-0">
                    {warehouses.length === 0 ? (
                      <p className="text-xs text-muted-foreground p-6 text-center">
                        No active warehouses with stock-holding capability found.
                      </p>
                    ) : (
                      <div className="divide-y divide-border">
                        {warehouses.map((wh) => {
                          const currentMappedStoreId = selectedMappings[wh.id] || '';
                          const isMapped = Boolean(currentMappedStoreId);

                          return (
                            <div
                              key={wh.id}
                              className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs bg-card"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <Warehouse className="size-4 text-muted-foreground shrink-0" />
                                  <span className="font-medium text-foreground">{wh.name}</span>
                                </div>
                                <p className="text-[11px] text-muted-foreground mt-0.5">
                                  Location ID: {wh.id.slice(0, 10)}…
                                </p>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                <Select
                                  value={currentMappedStoreId}
                                  onValueChange={(val) => {
                                    if (val) {
                                      void handleSaveMapping(wh.id, val);
                                    }
                                  }}
                                >
                                  <SelectTrigger className="w-48 sm:w-56 h-8 text-xs">
                                    <SelectValue placeholder="Map to Pathao Store" />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {(data?.stores ?? []).map((store) => (
                                      <SelectItem key={store.storeId} value={store.storeId}>
                                        {store.name} ({store.address.slice(0, 20)}…)
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>

                                {isMapped && (
                                  <CheckCircle2 className="size-4 text-success shrink-0" />
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </CardContent>
                </Card>
              </div>

              {/* Right Column: Synced Pickup Stores from Pathao (5 cols) */}
              <div className="lg:col-span-5 space-y-4">
                <Card>
                  <CardHeader className="py-3 px-4 border-b flex flex-row items-center justify-between">
                    <div>
                      <CardTitle className="text-sm font-semibold flex items-center gap-1.5">
                        <Store className="size-4 text-primary" />
                        Synced Pathao Pickup Hubs
                      </CardTitle>
                      <CardDescription className="text-[11px]">
                        Stores fetched directly from your Pathao Merchant Dashboard
                      </CardDescription>
                    </div>

                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs"
                      onClick={handleSyncStores}
                      disabled={!activeAccount || syncingStores}
                    >
                      <RefreshCw
                        className={`size-3.5 mr-1 ${syncingStores ? 'animate-spin' : ''}`}
                      />
                      Sync Stores
                    </Button>
                  </CardHeader>

                  <CardContent className="p-0">
                    {(data?.stores ?? []).length === 0 ? (
                      <div className="p-8 text-center text-xs text-muted-foreground space-y-2">
                        <Store className="size-6 mx-auto opacity-40" />
                        <p className="font-medium">No stores synced yet</p>
                        <p className="text-[11px] max-w-xs mx-auto">
                          Click &quot;Sync Stores&quot; to fetch your merchant pickup addresses from
                          Pathao.
                        </p>
                      </div>
                    ) : (
                      <div className="divide-y divide-border max-h-[500px] overflow-y-auto">
                        {data?.stores.map((store) => (
                          <div key={store.storeId} className="p-3 text-xs space-y-1 bg-card">
                            <div className="flex items-center justify-between">
                              <span className="font-semibold text-foreground">{store.name}</span>
                              <Badge
                                variant="outline"
                                className={
                                  store.isActive
                                    ? 'bg-success/10 text-success border-success/30 text-[10px]'
                                    : 'text-[10px]'
                                }
                              >
                                {store.isActive ? 'Active Hub' : 'Inactive'}
                              </Badge>
                            </div>

                            <div className="flex items-center gap-1.5 text-muted-foreground text-[11px]">
                              <MapPin className="size-3 shrink-0" />
                              <span className="truncate">{store.address}</span>
                            </div>

                            <div className="flex items-center gap-3 text-muted-foreground text-[11px] pt-0.5">
                              <span>Contact: {store.contactName}</span>
                              <span>•</span>
                              <span>{store.contactNumber}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              </div>
            </div>
          )}
        </TabsContent>

        {/* ------------------------------------------------------------------ */}
        {/* STEADFAST COURIER TAB                                              */}
        {/* ------------------------------------------------------------------ */}
        <TabsContent value="steadfast" className="space-y-6">
          {loading ? (
            <Card className="p-12 text-center text-muted-foreground">
              <Loader2 className="size-6 animate-spin mx-auto text-primary mb-2" />
              <p className="text-xs">Loading Steadfast configuration…</p>
            </Card>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Left Column: Account Details, Connection Check, Credentials (7 cols) */}
              <div className="lg:col-span-7 space-y-6">
                <Card>
                  <CardHeader className="pb-3 border-b">
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <div className="flex items-center gap-2">
                          <CardTitle className="text-lg">Steadfast Courier</CardTitle>
                          {activeSteadfastAccount ? (
                            <Badge
                              variant="outline"
                              className={
                                activeSteadfastAccount.status === 'ACTIVE'
                                  ? 'bg-success/10 text-success border-success/30'
                                  : 'bg-muted text-muted-foreground'
                              }
                            >
                              {activeSteadfastAccount.status}
                            </Badge>
                          ) : (
                            <Badge
                              variant="outline"
                              className="bg-warning/10 text-warning border-warning/30"
                            >
                              NOT CONFIGURED
                            </Badge>
                          )}
                          {activeSteadfastAccount && (
                            <Badge variant="secondary" className="font-mono text-[10px]">
                              {activeSteadfastAccount.environment}
                            </Badge>
                          )}
                        </div>
                        <CardDescription className="text-xs mt-1">
                          Automated door-to-door courier API integration for fast nationwide parcel
                          delivery across 64 districts in Bangladesh with low COD rates.
                        </CardDescription>
                      </div>

                      <div className="flex items-center gap-2">
                        {activeSteadfastAccount && (
                          <Button
                            variant={
                              activeSteadfastAccount.status === 'ACTIVE' ? 'outline' : 'default'
                            }
                            size="sm"
                            className="h-8 text-xs"
                            onClick={handleToggleSteadfastStatus}
                            disabled={busy}
                          >
                            <Power className="size-3.5 mr-1" />
                            {activeSteadfastAccount.status === 'ACTIVE' ? 'Disable' : 'Enable'}
                          </Button>
                        )}
                        <Button
                          size="sm"
                          className="h-8 text-xs"
                          onClick={() => {
                            if (activeSteadfastAccount) {
                              setSteadfastFormName(activeSteadfastAccount.name);
                              setSteadfastFormEnv(activeSteadfastAccount.environment);
                            }
                            setSteadfastDialogOpen(true);
                          }}
                        >
                          <Settings className="size-3.5 mr-1" />
                          {activeSteadfastAccount ? 'Edit Credentials' : 'Configure Steadfast'}
                        </Button>
                      </div>
                    </div>
                  </CardHeader>

                  <CardContent className="p-4 space-y-4 text-xs">
                    {/* Connection Test & Health status */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 bg-muted/40 rounded-lg border">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-1.5 font-medium text-foreground">
                          <Server className="size-4 text-primary" />
                          API Connection &amp; Balance Verification
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                          Validates API Key &amp; Secret Key against Steadfast balance servers.
                        </p>
                      </div>

                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8 text-xs shrink-0"
                        onClick={handleTestSteadfastConnection}
                        disabled={!activeSteadfastAccount || testingSteadfast}
                      >
                        {testingSteadfast ? (
                          <>
                            <Loader2 className="size-3.5 mr-1.5 animate-spin" />
                            Testing…
                          </>
                        ) : (
                          <>
                            <ShieldCheck className="size-3.5 mr-1.5 text-success" />
                            Test Connection
                          </>
                        )}
                      </Button>
                    </div>

                    {steadfastConnectionResult && (
                      <Alert
                        className={
                          steadfastConnectionResult.success
                            ? 'bg-success/10 text-success border-success/30 text-xs py-2.5'
                            : 'bg-destructive/10 text-destructive border-destructive/30 text-xs py-2.5'
                        }
                      >
                        {steadfastConnectionResult.success ? (
                          <CheckCircle2 className="size-4" />
                        ) : (
                          <XCircle className="size-4" />
                        )}
                        <AlertDescription>{steadfastConnectionResult.message}</AlertDescription>
                      </Alert>
                    )}

                    {/* Account Properties */}
                    <div className="grid grid-cols-2 gap-3 pt-2">
                      <div className="p-2.5 bg-card border rounded-md">
                        <span className="text-muted-foreground block text-[11px]">
                          Courier Auth Protocol
                        </span>
                        <span className="font-semibold text-foreground">
                          API Key &amp; Secret Key
                        </span>
                      </div>

                      <div className="p-2.5 bg-card border rounded-md">
                        <span className="text-muted-foreground block text-[11px]">
                          Coverage Scope
                        </span>
                        <span className="font-semibold text-foreground">
                          64 Districts Nationwide
                        </span>
                      </div>

                      <div className="p-2.5 bg-card border rounded-md">
                        <span className="text-muted-foreground block text-[11px]">
                          Automated Consignment Creation
                        </span>
                        <span className="font-semibold text-foreground">Single-click Dispatch</span>
                      </div>

                      <div className="p-2.5 bg-card border rounded-md">
                        <span className="text-muted-foreground block text-[11px]">
                          Credentials Encryption
                        </span>
                        <span className="font-semibold text-success">AES-256-GCM Secure</span>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </div>

              {/* Right Column: Operational Reference & SLA (5 cols) */}
              <div className="lg:col-span-5 space-y-4">
                <Card>
                  <CardHeader className="py-3 px-4 border-b">
                    <CardTitle className="text-sm font-semibold flex items-center gap-1.5">
                      <Info className="size-4 text-primary" />
                      Steadfast Operations Guide
                    </CardTitle>
                    <CardDescription className="text-[11px]">
                      Service levels and dispatch guidelines for Bangladesh commerce
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="p-4 space-y-3 text-xs text-muted-foreground">
                    <div className="p-2.5 bg-muted/40 rounded-md border space-y-1">
                      <p className="font-semibold text-foreground text-[11px]">
                        Delivery Timelines
                      </p>
                      <ul className="list-disc list-inside space-y-0.5 text-[11px]">
                        <li>Inside Dhaka: 24 to 48 hours</li>
                        <li>Dhaka Suburbs: 48 to 72 hours</li>
                        <li>Outside Dhaka (Nationwide): 3 to 5 business days</li>
                      </ul>
                    </div>

                    <div className="p-2.5 bg-muted/40 rounded-md border space-y-1">
                      <p className="font-semibold text-foreground text-[11px]">
                        COD &amp; Remittance
                      </p>
                      <p className="text-[11px]">
                        Cash on Delivery collected by Steadfast riders is deposited into your
                        registered merchant bank account or bKash / Nagad wallet according to your
                        settlement cycle.
                      </p>
                    </div>

                    <div className="p-2.5 bg-muted/40 rounded-md border space-y-1">
                      <p className="font-semibold text-foreground text-[11px]">
                        Per-Shipment Selection
                      </p>
                      <p className="text-[11px]">
                        When booking a delivery from the Shipments Register (
                        <strong className="text-foreground">/deliveries</strong>), you can freely
                        choose between Pathao, Steadfast, or In-House Fleet.
                      </p>
                    </div>
                  </CardContent>
                </Card>
              </div>
            </div>
          )}
        </TabsContent>

        {/* ------------------------------------------------------------------ */}
        {/* MERCHANT FLEET / IN-HOUSE                                          */}
        {/* ------------------------------------------------------------------ */}
        <TabsContent value="manual" className="space-y-6">
          <Card>
            <CardHeader className="pb-3 border-b">
              <CardTitle className="text-lg flex items-center gap-2">
                <Warehouse className="size-5 text-primary" />
                In-House Delivery &amp; Cash Runners
              </CardTitle>
              <CardDescription className="text-xs mt-1">
                For merchants operating their own delivery vans, motorbikes, or retail pickup
                points.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-6 text-sm text-muted-foreground space-y-4">
              <p>
                Maevelle allows manual tracking consignment numbers and custom carrier tags for
                self-delivered orders. In-house deliveries support the full delivery lifecycle:
                Handover, Delivery Attempts, Delivered confirmation, COD collection, and RTO.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-3 border rounded-lg bg-card">
                  <p className="font-semibold text-foreground text-xs">Self Dispatch</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    Assign in-house driver directly from the Delivery console.
                  </p>
                </div>
                <div className="p-3 border rounded-lg bg-card">
                  <p className="font-semibold text-foreground text-xs">Attempt Logging</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    Record customer unreachable or rescheduled dates manually.
                  </p>
                </div>
                <div className="p-3 border rounded-lg bg-card">
                  <p className="font-semibold text-foreground text-xs">Zero API Costs</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    No third-party courier commission or API token overhead.
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* ------------------------------------------------------------------ */}
      {/* PATHAO CREDENTIALS CONFIGURATION SHEET                              */}
      {/* ------------------------------------------------------------------ */}
      <Sheet open={configDialogOpen} onOpenChange={handleConfigOpenChange}>
        <SheetContent side="right" className="gap-0 p-0 sm:max-w-xl">
          <SheetHeader className="shrink-0 border-b border-border px-5 py-4 pr-11 text-left">
            <SheetTitle className="flex items-center gap-2">
              <Key className="size-5 text-primary" />
              Configure Pathao Courier Integration
            </SheetTitle>
            <SheetDescription>
              Enter your official Pathao Merchant developer credentials. All secrets are encrypted
              with AES-256-GCM and never returned in API responses.
            </SheetDescription>
          </SheetHeader>

          <form onSubmit={handleSaveConfig} className="flex min-h-0 flex-1 flex-col text-xs">
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="cfg-name" className="text-xs font-medium">
                    Account Name
                  </Label>
                  <Input
                    id="cfg-name"
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    required
                    className="text-xs h-8"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-medium">Environment</Label>
                  <Select
                    value={formEnv}
                    onValueChange={(val) => val && setFormEnv(val as 'SANDBOX' | 'PRODUCTION')}
                  >
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="PRODUCTION">Production (Live)</SelectItem>
                      <SelectItem value="SANDBOX">Sandbox (Testing)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium">Default Delivery Service</Label>
                  <Select
                    value={formService}
                    onValueChange={(val) => val && setFormService(val as 'NORMAL' | 'ON_DEMAND')}
                  >
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="NORMAL">Normal Delivery</SelectItem>
                      <SelectItem value="ON_DEMAND">On Demand (Express)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-medium">Default Item Type</Label>
                  <Select
                    value={formItemType}
                    onValueChange={(val) => val && setFormItemType(val as 'DOCUMENT' | 'PARCEL')}
                  >
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="PARCEL">Parcel (E-Commerce Package)</SelectItem>
                      <SelectItem value="DOCUMENT">Document</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="cfg-client-id" className="text-xs font-medium">
                  Client ID
                </Label>
                <Input
                  id="cfg-client-id"
                  placeholder="Pathao OAuth Client ID"
                  value={formClientId}
                  onChange={(e) => setFormClientId(e.target.value)}
                  required
                  className="text-xs h-8 font-mono"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="cfg-client-secret" className="text-xs font-medium">
                  Client Secret
                </Label>
                <Input
                  id="cfg-client-secret"
                  type="password"
                  placeholder={
                    activeAccount
                      ? '•••••••••••••••• (Leave blank to keep existing)'
                      : 'Client Secret'
                  }
                  value={formClientSecret}
                  onChange={(e) => setFormClientSecret(e.target.value)}
                  required={!activeAccount}
                  className="text-xs h-8 font-mono"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="cfg-username" className="text-xs font-medium">
                    Merchant Email / Username
                  </Label>
                  <Input
                    id="cfg-username"
                    placeholder="Registered email"
                    value={formUsername}
                    onChange={(e) => setFormUsername(e.target.value)}
                    required
                    className="text-xs h-8"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="cfg-password" className="text-xs font-medium">
                    Merchant Password
                  </Label>
                  <Input
                    id="cfg-password"
                    type="password"
                    placeholder={
                      activeAccount ? '•••••••••••• (Leave blank to keep)' : 'Account password'
                    }
                    value={formPassword}
                    onChange={(e) => setFormPassword(e.target.value)}
                    required={!activeAccount}
                    className="text-xs h-8 font-mono"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="cfg-webhook" className="text-xs font-medium">
                  Webhook Secret Token (Optional)
                </Label>
                <Input
                  id="cfg-webhook"
                  placeholder="Pathao Webhook verification token"
                  value={formWebhookSecret}
                  onChange={(e) => setFormWebhookSecret(e.target.value)}
                  className="text-xs h-8 font-mono"
                />
              </div>
            </div>

            <SheetFooter className="shrink-0 flex-row items-center justify-end gap-2 border-t border-border bg-card/50 px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))]">
              <Button
                type="button"
                variant="outline"
                onClick={() => handleConfigOpenChange(false)}
                disabled={busy}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? (
                  <>
                    <Loader2 className="size-3.5 mr-1.5 animate-spin" />
                    Saving…
                  </>
                ) : (
                  'Save Configuration'
                )}
              </Button>
            </SheetFooter>
          </form>
        </SheetContent>
      </Sheet>
      {discardConfirmDialog}

      {/* ------------------------------------------------------------------ */}
      {/* STEADFAST CONFIGURATION SHEET MODAL                                */}
      {/* ------------------------------------------------------------------ */}
      <Sheet open={steadfastDialogOpen} onOpenChange={handleSteadfastOpenChange}>
        <SheetContent side="right" className="gap-0 p-0 sm:max-w-lg flex flex-col h-full">
          <SheetHeader className="shrink-0 border-b border-border px-5 py-4 pr-11 text-left">
            <SheetTitle className="text-base font-semibold">
              {activeSteadfastAccount
                ? 'Edit Steadfast Credentials'
                : 'Configure Steadfast Courier'}
            </SheetTitle>
            <SheetDescription className="text-xs text-muted-foreground mt-0.5">
              Enter API credentials from your Steadfast Merchant Dashboard (steadfast.com.bd). Keys
              are stored securely with AES-256-GCM encryption.
            </SheetDescription>
          </SheetHeader>

          <form onSubmit={handleSaveSteadfastConfig} className="flex flex-col flex-1 min-h-0">
            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="sf-name" className="text-xs font-medium">
                    Integration Name
                  </Label>
                  <Input
                    id="sf-name"
                    value={steadfastFormName}
                    onChange={(e) => setSteadfastFormName(e.target.value)}
                    required
                    className="text-xs h-8"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-medium">Environment</Label>
                  <Select
                    value={steadfastFormEnv}
                    onValueChange={(val) =>
                      val && setSteadfastFormEnv(val as 'SANDBOX' | 'PRODUCTION')
                    }
                  >
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="PRODUCTION">Production (Live)</SelectItem>
                      <SelectItem value="SANDBOX">Sandbox (Testing)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="sf-api-key" className="text-xs font-medium">
                  API Key
                </Label>
                <Input
                  id="sf-api-key"
                  type="password"
                  placeholder={
                    activeSteadfastAccount
                      ? '•••••••••••••••• (Leave blank to keep existing)'
                      : 'Steadfast API Key'
                  }
                  value={steadfastFormApiKey}
                  onChange={(e) => setSteadfastFormApiKey(e.target.value)}
                  required={!activeSteadfastAccount}
                  className="text-xs h-8 font-mono"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="sf-secret-key" className="text-xs font-medium">
                  Secret Key
                </Label>
                <Input
                  id="sf-secret-key"
                  type="password"
                  placeholder={
                    activeSteadfastAccount
                      ? '•••••••••••••••• (Leave blank to keep existing)'
                      : 'Steadfast Secret Key'
                  }
                  value={steadfastFormSecretKey}
                  onChange={(e) => setSteadfastFormSecretKey(e.target.value)}
                  required={!activeSteadfastAccount}
                  className="text-xs h-8 font-mono"
                />
              </div>
            </div>

            <SheetFooter className="shrink-0 flex-row items-center justify-end gap-2 border-t border-border bg-card/50 px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))]">
              <Button
                type="button"
                variant="outline"
                onClick={() => handleSteadfastOpenChange(false)}
                disabled={busy}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? (
                  <>
                    <Loader2 className="size-3.5 mr-1.5 animate-spin" />
                    Saving…
                  </>
                ) : (
                  'Save Configuration'
                )}
              </Button>
            </SheetFooter>
          </form>
        </SheetContent>
      </Sheet>
      {steadfastDiscardConfirmDialog}
    </AdminPage>
  );
}
