# Maevelle email module audit

Audit date: 19 December 2026 UTC.

## Outcome

Resend accepted and delivered one direct SDK test to the Owner's Gmail.
Its signed sent and delivered webhooks reached the production API and returned
HTTP 204. This establishes provider connectivity and webhook authentication.
The test bypassed the application's notification queue.

The production application email workflow needs further work before it can
be considered verified. In particular, the Admin account password-change
notification remains queued, and the customer account email readiness checks
do not pass with the current organization defaults.

## Scope and evidence

- Inspected the notification schema and policies, templates, delivery worker,
  Resend adapter, settings and integration APIs, Admin Email Operations, and
  shopper account email readiness code.
- Read the live VPS email configuration state without displaying secrets,
  service state, email queue counts, selected policy and settings rows, and
  webhook processing outcomes. Observed the signed-in Admin email settings.
- The code inspected was Git commit `4b2aef6382f45ec2be125ae701c2145986e5cac3`.
  The live application images were built from
  `708da5b348211c7da9ee67040e68de2971e6a894`. The later commit documents
  deployment rather than changing the application.
- This was a read-only audit of the production system. No email, test order,
  settings change, migration, or production deployment was performed during
  this audit. The previously delivered direct SDK test and webhook result are
  earlier observed evidence. No automated tests were run during this audit.

## Findings

### Critical: staff security emails can remain queued indefinitely

Production currently contains one queued `IAM_PASSWORD_CHANGED` email.
There is no matching email channel policy for that type. The worker only
selects a queued message if an enabled channel policy exists. The queue
therefore cannot dispatch that message under the current schema and policies.
The same member security enqueue mechanism is used for email change and
other team security events, which need a complete policy and delivery review.

Evidence: `packages/database/src/iam-account.ts`,
`packages/database/src/iam-common.ts`, and the candidate query in
`packages/database/src/notifications.ts`. Read-only VPS queries confirmed
the queued item and missing policy. Do not manually insert a database row as
a substitute for a version-controlled migration and proper behavioral checks.

### Critical: staff verification and email-change codes are not delivered

The staff verification and email-change routes say a code was sent. Their
database operations create verification tokens, but the routes do not enqueue
delivery of those tokens to the intended mailbox. The email-change security
notice to the existing address is a separate notification. Verification
records also store the token in their value field, so completing this workflow
requires a careful token lifecycle, safe delivery and concurrency review.

Evidence: `apps/api/src/routes/account.ts` and
`packages/database/src/iam-account.ts`. These workflows were inspected in
source and were not exercised on production accounts.

### Critical: customer account email is not ready with current settings

The VPS environment has `EMAIL_ENABLED=true` and Resend credentials. The
organization has no overrides for `email.enabled`, `email.provider`, or
sender fields. Their application defaults are disabled and local. The
shopper email readiness check requires the organization settings to be enabled,
use Resend, and agree with the deployment sender identity.

This means the present configuration cannot pass that readiness check for
shopper verification and password reset. The Admin settings screen also showed
Sending Disabled, Local Mode, and `orders@example.invalid`. The screen had
unsaved changes when inspected and was left untouched.

Evidence: `apps/api/src/auth/shopper-email.ts`,
`packages/database/src/settings.ts`, and the live settings query. A real
shopper registration and reset were not attempted in this audit.

### High: settings and runtime do not share one source of truth

The Admin UI says provider, sender and credentials are configurable. The
worker constructs its adapter and sender from deployment environment values
at startup. The signed webhook uses the deployment webhook secret. In
contrast, Admin can save encrypted integration secrets and organization
settings. The readiness calculation recognizes database secrets, but the
worker adapter and webhook handler shown in the current code do not consume
them. The Admin test connection also prefers the deployment API key when both
sources exist.

An operator could therefore change a setting or rotate a key in Admin and
expect sending or webhook verification to use it when the running services
still use their startup environment. Align the controls, worker, webhook,
precedence and restart/rotation behavior. Verify organization boundaries.

Evidence: `apps/worker/src/server.ts`,
`apps/api/src/routes/notifications.ts`,
`apps/api/src/routes/settings.ts`, and
`packages/database/src/settings.ts`.

### High: sender defaults and displayed values can disagree

The settings resolver expects deployment fields such as
`emailDefaultFromAddress`. The API routes pass a runtime configuration whose
fields are named `emailFromAddress` and `emailFromName` without mapping
those names to the expected defaults. With no database override, the
organization settings fall back to `orders@example.invalid` while the
worker was configured with the verified production address. Shopper readiness
also compares both sources.

