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
  readonly movement?: { readonly up: boolean; readonly down: boolean };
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

export interface AnnouncementMoveInput {
  readonly version: number;
  readonly direction: 'up' | 'down';
  readonly status?: AnnouncementStatus;
}

export interface AnnouncementScheduleInput {
  readonly version: number;
  readonly startsAt: string;
  readonly endsAt: string | null;
}

export const announcementScheduleDays = 7;

export interface AnnouncementScheduleEventDto {
  readonly id: string;
  readonly at: string;
  readonly kind: 'START' | 'END' | 'CARRY_IN';
  readonly announcementId: string | null;
  readonly text: string | null;
  readonly paused: boolean;
  readonly nextChangeAt: string;
  readonly eligibleCount: number;
  readonly rotation: readonly { readonly id: string; readonly text: string }[];
}

export interface AnnouncementScheduleDto {
  readonly today: string;
  readonly startDate: string;
  readonly endDateExclusive: string;
  readonly hidden: boolean;
  readonly page: number;
  readonly pageSize: number;
  readonly total: number;
  readonly events: readonly AnnouncementScheduleEventDto[];
}
