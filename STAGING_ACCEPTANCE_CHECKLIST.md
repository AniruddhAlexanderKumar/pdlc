# Private staging and rollback

Proposed operator procedure only. No production changes. Pair with [configuration contract](PRODUCTION_CONFIGURATION.md), [deployment](DEPLOYMENT.md), [owner tests](OWNER_ACTION_CHECKLIST.md) and [recovery](BACKUP_AND_RECOVERY.md).

## Build and isolate

- [ ] Record the technical SHA from [handover](PHASE9_HANDOVER.md), lockfile hash, CI result and image digest. On a clean private runner check out that SHA, run npm ci, npm run typecheck, npm test and npm run build. Build the root Dockerfile with docker build -t sv-core:871fe12 . and pin the resulting verified image by digest. Exclude secrets. Inspect rendered Compose configuration privately, including inherited defaults.
- [ ] Use a separate private network, DNS, trusted TLS, VPN and named tester allowlist with MFA. No public ingress, production data, credentials or shared cookies. Proxy only to the gated server. Reject alternate hosts, overwrite forwarding headers and deny direct backend access. Serve one instance. Replace the example origin with the exact private HTTPS origin without trailing slash. TRUST_PROXY=1 assumes one trustworthy hop.
- [ ] Provision separate private PostgreSQL with verified remote TLS, encrypted storage, least-privilege runtime DATABASE_URL and separate migrator URL. Reserve connections for administration. Snapshot first. Run npm run migrate once with the migrator against the confirmed staging target. Verify contiguous history through 053. Return to runtime credentials before starting the image.
- [ ] Inject the following for the production-mode holding-page rehearsal. Keep AI keys, provider lists, explicit AI_BASE_URL, operator servers and filesystem access absent. Deny outbound traffic by default. Keep ads and optional experiments off. Supply mail secrets only for the approved mail test.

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

- [ ] Check /api/health, holding page, asset and deep-link behavior, countdown expiry, denial of private APIs, untrusted write origins and direct-origin access. Production requires explicit authorization, a separate gate change and HTTPS to open. Leave authorization false and the holding page enabled.
- [ ] Use a separate ephemeral test-mode fixture for functional checks like CI, with disposable accounts, restricted ingress and no public routing. Keep it distinct from the closed production-mode rehearsal. Use the registration fixture only for controlled enrollment. Check effective /api/auth/config and invite policy separately. Verify cookies, expiry, sign-out, roles, removal and isolation. Never expose a test-mode server to the internet.

## Resource and incident rehearsal

- [ ] Proposed test envelope per app instance is 2 vCPU and 1 GiB memory with a separately monitored database. Set hard limits in the runtime, verify actual enforcement and measure before sizing. Reserve disk for originals, native data, WAL, indexes, snapshots and a second restore. The three quotas cover original bytes only. Check edge request limits against a supported 10 MiB file with encoding overhead and one over-limit file.
- [ ] First use synthetic clients. Repeat at one, five and ten concurrent users for at least 30 minutes each, using realistic upload sizes, concurrent edits and full reloads. Record throughput, p50/p95/p99, errors, retries, CPU, RSS, event loop, DB waits, pool, WAL and free disk. The bundled release-workload.mjs --sustained is a shorter loopback-only test for an isolated database named with test, NODE_ENV=test, SMOKE_URL on 127.0.0.1 and no providers. Do not point it at deployed services.
- [ ] Disconnect the client during create, save and upload. Reconnect, reload authoritative history, retry once and check for missing or duplicated effects. Race two saves and verify conflict recovery. Exercise unavailable database, denied mail and provider timeout. Validate backup alerts and on-call delivery. Suppress personal data, prompts, credentials, tokens and bodies from logs.
- [ ] Proposed stop thresholds are any unauthorized access, lost data or duplicate effect, failed health check, unexpected billing, five minutes above 1% unexpected errors, login p95 above 2 s, ordinary reads p95 above 1 s, sustained pool waits, memory over 80% or disk under 25% free. Stop intake, isolate writes, page operations and preserve redacted evidence. Tune and sign thresholds before a pilot. After all applicable approvals only, start with at most five named staff concurrently. Reassess before expansion.

## Devices and accessibility

- [ ] Use real iOS Safari, Android Chrome, a tablet and desktop keyboard. Record OS, browser, orientation and zoom. Test both themes, reduced motion, 200% zoom, narrow reflow and virtual keyboard. Check sign-in, long project title, project switch, assignment, Journey progress, Studio level, numeric units, canvas pan and zoom, prototype navigation, supported exports, large document reopen, file picker, long Orbit sources, settings and sign-out.
- [ ] With VoiceOver, TalkBack and NVDA check landmarks, headings, labels, errors, loading and save announcements, progress values and live responses. Tab and reverse through menus and dialogs, check visible focus, Escape and focus return. Check contrast, tap targets and keyboard alternatives to pointer actions. Report blocked tasks by device and retest fixes.

## Restore and rollback

- [ ] Agree maximum data loss and downtime before testing. Prior proposals are 24 hours and four hours respectively. Encrypt and separately retain backups, control key access and time a restore into an empty isolated target. Use the [backup procedure](BACKUP_AND_RECOVERY.md). Compare data and original hashes before any login. Verify sign-in, pending accounts, roles, project progress, evidence, revisions, preferences, file bytes and audit history after comparison.
- [ ] On failure retain the closed gate, freeze writers, capture current database and logs and inventory writes since the snapshot. Prefer a forward fix or an image proved compatible with the current schema and saved documents. Migration 052 retains pending verification obligations. Migration 053 adds Studio preferences. Older validators can reject or discard newer structured fields even with similar table layouts.
- [ ] Never run blind down migrations or let an older writer touch newer data. If necessary restore the matching pre-change database and image in isolation. Reconcile later writes, revocations, pending verification and deleted records first. Invalidate unsafe sessions. Require explicit data-owner approval for any loss. With automatic migration disabled verify exact history, then repeat integrity and role checks. Switch only private traffic after two-person approval. Keep the failed state protected for investigation.
