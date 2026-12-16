# Private deployment acceptance

No authorized staging target was provided. This procedure is unexecuted on hosted staging. Use the technical SHA in [verification](FINAL_RELEASE_VERIFICATION.md) in place of the older tag in [STAGING_ACCEPTANCE_CHECKLIST.md](STAGING_ACCEPTANCE_CHECKLIST.md). Treat every prior positive file step as blocked pending F1. Do not perform it on this candidate.

## Isolated build and configuration

1. On a clean Node 22 runner check the SHA and lockfile hash, run npm ci, npm run typecheck, npm test and npm run build. Build the repository root with `docker build -t sv-core:5689f8e .`. Record the immutable image digest and settings fingerprint without values of secrets. The CI tag is ephemeral. Never infer a deployable digest from it.
2. Use one private application instance behind one trusted TLS proxy, VPN, MFA and named allowlist. Restrict backend access to that proxy, replace forwarded headers, reject alternate hosts and test direct-origin denial. Start with the proposed 2 vCPU and 1 GiB hard limits, monitor PostgreSQL independently. Deny outbound traffic by default. No production data, cookies, credentials or public ingress.
3. Provision encrypted private PostgreSQL 17, verified TLS, a separate migrator and least-privilege runtime DATABASE_URL in the vault. Snapshot first. Run `npm run migrate` once against the confirmed private target, confirm contiguous ledger through 053, switch to runtime credentials. Keep previous writers stopped. Use the following closed rehearsal settings, replacing the example with the actual HTTPS origin without a trailing slash. Adjust TRUST_PROXY only to verified topology.

```dotenv
NODE_ENV=production
APP_URL=https://staging.example.invalid
TRUST_PROXY=1
DATABASE_POOL_MAX=10
MIGRATIONS_ON_STARTUP=false
PRE_LAUNCH_MODE=true
PUBLIC_RELEASE_AUTHORIZED=false
ACCESS_POLICY=invite-only
ALLOW_SIGNUP=false
REQUIRE_EMAIL_VERIFICATION=true
SESSION_TTL_DAYS=30
DESIGN_USER_MIB=250
DESIGN_PROJECT_MIB=500
DESIGN_WORKSPACE_MIB=1000
ASSISTANT_AI_ENABLED=false
ASSISTANT_OPERATOR_ENABLED=false
CAD_NATIVE_EXPERIMENTAL=false
FOUNDER_AUTH_EXPERIMENTAL=false
FOUNDER_MANAGEMENT_EXPERIMENTAL=false
```

Leave AI_BASE_URL, provider credentials, operator servers, filesystem grants and optional experiments absent. Inspect effective Compose defaults per [production configuration](PRODUCTION_CONFIGURATION.md). Use [service instructions](FINAL_OWNER_ACTIONS.md) for authorized mail and AI fixtures only. Keep original bytes in protected PostgreSQL and backups. Do not expose a storage endpoint.

## Witnessed checks

Require HTTP 200 and status ok on /api/health, holding page and assets available, deep links redirected, no-store responses, private APIs 503 and unchanged closure after countdown expiry. Test each hostname and cache. Check database outage yields 503 and recovery returns 200. Health covers a database query only. Run account, role, workspace, Journey, Studio, Orbit, retry and denial tests separately in isolated test mode. Never open the production-mode gate for those tests.

Use [the staging workload](STAGING_ACCEPTANCE_CHECKLIST.md) and [incident roles](RELEASE_RUNBOOK.md). Page for two successive probe failures, missed backup, unexpected billing, authorization spikes, sustained pool waits, memory above 80%, disk below 25% free or five minutes above 1% unexpected errors. Proposed login and read p95 ceilings are 2 s and 1 s. Obtain signed thresholds before testing. Capture p50/p95/p99, CPU, RSS, event loop, DB waits, WAL, retries and effects. Stop on loss, duplication or exposure. Isolate writes, preserve minimal redacted evidence, notify incident and privacy leads and verify recovery before resuming private tests.

## Backup, restore and rollback

Use the exact portable pg_dump, checksum and transactional pg_restore commands in [BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md). Confirm source and empty separate target by two operators. Preserve roles, extensions, grants and vault references separately. Encrypt daily archives, keep an independent offsite copy and test monthly and before migration. Proposed retention of 14 daily and four weekly copies and proposed 24 h RPO and 4 h RTO need written approval.

Freeze writes before comparison. Check archive checksum, every table, original hashes and revision counts before login. The bundled digest script is for loopback test databases only. Rehearse access, pending verification, revocations, project progress, preferences, evidence, audit and denial of restored originals. Time the full process. Preserve failed state. Prefer a compatible forward fix. Otherwise restore the matching pre-change snapshot and image in isolation, reconcile all later writes, deletions and revocations, invalidate stale sessions and links, verify the exact ledger and rerun checks. Do not down-migrate or let old validators write newer documents. Require data-owner approval for any loss and two-person approval before private routing. Public launch remains prohibited.
