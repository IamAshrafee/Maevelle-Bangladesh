# Maevelle Working Mode

This repository is currently in **solo, heavy-development mode**. The delivery
target is a complete, production-quality commerce and operations platform—not
an MVP, demo, prototype, or deliberately reduced first version. At the same
time, local data is disposable and release-process ceremony is not the current
priority. The former shared-VPS staging environment has been retired.
Persistent environments retain their data across ordinary deployments.

These instructions apply to every task unless the user explicitly asks for a
different level of rigor.

## Product scope authority

- Historical MVP, V1, phase, roadmap, "implement later," "deferred," and
  scoped-implementation labels are **not current product boundaries**.
- Historical documents remain useful for business reasoning, but they must not
  be used to omit a capability or force a thin implementation. The user's
  current request, this file, and current Product Completion V2 evidence supersede
  those old limits.
- Work may happen in any module the user selects. `current-focus.md` is a resume
  aid, not an instruction that forbids switching areas.
- Build complete vertical capabilities across schema, backend, API, Admin,
  Storefront, permissions, validation, operational states, and relevant
  cross-domain behavior.
- Large capabilities may be delivered in manageable increments, but an
  increment must not be presented as the completed feature when important
  workflows or surfaces are still missing.
- "Advanced as practical" means robust, extensible, maintainable, and complete
  for the real product. It does not mean adding speculative complexity with no
  credible product use.

## Evidence and continuity

- The repository, current Git state, source, tests, and runtime evidence outrank
  historical completion reports or chat context. Preserve and inspect dirty work;
  never reset, clean, stash, or discard useful interrupted work merely to simplify
  a task.
- Before selecting or resuming product work, read `docs/product-completion/`
  (especially `state.json` and `current-focus.md`) and verify important claims
  against current source and Git. Do not declare an area complete without current
  evidence for the applicable completion gate.
- Keep shared contracts, domain ownership, organization isolation, and capability
  authorization authoritative. Authentication establishes identity; it does not
  grant authorization. Do not bypass semantic operations for money, inventory,
  payments, refunds, costing, or other authoritative business state.
- Preserve deliberate transaction boundaries, idempotency, optimistic concurrency,
  audit, and outbox behavior when modifying affected workflows.

## Priorities

1. Prioritize complete working product behavior and real operator/customer
   workflows.
2. Replace or refactor prototype-quality foundations when they obstruct the
   feature being built; do not keep stacking new work into known monoliths.
3. Minimize ceremony, repetitive documentation, token usage, and long-running
   verification during ordinary implementation.
4. Do not confuse production-quality code with release ceremony: build the
   former now, and use the focused staging deployment and recovery controls
   needed for the existing development environment.

## Engineering standards

The detailed rules are in
[`docs/engineering-standards.md`](docs/engineering-standards.md). In every
backend and frontend task:

- organize code by domain and responsibility; avoid god files, giant route
  handlers, giant page components, and unrelated helpers in one module;
- keep transport, application/domain logic, persistence, and presentation
  responsibilities separated;
- reuse shared contracts, pagination, errors, authorization context, UI
  primitives, layouts, forms, tables, filters, and dialogs instead of copying
  feature-specific versions;
- use typed, predictable API success/error envelopes and server-side pagination
  for potentially growing collections;
- validate at system boundaries and keep domain invariants authoritative on the
  server;
- use the established Tailwind CSS and shadcn/component-primitives direction
  for UI work; always prefer existing shadcn UI components and the project's
  own shared components before creating feature-specific UI. Compose or extend
  those primitives when needed instead of rebuilding the same controls and
  interaction patterns. Do not add feature-specific raw vanilla CSS or grow
  monolithic global stylesheets;
- before creating a component, search the repository for an existing component
  that already serves the need. When a component or behavior has a credible use
  in more than one place, design it as a reusable component with a clear API and
  place it in the appropriate shared or domain-level component directory. Avoid
  duplicating markup, behavior, validation, and styling across features;
- keep implementation code in focused files organized by responsibility. Split
  substantial components, hooks, schemas, utilities, data-access code, and
  business logic into appropriately named files and directories so pages and
  modules remain easy to read and navigate. Avoid both large mixed-purpose files
  and excessive fragmentation into trivial files that make the code harder to
  follow;
