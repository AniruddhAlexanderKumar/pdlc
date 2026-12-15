# Solution Velocity PLM · Market deployment decision

**NO-GO for public launch on 18 December 2026.** Keep the holding page active beyond midnight IST if any mandatory gate remains open. The code supports an isolated evaluation. Commercial release still depends on real provider and email acceptance, operational recovery, capacity, security, legal and user evidence. No production access, launch approval, merge or deployment occurred.

## Candidate and evidence

Branch phase6/market-deployment-readiness. Technical SHA 0e2ca34bfc0171c3d99610e9885f08cac09dbbd8, based on Phase 5 a65032d. [Full changed file list](https://github.com/AniruddhAlexanderKumar/pdlc/compare/phase5/unified-design-studio...phase6/market-deployment-readiness) · [Successful GitHub run](https://github.com/AniruddhAlexanderKumar/pdlc/actions/runs/49329478066). The two CI jobs passed dependency installation, typecheck, unit tests, build, migrations, local mail, disabled ads, Intelligence privacy checks, production Docker build and health, API and browser tests. No package or lockfile change. Migration 052 adds users.verification_pending default false. Configuration and Compose, CI, auth/session, mail services, operator policy, design quotas, account UI and privacy changed. The [handover](PHASE6_HANDOVER.md) identifies scripts, failures, reruns and Copilot restrictions.

| Gate and capability | Evidence status | Decision |
|---|---|---|
| A · Personal and team workflows | VERIFIED WITH LIMITATIONS | Core regressions green. Independent acceptance pending. |
| B · Access and security | VERIFIED WITH LIMITATIONS | Confirmed defects remediated in code. Edge, real identity and independent review pending. |
| C · Integrity | VERIFIED WITH LIMITATIONS | Fresh install, upgrades and restore passed. Old build rejects new schema. Production-compatible fallback unresolved. |
| D · Live intelligence | BLOCKED | Built-in guidance and controlled provider passed. No authorized live evaluation. Do not advertise model performance. |
| E · Design | VERIFIED WITH LIMITATIONS | Supported editors and attachment path passed. Full CAD automation and vendor synchronization NOT IMPLEMENTED. Experimental kernel UNSUITABLE FOR PRODUCTION. |
| F · Operations | PARTIALLY IMPLEMENTED | CI and local procedures passed in scope. Real mail, operational paging and remote backup recovery remain open. |
| G · Performance | VERIFIED WITH LIMITATIONS | Local burst evidence below. Sustained commercial capacity unknown. |
| H · Commercial and privacy | PARTIALLY IMPLEMENTED | Disclosures updated. Legal, support and handling commitments require owner approval. |
| I · Launch control | VERIFIED WITH LIMITATIONS | Production-mode rehearsal passed. Real alternate domains and caches remain unverified. |

[Findings register](RELEASE_FINDINGS.md) · [Owner checklist](RELEASE_CHECKLIST.md) · [Production configuration](PRODUCTION_CONFIGURATION.md) · [Backup evidence](BACKUP_AND_RECOVERY.md) · [Incident and release runbook](RELEASE_RUNBOOK.md).

## Active surface and regression

The root Dockerfile builds React/Vite under apps/web and Express/Kysely under apps/server with shared TypeScript packages. Express mounts auth, access requests, reviews, workspaces, products, projects, Journeys, Studio, Orbit, dashboards, help, analytics, admin, catalog, voice and related services. See [route inventory](ROUTE_AND_API_INVENTORY.md) and apps/server/src/app.ts for actual middleware. Historical Next/Prisma, alternate self-hosted bundles and GitHub Pages pitch material are outside the runtime. Use the root image and current runbook. Experimental founder routes and host tools are excluded from production. Voice, optional connectors and external services are IMPLEMENTED BUT UNVERIFIED for commercial use. Restrict launch scope accordingly.

- All 325 local unit tests passed in four groups of 44, 114, 107 and 60. Root typecheck and build passed. Repeated the affected server tests and production configuration checks after policy changes. No known npm audit advisories in the checked lockfile. This does not cover image contents, third-party contracts or undiscovered issues.
- Auth, open registration, session persistence, logout, project creation and retry, idempotency, workspace modes, invitations, isolated accounts, resume, archive and restore passed. The loopback mail sink exercised failed delivery, resend, concurrent single-use confirmation and reset, and old-session revocation. No external message sent.
- Journey generation, ambiguity, explicit category correction, constraints, safety checks, dependencies, missing evidence, concurrent adaptations, stale decisions, separate approval, rejection and immutable history passed the exercised suites. Controlled-provider failures covered malformed output, rate limiting, outage and timeout. Scoped Orbit and controlled usage checks passed. No live model quality or spend measured.
- Chromium exercised desktop and mobile category selection, project switching, linked design and Orbit, wireframes, SVG export, interrupted saves, restored versions and manual external evidence. Six discipline cases saved and reopened. Sixteen synthetic extension cases passed transport checks. See [format matrix](docs/design-studio/03-project-artifacts.md). No certification, simulation, vendor sign-in or automatic CAD interpretation.
- Fresh PostgreSQL through 052 passed. Phase 4 fixtures retained four documents, eight revisions and 36 activities through 051. Populated 051 databases upgraded to 052. Phase 3 replay preserved prior identity and evidence. The [physical restore drill](BACKUP_AND_RECOVERY.md) matched nine table digests, 22 originals and a saved next action. Phase 5 failed closed against 052 with automatic migration off. A successful production rollback remains unproven.
- Production mode on loopback returned 200 for the holding page and database health, 307 for login and 503 for protected account access. The expired countdown remained closed. The production configuration matrix confirmed an explicit dual setting and HTTPS are required. No public origin was probed.

## Workload evidence

Linux cloud workspace, Node 24.22.3, PostgreSQL 18.4, two CPU quota, 8 GiB memory limit, single local server, pool of ten. One burst per tier during other build and browser work. Each user registered, logged in, read account context, created a project, advanced it with evidence, refreshed, used scoped built-in Orbit, saved a design and uploaded and checked a synthetic PDF. Test mode relaxes some rate limits. Measurements preceded the final account and production-only policy changes. No external calls, TLS, edge proxy or sustained soak. Project switching and concurrent adaptations were separate tests.

| Users | Requests | Errors | Requests/s | Overall median / p95 ms | Login p95 ms | Orbit p95 ms |
|---:|---:|---:|---:|---:|---:|---:|
|10|130|0|34.3|128 / 1170|1189|389|
|25|325|0|45.5|226 / 2110|3183|870|
|50|650|0|49.6|406 / 3560|5536|1717|

At 50 users p95 registration was 3731 ms, account 1109, generation 1010, Journey 820, progression 716, refresh 894, design creation 420, revision upload 594, design read 580 and download 464. Separate switch-and-compare samples took 392 and 174 ms and one proposal 522 ms. All tiers reached ten sampled database connections. Peak sampled process RSS was 348,336 KiB and ps reported up to 100% CPU. Authentication dominated tail latency. No query plan or saturation cause was independently established. The 85 originals totalled 22,286,490 logical bytes. Database size rose from 14,603,967 to 18,904,767 bytes because the repeated padding compresses well. Do not extrapolate to real files.

Recommend at most ten simultaneous **private pilot** users initially with monitoring, shared-IP testing and no paid provider. This is a proposed evaluation ceiling, not a capacity guarantee. Repeat on the exact target image with realistic files, historical quota scans, longer sessions, concurrent editing, database telemetry and approved provider calls before setting a public limit.

## Independent pilot and owner decisions

At widths 390 and 1280, login, registration, privacy and terms had one primary heading, no measured horizontal overflow and no unlabelled visible inputs in the DOM check. First Tab on login after cookie interaction reported BODY. Verify keyboard transitions, touch editing, zoom, screen readers and contrast independently. No accessibility certification.

Recruit at least five consenting first-time users across software, physical, service, research and hybrid projects, including mobile and assistive technology users. Use fictional projects. Ask each to register, explain the suggested next step, correct a category, save evidence, link an artifact, review a change, explain what Orbit knows and resume on another device. Record unassisted completion, confusion, errors, elapsed time and mistaken claims of verification. Stop on data or permission discrepancies. Require zero critical misunderstandings or lost work, investigate repeated friction and retest fixes. This is a proposed protocol. No participants were available.

Owner decisions include business identity, intended ages and markets, real contact and response times, pricing, processor and retention terms, independent legal and specialist review, mailbox and provider credentials, billing limits, staging infrastructure, backup operator and on-call ownership. See the checklist for the evidence required to change this verdict.
