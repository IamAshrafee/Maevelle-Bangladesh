export const announcementLimits = {
  text: 500,
  linkLabel: 48,
  href: 2048,
  visible: 5,
  pageSize: 50,
} as const;

export const announcementStatuses = ['DRAFT', 'SCHEDULED', 'LIVE', 'PAUSED', 'EXPIRED'] as const;
export type AnnouncementStatus = (typeof announcementStatuses)[number];

export interface AnnouncementCopy {
  readonly text: string;
  readonly link: { readonly label: string; readonly href: string } | null;
}

export interface PublicAnnouncementDto extends AnnouncementCopy {
  readonly id: string;
  /** The current copy's expiry, including an earlier scheduled replacement. */
  readonly endsAt: string | null;
}

export interface AdminAnnouncementDto {
  readonly id: string;
  readonly version: number;
  readonly status: AnnouncementStatus;
  readonly order: number;
  readonly draft: AnnouncementCopy;
  readonly publication: {
    readonly copy: AnnouncementCopy;
    readonly startsAt: string;
    readonly endsAt: string | null;
    readonly paused: boolean;
  } | null;
  readonly scheduledPublication: {
    readonly copy: AnnouncementCopy;
    readonly startsAt: string;
    readonly endsAt: string | null;
  } | null;
  readonly updatedAt: string;
  readonly updatedBy: string | null;
  readonly updatedByName: string | null;
}

export interface AnnouncementBarSettingsDto {
  readonly hidden: boolean;
  readonly version: number;
}

export interface AdminAnnouncementsDto {
  readonly items: readonly AdminAnnouncementDto[];
  readonly page: number;
  readonly pageSize: number;
  readonly total: number;
  readonly settings: AnnouncementBarSettingsDto;
  readonly visible: readonly PublicAnnouncementDto[];
  readonly nextStartAt: string | null;
}

export interface AnnouncementPublicationInput {
  readonly version: number;
  /** Null publishes immediately. An explicit start schedules a future publication. */
  readonly startsAt: string | null;
  readonly endsAt: string | null;
}

export interface AnnouncementOrderInput {
  readonly id: string;
  readonly version: number;
  readonly order: number;
}
