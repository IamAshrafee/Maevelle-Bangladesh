# Team & Access Verification

## Invitation and ownership workflow follow-up

- Local Chrome verified the Invite team member sheet at mobile width, delivery
  through a test mailbox, the invitation landing page, account activation, and
  Admin sign-in with the selected capability.
- Tablet-width browser checks covered invitation search, resend, and revocation.
  Opening the superseded link and then the replacement in the same tab verified
  that the acceptance page rechecks the current link.
- Local Chrome verified desktop ownership transfer with an authenticator code,
  transfer confirmation, and the resulting access for both accounts.
- Focused checks on a disposable PostgreSQL database covered invitation
  rotation, expiry, revocation, location-scope delegation, and unauthenticated
  and unauthorized access. Live Resend delivery still needs verification.

## Automated evidence

- Monorepo TypeScript project build (`pnpm typecheck`): passed with 0 errors across all packages.
- Next.js Admin production build (`pnpm --filter @maevelle/admin build`): passed with 0 errors, compiling all 67 routes and pages.
- Backend API build (`pnpm --filter @maevelle/api build`): passed with 0 errors.
- Database build (`pnpm --filter @maevelle/database build`): passed with 0 errors.
- Extended Vitest security invariant coverage:
  - invitation idempotency and exactly-once acceptance,
  - duplicate prevention and re-invitation/reactivation of removed members,
  - delegation ceilings and optimistic concurrency,
  - immediate suspension and removal access denial,
  - suspended member removal without conflict,
  - Owner structural authority and lifecycle protection,
  - Owner creation bootstrap audit event recording,
  - tenant-safe location scopes in warehouse, inventory, fulfillment, and receiving,
  - security notifications and atomic ownership transfer.
- Secret scan, architecture rules, and whitespace validation passed.

## Manual review checklist

- Invite a new identity, observe queued delivery, accept once, and confirm access.
- Invite an existing identity and confirm its global account is reused.
- Resend and revoke invitations; verify old tokens cannot activate access.
- Change grants and scopes, then confirm the same active session sees the new decision.
- Suspend, restore, remove, and revoke sessions; confirm historical attribution remains.
- Transfer ownership with a current Owner authenticator code and confirm there is never zero or two Owners.
- Attempt cross-organization IDs and out-of-scope warehouse/inventory locations.
- Review Team audit entries and security notifications for sensitive values.

## Unverified external evidence

- A real external email-provider delivery was not exercised locally.
- Owner visual and operational review of the full production Admin experience remains pending.
