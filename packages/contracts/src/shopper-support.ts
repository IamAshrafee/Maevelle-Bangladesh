import type { ShopperAccountAdminPage } from './index.js';
import type { ShopperActiveSession } from './shopper-profile.js';

export const shopperSupportCategories = [
  'VERIFICATION',
  'RESET',
  'EMAIL_CHANGE',
  'COMPROMISE',
  'SUSPENSION',
  'LOST_INBOX',
  'ASSOCIATION',
  'GUEST_ORDER',
  'ACCOUNT_SUPPORT',
  'ORDER_SUPPORT',
] as const;
export const shopperSupportStatuses = [
  'OPEN',
  'WAITING_FOR_SHOPPER',
  'IN_REVIEW',
  'RESOLVED',
  'DECLINED',
] as const;
export const shopperQueues = [
  'UNVERIFIED',
  'UNLINKED',
  'SUSPENDED',
  'EMAIL_FAILURE',
  'OPEN_CASE',
] as const;
export type ShopperSupportCategory = (typeof shopperSupportCategories)[number];
export type ShopperSupportStatus = (typeof shopperSupportStatuses)[number];
export type ShopperQueue = (typeof shopperQueues)[number];
export interface ShopperSupportCase {
  readonly id: string;
  readonly status: ShopperSupportStatus;
  readonly category: ShopperSupportCategory;
  readonly reason: string;
  readonly resolution: string | null;
  readonly dueAt: string | null;
  readonly assignedMembershipId: string | null;
  readonly assigneeName: string | null;
  readonly conversationId: string | null;
  readonly orderId: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly version: string;
}
export type AdminShopperSecurity = ShopperAccountAdminPage['items'][number];
export type ShopperQueueCounts = Readonly<Record<ShopperQueue, number>>;
export interface AdminShopperDetail {
  readonly account: AdminShopperSecurity | null;
  readonly associationStatus: 'ACTIVE' | 'UNLINKED' | 'SUSPENDED' | null;
  readonly lastSignInAt: string | null;
  readonly mobile: string | null;
  readonly pendingEmail: { readonly address: string; readonly expiresAt: string } | null;
  readonly sessions: readonly Omit<ShopperActiveSession, 'current'>[] | null;
  readonly emailReady: boolean;
}
export interface ShopperSecurityEmail {
  readonly id: string;
  readonly type: string;
  readonly recipient: string | null;
  readonly status: string;
  readonly failureCode: string | null;
  readonly createdAt: string;
}
export interface ShopperEmailIssueSummary {
  readonly status: string;
  readonly failureCode: string | null;
  readonly occurredAt: string;
}
export interface ShopperAuthFunnelDailyPoint {
  readonly date: string;
  readonly signups: number;
  readonly verified: number;
  readonly firstSignIns: number;
  readonly rateLimited: number;
}
export interface ShopperAuthFunnelSummary {
  readonly days: 7 | 30 | 90;
  readonly signupsCreated: number;
  readonly postCheckoutSignups: number;
  readonly verificationSent: number;
  readonly verificationResent: number;
  readonly verifiedByOtp: number;
  readonly verifiedByLink: number;
  readonly verifiedTotal: number;
  readonly firstSignIns: number;
  readonly rateLimitedCount: number;
  readonly verificationRatePercent: number;
  readonly avgVerifySeconds: number | null;
  readonly daily: readonly ShopperAuthFunnelDailyPoint[];
}