- prefer React composition and explicit variants over boolean-prop-heavy
  components, keep client boundaries narrow, avoid async waterfalls, and avoid
  sending unused server data to client components;
- write developer-friendly names, types, structure, and concise comments that
  explain intent, invariants, tradeoffs, or non-obvious behavior; and
- improve touched legacy code enough that new work does not deepen its
  structural problems.

## Frontend experience and responsive design

- Treat responsive behavior as a core requirement for every frontend feature,
  not as optional polish. Design and implement each screen for mobile, tablet
  and iPad, and desktop layouts, including intermediate widths, content growth,
  and orientation changes.
- Treat mobile and touch use as the primary interaction context. Use comfortable
  touch targets and spacing, avoid hover-only actions, keep important actions
  reachable, support touch-friendly scrolling and controls, and ensure forms,
  dialogs, drawers, tables, menus, and navigation remain practical on small
  screens and on-screen keyboards.
- Plan the complete user workflow before implementing a frontend surface. Keep
  tasks clean, direct, predictable, and organized; use clear labels, sensible
  defaults, progressive disclosure, visible feedback, validation, loading and
  empty states, success outcomes, error recovery, and an obvious next step.
- Preserve the platform's full power without exposing its architectural
  complexity to users. Group advanced capabilities logically, reveal detail
  when it becomes relevant, and optimize common tasks for the fewest clear
  decisions and interactions without hiding necessary controls.
- Put the primary action for creating a resource on its main listing or
  workspace page. Use a dialog, sheet, or similarly focused overlay for short
  and simple forms; use a dedicated page for long, multi-section, or complex
  forms. After a successful creation, return the user to the relevant main page
  or detail context with clear confirmation and refreshed data.
- Reuse the same form fields, validation, layout, and interaction patterns for
  creating and editing the same resource. Share the underlying form component
  and vary only the mode, initial values, permissions, labels, and submit action
  needed by the workflow so both experiences stay familiar and consistent.
- Choose overlays and full pages based on task complexity and device usability.
  Dialogs that work on desktop must adapt appropriately for mobile, such as a
  full-screen dialog, sheet, or dedicated route when space, scrolling, keyboard
  use, or recovery would otherwise be difficult.

### Zero-Flicker Dynamic Text & Numeric Updates

- Never wrap inline text, prices, totals, stock badges, SKUs, or rapidly tapped
  stepper values in `AnimatePresence` + `key={value}` (causes doubling/ghosting
  and flicker). Update dynamic text directly in place as a single node.
- Never put Motion `layout` (scale FLIP) on elements containing dynamic text;
  use `layout="position"` only on structural containers where sibling
  repositioning is required.
- Always apply `tabular-nums` and stable width (`min-w-[...ch]`) to dynamic
  counters, badges, steppers, and currency values so digit changes never nudge
  adjacent controls.
- Never flash skeletons or re-animate numbers when optimistic mutations
  reconcile with server responses; keep already-rendered values visible in place
  (using a restrained opacity settle only if pending state must be indicated).

## Admin Portal visual system and styling architecture

The Admin Portal styling architecture is standardized on **Tailwind CSS v4** and
**shadcn/Base UI component primitives**. Follow these strict visual-system rules
in all frontend work across `apps/admin`:

- **Authoritative Semantic Tokens:** Never scatter literal color values or
  arbitrary hex codes for standard UI elements. Use semantic theme tokens:
  - Base canvas: `bg-background` (`#f8fafc` light, `#090d16` dark).
  - Surfaces & cards: `bg-card` (`#ffffff` light, `#111827` dark).
  - Borders: `border-border` (`#e2e8f0` light, `#1e293b` dark).
  - Primary brand action: `bg-primary` (Maevelle Electric Teal `#0d9488` light,
    `#14b8a6` dark) with `hover:bg-primary-hover` and `bg-primary-subtle`.
  - Secondary/neutral: `bg-secondary text-secondary-foreground`, `bg-muted`.
  - Semantic business statuses: `bg-success` (`#16a34a`), `bg-warning` (`#d97706`),
    `bg-destructive` (`#dc2626`), and `bg-info` (`#2563eb`). Never confuse brand
    teal with a business status.
