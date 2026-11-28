import type {
  AdminAnnouncementDto,
  AdminAnnouncementsDto,
  AnnouncementBarSettingsDto,
  AnnouncementCopy,
  AnnouncementOrderInput,
  AnnouncementPublicationInput,
  AnnouncementStatus,
} from '@maevelle/contracts';
import { ApiRequestError, fetchApiData } from '@/lib/api';

const root = '/admin/promotions/announcements';
export type AnnouncementFilter = AnnouncementStatus | 'ALL';

export function announcementApi(organizationId: string) {
  const headers = { 'x-organization-id': organizationId };
  function request<T>(path: string, init?: RequestInit) {
    return fetchApiData<T>(root + path, { ...init, headers }, { requireData: true });
  }
  function write<T>(path: string, method: string, body: object) {
    return request<T>(path, { method, body: JSON.stringify(body) });
  }

  return {
    list(page: number, filter: AnnouncementFilter, signal: AbortSignal) {
      const query = new URLSearchParams({ page: String(page) });
      if (filter !== 'ALL') query.set('status', filter);
      return request<AdminAnnouncementsDto>(`?${query}`, { signal });
    },
    create: (id: string, copy: AnnouncementCopy) =>
      write<AdminAnnouncementDto>('', 'POST', { id, copy }),
    save: (id: string, version: number, copy: AnnouncementCopy) =>
      write<AdminAnnouncementDto>(`/${id}`, 'PATCH', { version, copy }),
    duplicate: (source: AdminAnnouncementDto, id: string) =>
      write<AdminAnnouncementDto>(`/${source.id}/duplicate`, 'POST', {
        id,
        version: source.version,
      }),
    publish: (id: string, input: AnnouncementPublicationInput) =>
      write<AdminAnnouncementDto>(`/${id}/publication`, 'POST', input),
    pause: (item: AdminAnnouncementDto, paused: boolean) =>
      write<AdminAnnouncementDto>(`/${item.id}/pause`, 'PUT', { paused, version: item.version }),
    order: (item: AnnouncementOrderInput) =>
      write<readonly AnnouncementOrderInput[]>('/order', 'PUT', { items: [item] }),
    visibility: (settings: AnnouncementBarSettingsDto, hidden: boolean) =>
      write<AnnouncementBarSettingsDto>('/settings', 'PUT', { hidden, version: settings.version }),
  };
}

export type AnnouncementApi = ReturnType<typeof announcementApi>;

export function announcementError(error: unknown, fallback: string) {
  if (error instanceof ApiRequestError && error.status === 409) {
    return 'This item changed while you were working. Close this window, refresh the list, and try again.';
  }
  return error instanceof Error ? error.message : fallback;
}
