export interface ShopperProfile {
  readonly name: string;
  readonly contactMobile: string | null;
  readonly email: string;
  readonly revision: string;
  readonly pendingEmailChange: { readonly email: string; readonly expiresAt: string } | null;
  readonly emailChangeAvailable: boolean;
}

export interface ShopperActiveSession {
  readonly id: string;
  readonly label: string;
  readonly current: boolean;
  readonly lastActiveAt: string | null;
  readonly expiresAt: string;
}

export interface ShopperProfileInput {
  readonly name: string;
  readonly contactMobile: string | null;
  readonly revision: string;
}