- **Zero-Tolerance Quality Rules:**
  - **No `transition: all`:** Never use `transition: all` or `transition-all`.
    Always specify explicit animated properties (e.g. `transition-colors`,
    `transition-opacity`) with short 120–150ms durations.
  - **No routine `!important`:** Do not use `!important` to force specificity.
    Component variants and utility composition solve visual priority cleanly.
    `!important` is only permitted inside `@media (prefers-reduced-motion: reduce)`.
  - **No page-specific CSS in `globals.css`:** Never declare module or workspace
    styling (e.g. `.orders-workspace`, `.catalog-grid`) in `globals.css`.
    `globals.css` is restricted to core Tailwind imports, theme tokens, and
    minimal base normalization.
  - **No ancestor styling hacks:** Do not style components via broad parent
    selectors like `.admin-content button` or `.admin-content table`. Styling
    belongs directly on the reusable component primitive.
  - **No recursive font variables:** Typography uses Inter Variable via Next.js
    `next/font` with `variable: '--font-inter'` mapped to `--font-sans`. Never
    declare `--font-sans: var(--font-sans)`.
- **Authoritative Primitives:**
  - **Buttons:** Use `<Button>` from `@/components/ui/button` with standard
    variants (`default`, `secondary`, `outline`, `ghost`, `destructive`, `glass`)
    and standardized heights (32px `sm`, 36px `default`, 40px `lg`).
  - **Forms:** Use `<Input>`, `<NativeSelect>`, and `<Textarea>` from
    `@/components/ui/`. Standard height is `h-9` (36px) with `bg-card`.
  - **Tables:** Use `<Table>` from `@/components/ui/table` supporting density
    (`compact` for high-volume inventory/finance, `comfortable` for orders)
    and right-aligned `tabular-nums`.
  - **Status Badges:** Use `<StatusBadge>` from `@/components/status-badge`
    for consistent semantic indicators across orders, fulfillments, reviews,
    inventory, and payments.
  - **Page Structure:** Build screens using the structural primitives in
    `@/components/ui/page-shell`: `<AdminPage>`, `<PageHeader>`, `<PageTitle>`,
    `<PageDescription>`, `<PageActions>`, `<PageSection>`, `<PagePanel>`,
    `<EmptyState>`, `<ErrorState>`, and `<LoadingState>`.
- **Typography & Numeric Displays:** Standard UI font is Inter. All monetary
  figures (BDT amounts), SKUs, order IDs, inventory counts, dates, and metric
  values must use `tabular-nums font-mono` to prevent horizontal jitter.
- **Elevation & Liquid Glass:**
  - **Three-tier elevation:** Level 1 Flat (border-first, no shadow), Level 2
    Raised (`shadow-2xs border border-border` for KPI metric cards), Level 3
    Floating (`shadow-md` / `shadow-lg` for command palettes and modal dialogs).
  - **Restrained Glass:** Translucent frosted glass (`bg-background/85 backdrop-blur-md`)
    is reserved strictly for sticky chrome (topbar, mobile drawer) and floating
    overlays. Never place backdrop filters on tables, scrolling lists, or forms.
- **Design System Showcase:** Inspect and verify all tokens, typography,
  buttons, tables, and dark theme behavior at the development-only lab route:
  `/admin/design-system`.

## Email system engineering rules

All transactional, auth, security, review, and team-invitation emails must follow
these invariants (enforced automatically by
`packages/database/src/email-architecture-guardrails.test.ts`):

- **Design System & Rendering:** Render every email through
  `@maevelle/database/email-ui` (`renderEmailDocument`). Zero bare HTML
  fragments, zero `<pre>` email wrappers, and zero hardcoded off-palette hex
  colors outside `packages/database/src/email-ui/tokens.ts`. Keep light-mode
  tokens locked to `apps/storefront/styles/theme.css`. Every email must ship
  dark-mode CSS (`@media (prefers-color-scheme:dark)` + `[data-ogsc]`/`[data-ogsb]`),
  responsive mobile rules, a hidden preheader, plain-text parity, and stay well
  under Gmail's 102 KB clipping cap (target `< 55 KB`).
- **Localization & Escaping:** Format all currency via `formatEmailMoney`
  (`@maevelle/contracts#presentMoney`) and all timestamps via
  `formatEmailDateTime` (`Asia/Dhaka` default). Pass untrusted/operator strings
  only through `SafeHtml`-escaping primitives and sanitize all URLs with
  `sanitizeEmailUrl` / `sanitizeEmailImageUrl`.
