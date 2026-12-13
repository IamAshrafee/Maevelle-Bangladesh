# Retired VPS staging

Maevelle staging on the shared VPS was decommissioned on December 13, 2026. The
last verified release was `7a73d7d9b22c9a92be86d6157938611add407124`. The VPS
database, media, discovered on-host backups, deployment account, and staging
route were removed. The DuckDNS record still pointed to the VPS at the final
check and requires separate account access.

This folder preserves the previous workflow, host configuration, and sample
seed as historical references. Paths in these files reflect their original
locations. The old operator and backup implementations remain in
`scripts/staging/` and `scripts/recovery/` for recovery and deployment design
reference. The repository version before the cleanup is `9fac1633`.

CircleCI now validates Checkout and builds and checks application images
without publishing them. The release manifest tooling, Dockerfiles, local
Compose, and local backup and restore commands remain available.

For an explicitly selected deployment, set `DEPLOYMENT_BASE_URL` to its origin
and run `pnpm smoke:deployment`. Set `DEPLOYMENT_REQUIRE_SHOP_PRODUCTS=true`
when the target is expected to have a published catalog. These probes cover
public route behavior and redirects. Authenticated workflows require separate
verification.
