# Meta Messenger & Instagram Integration Runbook (10-Phase Audit)

This runbook covers the database migrations, Meta App Dashboard settings, permissions, anti-ban guardrails, and smoke-test checklist introduced across the 10-phase Facebook Messenger audit (with Instagram parity).

## 1. Migrations & Rollback Compatibility

Run migrations once via controlled deployment job (`pnpm db:migrate`), never concurrently on API/Worker startup:

| Migration | Purpose | Rollback compatibility |
|---|---|---|
| `3280_meta_token_and_compliance` | Token lifecycle columns on `messaging.facebook_connection_state` + `messaging.meta_compliance_requests` table | Additive only; prior release runs safely. |
| `3281_meta_policy_and_rate_limits` | Policy status (`CLEAR`/`WARNING`/`BLOCKED`), cooldown (`rate_limited_until`), usage headers, `last_error_subcode` | Additive only; prior release runs safely. |
| `3282_messaging_schema_and_indexes` | `facebook_sync_jobs.cursor` `text` → `jsonb`, `max_errors`, attachment download retry columns, worker/lease/quarantine indexes | Column type change on `facebook_sync_jobs.cursor`; deploy updated Worker alongside migration. |
| `3283_meta_attachment_cache` | `messaging.meta_attachment_cache` + partial retry index on `messaging.message_attachments` | Additive only; prior release runs safely. |

## 2. Environment Variables

- Required (existing): `META_APP_ID`, `META_APP_SECRET`, `META_GRAPH_API_VERSION` (`v26.0`), `META_WEBHOOK_VERIFY_TOKEN`, `META_OAUTH_CALLBACK_URL`.
- New (optional, fail-closed):
  - `META_HUMAN_AGENT_ENABLED=false` — **Keep `false`** until Meta App Review approves the `Human Agent` feature. Only human staff replies within 7 days of the last customer message use `MESSAGE_TAG: HUMAN_AGENT`.
- Verify `META_GRAPH_API_VERSION` against your Meta App Dashboard active version lifecycle before production cutover.

## 3. Meta App Dashboard URLs to Register

Assuming public API origin (same host/path routing as `META_OAUTH_CALLBACK_URL`):

- **Webhook Callback (Messenger):** `https://<api-origin>/webhooks/meta/messenger`
- **Webhook Callback (Instagram):** `https://<api-origin>/webhooks/meta/instagram`
- **OAuth Redirect URI (Messenger):** `META_OAUTH_CALLBACK_URL` (`/integrations/messaging/facebook/oauth/callback`)
- **OAuth Redirect URI (Instagram):** `INSTAGRAM_OAUTH_CALLBACK_URL` (`/integrations/messaging/instagram/oauth/callback`)
- **Deauthorize Callback (Messenger):** `https://<api-origin>/webhooks/meta/messenger/deauthorize`
- **Data Deletion Request URL (Messenger):** `https://<api-origin>/webhooks/meta/messenger/data-deletion`
- **Data Deletion Status URL:** `https://<api-origin>/webhooks/meta/messenger/data-deletion/status?id=<confirmation_code>`
- **Deauthorize / Data Deletion (Instagram):** `https://<api-origin>/webhooks/meta/instagram/deauthorize` and `/webhooks/meta/instagram/data-deletion`

*(Confirm in Nginx/reverse proxy whether `/api` prefix stripping applies and register the exact publicly reachable HTTPS URL.)*

## 4. Permissions & Webhook Subscriptions

### Required for Core Messaging (Facebook Login path)
- `pages_show_list`
- `pages_manage_metadata`
- `pages_messaging`
- `pages_read_engagement`
- For Instagram via Facebook Login: `instagram_basic`, `instagram_manage_messages` (note: distinct from Instagram Login's `instagram_business_*` scopes).

### Optional App Review Enhancements (Graceful Fallback When Absent)
- **`Human Agent`**: enables 7-day human support window (`META_HUMAN_AGENT_ENABLED=true`).
- **`Business Asset User Profile Access`**: enables `first_name`, `last_name`, `profile_pic` lookup (phone-only accounts `2018218` degrade gracefully to `null`).
- **`pages_utility_messaging`**: required for pre-approved Utility Message Templates (`sendUtilityTemplate`). Note that legacy tags `CONFIRMED_EVENT_UPDATE`, `POST_PURCHASE_UPDATE`, and `ACCOUNT_UPDATE` are retired by Meta.

### Webhook Fields
- **Core required:** `messages`, `messaging_postbacks`, `message_deliveries`, `message_reads`
- **Optional (upgradable without flagging existing connections unhealthy):** `message_echoes`, `messaging_policy_enforcement`, `messaging_handovers`, `standby`, `message_reactions`, `message_edits`, `messaging_referrals`, `messaging_optins`

## 5. Anti-Ban & Operational Guardrails

- Every Graph API call includes `appsecret_proof` (`HMAC-SHA256`).
- OAuth exchanges short-lived user tokens via `fb_exchange_token` before fetching Page Access Tokens.
- Policy error `10/2018278` (24h window closed) never invalidates credentials; `10/1893063` and `messaging_policy_enforcement: block` automatically pause outbound sends while keeping inbound messages active.
- Permanent recipient errors (`551`, `1545041`, `100/2018001`) are never retried.
- `X-App-Usage`, `X-Page-Usage`, and `X-Business-Use-Case-Usage` headers drive proactive per-connection cooldown (`rate_limited_until`) without stalling Website or Instagram delivery.
- OAuth callback URLs are excluded from Fastify request logging (`sensitiveRequestPath`).

## 6. Sandbox / Live Smoke-Test Checklist

1. Connect a test Page via OAuth → verify `tokenIsValid: true`, `tokenExpiresAt: null` (non-expiring Page token), and `deauthorize`/`data-deletion` URLs visible in **Health & Readiness**.
2. Subscribe webhook fields → confirm GET challenge passes and POST signature rejects altered bodies (`401`).
3. Send inbound text, image, video, audio, PDF, reaction, edit, unsend, Click-to-Messenger referral (`?ref=...`), and standby message → confirm all ingest properly with `READ`/`DELIVERED` watermarks.
4. Reply from Admin with text, image, **Product Card** (`View Product` + `Order via Chat`), and `reply_to` → verify `message_echoes` deduplicates without duplicating the bubble.
5. Reply from Meta Business Suite mobile/web → verify echo shows as Page outbound and receives `READ` watermark updates.
6. Test outside-window (`> 24h`) send with `META_HUMAN_AGENT_ENABLED=false` → verify clean rejection (`META_10_2018278` / `REPLY_WINDOW_CLOSED`) while Page remains `CONNECTED`.
7. Test signed `deauthorize` and `data-deletion` payloads → verify credentials purged, status URL returns `COMPLETED`, and audit row recorded.
8. Inspect `/admin/messaging` Settings → **Health & Readiness** and **Permissions & Webhooks** tabs across mobile, tablet, and desktop widths.