Evidence: `packages/database/src/settings.ts`,
`packages/config/src/index.ts`, `apps/api/src/routes/settings.ts`, and
`apps/api/src/auth/shopper-email.ts`. Confirm corrected defaults and explicit
overrides in fresh and existing organizations.

### High: there is no supported Admin test send in production

The Admin test-send endpoint explicitly rejects every production request.
The test UI still offers a send action. In addition, the test implementation
requires an existing customer even when a synthetic fixture is selected. A
new organization without a customer therefore cannot use that fixture path.

Provide an authorized, audited production test flow to a controlled recipient
with synthetic data, clear status, and no dependency on an unrelated customer.
Preserve the existing non-production safety restrictions and tenant isolation.

Evidence: `apps/api/src/routes/notifications.ts`,
`packages/database/src/notification-email-operations.ts`, and
`apps/admin/components/email/email-test-lab-tab.tsx`.

### High: connection test can mislead operators

The Admin integration test calls Resend's API key listing endpoint. The
production key has sending-only access, so permission to send does not imply
permission to list keys. The test also reports that the sending domain is
active when the key-list call succeeds, without checking domain verification.
The code marks several mock-looking key values as successful simulation.

Show what is actually verified, support least-privilege credentials, and
distinguish a simulation, connectivity, authorization, domain verification,
provider acceptance and inbox delivery.

Evidence: `packages/database/src/settings.ts` and
`apps/admin/components/settings/resend-integration-console.tsx`. The live
Admin connection-test button was not clicked during this audit.

### Medium: direct provider tests appear as unmatched webhook events

The direct SDK test produced one `email.sent` and one `email.delivered`
event. Both are stored as `UNMATCHED_MESSAGE`, since the direct send did not
create a Maevelle notification with the provider message ID. The reconciliation
job retries unmatched events for 30 days. These records do not establish that
an application notification reached Delivered.

Use a tracked test workflow and distinguish external/unmatched events from
delivery failures. Define retention and operator recovery for unmatched events.
Evidence: production aggregate query and
`packages/database/src/notification-email-operations.ts`.

### Medium: email activity pagination can report a false empty total

The activity query derives the total from a window count on returned rows.
When a requested page has no rows, it returns zero total even if matching
records exist on earlier pages. Check filters and page recovery after
concurrent changes as part of the UI work.

Evidence: `listEmailNotifications` in
`packages/database/src/notification-email-operations.ts`.

### Medium: account integration and email controls need clearer operational behavior

The interface exposes sending settings, provider credentials, templates,
policies, activity, retry, suppressions, test lab and diagnostics in several
places. Their actual effects differ. The Resend integration summary contains
a hardcoded `maevelle.com` sending domain, while production uses
`maevelle.bd`. This can mislead an operator reviewing readiness.

Evidence: `packages/database/src/settings.ts` and
`apps/admin/components/email/`. Review keyboard, mobile, empty, error,
permission and recovery behavior with a real browser after the functional
contracts are corrected.

## Existing foundations

The module has organization-scoped notification records, event policies,
template preview and rendering, background delivery, idempotency keys,
delivery attempts, retries, suppression handling, signed webhook
verification, event deduplication, and Admin activity and diagnostics
surfaces. Shopper auth has encrypted expiring email payloads. Existing tests
cover several of these paths, including webhook deduplication and ordering,
notification delivery, and shopper authentication. These are source and
historical test observations, not proof that every live workflow works.

## Recommended order of work

1. Define one authoritative production configuration and make Admin,
   readiness, worker and webhook use it consistently. Preserve existing
   tenant isolation, secrets and audit records.
2. Add and migrate complete staff security email policies, then recover the
   existing queued notice through the normal delivery workflow.
3. Make production test email a safe, authorized, audited and tracked
   workflow with synthetic data. Correct connection diagnostics.
4. Verify shopper signup, verification, password reset and email change with
   controlled inboxes. Verify order and refund notifications using authorized
   test data and existing business operations.
5. Verify delivery, retries, unknown outcomes, suppression, webhook failure
   and reconciliation in an isolated environment before a controlled live
   acceptance test. Check Admin permissions and responsive behavior.
6. Document operational settings, credential rotation, backup, retention and
   recovery. Record exact release and migration compatibility before deploying.

## Limits

The audit did not prove every template, event, notification policy, browser
interaction or failure mode. It did not test real checkout, real customer
messages, delivery retries or inbox receipt of a Maevelle-generated email.
Resend receiving is disabled, so the verified sending domain alone does not
provide an `@maevelle.bd` inbox. Off-VPS recurring encrypted backups remain
pending as recorded in the production runbook.
