import type {
  MembershipInvitationDto,
  PaginatedResultDto,
  TeamMemberListItemDto,
} from './index.js';

export const teamInvitationStatuses = ['PENDING', 'ACCEPTED', 'REVOKED', 'EXPIRED'] as const;
export type TeamInvitationStatus = (typeof teamInvitationStatuses)[number];

export interface TeamInvitationListDto extends PaginatedResultDto<MembershipInvitationDto> {
  readonly counts: Readonly<Record<TeamInvitationStatus, number>>;
}

export interface TeamMemberListDto extends PaginatedResultDto<TeamMemberListItemDto> {
  readonly summary: {
    readonly active: number;
    readonly suspended: number;
    readonly activeWithAuthenticator: number;
    readonly owners: number;
  };
}

export type TeamInvitationPreviewDto =
  | { readonly state: 'ACCEPTED' }
  | {
      readonly state: 'NEW_ACCOUNT' | 'EXISTING_ACCOUNT';
      readonly email: string;
      readonly organizationName: string;
    };

export interface TeamInvitationAcceptanceDto {
  readonly membershipId: string;
  readonly organizationId: string;
  readonly alreadyAccepted: boolean;
}
