# File security acceptance

**Transfers remain closed.** No authorized malware verdict service or deployment contract was found. Type recognition, signatures, hashes and size checks establish no malware clearance. No scanner, exception flag or direct storage endpoint was added.

## Current behavior

- In apps/server/src/routes, file-policy.ts and the guards in designs.ts, journey-records.ts, products.ts, studio.ts, voice.ts and nvidia-vision.ts continue to deny originals. The route-level 403 precedes parsing, object lookup and ordinary validation. It cannot prove object-level authorization. Separate metadata and project checks must reject outsiders.
- External design and reference creation, replacement, original preview, GET/HEAD, historical downloads and restoration of originals remain unavailable. Embedded image saves, concept images, product STL publishing and binary downloads, Journey upload, replacement and retrieval, audio and vision inputs remain restricted. Historical metadata can remain visible to authorized users. A new file-required research task stays blocked. Existing evidence rules remain intact.
- Native structured diagrams, models, wireframes, revision comparison, comments, generated STL and DXF, concept text, saved record metadata, review and local inspection have distinct paths. ModelEditor.tsx now disables the unavailable product action. ConceptBoard.tsx reports retained images without fetching denied bytes.
- [Regression evidence](REMEDIATION_TEST_RESULTS.md) covers negative transfers, historical and restored data, approvals and quota races. design-storage.ts holds the existing transaction check extracted from designs.ts. storage-accounting.mjs races two synthetic 600,000-byte historical writes with one 1 MiB limit at a time. Expect one commit, one scope-specific 409, an unchanged losing head and matching winner hash. This tests internal accounting only. The original positive release-quota.mjs and [prior transport scenarios](https://github.com/AniruddhAlexanderKumar/pdlc/tree/a883bbbcb4dd54d5c5de28b733288e909fa3602e/apps/server/scripts) remain prerequisites for a future scanner-backed candidate.

## Required integration before any reopening

1. Security and privacy owners approve the engine, licensed service, region, processor terms, data lifetime, supported formats, archive depth, encrypted-content policy, timeouts, maximum expanded size and incident ownership. Supply isolated encrypted quarantine, private endpoint, service identity, vault references, key rotation, queue, retry limits, alerting and audit retention.
2. Admit streams only to quarantine after identity, role, project and size checks. Bind tenant, object, immutable revision, byte length and SHA-256 to a job ID. Limit pending storage and reserve capacity transactionally. No public URLs. Isolate parsing, rendering and scanning from application credentials. External references need separate fetch policy and review.
3. Authenticate verdicts. Record engine and signature versions, timestamp, exact object identity, hash and outcome. Only a current clean match may be promoted atomically after rechecking permissions, revision and quotas. Pending, unavailable, errored, indeterminate, infected, stale or mismatched results must remain inaccessible. Reject replay, clean up orphaned reservations and retain evidence per policy.
4. Enforce the same authorization and verdict on every read, HEAD, derivative, cache, snapshot and restore. Reconcile historical objects and backups before use. Retain original bytes unchanged. Revoke clearance on changes or expired policy.
5. Independent specialist must witness clean and rejected fixtures, outage and retry, concurrent uploads, all quota scopes, cross-workspace and role changes, historical restores, cache revocation and no leakage. Repeat end-to-end format/hash, trace drift, evidence completion and rollback scenarios on the pinned image. Record redacted audit IDs and signed findings before changing any guard.

## Recovery evidence

The [current assessment](REMEDIATION_TEST_RESULTS.md#current-assessment) includes a synthetic archive restore and original integrity comparison. A matching digest proves preservation of the tested bytes. It supplies no malware verdict. Keep restored records behind the same transfer denial. Require fresh authorization and a valid verdict before any future release of restored bytes.