- **Security & Secret Hygiene:** Keep auth links, OTP/verification codes,
  review tokens, and invitation tokens encrypted at rest, redacted in persisted
  `rendered_html`/`rendered_body` snapshots, decrypted strictly at send time,
  and deleted on send or expiry. Keep the Admin preview iframe strictly
  `sandbox=""` (never `allow-scripts` or `allow-same-origin`). Never hardcode
  personal email addresses as code, config, or UI fallbacks.
- **Deliverability & Reliability:** Never send email synchronously inside
  checkout or API mutations; enqueue via transactional outbox / DB queue with
  `FOR UPDATE SKIP LOCKED`, deterministic idempotency keys, Resend
  `idempotencyKey`, and `UNKNOWN_PROVIDER_OUTCOME` protection. Route all Resend
  sends through the shared rate limiter (`EMAIL_RESEND_MAX_REQUESTS_PER_SECOND`)
  respecting `Retry-After`. Attach RFC 8058 `List-Unsubscribe` /
  `List-Unsubscribe-Post` headers and scanner-safe `GET` + `POST` confirmation
  only to optional/retention/marketing customer emails—never to mandatory
  order, auth, or security mail. Keep `notifications.provider_events` cleanup
  bounded per worker tick.
- **Shared QA Helpers:** Keep preheader extraction, UTF-8 byte measurement,
  Gmail 102 KB thresholds, and QA warnings centralized in `@maevelle/contracts`
  (`packages/contracts/src/email-qa.ts`) so API and Admin never drift.

## Traffic security

- Keep ordinary browsing and raw HTTP traffic out of synchronous security
  writes. Register new abuse limits under a stable route policy and use
  verified client IPs plus server-validated account or session identities for
  sensitive actions. Keep quota outages independent of business transactions.
- Use the shared honeypot on suitable public forms, check it before durable side
  effects, and retain only sanitized anomaly data. Scope challenges to sensitive
  mutations and verify provider tokens on the server.
- Keep forwarding headers under the production ingress trust boundary. Preserve
  CSP compatibility with the actual Storefront and Admin dependencies and verify
  staff recovery, checkout, webhooks, and media before tightening enforcement.

## Dependencies and framework changes

- Before installing, replacing, upgrading, or configuring a dependency or
  framework, browse its current **official documentation**, release notes, and
  migration guide. Use primary sources rather than remembered or third-party
  setup instructions.
- Prefer the latest stable release compatible with the project. "Stable" is the
  requirement; it does not have to be the LTS line.
- Do not use alpha, beta, canary, release-candidate, or deprecated releases
  unless the user explicitly approves a concrete reason.
- Check runtime, peer-dependency, framework, and breaking-change compatibility
  before modifying package files, then use the official installation command
  and perform a focused verification.

## Database and schema changes

- Preserve internal primary keys and existing external identifiers. For major
  human-facing business entities, use an immutable, organization-scoped display
  reference with database-enforced uniqueness and collision handling. Existing
  legal or accounting document sequences remain authoritative. A display
  reference is never an authorization credential. Preserve legacy lookup and
  links, and verify tenant isolation and ownership on every access path.
- Use a **migration-first, reset-friendly** workflow. Every normal schema
  change gets a new, version-controlled Kysely migration. Never silently edit
  a migration already applied in staging or another persistent environment.
- Preserve staging data during ordinary migration and deployment. Breaking
  changes are allowed; plan data transformations and the compatible
  API/Worker/Admin/Storefront deployment order explicitly.
- Keep fresh installation reproducible from migrations and test both an empty
  database and an upgrade from a prior release schema in CI. Deliberately
  rebaselining migration history requires a recorded plan for every affected
  environment and an intentional rebuild.
- Local data may be discarded deliberately, but `docker compose down --volumes`
  is destructive and must be scoped to the local Compose project. Container
  recreation without `--volumes` preserves its PostgreSQL volume.
- Staging reset is a separate, manually authorized operation guarded by target
  host, database, environment, and explicit confirmation. Back up first,
  preserve diagnostics, rebuild from migrations, then provision the initial
  organization/Owner and reproducible synthetic seed data. Never make reset
  an automatic consequence of a push or migration.
