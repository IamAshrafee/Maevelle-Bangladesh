# Production on the shared VPS

These templates target `maevelle.bd` and rootless Podman 4.9 on the shared VPS.
The private network uses `10.89.42.0/24`, with Caddy on `10.89.42.10`. Check
for overlap before installing. Host Nginx reaches Caddy through a Unix socket.

## Routine production release

Start with the [production deployment workflow](DEPLOY.md) for a routine
release to `https://maevelle.bd`. This runbook provides commands, host details,
and release records. CircleCI checks the candidate and builds verification
images without publishing or deploying them.

### 1. Identify what will ship

- Run `git status --short --branch` and inspect the branch, commits, staged
  and unstaged diffs, and relevant untracked files. For "all changes",
  include the intended current project work. Review unrelated edits, local
  data, secrets, and generated files before selecting the release. Build
  from one reviewed commit so its full SHA identifies the exact source.
- Verify the SSH target using the approved host key. Use the existing
  administrator account for SSH and `maevelle-prod` for application commands.
  The Git-ignored `var/releases/production-operator-notes.md` may be present
  on the operator's machine. If access or the shared-service baseline is
  missing, obtain it through the operator's private handoff.
- Use the [VPS access commands](#everyday-vps-access) below. Inspect the
  running image for each service, its revision label, the installed Quadlet
  files, and the records in `/home/maevelle-prod/production/releases`.
  For example, `maevelle_run podman inspect --format '{{.Image}}' maevelle-prod-api`
  shows the API container's image ID. Check services individually because
  past releases updated different subsets.
- Compare the candidate against the live revisions for API, Worker, Admin
  and Storefront. Include dependencies and contracts that affect each image.
  A Git push, a CI pass, and the most recent runbook entry give different
  evidence. The running containers establish what is live.

### 2. Prepare the release

- Record service status and HTTP responses for the existing websites and
  client backends before starting. Keep the current Maevelle image IDs,
  rendered units, and migration status available for recovery.
- Run the candidate's relevant checks. Use the matching
  [Dockerfiles](../docker/) and the build pattern in
  [the CI image check](../../scripts/ci-verify-images.sh), including the
  `linux/amd64` target and `org.opencontainers.image.revision` label.
  Build away from the VPS when practical. Earlier releases built on the VPS
  from a verified source archive when transfer was too slow, with a separate
  build service limited to one CPU and 3 GiB of memory.
- Load or pull the images into `maevelle-prod`'s Podman storage. Verify each
  image's revision and record its immutable digest or full local image ID.
  Validate the candidate's runtime configuration before maintenance. Run
  `loadConfig()` from the candidate API image with the protected environment
  and no network. When email sending is enabled, confirm an explicit
  `EMAIL_REPLY_TO` points to the existing monitored reply mailbox.
  If the release includes migrations, review the migration status using the
  candidate API image. Define `maevelle_run` using the [VPS access
  instructions](#everyday-vps-access) and set `api_image` to the verified
  candidate API image ID or digest before running this status check.

  ```sh
  maevelle_migrate() {
    maevelle_run podman run --rm --network maevelle-prod \
      --env-file /home/maevelle-prod/production/config/.env \
      "$api_image" node packages/database/dist/src/migrate-cli.js "$@"
  }

  maevelle_migrate --status
  ```

- For a risky change, verify a fresh database and media backup and rehearse
  the change on restored data. See [production recovery points](#production-recovery-points).
  Review queued jobs and other side effects that may start after migration.
  Record the compatible rollback target or forward repair plan.

For a local build, run this in a clean checkout of the candidate. The example
builds the API. Repeat for each affected service with its matching Dockerfile.

```powershell
$releaseSha = git rev-parse HEAD
$service = 'api'
$image = "maevelle-prod-$($service):$releaseSha"
docker build --platform linux/amd64 -f "infrastructure/docker/Dockerfile.$service" `
  --label "org.opencontainers.image.revision=$releaseSha" -t $image .
if ($LASTEXITCODE -ne 0) { throw "Image build failed for $service" }
docker save -o "maevelle-$service-$releaseSha.tar" $image
if ($LASTEXITCODE -ne 0) { throw "Image export failed for $service" }
Get-FileHash -Algorithm SHA256 "maevelle-$service-$releaseSha.tar"
```

Transfer the archive privately, verify its checksum on the VPS, then use
`maevelle_run podman load -i <archive>` with a path accessible to the service
account. Inspect the loaded image's revision label and full ID before changing
any units. If image transfer is impractical, use `git archive` from the same
full SHA and verify the source archive's checksum on both ends. Build from an
isolated release directory under the service account, with one CPU and 3 GiB
of memory in a dedicated build service. Recheck shared-service health during
the build and stop the build if it degrades.

### 3. Apply only the release changes

- Coordinate with any other release operator so one deployment is active.
  If there are pending migrations, run `maevelle_migrate` once at the
  planned point in the release. Run `maevelle_migrate --status` again
  and confirm the expected migrations were applied.
- Update the affected `Image=` entries in the installed Quadlet files.
  Reload the service account's systemd units and restart in the order
  required by the release. Keep PostgreSQL and media volumes attached.
  A normal app release leaves the shared host services, DNS, TLS, provider
  settings, and checkout controls as they were.
- If preflight, migration, or verification fails, stop and keep the logs.
  Roll back the affected images only when the previous release is compatible
  with the current schema and live job behavior. Image rollback leaves applied
  migrations in place. Recover into a separate database and media directory
  first if a restore is needed. Replacing production data can overwrite orders.

### 4. Verify and record what is live

- Check applied and pending migrations, image IDs, service status and logs,
  API readiness, the public storefront and Admin, and the changed workflow.
  Run `$env:DEPLOYMENT_BASE_URL = 'https://maevelle.bd'; pnpm smoke:deployment`
  from the repo in PowerShell. Add focused browser checks for affected flows.
- Repeat the shared website and client checks and compare against the
  pre-release baseline. Use approved test accounts and recipients for
  production actions that create data or send messages.
- Record the time, full candidate SHA, running image IDs and revisions,
  schema status, backup or recovery point, prior compatible release and
  verification results in the VPS release directory. Note material release
  outcomes in this runbook. Report what shipped and what remains pending.
  Keep credentials, client endpoints, and sensitive output out of Git.

## How traffic reaches Maevelle

Review the [Security Center rollout checklist](../../docs/product-completion/security-center.md#production-edge-checklist)
before enabling Cloudflare proxying, hostname origin restrictions or production
bot challenges.

| Part | Location or purpose |
| --- | --- |
| Domain registration | BTCL |
| DNS | Cloudflare. The apex A record points to `62.72.42.124` and the `www` CNAME points to `maevelle.bd`. Both records are DNS only. |
| HTTPS | Shared host Nginx serves the Maevelle certificate and sends requests to `/run/maevelle-prod-ingress/gateway.sock`. |
| App routes | Caddy sends `/api/*` to the API, `/admin*` to Admin, and other paths to Storefront. The worker runs in the background. |
| Persistent data | PostgreSQL database `maevelle_prod` lives in the Podman volume `maevelle-prod-postgres`. Uploaded files live in `maevelle-prod-media`. |

## Initial deployment record

The read-only preflight recorded 56 GiB free disk space and about 6 GiB available
memory. The operator recorded the shared website and client endpoint baseline
in private notes.

BTCL showed the domain registration as active. Its DNS Hosting panel showed no
zone for `maevelle.bd`. After the isolated HTTP site was ready, the owner set
`jakub.ns.cloudflare.com` and `joselyn.ns.cloudflare.com` in BTCL. Both
nameservers appear in the registrar panel. Direct Cloudflare nameserver
queries confirmed the apex A record `62.72.42.124` and the `www` CNAME to
`maevelle.bd`. The `.bd` registry initially returned the old BTCL
nameservers. The owner set both Cloudflare records to DNS only for launch.
Public DNS now resolves both names to the VPS.

Use the VPS administrator login from the private operator notes. The
`maevelle-prod` account has no password login and owns the application
containers and data. Record each
applied server or DNS change, release image reference, and following service
check here. Keep passwords, private keys, and provider tokens in protected
configuration.

- The `maevelle-prod` account and its protected configuration folders are
  installed. Its user services can start after reboot. The original shared
  service process IDs and HTTP check results matched before and after.
- The private PostgreSQL service and media volume are ready. The database
  listens only on the container network. Production config is protected in
  `/home/maevelle-prod/production/config`.
- The first image set was built locally from
  `708da5b348211c7da9ee67040e68de2971e6a894`. Its API image applied all 100
  migrations and passed readiness on disposable PostgreSQL.
- The HTTP-only Nginx site was installed at
  `/etc/nginx/sites-available/maevelle.bd` and enabled. Configuration validation
  and a graceful reload passed. The shared HTTP checks and service process
  IDs matched again.
- The large image upload was interrupted because of low sustained throughput.
  The 14 MB source archive was transferred and verified against the exact
  commit. The fallback uses a dedicated build service limited to one CPU and
  3 GiB of memory. A build probe confirmed that the build instructions run
  inside that service. The existing public website and client endpoint still
  returned HTTP 200 during the build.
- The exact Caddy image accepted the production gateway configuration. Two
  targeted shopper authentication and Admin authorization tests passed against
  disposable local PostgreSQL.
- The production database applied all 100 migrations through
  `3251_shopper_support`. The initial Admin Owner was provisioned. Its
  generated password is in the mode-0600
  `/home/maevelle-prod/production/config/owner-initial.txt` file. Use the
  existing SSH login and sudo to retrieve it privately once the Admin login
  is reachable. Change it after signing in.
- The API passed its private readiness endpoint. The worker was active.
  Both containers could write to the media volume, and both had zero
  published ports. The private Admin login page returned HTTP 200. A
  private Owner sign-in and test-session sign-out also returned HTTP 200.
- The first private on-VPS database and media backup is in
  `/home/maevelle-prod/production/backups/initial-20261219T191931Z`.
  Both checksums passed. The database restored into a disposable database
  with 100 migration rows and one active Owner. The disposable database was
  removed after verification. Encrypted off-VPS backup storage is pending.
- The final VPS build completed with the one-CPU, 3 GiB limit. The first build
  reached its time limit during Storefront. Retrying Storefront used the
  cached layers and completed. The production image IDs are:

  | Service | Image ID |
  | --- | --- |
  | API | `5002b640adad4c6b4c11a9030fa87da3a1b6bdba2ea87461d274f3eeac704a6b` |
  | Worker | `b31259a973c1c63db2424d4b6448ac66480c8dfa1a7a64cbfb7780d713da07d1` |
  | Admin | `752865798cd9a07c12da3f0403d4df59918b4c404ccabfdfbb9b137db4894a6a` |
  | Storefront | `3c75fa369d5d4f827a30a1a97768d41a8027b569bc613f27fda7b0e91ba75440` |
  | Caddy | `5813f7eb9b94fac4970f9f576695fe1ed1d53d41586fd3eaa350caf7c4627d9c` |

- The private gateway uses a Unix socket. Nginx could reach it and an
  unrelated host account was denied. This replaces the planned TCP loopback
  entry because Podman gave those connections the same source address.
  Nginx replaces incoming client identity headers before passing requests
  to Caddy. A request with invalid caller-supplied headers still passed the
  Checkout availability check through Nginx.
- HTTPS went live on 19 December 2026 UTC. The certificate covers the apex
  and `www`. Public HTTP and `www` redirect to HTTPS on the apex. Public
  Storefront, Admin login, API health, and the deployment smoke script
  passed. Checkout availability returned an empty list of payment methods.
  Browser checks showed the empty Shop All page and the Admin sign-in form.
  Review the storefront's shipping, returns, and payment wording before
  opening orders.
- The Certbot timer is active. A renewal dry run succeeded for both names.
  The live certificate expires on 19 March 2027. The deploy hook at
  `/etc/letsencrypt/renewal-hooks/deploy/maevelle.bd-reload-nginx` validates
  and reloads Nginx when the Maevelle certificate is renewed.
- Shared Nginx configuration and the existing site's configuration and certificate
  hashes matched across the HTTPS cutover. The four shared service process
  IDs and all six internal HTTP responses matched. The existing public website
  and client endpoint also returned HTTP 200 from outside the VPS.
- The initial release record and exact image IDs are in
  `~/production/releases`. Later releases can replace individual services.

## First-time VPS setup

1. Record the existing website and client endpoint checks. Verify SSH
   access and provision a dedicated Linux account named `maevelle-prod` with
   a user systemd session that starts at boot.
2. Create `~/production/config` with mode 0700 under that account. Copy
   `app.env.example` to `.env`, `postgres.env.example` to `postgres.env`,
   and the Caddyfile to `Caddyfile`. Set both env files to mode 0600. Generate
   a database password, a distinct Better Auth secret of at least 32 characters,
   and a 32-byte base64 encryption key. Set `DATABASE_URL` to
   `postgresql://maevelle:<password>@maevelle-prod-postgres:5432/maevelle_prod`
   using the same password as `postgres.env`. Use a URL-safe password or encode it
   in the database URL. Keep email and Checkout off for initial bring-up.
3. Build the four app images away from the VPS. Record their full commit SHA and
   digest or image ID. Load or pull all six pinned images into this account's
   Podman storage before starting the stack. Replace the `@..._IMAGE@`
   placeholders with the verified local image IDs or exact digest references,
   and install the rendered files without the `.in` suffix in
   `~/.config/containers/systemd`. Copy the network and volume files there.
4. Run `systemctl --user daemon-reload` and start PostgreSQL. Wait for readiness.
   Run `node packages/database/dist/src/migrate-cli.js` once from the API image
   as a temporary container on the production network, with the private app env.
   Run the API image's `node apps/api/dist/src/bootstrap-owner.js` once with a
   separate protected Owner env file. Remove that temporary file after verifying
   Owner access. Confirm both API and Worker can write to the shared media volume
   as the image user before opening the site.
5. Install `maevelle-prod-ingress.tmpfiles.conf` as
   `/etc/tmpfiles.d/maevelle-prod-ingress.conf` and run
   `systemd-tmpfiles --create /etc/tmpfiles.d/maevelle-prod-ingress.conf`.
   Start the apps and gateway. Verify the Unix socket under
   `/run/maevelle-prod-ingress` is usable by Nginx's `www-data` account and
   inaccessible to an unrelated account. Check API readiness, Admin, and
   Storefront. After enabling HTTPS, repeat the Checkout availability check
   with caller-supplied forwarding headers to verify Nginx replaces them.
6. Enable the HTTP-only Nginx template as a new site, with a dedicated ACME
   webroot. Run `nginx -t`, gracefully reload, and repeat the shared-site checks.
   Point the apex and `www` DNS records to the verified VPS. Once they resolve,
   issue the certificate with Certbot's webroot method for both names, using
   `maevelle.bd` as the certificate name. Install `maevelle.bd-reload-nginx.sh`
   as `/etc/letsencrypt/renewal-hooks/deploy/maevelle.bd-reload-nginx` with owner
   `root:root` and mode `0755`. Enable the HTTPS template, validate and reload
   Nginx, then repeat the shared-site checks.
7. Verify a database and media backup can be restored into a separate target.
   Set up encrypted off-host copies before accepting customer data. Publish an
   initial catalog and run the Checkout acceptance flow with the approved
   delivery and COD policy before opening orders.

## Everyday VPS access

Use the administrator SSH account. The production service account owns the Quadlet files in
`/home/maevelle-prod/.config/containers/systemd`, the app settings in
`/home/maevelle-prod/production/config/.env`, the backup snapshots in
`/home/maevelle-prod/production/backups`, and the release records in
`/home/maevelle-prod/production/releases`. The dedicated Nginx site is
`/etc/nginx/sites-available/maevelle.bd`.

Run these commands after connecting to the VPS. The
`maevelle_run` function runs commands as the service account for the
current SSH session.

```sh
maevelle_run() {
  maevelle_uid=$(id -u maevelle-prod) || return
  sudo -u maevelle-prod -H env XDG_RUNTIME_DIR="/run/user/$maevelle_uid" \
    DBUS_SESSION_BUS_ADDRESS="unix:path=/run/user/$maevelle_uid/bus" "$@"
}

maevelle_run systemctl --user list-units 'maevelle-prod-*'
maevelle_run podman ps
maevelle_run podman logs --tail 80 maevelle-prod-api
sudoedit /home/maevelle-prod/production/config/.env
```

Restart the Maevelle units that use the setting you changed. For example, an
API-only setting uses `maevelle_run systemctl --user restart maevelle-prod-api.service`.
For a Quadlet file edit, run `maevelle_run systemctl --user daemon-reload`
before restarting its unit. Database passwords and authentication or
encryption keys require a coordinated rotation.

Retrieve the initial Owner password privately over SSH with the command below.
Sign in at `https://maevelle.bd/admin/login` using the Owner email recorded
in the private operator notes. Change the password and remove the initial
password file once you have verified the new password.

```sh
sudo -u maevelle-prod cat /home/maevelle-prod/production/config/owner-initial.txt
```

## Production recovery points

- Check the live database name, PostgreSQL container, and media volume against
  [the production topology](#how-traffic-reaches-maevelle). Identify any new
  durable storage used by the release before deciding what to capture.
- For a coordinated snapshot, pause only Maevelle's writes at the agreed
  maintenance point. Capture a PostgreSQL custom-format dump from
  `maevelle-prod-postgres` and an archive of `maevelle-prod-media` using its
  verified volume mountpoint. Write under a new private release-specific backup
  directory. Record checksums, time, schema state, and the compatible images.
- Restore the dump into an isolated PostgreSQL target and inspect migration
  status and representative records. Extract media into a separate directory
  and check files referenced by those records. Use isolated configuration with
  email, messaging, payments, and other real provider effects disabled. Record
  what you verified and where the protected recovery point is stored.
- Check the current backup status on the VPS. A historical initial snapshot
  may be older than live orders or uploads. A VPS-local copy helps with some
  recovery cases. An encrypted off-VPS copy covers loss of the VPS itself.

## Before opening orders

1. Sign in as Owner and change the temporary password.
2. Publish the first products with current prices, images, and availability.
3. Confirm shipping, returns, privacy, terms, and payment information on
   the site. Configure delivery and cash on delivery, then test an order
   from the storefront through Admin before enabling checkout for customers.
4. Set up recurring encrypted backups outside the VPS. Verify both database
   and media recovery from that destination.
5. Configure Resend and verify test email delivery. Verify the Facebook
   connection and inbox when they are ready to use. Provider tokens belong
   in protected configuration.

## Production email routing and sending

- **Support inbox.** In Cloudflare, open the `maevelle.bd` zone and go to
  **Email Service → Email Routing**. The exact route `support@maevelle.bd`
  forwards to the verified destination `maevellebangladesh@gmail.com`. The
  catch-all is disabled. Read and answer support mail from the Maevelle Gmail
  inbox.
- **DNS.** Keep the Cloudflare Email Routing MX and SPF records at the root
  `maevelle.bd` and its routing DKIM record under `_domainkey`. Keep Resend's
  MX and SPF records on `send.maevelle.bd`, Resend's DKIM record at
  `resend._domainkey.maevelle.bd`, and the existing DMARC record at
  `_dmarc.maevelle.bd`. When changing providers or records, compare the exact
  values with each provider's dashboard.
- **Application mail.** Resend sends from the verified `maevelle.bd` domain.
  The production test used `orders@maevelle.bd` as the sender. Keep
  `EMAIL_REPLY_TO` in the protected production environment pointed at
  `maevellebangladesh@gmail.com`. The Resend credentials and webhook are
  described below.
- **How to test.** Send a uniquely named test from a separate mailbox to
  `support@maevelle.bd` and confirm it appears in Maevelle Gmail. If it does
  not arrive, check the sender's bounce, Cloudflare's **Activity log**, and
  Gmail Spam. Send an outbound test through Resend to the separate mailbox,
  use **Reply**, and confirm the reply reaches Maevelle Gmail.

Both paths were verified. The first support test bounced with `550 5.1.1`.
A fresh test after public DNS showed Cloudflare's MX records
(`Maevelle support forwarding check MR28-RETEST`) arrived in the Gmail inbox.
The test sent through Resend also reached the separate test mailbox, and its
reply arrived in Maevelle Gmail.

## Resend setup

On 19 December 2026 UTC, Resend verified `maevelle.bd` for sending.
Cloudflare hosts its DKIM and sending DNS records. The production sending key
is limited to that domain. The API key and webhook signing secret are stored
in the protected production environment file. The Resend webhook points to
`https://maevelle.bd/api/webhooks/resend`.

The API and worker started with email enabled. A test sent directly using the
worker's installed Resend SDK to the Owner's Gmail address was marked
delivered in Resend. Resend reported successful `email.sent` and
`email.delivered` webhook calls with HTTP 204. The existing shared endpoint
checks returned HTTP 200 after the change.

The test bypassed Maevelle's notification queue. At that time, the production
Admin test-send endpoint rejected test sends, and the password-change
notification remained queued. The Admin email controls,
queue processing and a complete application-generated email still need
verification before considering the email workflow complete. The queued
`IAM_PASSWORD_CHANGED` notification had no matching email channel policy
in the production database. The database had no email settings overrides at
the time of the check. The later release and tracked test are recorded below.

### Email update and release record

Before this email release, the plan required inspection of queued security
messages: migration 3252 makes previously blocked
staff security emails eligible for sending. Take and verify a fresh database
and media backup, rehearse the migrations on a restored copy, and check the
other VPS services before and after the release. Do not reset the production
database or storage. Migration 3254 adds nullable invitation sender snapshots;
the previous application can read that schema, but its older worker does not
have the new invitation recovery safeguards.

For this email release, the owner specifically declined a fresh production
backup. The initial backup and its disposable restore are historical evidence.
Migrations 3252–3254 are
additive and have been exercised on local upgrade and fresh databases. Keep
the previous application images available and stop the worker during migration
so the existing queued message cannot start sending unexpectedly.

The attempted release of `571220cb99d839c297ca13bdcfc567aec6075411` was
paused before stopping services or running migrations because automatic
approval review could not complete. The protected test-recipient allowlist
was updated while the previous release was still running. A
read-only preflight found 100 applied migrations and 3252–3254 pending; one
queued password-change email was addressed to the approved Owner inbox. The
four recorded shared services and endpoints passed their baseline checks.
The new source archive and limited-resource image builds are on the VPS at
`production/releases/571220cb99d839c297ca13bdcfc567aec6075411`. Their image IDs are:

| Service | Image ID |
| --- | --- |
| API | `f27cd1c7c0cad3e51a9f3ba6612d604a7ef6eae6b262065f373e07de2c06a347` |
| Worker | `90b7f9edbe9868b758c7d88e1c8d9360343785ba447ef582aabe354b9be6ae04` |
| Admin | `99d1406de3af9e730be53184c6df33f47a1289840460a248c7a4a1f729f6a592` |

Recheck the host, service baseline, queue, image IDs and migration status
before resuming. Stop the Maevelle worker and API during the controlled
migration; the old API is schema-compatible if migration needs recovery, but
keep the worker stopped until the queued-message behavior is reviewed. The
new allowlist takes effect when the API restarts.

The release was subsequently resumed. Migrations 3252–3254 completed (103
applied, none pending), and the API, worker, and Admin containers were switched
to the image IDs above. The initial storefront request timed out during startup;
the storefront recovered and the public deployment smoke checks then passed.
The previously queued password-change email reached `DELIVERED` status. All
four recorded shared service process IDs and all four endpoint checks matched
the baseline. A controlled synthetic test email sent from Admin reached the
approved Gmail inbox and its matching provider delivery webhook produced a
`DELIVERED` notification. A release record is stored in the VPS release
directory. No fresh production backup was taken, at the owner's request.

### Email and notifications workspace release

On 20 December 2026, release `97e14552daa8b0630f1abfeaa564bd2d932bc016`
was deployed to the API, worker, and Admin. Migrations 3255 and 3256 completed;
105 migrations were applied with none pending. The release record and previous
Maevelle service configurations are in the corresponding VPS release directory.
The owner declined a fresh production backup; the earlier backup is not current.
Before deployment, the database had no orders and no legacy review-invitation
events. The previous worker must not be restarted without addressing its older
review-invitation behavior; image rollback does not reverse migrations.

The first public smoke checks encountered temporary storefront errors while the
API started. The subsequent full smoke checks passed. The Storefront and Admin
sign-in screens rendered in a browser. The shared website and a protected client
backend endpoint returned their pre-deployment status codes, and shared service
process IDs were unchanged. The worker started normally. This release did not
include a new production email send test or authenticated Admin workflow check;
live SMS requires a real provider.

Resend credentials are managed in the protected deployment environment, not
the Admin integration form. After rotating the API key, restart the Maevelle
worker. After rotating the webhook signing secret, restart the Maevelle API and
update the Resend webhook secret as part of the same coordinated change. Never
put credentials in Git or deployment notes. Check the affected services and
send a controlled test after rotation.

The planned Admin test send uses synthetic content and requires an authorized
operator, a reason, and a recipient listed in `EMAIL_ALLOWED_TEST_RECIPIENTS`.
Add the approved test inbox to the protected environment and restart the API
before using it. Check the recorded notification and its signed delivery
webhook; provider acceptance alone does not prove inbox delivery. In
non-production, every Resend recipient must be on that allowlist.

For an invitation marked “Delivery needs attention,” check provider activity
and the recipient inbox before using Resend in Admin. The earlier attempt may
have succeeded. Resending creates a new link and invalidates the old link.
New messages use the organization's sender settings, falling back to the
deployment settings. Once a sender is saved on a message, retries retain it.

### Catalog, inbox, and storefront release

On 21 December 2026 at 13:06 UTC, release
`81826bff44b28916128caca41a0cb4bbfbbf120c` updated the API, Worker, Admin,
and Storefront. It includes the product type category controls, the empty
website chat inbox and assignment fix, and the storefront bag and navigation
changes. The four images were built from the verified source archive on the
VPS with a one-CPU, 3 GiB limit.

The protected VPS release directory for that commit contains the deployment
record, full image IDs, and previous app unit files. The previous API, Worker,
and Admin were from `97e14552`. Storefront was on `708da5b3`. The schema had
105 migrations applied with zero pending. The release ran no migration.
The database dump and media archive passed integrity checks before the switch.
The PostgreSQL and gateway containers kept running.

API readiness, public deployment smoke checks with the published product
required, and browser checks of Shop, product detail, shopping bag, and
Admin sign-in passed. Checkout availability remained empty. The shared VPS
processes and endpoint responses matched the pre-release baseline.

Twenty-six targeted Storefront tests and nine catalog and messaging integration
tests passed. The same five broader API test failures were reproduced against
both the previous and new source in disposable PostgreSQL environments.

### Commerce, messaging, email, and Security Center release

On 28 December 2026 at 13:52 UTC, release
`e1f63b9c5b5c387b0cb8696e8139b8c576fe00e1` went live on all four application
services. The release also applied the Maevelle Caddy and site-specific Nginx
templates. Cloudflare edge rules, Turnstile, and script CSP enforcement remain
separate activation steps.

The release restored a private production snapshot and rehearsed all 12
migrations before applying them in maintenance mode. Production has 117
applied migrations and zero pending. Existing business IDs and numbers matched
before and after, and the seven-character references matched their reservations.
The protected release directory records the image IDs and previous unit files.
The pre-migration database and media snapshots passed archive integrity checks.
Recovery after the reference conversion requires forward repair or verified
data recovery.

The API initially refused to start because the new configuration requires an
explicit reply-to address when email is enabled. The cutover resumed after
setting `EMAIL_REPLY_TO` to the mailbox already used by the previous release's
fallback. The API, Worker, Admin and Storefront started, public and browser
checks passed, and the shared service checks matched their pre-release baseline.

### Checkout policy approval

On 28 December 2026, production loaded policy
`MAEVELLE-COD-20261228T140615Z` for Maevelle. It expires on 27 January 2027
at 14:06:15 UTC. The approval covers Cash on Delivery, a standard order
receipt, whole-taka rounding, and prices with no separate tax added at
checkout. The verified delivery rules charge ৳60 inside Dhaka City and ৳100
elsewhere in Bangladesh.

The API accepted the policy after restarting. The public availability
response still listed zero methods because COD was disabled in Payment setup.
Both manual wallets were disabled. The operator can enable COD in Admin and
then verify that storefront availability lists only COD.

### Shopper accounts, Contact Us, and gift checkout release

On 29 December 2026 at 10:56 UTC, release
`36ef25ba854dbf34ad18c3488092546b74758baf` went live across all four
application services. It adds shopper verification and security notices,
Contact Us, delivery-address prefills, gift checkout, and a separate billing
address. The protected release record holds the image IDs and recovery point.

The database and media restore rehearsal verified five referenced media files.
Migrations 3269–3272 then applied in maintenance, leaving 121 applied and zero
pending. The final database dump and media archive passed integrity checks.
Production record identities and the shared VPS baseline matched. Checkout
offers COD and manual bKash, as it did before the release.

External smoke, Contact API authorization, and public browser checks passed.
The API logged a database connection timeout followed by search errors just
after reopening. A repeat smoke run passed and the logs showed no recurrence
through 10:59 UTC. The live verification used read-only requests.

### Facebook Messenger activation repair

On 31 December 2026 at 09:23 UTC, release
`e93a39fe10460366d9c716c49ecef41c60166b38` updated the API only. The image ID
is `b47038fa12c9e2e2ede32128d15f5bfefd0e4d627240831187fbc04b13594541`.
The previous compatible API revision is `36ef25ba854dbf34ad18c3488092546b74758baf`.
No migrations ran. API readiness, public deployment smoke checks, and the
shared service baseline passed. The protected release directory contains the
previous API unit, image IDs, and schema checks.

Production Facebook OAuth requests `business_management` in addition to the
Page permissions because the Maevelle Page belongs to a Meta business
portfolio. The app dashboard shows the five Messenger webhook event fields
subscribed for Maevelle Bangladesh. A message from an app-role account
appeared in the Live Inbox, and the Admin reply arrived in the original
Messenger conversation. Admin records the operational smoke test as passed.
Meta app access remains in development mode pending public approval.
