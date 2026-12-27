'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import { useAdminContext, type AdminUserContext } from '../admin-capabilities';
import { apiRequest } from '@/lib/api';
import {
  groupCapabilitiesByDomain,
  type CapabilityCatalogItemDto,
  type DomainMeta,
  type PermissionPresetDto,
  type TeamLocationOptionDto,
} from './team-types';

export interface TeamContextValue {
  readonly activeActor: AdminUserContext;
  readonly canInvite: boolean;
  readonly canManagePermissions: boolean;
  readonly canManageLifecycle: boolean;
  readonly canTransferOwnership: boolean;
  readonly canRevokeSessions: boolean;
  readonly canResetTwoFactor: boolean;
  readonly isReadOnly: boolean;
  readonly capabilities: readonly CapabilityCatalogItemDto[];
  readonly groupedDomains: readonly {
    readonly domain: DomainMeta;
    readonly capabilities: readonly CapabilityCatalogItemDto[];
  }[];
  readonly presets: readonly PermissionPresetDto[];
  readonly locations: readonly TeamLocationOptionDto[];
  readonly loadingMetadata: boolean;
  readonly metadataError: string | null;
  readonly reloadMetadata: () => Promise<void>;
  readonly request: <T>(path: string, init?: RequestInit) => Promise<T>;
}

const TeamContextInstance = createContext<TeamContextValue | null>(null);

export function TeamProvider({ children }: { readonly children: ReactNode }) {
  const activeActor = useAdminContext();
  const request = useCallback(
    <T,>(path: string, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      headers.set('x-organization-id', activeActor.organizationId);
      return apiRequest<T>(path, { ...init, headers });
    },
    [activeActor.organizationId],
  );
  const [capabilities, setCapabilities] = useState<readonly CapabilityCatalogItemDto[]>([]);
  const [presets, setPresets] = useState<readonly PermissionPresetDto[]>([]);
  const [locations, setLocations] = useState<readonly TeamLocationOptionDto[]>([]);
  const [loadingMetadata, setLoadingMetadata] = useState(true);
  const [metadataError, setMetadataError] = useState<string | null>(null);

  const canInvite = activeActor.isOwner || activeActor.capabilities.includes('admin.team.invite');
  const canManagePermissions =
    activeActor.isOwner || activeActor.capabilities.includes('admin.team.permissions.manage');
  const canManageLifecycle =
    activeActor.isOwner || activeActor.capabilities.includes('admin.team.lifecycle.manage');
  const canTransferOwnership = activeActor.isOwner;
  const canRevokeSessions =
    activeActor.isOwner || activeActor.capabilities.includes('admin.team.sessions.revoke');
  const canResetTwoFactor =
    activeActor.isOwner || activeActor.capabilities.includes('admin.team.two_factor.reset');
  const isReadOnly =
    !canInvite &&
    !canManagePermissions &&
    !canManageLifecycle &&
    !canTransferOwnership &&
    !canRevokeSessions &&
    !canResetTwoFactor;

  const reloadMetadata = useCallback(async () => {
    setLoadingMetadata(true);
    setMetadataError(null);
    try {
      const [capabilitiesRes, presetsRes, locationsRes] = await Promise.all([
        request<{ data: readonly CapabilityCatalogItemDto[] }>('/admin/team/capabilities'),
        request<{ data: readonly PermissionPresetDto[] }>('/admin/team/presets'),
        request<{ data: readonly TeamLocationOptionDto[] }>('/admin/team/locations'),
      ]);
      setCapabilities(capabilitiesRes.data);
      setPresets(presetsRes.data);
      setLocations(locationsRes.data);
    } catch (err) {
      setMetadataError(err instanceof Error ? err.message : 'Failed to load team metadata.');
    } finally {
      setLoadingMetadata(false);
    }
  }, [request]);

  useEffect(() => {
    void reloadMetadata();
  }, [reloadMetadata]);

  const groupedDomains = useMemo(() => groupCapabilitiesByDomain(capabilities), [capabilities]);

  const value: TeamContextValue = useMemo(
    () => ({
      activeActor,
      canInvite,
      canManagePermissions,
      canManageLifecycle,
      canTransferOwnership,
      canRevokeSessions,
      canResetTwoFactor,
      isReadOnly,
      capabilities,
      groupedDomains,
      presets,
      locations,
      loadingMetadata,
      metadataError,
      reloadMetadata,
      request,
    }),
    [
      activeActor,
      canInvite,
      canManagePermissions,
      canManageLifecycle,
      canTransferOwnership,
      canRevokeSessions,
      canResetTwoFactor,
      isReadOnly,
      capabilities,
      groupedDomains,
      presets,
      locations,
      loadingMetadata,
      metadataError,
      reloadMetadata,
      request,
    ],
  );

  return <TeamContextInstance.Provider value={value}>{children}</TeamContextInstance.Provider>;
}

export function useTeam(): TeamContextValue {
  const context = useContext(TeamContextInstance);
  if (!context) {
    throw new Error('useTeam must be used within a TeamProvider');
  }
  return context;
}
