# Release and incident runbook

**Current decision is NO-GO.** These are future operator instructions. Do not run them against production without explicit authorization.

1. Assign incident lead, database owner and communications contact. Record candidate SHA, lock checksum, CI evidence, image digest, policy flags and previous image. Use the root Dockerfile. Exclude the historical Next/Prisma and Pages paths.
2. Use private staging with independent database, identities, secrets, test mail and restricted outbound traffic. Rehearse from the previous schema and verify backup integrity. Never copy customer data into development.
3. Keep the holding page enabled on all origins. Pause writes and background workers. Take a recoverable snapshot. Run one authorized migration job through 053 using npm run migrate from the workspace or node dist/scripts/migrate.js in the image. Start the runtime with migrations disabled. Do not mix old and new writers.
4. Require a running process and an HTTP 200 from /api/health. This probe checks PostgreSQL with SELECT 1. It does not check mail, providers or complete business readiness. Verify the holding page, login redirect, protected API 503, cookie behavior, no cached workspace and database history on every instance.
5. In restricted staging test registration, verification, recovery, project creation, switch, evidence, design upload, restoration, approval and scoped Orbit. Compare counts and checksums. Test disabled functionality and account boundaries. Record errors and latencies.
6. Only after every checklist gate and separate written authorization, set PRE_LAUNCH_MODE=false and PUBLIC_RELEASE_AUTHORIZED=true on the approved HTTPS origin. Restart all instances, purge stale cache, repeat synthetic checks and observe a small approved cohort. No countdown or CI result authorizes this step.
7. On discrepancies restore PRE_LAUNCH_MODE=true and PUBLIC_RELEASE_AUTHORIZED=false, remove traffic at the edge and freeze writes. Preserve logs, times, request IDs and database state. Decide whether to roll forward or recover under [backup procedure](BACKUP_AND_RECOVERY.md). Follow the [Phase 9 compatibility checks](STAGING_ACCEPTANCE_CHECKLIST.md) for 053 preferences and structured fields. Never route schema 052 to Phase 5. A pre-migration restore omits subsequent writes and older code lacks pending verification protection. Reconcile edits and pending identities under owner supervision before reopening. Do not drop columns to force startup.

## Response ownership

| Signal | First response | Recovery evidence |
|---|---|---|
| Process down, repeated 503 or elevated 5xx | On-call isolates failing instance, checks startup, database and recent releases. Keep an independent static maintenance response available. | Healthy probes and authenticated smoke |
| Failed migration, unavailable database or suspect data | Database owner freezes writers and snapshots state. Inspect migration ledger, capacity, WAL and connection pool. Restore separately. | Digest comparison, sign-in and release records |
| Suspected account compromise or isolation error | Security lead restricts affected access, revokes sessions and outstanding links, rotates affected keys and preserves minimal audit evidence. Engage privacy counsel. | Independent account and role checks, notification decision |
| Suspicious upload or leaked link | Restrict downloads at edge, preserve file hash and review access history without opening files on operator machines. | Specialist clearance, scoped restoration |
| Provider outage, unexpected spend or incorrect output | Disable external calls, stop retries, preserve saved work and use built-in guidance. Reconcile usage and budget. | Bounded evaluation before re-enabling |
| Saturation, storage or backup alerts | Limit new traffic and uploads, check per-route latency, pool queues, disk and retention. Never delete user history to free space. | Stable latency, space and successful backup |

Proposed alerts include two consecutive failed health checks, 5xx above 1% for five minutes, interactive p95 above two seconds for five minutes, sustained pool exhaustion, disk above 75%, missed daily backup, mail rejection spikes and unusual authorization or billing events. Tune with staging evidence. Route to a named on-call and test delivery. Record incident time, impact, actions, decisions and follow-up without copying secrets or design content. External monitoring and paging have not been provisioned.
