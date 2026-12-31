## Business document numbers

Display-reference design, Admin search and shared finance allocation are in progress.
See [business document numbers](business-document-numbers.md) for the remaining
scope and deployment compatibility requirements.

## Deployment

Use the [production deployment workflow](../../infrastructure/production/DEPLOY.md)
for `maevelle.bd`. CircleCI validates Checkout and application images without
publishing them.

## Admin shopper operations

Customer Details hosts shopper controls and account support. Shopper Accounts provides triage
queues and an entry point for unlinked registrations. Staff following an association case can
remove or restore the same recorded customer link. A case does not grant ownership of guest
orders or authorize a new credential without independent verification. Lost-inbox recovery must
prove current control of a previously verified, account-bound alternate channel and be reviewed by
a recovery reviewer. If no such proof is available, staff can escalate or decline the case.
Website chat reuses the live Messaging inbox. Live updates recover from stale cursors and
refresh from conversation history during stream interruptions. Hosted email acceptance remains
tied to the configured Resend sender.

Checkout and Storefront share one chat session. Visitors can read existing threads when
message intake is paused. Closed threads retain their transcript and feedback. Migration 3262
queues customer follow-up requests and backfills previously recorded requests. Staff can reopen a
closed requested thread when the same Website identity has no other active chat.

Admin keeps an elected event stream in background tabs and refreshes the Inbox and selected
conversation after reconnect. Storefront unread counts come from authorized threads and read
cursors, including before the chat panel opens. Pending sends preserve their original retry
identity across reloads. Storefront recovery keeps selected images for the retry window.
Migration 3263 repairs Website delivery states where an existing visitor cursor proves a reply was read.

Live Inbox tab totals use the same visibility, assignment, search, and filters
as the lists. Website chats enter the staff inbox and conversation reports after
the first visitor message. Inbox and visitor-history cursors preserve timestamp
precision. Live refreshes retain the loaded inbox window. Follow-up badges count
individual tasks and respect the selected scope.

Messaging assignment rules append in server order and swap positions in one
transaction. Follow-up scheduling searches authorized conversations. Follow-up
and note edits require access to their conversation.

Business Hours opens an editable schedule when none exists. Saving the first
schedule checks that another operator has not already configured it.

Messaging Analytics uses inclusive Bangladesh dates and shows separate figures
for Website Live Chat (Storefront and Checkout), Facebook, and Instagram.
Conversation counts use the first recorded customer message, including imported
history. Response and first-resolution measurements stop at the report end.
Imported Meta replies count toward channel activity without staff attribution.
Unanswered conversations and follow-ups reflect the current queue. Live Meta
connection and import coverage remain environment-specific.

Storefront reconnects fill missed transcript pages before updating the chat.
Visitor send retries preserve the original product selection. Facebook and
Instagram use provider message times for reply eligibility and deduplicate
webhook replays across closed threads. History sync follows Meta's next-page
links and refreshes the open Inbox after importing a page.

Facebook and Instagram replies sent from the connected account appear as
outbound messages in the Live Inbox when Meta delivers the webhook. History
and delivery reconciliation share the provider message reference. Existing
Facebook connections that lack `message_echoes` can enable it in Routing
Assurance without disabling their current subscription.

A 10-phase Facebook Messenger audit and hardening pass (with Instagram parity)
added `appsecret_proof`, `fb_exchange_token` long-lived token exchange,
`debug_token` health checks, `timingSafeEqual` verify-token checks, OAuth
callback log redaction, signed Deauthorize/Data Deletion callbacks, subcode-first
Meta error classification (`10/2018278` no longer invalidates credentials),
`messaging_policy_enforcement` auto-pause, usage-header backpressure,
bounded cleanup/refresh jobs, `facebook_sync_jobs.cursor` as `jsonb`,
handover/`standby` customer capture, exact `read`/`delivery` watermarks,
reactions/edits/unsends/referrals, User Profile API enrichment, batched sync,
multi-media download retry + `attachment_id` caching, fail-closed `HUMAN_AGENT`
gating, `reply_to`/sender actions/reactions, Messenger Generic Template product
cards (`View Product` + `Order via Chat`), Utility Message Template API
support, and Admin Health/Context/Composer/Transcript upgrades. See
[Meta Messenger audit & runbook](../architecture/messaging/meta-messenger-audit-and-runbook.md).
Migrations `3280`–`3283`, live Meta App Dashboard URL registration, App Review
approvals, and authenticated browser checks remain environment-specific.

## Storefront Profile & Security

The account area supports contact details, password changes, verified sign-in email changes, and
session management. Admin Shopper Accounts shows shopper-initiated activity. Email Operations
shows the verification and old-inbox notice through the existing hosted delivery pipeline.
Migration 3250 adds the profile field and email-change lifecycle without a data backfill.
Hosted acceptance requires delivery to both test inboxes on the verified Resend domain.

## Storefront Account Overview

The signed-in home now shows the latest order, a payment action when eligible, and saved-address
summary. Overview, My Orders, Saved Addresses, and Profile & Security share navigation and
preserve sign-in return paths.

## Storefront Saved Addresses

The shopper account and Checkout now share a private address book. Admin uses the same Customer
Address Book and shows staff and shopper address activity. Editing or removing a saved destination
requires explicit review in an active checkout when its delivery details change. Completed orders
retain their recorded destination. This change uses the existing schema.

## Storefront My Orders

The signed-in order list and detail use committed Checkout ownership and the existing payment
and delivery authorities. The Storefront supports search, status filters, cursor pagination,
sign-in return, and a link from account checkout confirmation. Guest access continues through
the existing confirmation and tracking paths. Guest-order claims require independent proof.

## Storefront shopper account access