- Application image rollback does not reverse database migrations. Before a
  schema change, identify the last release compatible with the resulting
  schema and a forward-repair or verified backup/restore path.

## Deployment

- For requests such as "deploy" or "deploy all the changes", start with the
  [production release procedure](infrastructure/production/README.md#routine-production-release).
  The production target is `maevelle.bd` on the existing shared VPS. A request
  to plan or discuss a deployment calls for a review in the repo. An explicit
  request to deploy authorizes a routine Maevelle release within the requested
  scope. Verify the live release and Git state before choosing what to ship.
- Production deployment needs a reviewed host, routing, and release plan. The
  [staging archive](docs/historical/staging/README.md) documents the retired VPS
  environment. CircleCI validates Checkout and application images.
- Reuse existing validation, Dockerfiles, and release tooling. Identify each
  deployed release by full commit SHA and immutable image digests. Record the
  deployed manifest and last compatible release. Deploy only affected services
  when compatibility allows, and keep PostgreSQL and media storage persistent.
- Run migrations once as a controlled deployment job, never concurrently in
  API or Worker startup. Stop on failed preflight, migration, service health,
  or smoke checks and retain logs and current/previous release metadata.
- Keep Maevelle's host user, units, networks, volumes, and gateway isolated from
  other VPS applications. Routine deployment must not update the host OS,
  shared Nginx, unrelated containers, or unrelated applications. Do not expose
  PostgreSQL or internal service ports publicly.
- Keep deployment credentials and provider secrets outside Git and logs. Validate
  public HTTPS origin, auth trust/cookies/callbacks, Storefront URLs, and Next.js
  `/admin` routing together before enabling a deployment hostname.
- Verify deployment with migration status, service status and logs, API health,
  and focused browser smoke checks. Record release SHA/digests, schema state,
  verification outcome, and any operator action in the deployment log. A
  passing CI build alone does not establish a successful VPS deployment.

## Verification

- Local browser, screenshot, and UI verification are allowed when useful and
  tooling is available. Never use production credentials or mutate production
  or other live external systems without explicit user authorization. Record an
  unavailable tool or unperformed visual check honestly; owner visual and
  operational judgment remains a distinct review gate where applicable.
- Use the narrowest useful verification for the files and behavior changed.
- Prefer focused typechecking, focused tests, or a targeted API/manual workflow.
- Do not run the full test suite, all-package build, complete acceptance suite,
  backup drill, staging smoke suite, or release-readiness checks after every
  ordinary implementation task or checkpoint. Run relevant deployment checks
  when publishing a staging release.
- Run broad verification only when the user requests it, at a meaningful area
  closure/release checkpoint, or when a cross-cutting/high-risk change makes it
  necessary.
- Do not add large test matrices for ordinary scaffolding. Add focused tests
  where they efficiently protect important business rules, authorization,
  money, inventory, or destructive behavior.
- Never claim a check passed unless it was actually run.

## Documentation and tracking

- Update documentation when behavior, a public contract, or the next resume
  point materially changes.
- Keep progress notes concise. Do not expand historical architecture,
  verification evidence, or release documentation at every implementation
  checkpoint.
- Architecture documents describe the intended product; they do not require
  production-grade implementation ceremony during this development phase.
- Treat historical MVP/scope/phase/deferred wording as context only. Do not
  propagate it into new plans or code unless the user intentionally restores
  that boundary.

## Quality floor

Speed does not mean knowingly leaving broken builds, obvious security issues,
tenant-isolation failures, corrupt accounting/inventory behavior, or destructive
commands without warning. Address these risks proportionally and explain when
they require broader work.

## When this mode ends

Revisit this solo-development policy when another developer depends on the
migration history or beta/release preparation begins. Staging already requires
forward-only migration discipline and deliberate recovery, independent of
production-launch ceremony.

## Business display references

- Preserve internal primary and foreign keys. For order, customer, product, payment and refund display references, use the existing database allocator, entity prefix and seven-character suffix from `BCDFGHJKMNPQRTVWXY346789`; enforce organization-scoped uniqueness and bounded collision retries.
- References are not credentials. Preserve authorization and tenant isolation, existing business numbers, provider references and historical message snapshots. Do not reintroduce retired 12-character display references. Coordinate migrations and application releases as described in `docs/product-completion/business-document-numbers.md`.
