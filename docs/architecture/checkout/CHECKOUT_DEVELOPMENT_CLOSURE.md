# Checkout development closure

**CHECKOUT MVP DEVELOPMENT: COMPLETE**

This closes the defined coding scope. Public purchasing, live payment collection, cash-waiver activation and marketing exports remain disabled pending their separate approvals. This closure does not record a release or deployment decision.

## Core flow

- Guest and signed-in shoppers can start from a product or an eligible Cart. The server owns delivery eligibility and charges, quote acknowledgement, payment eligibility and the exact final payable.
- Placement binds the accepted terms to one Order and one unpaid obligation. Inventory reservation, promotion redemption, Cart conversion, audit and outbox effects use the existing atomic transaction. Reusing the exact request and key recovers the committed receipt.
- COD and eligible manual-wallet flows use the existing payment methods and destination controls. Wallet instructions and claim submission require an authorized method, exact destination revision, operating policy and current Order eligibility. A claim remains separate from a verified receipt. Existing Admin Order, payment review and refund protections stay in force.
- Confirmation, payment status and exact-key recovery remain available to the original authorized account or guest after new purchasing is paused or its policy is removed. Existing guest grant duration and private request protections apply.
- Admin Settings → Checkout uses the existing organization switch with an audit reason. An Owner can pause new orders. Resume requires an active server-side business policy scoped to that organization.

## Critical fixes

Replaced the unconditional production policy block with a fail-closed, operator-configured policy path. The Storefront obtains configured methods from the API and the placement transaction rechecks the actual delivery tariff, payment setup and final terms. Purchase gating now leaves private Order recovery routes available under their existing authority. Synthetic placement composition is limited to test runtime and cannot be selected over HTTP.

## Focused verification

- API, Storefront and backend build type checks passed. The Storefront production build passed. Changed-file ESLint, formatting and whitespace checks passed.
- A filtered run passed 18 tests. It covered synthetic HTTP placement and same-key recovery with purchasing disabled, rejection of changed terms and unauthorized reads, all four guest/account and Cart/Buy Now combinations at the PostgreSQL domain layer, and existing wallet claim and Admin receipt flows. The HTTP fixture verified one Order, one obligation and zero payment receipts after replay.
- A follow-up run passed 10 tests, including scoped Owner pause/resume and Storefront placement contracts and rendering. The Admin project type check stopped at a concurrent syntax error in `delivery-pricing-workspace.tsx`. No browser or manual acceptance was run for this closure.

## Deferred

Automated cross-device guest recovery, posted/remitted COD correction automation, complex invoice and line-level adjustment engines, additional financial reporting, large-scale Catalog price migration, repository-wide formatting cleanup, new deployment infrastructure, and additional analytics or optimization are outside this closure. Existing security, correction and refund restrictions apply to those workflows.

## External approval and release

Keep `CHECKOUT_PURCHASE_POLICY` unset until separately authorized. Its server-only JSON schema is in [the API policy module](../../../apps/api/src/routes/checkout-commerce.ts). Supply the real organization UUID and Storefront code, approved version and time window, business and invoice references, exact or half-up whole-taka mode, and the approved tax treatment. The supported tax modes are included, no separate charge, or a single approved rate on the explicit net base. A mixed or otherwise unsupported tax policy requires a separately reviewed implementation before enabling that scope.

Supply approved tariff IDs and revisions with allowed methods. COD requires its own approval reference. Each manual wallet requires its provider approval reference, destination UUID and revision, and operating policy UUID. The existing receiving-account and transfer-action eligibility rules still apply. Exclude any method or delivery area without real approval and compatibility evidence.

Use **Admin → Payments → Payment setup → Methods and wallets** to manage receiving accounts and see which methods Checkout can offer. Set the customer payment window and staff review window under **Wallet deadlines**. Use **Admin → Settings → Checkout** to pause or resume new orders. Disabling a wallet also stops customer-facing transfer instructions and claim submission for outstanding orders using that method. Staff can still review previously submitted claims in Admin. After changing a winning delivery rate, update its approved revision in the API policy before relying on the new rate at Checkout.

Record cash collected from customers in **Payments → To review → Cash on delivery**. Reconcile money paid to Maevelle by the courier in **Finance → Accounts → COD settlements**.

Payment setup shows which delivery areas each configured method covers. Operators with receiving account access can also see the masked wallet number and the active payment and review windows. Wallet claim review uses the Finance account recorded with the order's original receiving instructions. If that account is unavailable, Finance needs to resolve the account before the claim can be verified.