Registration, verification, sign-in, reset, and sign-out now have separate shopper credential
authority and connect to Admin Shopper Accounts and the existing Email Operations queue.
Fresh development installations provision the schema without a legacy credential backfill.
Focused API, commerce, notification, and SEO tests passed on disposable databases. Local browser
checks covered signup, email confirmation, login, logout, reset-link landing, and Admin access.
The hosted acceptance checkpoint requires the canonical HTTPS origin, a verified Resend sending
domain, real test inbox delivery, and signed webhook evidence.

## Shop All

Browse availability now classifies each product within its matching variant
scope. Shop renders its initial grid before streaming, uses the published
Recommended order by default, returns 404 for invalid pages, and provides
browser recovery with a server error during catalog outages. The mobile filter
sheet supports searchable option groups and Bangla price digits. Filtered cards
show the matching variant and public image descriptions. Admin can compare the
live and saved draft first pages, including automatically placed products and
first-page price, stock, and media issues. Continue with catalog-wide readiness,
category shortcut publication, crawl and sitemap behavior, and measurement.
Verify the actual published assortment and checkout on the intended environment
before release. Run `pnpm smoke:deployment` with the intended
`DEPLOYMENT_BASE_URL` and `DEPLOYMENT_REQUIRE_SHOP_PRODUCTS=true` for the
populated catalog check.
Populated local checks used an isolated catalog.

## Storefront Announcement Bar

Phase 1 adds migration `3248_storefront_announcements`, the Announcements Admin
API, and a bounded `announcements` list on the existing Storefront context
endpoint. PostgreSQL resolves publication windows. A scheduled replacement keeps
the current copy live until its start. The five-item public list follows display
order, and Admin can see exactly which messages it contains.

Phase 2 renders the published list in the initial Storefront header and removes
the hardcoded rotation. An empty list hides the bar. Rotation reserves the
height of the longest message, and returning tabs recheck the messages they
already received without inserting new campaigns into the page.

Phase 3 adds the Announcements tab under Promotions and replaces the old
Organization Settings editor with a link to that workspace. Local browser
verification covered drafting, phone and desktop previews, publishing to the
Storefront, scheduling a replacement, and hiding the strip.

Local production-build verification used a disposable store and product with
throttled mobile Chrome. Across three cold runs per state, median LCP was
1,052 → 1,056 ms on the homepage and 992 → 1,024 ms on the product page with
the bar enabled. Time to first byte was about 82 ms in both states. Request
counts and page SEO output matched, and rotation left the bar height and
layout shift unchanged. These results describe the local fixture.

Keep the three imported promotions as drafts. Local configuration showed a
standard delivery rule, no configured delivery or payment methods, and no
approved wallet destinations. The existing drafts' express-delivery threshold,
delivery timelines, and instant fee-free wallet claims lack supporting evidence.
A supported message can link shoppers to the Shipping & Delivery page.

Pending releases can be rescheduled or canceled independently of their draft
and current publication. Admin compares the three saved versions and previews
each with the Storefront strip tokens. Move controls follow the selected status
filter, and the Storefront summary shows the five messages actually in rotation.
The Schedule tab projects starts, ends, and capacity over a selectable
seven-day window in Bangladesh time. Overlaps show the five messages that
would display in order. Paused releases do not use a slot.

## Accounts, treasury, and general ledger

Treasury now has paginated account search, cross-page COD settlement selection,
statement import and reconciliation, historical comparison and CSV export,
linked corrections, durable request recovery, and successful-request receipts. General Ledger has
a chart, manual journals and reversals, accounting periods, trial balance, and
management reports. PostgreSQL guards and Finance consistency checks cover the new
posting and statement evidence. Accounts remains **IN PROGRESS**.

See [the Accounts review](areas/admin-payments-finance/accounts-review.md) for the
remaining source-to-journal integrations, recovery overrides, larger remittance and statement
correction work, and accounting policy decisions. Preserve the existing
inventory-valuation edits.

**Catalog discovery Phase 09.** Phase 04 through 08 source is consolidated for owner review on the isolated Phase 09 branch. See the [Phase 09 source inventory](../architecture/storefront-discovery-phase-09-source.json) and [qualification report](../architecture/storefront-discovery-phase-09.md). Staging and provider activation remain gated.

**Catalog discovery and merchandising.** [Phase 01 backend contract](../architecture/storefront-discovery-phase-01.md) and [Phase 02 Storefront integration](../architecture/storefront-discovery-phase-02.md) cover core browsing. [Phase 03 merchandising backend](../architecture/storefront-discovery-phase-03.md) and the [Phase 04 Admin workspace](../architecture/storefront-discovery-phase-04.md) support private drafts, preview, explicit publication, curated rankings and homepage sections. [Phase 05 Storefront merchandising](../architecture/storefront-discovery-phase-05.md) integrates published collections, New Arrivals, Sale, dynamic homepage sections, and canonical discoverability. Best Sellers requires trustworthy order provenance. Staging HTTPS and physical-device acceptance require separate review.

**Storefront shopping bag audit fixes.** The drawer uses native modality across responsive
layouts and rechecks the bag on open. Clear and item removal confirm the displayed revision.
The drawer exposes session and pending-action recovery, and verified cross-tab hints refresh
empty bags. Checkout starts with the clicked revision. Variant replacement supports quantity
changes using a live purchase ceiling. Use the current Cart and Checkout foundation suites
and the live drawer in the design lab for regression checks.
[Cart implementation and tooling](../architecture/cart/README.md)

An authenticated shopper whose order consumed their bag can add to a new account bag.
An interrupted guest reset rechecks ownership and requires explicit review if the old
guest credential survives. The bag offers **Continue as guest** from an expired shopper
session after the server confirms sign-out.

