# Account data rights

## Delivered scope

The prior candidate referred users to the operator (Privacy sections 7–8) and lacked a direct export. With an authenticated, non-demo session, open `/api/auth/export` on the application origin to download account.json. Use the active personal workspace for project metadata. No request parameters select a subject or tenant. No archive is stored by the application. Handle the downloaded copy privately.

- apps/server/src/routes/auth.ts uses requireAuth and returns a private, no-store attachment. apps/server/src/services/account-export.ts uses one PostgreSQL snapshot, matching user and membership, and an explicit field list.
- Account fields include ID, name, email and creation, verification and terms timestamps. Team context returns only the caller's account. Only a sole owner in an active solo workspace receives its ID and currency and their created projects' IDs and timestamps.
- Within those projects the response includes owned design IDs, kinds, head numbers and creation times, self-authored revision numbers and dates, and the user's Journey action, time and activity identifiers. No password hashes, recovery or session material, invitations, other identities, original bytes, design sources, project narratives, summaries, chats or evidence payloads. Journey records lack universal author attribution. Even a user-created project can contain other people's information.
- release-containment.mjs checks unauthenticated denial, headers, exact account keys, synthetic revision history and outsider exclusion. personal-workspace-smoke.mjs checks same-account workspace switching and project boundaries. See [results](REMEDIATION_TEST_RESULTS.md). No large-account load acceptance yet.

## Outstanding rights procedure

This partial self-service export cannot settle a full access or portability request. The operator must verify identity, track a case and deadline, search all controlled systems, review joint records and third-party rights, deliver through an approved private channel and record receipt. Privacy counsel must approve format, redaction, retention of request evidence and exceptions. Test a shared project, removed member, transferred owner, formerly shared solo workspace and restored backup.

No destructive endpoint was added. Membership cascades, nullable project creators and revision authors, project-owned records and activity history make direct account removal unsafe. Neither the privacy page nor migrations define the policy below.

1. Owner and counsel must decide scope by jurisdiction, age, school or guardian status, identity proof, cooling-off period, appeal and fulfillment deadlines. Define which solo projects may be erased and how to handle collaborators, a last owner and an unaccepted transfer. Require successor acceptance or pause.
2. Specify field-level retention for approvals, audit, finances, disputes, originals, logs, processors and archives. Record lawful grounds, hold authority, expiry and whether author references must be pseudonymized. Decide how to suppress deleted content through backup expiry.
3. After approval require recent authentication and explicit confirmation of scope. Lock the subject and affected memberships, recheck ownership and holds, transact revocation of sessions, verification, recovery and invitations with approved data changes and a minimal audit entry. Use an idempotent queue for processor and backup actions. Block completion during unresolved work. Keep suppression evidence outside restorable snapshots.
4. Test double submission, concurrent transfer, rollback, stale sessions, held records, unaffected collaborators, processor failure and isolated restore before sign-off. Confirm completion and justified exceptions privately. No deletion, retention approval or legal compliance is claimed.

## Recovery boundary

The [current assessment](REMEDIATION_TEST_RESULTS.md#current-assessment) verifies fidelity of an isolated restore. It does not exercise erasure. Before enabling deletion, the privacy lead must approve a minimal record of fulfilled requests retained outside the restored snapshot, its access rules and its expiry. A recovery operator must reconcile that record and later session revocations before reopening access. Test a pre-request backup and demonstrate that the subject cannot regain access and collaborators retain their work.