### Initial Maevelle settings

Owner decision, 2026-11-12. Deliver within Bangladesh. Charge ৳60 inside Dhaka city and ৳100 elsewhere in Bangladesh. Use whole-taka `HALF_UP` rounding on the final total. Use `NOT_CHARGED` for the initial Checkout tax setting so Checkout adds no separate tax. Retain tax calculation support for future configuration and confirm the accounting and invoice treatment before collecting live orders.

Prepare COD and manual bKash and Nagad. In Admin Payments → Receiving Destinations, use **Set up bKash** or **Set up Nagad** to prefill the instructions. Enter the approved receiving number and recipient name and select its BDT Finance wallet. The draft requires independent review before it can be used. Use a provider-approved account and receiving action. Keep ordinary personal accounts out of live Checkout. Nagad activation requires provider verification and an update to the current approval rule. After placement, the shopper submits the transaction ID. Staff compare the ID, destination and amount with the provider record before confirming receipt.

Migration `3227_checkout_delivery_areas` supplies the two Checkout area references. A full address dataset is unnecessary. In Admin Orders → Delivery Pricing, edit the existing nationwide Bangladesh rule to ৳100 with **Accept orders in this area**. Use the Dhaka preset to save the ৳60 **Inside Dhaka City** rate. Verify that each is the winning active rule in its scope. Checkout reads these rates as estimates and rechecks the payable before placement. For a different charge on an already placed Order, the current system requires a separate correction workflow. Admin tariff edits affect new terms only. Update the approved tariff revision in the protected API policy when the active rule changes.

Add the approved policy to the API's protected staging environment, with these fields:

| Area | Policy fields |
| --- | --- |
| Store and approval | `organizationId`, `storefrontOrganizationCode`, `version`, `effectiveFrom`, `expiresAt`, and `approval` with `scope: BUSINESS`, `reference`, `approvedBy`, and `approvedAt`. |
| Payable and invoice | `rounding`, `invoiceTreatmentReference`, and `tax` with `mode` and `approvalReference`. Additional tax also requires `basisPoints` and `base`. |
| Delivery | `deliveryRules` with exact tariff `id`, `revision`, `approvalReference` and allowed `methods` per entry. |
| Payment | `codApprovalReference` and the approved `bKash` entry with `approvalReference`, `destinationId`, `destinationRevision` and `operatingPolicyId`. Omit `nagad` for the initial release. |

Before activation, verify the Storefront tenant and HTTPS origin, approved delivery coverage, live wallet destination restrictions, and the shopper email setup for account verification. Admin Settings and Storefront availability require current configured payment and delivery. Final terms independently recheck the delivery address, payment settings and scope. The preview environment flags are retired from the regular app. Use the local fixture below for the customer-facing review before authorizing staging.

Tax/accounting and invoice decisions, provider and courier qualification, the approved source candidate and Linux validation, publication, staging checks and deployment remain separate. Follow the [Gate 0 decision matrix](PHASE_09_RELEASE_READINESS_REGISTER.md#phase-09b-gate-0-decision-matrix) and [authorization checklist](PHASE_09B0_AUTHORIZATION_CHECKLIST.md). No persistent migration or live configuration change was performed.

## Manual local Checkout

Stop your regular Next.js dev sessions before starting the fixture frontends because they share the app build directories. Keep Docker running. Run `pnpm db:up` and then `pnpm checkout:manual` from the repository root. In a second terminal run `pnpm checkout:manual:frontends`. The fixture prints the exact product link and credentials. Use the printed `127.0.0.1` URLs so normal `localhost` cookies stay separate.

Use Buy Now or add the product to your bag and use Checkout. Sign in with the printed shopper account for the account flow, or use a fresh private browser window for the guest flow. Choose **Inside Dhaka City** or **Nationwide (outside Dhaka City)**, use a synthetic address and phone such as `01700000000`, acknowledge the quote, choose COD and accept the final terms. One item is ৳100 with ৳60 or ৳100 delivery. Open [fixture Admin Orders](http://127.0.0.1:3101/admin/orders) with the printed Owner account to inspect the committed Order and unpaid obligation.

Stop both terminals with Ctrl+C when finished. The API fixture removes only its own random test database on graceful shutdown. Run `pnpm checkout:manual --check` for an API-only smoke that exercises both sign-ins, guest COD placement, confirmation and Admin Order lookup. This fixture has no live payment or notification adapters.