**Checkout control.** Admin Settings → Checkout provides the active organization Owner with the current release block and an audited pause for new orders. Resume remains blocked pending server-side release authority. See the [operational runbook](../architecture/checkout/PHASE_09_OPERATIONAL_RUNBOOK.md#independent-controls) and [Gate 0 decision matrix](../architecture/checkout/PHASE_09_RELEASE_READINESS_REGISTER.md#phase-09b-gate-0-decision-matrix).

Checkout Phase 09A.5 is **PARTIAL locally; release/activation BLOCKED**. Full formatting1129→1121 remains FAIL; new formatting violations are gated separately. Final806/806 cases across83 files, lint0, both builds/types and migration/security checks pass on matching source hashes. A mixed-clock receipt fixture was corrected without relaxing production validation. Browser15 journeys remain NOT VERIFIED under existing runtime restriction. See [report/40 outcomes](../architecture/checkout/PHASE_09A5_IMPLEMENTATION_REPORT.md), [formatting register](../architecture/checkout/PHASE_09A5_FORMATTING_REGISTER.md), [scorecard](../architecture/checkout/PHASE_09A5_FINAL_LOCAL_ACCEPTANCE.md) and [handoff](../architecture/checkout/PHASE_09A5_NEXT_STAGE_HANDOFF.md). Earlier verdicts/approval gates preserved; no commit/push/publication/deployment/persistent migration/activation.

Checkout Phase 09A.4 is **PARTIAL locally; release/activation BLOCKED**. Full lint is green:778 original errors resolved with unchanged rules/config. Final806/806 tests across83 files, no failures/skips, both production builds/types and migration/security checks pass on matching source hashes.15 browser security journeys remain NOT VERIFIED under the existing runtime restriction; full formatting remains FAIL. See [report/38 outcomes](../architecture/checkout/PHASE_09A4_IMPLEMENTATION_REPORT.md), [lint register](../architecture/checkout/PHASE_09A4_LINT_REGISTER.md) and [handoff](../architecture/checkout/PHASE_09A4_NEXT_STAGE_HANDOFF.md). Earlier work and approval gates preserved; no commit/push/publication/deployment/persistent migration/activation.

Checkout Phase 09A.3 is **PARTIAL locally; release/activation BLOCKED**. Final source-identified selection passes646 tests/69 files with no failures/skips; both production UI builds, types,75/51 migration history, fresh schema/24 populated upgrades and security tooling pass. Four Auth failures were one obsolete Admin401/403 assertion plus three ordered-fixture cascades. Bounded pool lifecycle/stress and database capability-revocation/foreign-Order evidence expanded. Full-repository lint remains FAIL778; new real-browser owner transitions are NOT VERIFIED after automatic runtime-launch rejection. See [report/40 outcomes](../architecture/checkout/PHASE_09A3_IMPLEMENTATION_REPORT.md), [regressions](../architecture/checkout/PHASE_09A3_REGRESSION_REGISTER.md) and [handoff](../architecture/checkout/PHASE_09A3_NEXT_STAGE_HANDOFF.md). No commit/push/publication/deployment/persistent migration or activation. Earlier checkpoints below remain historical.

Checkout Phase 09A.2 financial presentation is **PARTIAL locally; release/activation BLOCKED**. Shared exact money, safe whole authority, original/cash/adjustment/balance views, private policy discovery and inactive eligibility, price audit and existing authorized waiver correction UI are integrated. Financial selection255 cases and15 actual browser cases pass; the later broad508-case run had503 passes/5 failures (Shopper/Auth/Wishlist and initial pool connection; isolated pool recheck passed). See [report](../architecture/checkout/PHASE_09A2_IMPLEMENTATION_REPORT.md), [40 outcomes](../architecture/checkout/PHASE_09A2_ACCEPTANCE_REGISTER.md) and [next handoff](../architecture/checkout/PHASE_09A2_NEXT_STAGE_HANDOFF.md). Concurrent Auth/Recommendations work is preserved. Owner subsequently authorized local split commits; no push, publication, deployment, persistent migration or financial activation.

Admin authentication boundary is implemented locally: server request/render guards, fail-closed shell, current membership/page permissions, 2FA enrollment routing, session lifecycle and safe return URLs. See [access boundary](../admin-access-boundary.md). Focused checks and unauthenticated local HTTP verification are recorded there; broader authenticated browser and deployed acceptance remain open. Existing checkout work is preserved; no deployment or activation.

Checkout Phase 09A.1 financial backend is **PARTIAL locally; activation BLOCKED**. Exact versioned whole-taka final terms and policy-gated cash-shortfall settlement are implemented with additive migration 3226. Final focused checks: 89 tests; both production UI builds pass. See [financial report](../architecture/checkout/PHASE_09A1_FINANCIAL_POLICY_REPORT.md), [decisions](../architecture/checkout/PHASE_09A1_FINANCIAL_DECISIONS.md) and [09A.2 frontend handoff](../architecture/checkout/PHASE_09A2_FRONTEND_HANDOFF.md). Rounding/tax/invoice/accounting/courier/limits approval, UI, multi-delivery cash and posted correction coverage remain open. Existing 09A dirty work is preserved; no commit, push, publication, persistent migration, deployment or activation occurred. Earlier checkpoints below are historical and retain their verdicts.

Checkout Phase 09A is **PARTIAL locally; release BLOCKED**. Cross-account Finance numbering and Worker logging defects were corrected; physical money/consent COMMIT, operational kill-switch, actual local dump/restore and whole Worker restart evidence expanded. 413 distinct scoped regression cases/40 files verified across the initial run and focused migration correction, 28 separate tooling tests, 18 standalone-browser cases, both production builds and 168 mixed jobs pass. Read [the 40-outcome report](../architecture/checkout/PHASE_09A_IMPLEMENTATION_REPORT.md), [release register](../architecture/checkout/PHASE_09_RELEASE_READINESS_REGISTER.md) and [09B handoff](../architecture/checkout/PHASE_09B_HANDOFF.md). Successful Checkout browser, approved guest proof, full Admin/sink/Worker/load/human and Linux/deployed/compatibility gates remain open. No commit, push, publication, persistent migration, deployment or activation occurred. Earlier phase statuses are unchanged.

Checkout Phase 08 is **PARTIAL locally**. Local migration-history, populated-upgrade and unchanged secrets checks now pass with new evidence. Observed Finance receipt deadlocks, unbounded pool acquisition, Origin/logging trust gaps and enlarged-dialog overflow were corrected. 419 distinct scoped regression tests/38 files, 6 tooling tests, 18 actual local browser cases, the 120-job mixed sample and both production builds pass. Read [the 40-outcome report](../architecture/checkout/PHASE_08_IMPLEMENTATION_REPORT.md), [execution register](../architecture/checkout/PHASE_08_EXECUTION_REGISTER.md) and [Phase 09 handoff](../architecture/checkout/PHASE_09_HANDOFF.md). Successful Checkout browser, approved guest recovery, broader physical/financial/canary/load, Linux/deployed ingress/compatibility and human/device gates remain open. Public purchases, collection and live marketing remain **BLOCKED**. Earlier PARTIAL statuses are unchanged. No commit, push, image publication, persistent migration or deployment occurred.
Checkout Phase 07B is **PARTIAL locally**. Server-backed independent privacy choices, secure account/browser lifecycle, observation binding and the actual Admin commerce aggregate UI are implemented. 157 distinct focused tests across 16 files and 11 actual local browser cases have passing evidence; both production builds pass. See [the 36-outcome report](../architecture/checkout/PHASE_07B_IMPLEMENTATION_REPORT.md) and [Phase 08 handoff](../architecture/checkout/PHASE_08_HANDOFF.md). Public purchasing, collection and live marketing remain **BLOCKED**. Human/device/native-zoom, deployed privacy/ingress, full fault/load, legal/provider and inherited migration-history/3221 fixture/scanner gates remain open. Earlier PARTIAL statuses are unchanged. No commit, push, persistent migration or deployment occurred.
Checkout Phase 07A backend is **PARTIAL locally**. Domain-derived commerce facts, purpose-specific consent ports, replay-safe Worker processing, private aggregate reporting and low-cardinality diagnostics are implemented. Public purchasing, collection and live marketing remain **BLOCKED**. Read [the implementation/acceptance report](../architecture/checkout/PHASE_07A_IMPLEMENTATION_REPORT.md) and [Phase 07B handoff](../architecture/checkout/PHASE_07B_HANDOFF.md). The executable Storefront build passes now; historical migration bytes, missing generic 3221 upgrade fixture and synthetic secret-scan findings remain open. At the historical 07A checkpoint, consent HTTP ownership/binding and provider adapters were unavailable; see the 07B update above for current transport implementation. All earlier PARTIAL/browser/human gates carry forward. No commit, push, persistent migration or deployment occurred.

# Current Focus

Checkout Phase 06A post-order payment access and claim recovery are **PARTIAL** locally. Public placement, collection and verified cross-device guest recovery are **BLOCKED**. See the [implementation report](../architecture/checkout/PHASE_06A_IMPLEMENTATION_REPORT.md) and [Phase 06B handoff](../architecture/checkout/PHASE_06B_HANDOFF.md) for the private API, original versus live amounts, same-device access, and remaining acceptance gates.

Checkout Phase 05B Storefront placement and confirmation are **PARTIAL** locally; public ordering and collection remain **BLOCKED**. The [implementation report](../architecture/checkout/PHASE_05B_IMPLEMENTATION_REPORT.md) records four blocked Chromium journeys, private recovery, status rendering and isolated regression. Use the [post-order handoff](../architecture/checkout/PHASE_05B_NEXT_STAGE_HANDOFF.md) for the unresolved final payable/provider/courier policy, verified guest recovery, instruction/claim and browser gates. Earlier outcomes and the migration byte failure carry forward.

Checkout Phase 05A atomic placement backend is **PARTIAL** locally and real purchases are **BLOCKED**. The [implementation report](../architecture/checkout/PHASE_05A_IMPLEMENTATION_REPORT.md) records isolated PostgreSQL placement, contention, rollback and recovery; the [Phase 05B handoff](../architecture/checkout/PHASE_05B_HANDOFF.md) lists the exact implemented API and remaining policy, security, performance and browser gates. Earlier acceptance statuses and migration byte failure carry forward. No Phase 05B UI, commit, push, persistent migration or deployment occurred.

Checkout Phase 04B Admin payment management and gated shopper presentation are **PARTIAL**; public financial activation remains **BLOCKED**. Read [the 30-outcome report](../architecture/checkout/PHASE_04B_IMPLEMENTATION_REPORT.md), [isolated browser evidence](../architecture/checkout/PHASE_04B_BROWSER_VERIFICATION.json) and [Phase 05A handoff](../architecture/checkout/PHASE_05A_HANDOFF.md). 306 integrated tests/27 files, separate Auth/Wishlist/focused checks and actual synthetic approval/receipt response-loss/excess-refund browser journeys pass. Full browser financial-state/race and human AT/device/native zoom acceptance remain open. Preserve every earlier PARTIAL gate and migration byte FAIL. Purchases/production drafts stay disabled; Phase 05 placement was not begun. This task made no commit/push/deployment or persistent migration; concurrent earlier-phase commits were preserved.

Checkout Phase 04A payment backend is **PARTIAL**; public financial activation is **BLOCKED**. Read `docs/architecture/checkout/PHASE_04A_IMPLEMENTATION_REPORT.md` and `PHASE_04B_HANDOFF.md` for verified local receipt/Finance/expiry operations and exact unavailable interfaces. Preserve earlier PARTIAL statuses, provider/tax/legal/coverage/retention/legacy-policy/runtime gates and migration byte-history failure. Purchases and production drafts remain disabled. No commit, push, persistent migration or deployment occurred.

Checkout Phase 03B component quote review is implemented with **PARTIAL** local acceptance. [Report](../architecture/checkout/PHASE_03B_IMPLEMENTATION_REPORT.md), [verification](../architecture/checkout/PHASE_03B_VERIFICATION.json) and [04A handoff](../architecture/checkout/PHASE_04A_HANDOFF.md) record four guest/account browser source paths and 237 passing focused tests. Purchases/production drafts remain disabled; final tax/fees/payable and inherited 01B/02B/03A PARTIAL gates remain unresolved. Next work is the explicit policy/payment backend dependencies and remaining human/browser acceptance. No commit/push/deploy/persistent migration occurred.

Checkout Phase 02B delivery/contact frontend is implemented with **PARTIAL** acceptance. The [implementation report](../architecture/checkout/PHASE_02B_IMPLEMENTATION_REPORT.md), [verification record](../architecture/checkout/PHASE_02B_VERIFICATION.json) and [Phase 03A handoff](../architecture/checkout/PHASE_03A_HANDOFF.md) cover guest/account forms, explicit saved-address operations, revision/unknown-outcome recovery and 200 focused passing tests plus synthetic browser journeys. Native zoom, human AT/device breadth, exact delayed-response/OS-background browser timing and production runtime remain open. Phase 01B stays PARTIAL. At the 02B checkpoint quotes/placement were not implemented; purchases and production drafts stay disabled. No 02B commit, push, deployment or persistent migration occurred. The pre-existing two-byte 02A report was preserved. Real coverage/provider, retention, existing Cart/Wishlist and all gates below remain open.

Checkout Phase 01B Storefront foundation is implemented with **PARTIAL** local acceptance. The [implementation and acceptance report](../architecture/checkout/PHASE_01B_IMPLEMENTATION_REPORT.md) records real guest/account Buy Now, Cart preservation, restoration, explicit adoption/rebind and isolated API evidence. Active synthetic confirmation/tracking fallbacks were removed. Browser interruption/race, human accessibility/device breadth, populated historical receipt and production-runtime acceptance remain open. Purchases and production drafts remain disabled. No commit, push or persistent migration/deployment occurred. Existing Cart release gates below remain open. Phase 01A backend evidence remains in its preserved report.

Shopping Cart Phase 08 production release is **BLOCKED**. The [release handoff](../architecture/cart/PHASE_08_RELEASE_HANDOFF.md) records the locally verified ingress fixes and the authorized recovery, ingress, policy and human acceptance gates.

Shopping Cart Phase 07 is **PARTIAL** locally and production remains **BLOCKED**. The [release-readiness report](../architecture/cart/PHASE_07_RELEASE_READINESS.md) records the Shopper Auth fix, isolated recovery evidence, and Phase 08 gates.

Shopping Cart Phase 04-C passed focused local integration closure. The [Phase 04-C evidence and Phase 07 handoff](../architecture/cart/PHASE_04B_STOREFRONT_INTEGRATION_REPORT.md#phase-04-c-focused-closure) records the Wishlist reconciliation fix, competing Move and replay evidence, and the remaining release gates. Production remains blocked.

Shopping Cart Phase 06 adds the Admin Cart Analytics report for committed changes and consented browser observations. See the [reporting contract](../domains/analytics/analytics-reporting-architecture.md#admin-cart-analytics-phase-06). Retention and rollout approvals remain open.

Shopping Cart Phase 05B integrates consented Storefront Bag observations with the existing ingestion path. See the [observation contract](../domains/analytics/analytics-reporting-architecture.md#consented-cart-observations-phase-05b) for Phase 06 reporting semantics and remaining policy decisions.

Shopping Cart Phase 05A adds a locally verified operational analytics projection and internal aggregate query. See the [Cart analytics contract](../domains/analytics/analytics-reporting-architecture.md#cart-operational-analytics-phase-05a) for the Phase 05B consent-aware observation handoff, Phase 06 reporting boundary, and open rollout policy. Phase 04-C acceptance remains open.

Shopping Cart Phase 04B integrates private Account Wishlist Add and Move, guest Add, shared recipient shopping and recommendation-to-PDP shopping through the existing Cart controller. Local acceptance is **PARTIAL** and production release is **BLOCKED**. See the [Storefront integration report](../architecture/cart/PHASE_04B_STOREFRONT_INTEGRATION_REPORT.md) for Phase 04-C priorities.

Shopping Cart Phase 04A implements atomic Account Wishlist Add and Move. Guest, shared and recommended product Adds use the existing exact Cart command. Local acceptance is **PARTIAL** and production release is **BLOCKED**. See the [implementation report and Phase 04B contract](../architecture/cart/PHASE_04A_IMPLEMENTATION_REPORT.md).

Shopping Cart Phase 03D.1 closed the reproduced guest-discovery deadlock and verified the combined Cart UI in Chromium. Local acceptance remains **PARTIAL** and production release is **BLOCKED**. See the [reliability closure report](../architecture/cart/PHASE_03D1_RELIABILITY_CLOSURE.md).

Shopping Cart Phase 03D local acceptance is **PARTIAL** and production release is **BLOCKED**. See the [targeted browser and recovery acceptance report](../architecture/cart/PHASE_03D_TARGETED_ACCEPTANCE.md) for native zoom, live recovery and the remaining human acceptance procedure.

Shopping Cart Phase 03-C local integrated acceptance is **PARTIAL** and production release is **BLOCKED**. See the [Phase 03-C acceptance report](../architecture/cart/PHASE_03C_INTEGRATED_ACCEPTANCE.md) for lifecycle fixes, browser and PostgreSQL evidence, and the remaining acceptance steps.

Shopping Cart Phase 03B implements the authenticated Bag and explicit guest merge review. Local integrated acceptance is **PARTIAL** and production release is **BLOCKED**. See the [Phase 03B report and verification priorities](../architecture/cart/PHASE_03B_STOREFRONT_IMPLEMENTATION.md).

Shopping Cart Phase 03A implements persistent account ownership, shared Cart operations, and explicit guest merge review and replay. Local backend acceptance is **PARTIAL** and production release is **BLOCKED**. See the [implementation report and Phase 03B contract](../architecture/cart/PHASE_03A_ACCOUNT_CART_IMPLEMENTATION.md).

Shopping Cart Phase 02-C local integrated acceptance is **PARTIAL** and production release is **BLOCKED**. See the [integrated acceptance report](../architecture/cart/PHASE_02C_INTEGRATED_ACCEPTANCE.md) and [Phase 03A Account Cart backend handoff](../architecture/cart/PHASE_03A_ACCOUNT_CART_HANDOFF.md). The focused Orders regression passed with the existing delivery-pricing fixture correction.

Shopping Cart Phase 02B is **PARTIAL**. The live guest drawer, full bag review,
PDP Add and semantic selection editor share the Cart controller. See the
[Phase 02B report](../architecture/cart/PHASE_02B_IMPLEMENTATION_REPORT.md)
for local evidence and pending accessibility, policy and release gates.

Shopping Cart Phase 02A is **PARTIAL**. Catalog configuration validation, coherent
Cart snapshots, and provisional coupon eligibility are implemented. See the
[continuation register](../architecture/cart/PHASE_02A_CONTINUATION.md) for the
current Phase 02B contract, verification and owner-policy gates.

Current owner assignment is **Shopping Cart Phase 01-C integrated acceptance**.
Local status is PARTIAL. Chrome native 200%/400% and exact historical evidence recovery
passed. Human AT, hardware and browser breadth remain open. The broad regression
has one existing Orders delivery pricing fixture failure. Production is BLOCKED on
persistent continuity/cutover, restore/revocation, real proxy/role and policy evidence.
See the [implementation report](../architecture/cart/PHASE_01C_IMPLEMENTATION_REPORT.md)
and [Phase 02A contract](../architecture/cart/PHASE_01C_PHASE02A_HANDOFF.md) before
a separate commerce assignment. Preserve previous Cart and Wishlist checkpoints below.

Current owner assignment: **Shopping Cart Phase01B-R frontend foundation**.
[Report](../architecture/cart/PHASE_01BR_IMPLEMENTATION_REPORT.md): atomic Clear,
deliberate session forgetting, unknown-intent continuity, reload-safe reset review,
bounded locks/queue/backoff, owner/PDP fencing, shared confirmations and measured
header/footer/populated-line reflow. Local acceptance remains **PARTIAL**:
AT/device/native zoom unperformed and an inherited fixed-output benchmark
accidentally regenerated the01A-R timing artifact; provenance/original samples
are recorded, original full plan bytes unavailable. Overall persistent cutover,
restore/proxy/role/privacy/account/commerce gates remain open. No commit/push/deploy,
package install, VPS or shared/production DB action. Read the current contract;
Phase02A is a separate assignment. Preserve all Wishlist gates/history below.


Current owner assignment: **Shopping Cart Phase01A-R backend reassessment**, locally
implemented and verified on the preserved dirty tree. [Report](../architecture/cart/PHASE_01AR_IMPLEMENTATION_REPORT.md):
atomic Clear, explicit cookie-only recovery, mandatory public UUID intent keys,
forward3215 integrity constraints, batch price/stock reads and obsolete legacy
receipt-path retirement.85 focused tests,5 real HTTPS Chrome protocol cases,
13 populated upgrades, targeted types/build/lint/architecture/history pass.
**Overall PARTIAL**: legacy persistent cutover/restore continuity is blocked;
representative load, production role/proxy/retention and frontend01B-R gates remain.
No commit/push/deploy/VPS or persistent DB operation. Read the Cart contract before
frontend01B-R; do not silently adopt old credentials. Preserved Wishlist progress
and its unresolved gates follow as history and remain valid.


The owner shifted work to the complete Storefront Wishlist system, including snapshot sharing. The [repository audit and implementation direction](areas/storefront-wishlist/audit-and-architecture.md) records decisions and open work. Guest and account Wishlist persistence, shared product-card/PDP hearts, header counts, a catalog-hydrated Wishlist page, durable guest merge, and the sharing backend are implemented locally. **Wishlist is not complete:** browser, staging, and remaining sharing-security acceptance gates remain open.

The prior Fit & Sizing implementation remains owner-review pending. The Customer 360 CRM production verdict remains **NO-GO**, with the customer-controlled identity challenge and other acceptance gates still open. Preserve that evidence and the untracked stockout-interest notes.

Wishlist Phase 02 adds reference-only guest persistence with a per-operation browser journal, a shared guest/account controller, authenticated API adapter, and an exact-version transactional merge with durable receipts. Phase 03B restored an isolated disposable PostgreSQL 18 runtime and passed focused migration, database, API, Worker, and Storefront checks. It added forward migration 3211 for receipt tombstones and repaired cross-organization share capability access. See `docs/architecture/wishlist/PHASE_03B_VERIFICATION_AND_SECURITY_CLOSURE_REPORT.md` for evidence and remaining gates. Phase 03 remains **partial**; staging migration status, proxy behavior, browser acceptance, key rotation, and catalog edge coverage are unverified. The ordinary persistent local PostgreSQL container was not restarted.

Phase 04 implemented and locally browser-tested the private Storefront Wishlist, including guest/account save, remove, undo, variant preference, owner switching, responsive layouts, and bounded 108-item account pagination. A PostgreSQL microsecond cursor defect was fixed with a focused regression test. See `docs/architecture/wishlist/PHASE_04_IMPLEMENTATION_REPORT.md`. Phase 04 remains **partial local acceptance** pending complete keyboard/screen-reader, real-media/desktop visual, and failure-mode browser journeys.

Owner review identified that the first functional Phase 04 page discarded the approved Wishlist visual design. The follow-up restored a populated design-lab specimen and refit the live Wishlist to its warm editorial desktop split and compact mobile cards. Mobile/tablet bottom navigation now opens a modal sliding Wishlist drawer; desktop keeps the full page. Browser checks confirmed phone/tablet/desktop presentation and Escape focus return. Real media and the remaining accessibility/failure journeys are still open.

Phase 05 implemented the sharing frontend across guest/account creation and management, explicit guest claim, and the public recipient Save One/All experience. Local browser verification covered ordinary guest/account creation, a 107-item account with cross-page selection, link recovery, rotation, expiry, revocation, claim, recipient saves, and a 320 px drawer. The recipient uses the shared editorial product card. See `docs/architecture/wishlist/PHASE_05_IMPLEMENTATION_REPORT.md`. Phase 05 remains **partial local acceptance**; real media, full accessibility, failure/legacy cases, account recipient/owner-switch/history pagination, catalog edge cases, and staging/security gates remain open. No staging deployment occurred. These gates remain open independently of the subsequently authorized Phase 06A backend assignment.

The owner explicitly authorized Phase 06A backend-only work. Transactional account/share outcome events, bounded outbox projection and retries, current/historical aggregate reports, Analytics-authorized Admin APIs, minimal consented ingestion, retention and operational counters are implemented and locally tested. See `docs/architecture/wishlist/PHASE_06A_BACKEND_IMPLEMENTATION_REPORT.md` and its metric dictionary for exact verification, API/Phase 06B handoff and limitations. Phase 06A production acceptance remains partial: privacy approval, staging/recovery, missing pre-existing generic upgrade cases and broader volume gates remain open. No frontend work or deployment occurred. Stop here; Phase 06B needs a separate assignment.

Phase07A executed local integrated acceptance on the preserved dirty06B implementation. The final focused run passed117 tests/23 files; fresh/populated upgrades, frontend/backend builds and targeted checks passed. Real browser evidence covers108-item pagination, guest/account recipient saves, authenticated Admin reports/tenant denial and transition,503 Retry, stale-filter/hash regressions, and all six responsive widths with valid media. Consent withdrawal, calendar/history display, request cancellation and mobile chrome were repaired. **Overall remains PARTIAL**, with full accessibility, browser failure/concurrency/lifecycle matrices, natural session TTL, provider-idempotent verification replay and versioned key rotation still open. See `docs/architecture/wishlist/PHASE_07A_LOCAL_ACCEPTANCE_REPORT.md` and its62-entry register. No commit, persistent migration, staging/production/VPS action, or Cart/Checkout edit occurred. Resume these local gates before separately authorized Phase07B execution.

Phase07A.1 added versioned recovery with a reader-first mode, retained keys, safe errors and atomic resumable re-encryption. Synthetic24 shares/24 receipts migrated; actual Worker kill/restart/concurrency/poison and two-API management limits passed. Chrome verified quota recovery, corrupt journal tolerance, explicit claim,23-row history, recover/rotate/revoke and session-expired/B isolation; Admin ownership wording and measured primary-action contrast were repaired. Final targeted141 tests/26 files, upgrades, both frontend/backend builds, types and focused lint passed. **Verdict remains PARTIAL**: Critical pending-account races, complete failure/storage/recipient/telemetry/accessibility and retention-interruption evidence remain open; strict email replay remains FAIL pending an explicit contract decision. Register:37 PASS/20 PARTIAL/1 FAIL/2 NOT VERIFIED/2 BLOCKED. See `docs/architecture/wishlist/PHASE_07A1_LOCAL_ACCEPTANCE_CLOSURE_REPORT.md` and `SHARE_RECOVERY_KEY_RUNBOOK.md`. No commit, persistent migration, staging/production/VPS action or Cart/Checkout source edit. Phase07B remains unauthorized and not ready for write-enabled execution.

Phase 03A backend component quotation is implemented with PARTIAL overall acceptance. See `docs/architecture/checkout/PHASE_03A_IMPLEMENTATION_REPORT.md` and `PHASE_03B_HANDOFF.md`: shared Cart/Buy Now evaluation, immutable snapshots/allocations, ownership/revisions, coherent PostgreSQL snapshots and explicit review/recovery; 211 focused tests/17 files pass. Tax/payment fees/final payable stay null and production purchases/drafts stay disabled. Preserve Phase 01B/02B PARTIAL, real coverage/provider/privacy/retention, broader fault/load/ingress/role and migration-history CRLF byte-check gates. No frontend, commit, push, persistent migration or deployment.
## Email module: work in progress

The production email audit is in `areas/notifications/email-audit-2026-12-19.md`.
Local changes address deployment defaults, security email policies, protected staff
verification delivery, controlled production test sends, and several Admin and
diagnostic issues. The work is not complete. Validate the remaining
configuration consistency, staff token lifecycle, delivery recovery, browser
workflows, and live acceptance before release. Migration 3252 can make existing
queued staff security emails eligible for delivery; inspect the production queue
and plan the effect before applying it. Preserve production data and verify other
VPS services around any deployment.

New staff verification requests store token hashes. The previous application
can still run against the new schema, but cannot confirm those new hashed tokens
after an image rollback; affected staff must request a new code after rollback.

Local follow-up prevents a disabled deployment from using the local email adapter,
protects team invitation recipients, and stops permanent or uncertain invitation
delivery attempts for operator review. Temporary failures retry with backoff.
The Admin invitation list reports delivery attention and retry states. Before
rolling back to an older Worker, inspect paused
invitations: the old code does not implement the same recovery safeguards.

Sender identity now follows organization email settings for new automatic,
account, and invitation messages, with deployment settings as fallback. Sender
details are saved for retry consistency. Migration 3254 adds nullable invitation
sender snapshots; it preserves existing rows and the previous release can read
the resulting schema. Review pending invitation attempts before any rollback,
because the previous Worker does not preserve the new retry behavior.
Outside production, the Resend adapter now restricts all email recipients to the
deployment allowlist, including ordinary customer messages and invitations.

Production release `571220cb99d839c297ca13bdcfc567aec6075411` is now running
with migrations 3252–3254 applied. Public smoke checks passed after an initial
startup timeout; the shared-service baseline remained unchanged. The queued
password-change email reached `DELIVERED`. A separate controlled test email
reached the approved Gmail inbox, and its provider delivery webhook was recorded.
The owner declined a fresh production backup. See the production guide for image
IDs and recovery. Other customer and commerce email journeys remain to be
verified individually before claiming complete module acceptance.

The Email Operations and Notifications Center review is in
`areas/notifications/email-notifications-workspace-review.md`. The Email
Operations heading and workspace descriptions have been clarified locally.
Local work now uses the correct policy fields, reports unavailable policies,
changes only the selected channel setting with capability checks and audit,
and shows preview failures instead of invented previews. The Notifications
channel view reports provider state more accurately and links to the SMS test
lab. Local order email versions support draft, preview, publish, restore and
shared rendering for automatic, manual and test messages, with immutable message
snapshots; migration 3255 and the prior three email migrations have upgrade
fixtures. Shopper and staff verification copy also supports owner-managed versions
while preserving the required link/code and warning. The legacy generic templates remain
separate. Remaining channel journeys, authenticated visual review and production
release are still open. Staff inbox preferences now distinguish optional and
required alerts, and history/inbox searches use server-side pagination. Review
invitation email now has protected payload storage, owner-managed wording, and
delivery under migration 3256. Review-response email and SMS and protected review-invitation
SMS are implemented locally with mock delivery; a real SMS provider is still needed. Shared
staff security email wording is owner-managed while event details and safety guidance remain
required. Selected Admin screens were checked locally at desktop and mobile widths. Older invitation
events may contain plaintext review tokens and need a target-specific recovery
and retention review. Release 97e14552 is deployed; the production preflight found
no old review invitation events and no orders. See the production release record
for verification and remaining live provider checks.

## Admin product draft conflicts

Workspace saves now distinguish storefront slug, SKU, barcode, and option
conflicts. The form keeps the draft open and offers a search across all product
statuses for slug and simple SKU conflicts. Archived products retain their
identifiers and can be restored from Products.

Browser drafts are scoped by workspace and operator and carry their save request
ID and original edit version. Discard checks the current browser snapshot before
clearing it. Workspace saves record a retry receipt in the same transaction as
the product, inventory, and optional Size & Fit changes. Ordinary edits preserve
inventory, shipping, and variant settings omitted by the form. Save Draft and
Publish to Store are separate actions, and the API checks publishing and sizing
assignment permissions separately. Release the API before the Admin and apply
the existing Sizing V2 migration before accepting workspace sizing writes.

## Sizing V2 redesign (`fc30c2e3`)

Replaced the legacy multi-layer Sizing V1 workflow with a single reusable
**Size Guide** concept (`sizing.guides` + immutable `sizing.guide_versions`,
migration `3274_sizing_v2_redesign`), documented in
[`docs/domains/sizing/sizing-architecture.md`](../domains/sizing/sizing-architecture.md)
and
[`docs/domains/sizing/sizing-product-blueprint.md`](../domains/sizing/sizing-product-blueprint.md).

Includes: Admin V2 pages (`Guides`, `Category Defaults`, `Needs Attention`,
Media Library diagram picker, contextual `How it works` sheet and tooltips),
Categories `expectsSizeGuide` end-to-end, Product Creator live size matching +
quick-fill presets + atomic workspace save, Product Details axis override,
Inventory `StockTable` `optionSummary`/mobile cards/`text-success` tokens/unit
permission gating, and Storefront PDP live stock hydration, `guideAxisId`
trigger matching, `SIZE_GUIDE_OPENED` analytics, accessible multi-section
`SizeGuideDialog`, `308` handle redirects, and UI Lab sample.

Automatic cleanup implemented: forward-only migration `3275_retire_legacy_sizing`
drops all 11 legacy Sizing V1 tables (including old test rows) and the legacy
`catalog.categories.default_size_guide_id` /
`catalog.product_option_values.size_definition_id` columns, and runtime code
(`catalog.ts`, `apps/api/src/routes/auth.ts`, `categories.seed.ts`,
`products.seed.ts`, `seed/runner.ts`) is decoupled from them.

Remaining gates: deploy `3274` + `3275` together with the updated API, Admin,
and Storefront images on `maevelle.bd`, and complete live desktop/mobile browser QA.
