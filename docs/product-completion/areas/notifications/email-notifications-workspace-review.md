# Email and Notifications workspace review

This review is based on current source, not a new live production audit. The
production email test and deployment evidence are in the production guide.

## Local work in progress

The rule controls now use the actual API fields, report loading failures, and
change the channel switch without overwriting the automatic or manual flags.
Template previews report errors and use the selected sample or order; channel
and sender labels no longer present assumptions as delivery evidence. The SMS
card links to the existing test lab. These changes were deployed in release
`97e14552daa8b0630f1abfeaa564bd2d932bc016`; see the production guide for checks.

Local migration 3255 introduces versioned plain-text copy for the seven order
email templates. The trusted layout remains code-defined. Draft preview,
publishing and restoring a prior version use the same renderer as automatic,
manual and test messages; existing messages retain their saved content.
Shopper and staff verification templates also support owner-managed versions;
the link/code and safety warning stay mandatory and queued messages keep their
selected copy. The separate generic notification-template records remain
visible but do not control these emails. Other staff security notices, such as
password and access changes, use a shared owner-managed email layout while retaining
the event-specific subject, details, and mandatory safety notice. Security notices
cannot be redirected by a test-recipient override. History search queries the full
server-side collection.

Staff inbox preferences now expose only supported in-app alerts and use the
actual required/optional policy. Optional staff alerts honor the recipient's
setting; required alerts remain required. Inbox and recovery searches and
filters run before pagination. Notification details use the current customer
contact tables, shopper account contact visibility follows the sensitive-data
capability, and recovery actions report errors and refresh their parent view.
Local migration 3256 adds protected review-invitation payloads. The owner can
draft, preview, publish and restore review invitation wording; the link and
safety notice remain mandatory, and queued messages keep their chosen version.
Invitations are created only after confirmed delivery and the configured delay. Review tokens
and outbox events are created together; the token is encrypted separately,
delivered only to the intended address or phone and removed after the selected
channels finish or the invitation expires. The worker checks channel settings and
customer preferences. Legacy
review events without a protected payload are not sent automatically. Older
outbox records may already contain plaintext review tokens; inspect the target
environment and agree on their recovery and retention before rollout. Public,
approved reviews can trigger a review-response email and SMS, with one message per
channel for each review; queued messages are cancelled if the review is hidden.
Review SMS uses protected links for invitations and never stores the link in
message history. Review messages cannot be sent manually from the test lab.

Once this release is active, the worker can create invitations for previously
delivered eligible orders. Before rollout, inspect the eligible backlog, email
policy, customer preferences, provider readiness, and legacy review tokens;
decide which existing orders should receive invitations. No real review
invitation was sent during this local work.

The migrations were applied to the isolated local test database and the repository
upgrade test passed through 54 post-baseline migrations. Focused local tests
passed using mock SMS delivery. Local authenticated browser checks covered the
email template editor, staff notice preview and publishing, notification
preferences, and SMS templates, including selected screens at mobile width.
These checks used synthetic data; broader device and production acceptance remain
open. SMS still needs a real provider to be selected and integrated before live
SMS can be enabled.

Production applied migrations 3255 and 3256 once before starting the updated
API and Worker. Older application images can read the additive schema, but they
ignore published custom order copy when creating new messages. A rollback to
an older Worker therefore sends built-in order copy for newly created messages and
may render queued security emails with built-in copy. Already queued order emails
retain their saved rendered content. Preserve the
database and media volumes, verify other services, and record the actual release
and health checks. Older workers also create review invitation events with
plaintext tokens and cannot deliver the new protected invitations; disable that
job or restore a compatible worker during rollback. Production migration and
verification details are recorded in the production guide.

## Intended distinction

- Notifications Center: staff inbox, personal alert preferences, and a
  cross-channel view of events and delivery history.
- Email Operations: email-specific activity, templates, test sends, delivery
  policies, suppressions, diagnostics, and sending configuration.
- SMS Operations: the corresponding SMS-specific controls. Channel-specific
  controls should have a clear owner and link from the cross-channel view.

The workspace may be named Email Operations, but its current implementation
does not establish a complete marketing or newsletter system. Do not imply that
campaigns, audience consent, subscriptions, or unsubscribe workflows exist.

## Original findings

The findings below describe the initial audit. See “Local work in progress” for
what has changed and what remains open.

1. **High — notification rule controls may misrepresent and alter settings.**
   `notification-rules-tab.tsx` expects camelCase policy fields, while the Email
   and SMS policy APIs return snake_case. Failed policy reads are silently
   replaced by empty lists. Its switches also overwrite automatic and manual
   flags together. Confirm actual behavior with focused tests, then use the
   authoritative contracts, show failures, preserve independent settings, and
   enforce capabilities and server-side invariants. Avoid relying on these
   cross-channel switches until repaired.
2. **High — there are two different template systems.** Email Operations previews
   code-defined order templates from `email-templates.ts`; order delivery renders
   those code-defined templates. Notifications Center has a static catalog and
   can create a separate database template. Creation does not prove that an
   order email will use that template, and the static catalog does not display
   newly created organization templates. Design one clear authoring, preview,
   publish, version and delivery path before exposing editing as complete.
3. **High — some previews can look successful when they are not authoritative.**
   The Notifications template screen substitutes a generic description after a
   preview error and uses a mock preview for in-app alerts. Its template list
   and variables are hard-coded. Display real errors and source data; clearly
   identify sample data and unsupported previews.
4. **High — delivery status must remain truthful across screens.** The
   Notifications channel page labels configured credentials “Operational” and
   reports test sends as dispatched when the API queues them. It also uses a
   hard-coded fallback reply address. Reuse channel diagnostics and show
   configured, queued, accepted, delivered, failed and unknown as distinct states.
5. **Medium — email activity is not every email workflow.** Team invitations
   have their own invitation and attempt records rather than normal notification
   records. Account/security email paths also need to be reviewed alongside
   order templates. Provide clear links or a unified, permission-safe view so
   operators can find the relevant delivery without exposing verification links.
6. **Medium — duplicated rules, channel cards, tests and history create unclear
   ownership.** Cross-channel screens and Email/SMS Operations overlap. Audit
   each action and shared data contract, keep one authoritative editing workflow,
   and provide direct links and appropriate permissions in the other views.
7. **Medium — scope, event coverage and recovery need verification.** Review
   each customer and staff email trigger, template, preference, suppression,
   provider webhook, retry, unknown outcome and test-send path. The successful
   production test proves one sample order email and webhook, not every journey.
   Check mobile, keyboard, empty, loading, permission and error states.

## Recommended sequence

Repair misleading rule and preview behavior first. Agree on the workspace
boundaries and authoritative template model, then implement the complete
template lifecycle and channel-specific views without bypassing notification
policies or exposing security tokens. Finally test representative account,
order, refund, staff and failure workflows locally and plan a controlled
production release. Keep marketing/campaign requirements explicit before
designing those capabilities.
