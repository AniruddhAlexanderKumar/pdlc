# Unified project intelligence

## Recovery and Phase 2 gate

Started 14 December 2026 at clean phase2/adaptive-journey 9e21c60. The remote tip matched, main remained 1543f50 and Phase 1 remained 887385b. No Phase 3 branch existed. The React/Vite and Express/Kysely apps use projects.id across personal resume, Journey, Design and scoped Orbit. Reviewed PHASE2_HANDOVER.md, the project lock, evidence and dependency checks, design revisions, adaptation snapshots, Assistant context and both message and run paths.

The message endpoint used the general workspace batch planner for named task edits even though individual confirmation handlers remained. Restored scoped, validated proposals and deterministic project and help reads. The controlled smoke now seeds zero credits for its own disposable account because the service grants an initial allowance by default. It uses the supported explicit creation syntax with quoted names and a project key. The localhost provider fixture exercises fallback, 37-token settlement and invalid usage. No original assertion was removed. Added three ambiguous ideas and four specialist routes.

On disposable PostgreSQL 18.4, all 322 unit tests, typecheck, build, migration through 050, three repaired Assistant checks, Assistant workspace, design API, Journey API, adaptation, ten-description evaluation, provider failure and gate checks passed. No live model credentials or authorized live endpoint were configured. Independent non-technical usability validation and release review remain outstanding. Phase 2 external acceptance remains open.

Phase 1 personal and full Journey UI smokes passed on the repaired baseline before new implementation. The available repository checks passed. The live evaluation, independent usability validation and commercial release review are separate outstanding checks.

## First implementation checkpoint

The existing repeatable-read context now includes requirements with design decision links, saved revision metadata and pending impacts. Owner/admin decisions append to journey_activity_revisions under the project lock, with optimistic checks on both versions and the prior decision. They grant no verification or approval. The Journey, Studio and Orbit panels share the same projectTrace projection. Existing adaptation impact traversal now includes explicitly linked designs. A new Chromium and API smoke passed on localhost, exercising trace creation, isolation, change conflicts, progression and Orbit responses.

## Engineering report

Branch [phase3/unified-project-intelligence](https://github.com/AniruddhAlexanderKumar/pdlc/tree/phase3/unified-project-intelligence) starts from 9e21c60. See [the full diff](https://github.com/AniruddhAlexanderKumar/pdlc/compare/phase2/adaptive-journey...phase3/unified-project-intelligence) or run `git diff --name-status 9e21c60..HEAD`.

- **Shared context.** The server services project-trace, assistant-project-context, project-review and project-brief use the project’s existing Journey, records, decisions, approvals and design revision metadata. Both the Orbit runner and the legacy conversation endpoint use the new review formatter. The workspace file list and native editor remain unchanged.
- **Traceability.** The journey-records route serves the owner/admin confirmation action and authorized read model. ProjectTrace appears in Journey, Design Studio and Orbit. A decision is attached to a requirement’s activity and can reference an independent design in that project. Current and pinned version numbers allow the UI to show drift. Historical titles stay pinned. No data migration, new table or added dependency.
- **Change control.** Journey adaptation impact analysis includes linked document heads and the associated activity graph. Stale decisions and revisions cause conflicts. The user can prepare a follow-up in Journey from the stale-link notice or hand a project review to Journey from Orbit. A draft does not write changes. Existing proposal approval roles and audit events still apply.
- **Evidence and review.** A project review shows selected open requirements, evidence gaps, decisions, pending and approved changes and a viewer-eligible next action. It calls out possible mismatches between an explicit maximum and a larger value in the same units. Those comparisons require human interpretation. No geometry, test or compliance claims are inferred. The project brief includes pending work and decision versions.

## Reproduction

Use an empty disposable local PostgreSQL database named phase3test and a local Chromium install. Use separate shells with the same environment for the normal server, gate server and checks. Run only on isolated infrastructure. The failure suite creates temporary triggers and the Assistant fixture provisions a local test model and modifies a disposable account allowance.

```bash
export DATABASE_URL=postgresql://postgres@127.0.0.1:55441/phase3test
export NODE_ENV=test MIGRATIONS_ON_STARTUP=false APP_URL=http://localhost:4000
export CHROMIUM_PATH=/usr/bin/chromium SMOKE_URL=$APP_URL SMOKE_ORIGIN=$APP_URL
export JOURNEY_UI_BASE=$APP_URL PERSONAL_SMOKE_ORIGIN=$APP_URL
export DESIGN_SMOKE_URL=$APP_URL API_BASE=$APP_URL
export ASSISTANT_TEST_URL=$APP_URL ASSISTANT_TEST_DB=$DATABASE_URL
export WORKSPACE_SMOKE_URL=$APP_URL WORKSPACE_SMOKE_DB=$DATABASE_URL
npm ci
npm run migrate
npm run typecheck
npm test
npm run build
npm start
# Second terminal
PORT=4016 PRE_LAUNCH_MODE=true npm start
# Third terminal
npm run smoke --workspace @sv/server
npm run journey-smoke --workspace @sv/server
node apps/server/scripts/phase2-evaluation.mjs
node apps/server/scripts/journey-adaptation-smoke.mjs
node apps/server/scripts/personal-project-failure-smoke.mjs
node apps/server/scripts/assistant-status-smoke.mjs
node apps/server/scripts/assistant-environment-smoke.mjs
node apps/server/scripts/assistant-controlled-smoke.mjs
node --import tsx apps/server/scripts/assistant-workspace-smoke.mjs
node apps/server/scripts/workspace-modes-smoke.mjs
node apps/server/scripts/design-studio-smoke.mjs
node apps/server/scripts/product-cad-smoke.mjs
node apps/web/scripts/personal-workspace-smoke.mjs
node apps/web/scripts/journey-ui-smoke.mjs
node apps/web/scripts/unified-project-smoke.mjs
node apps/web/scripts/pre-launch-smoke.mjs
```

For the optional sketch API, start a third isolated server with `CAD_NATIVE_EXPERIMENTAL=true PORT=4122 APP_URL=http://localhost:4122 npm start`. Set CAD_SMOKE_URL to that local origin. Run `node apps/server/scripts/cad-documents-smoke.mjs`, restart the sketch server, then repeat with `--reopen`. The default server returned 404 for this disabled route as expected. The separately enabled API passed including restart. No production flag changed.

## Limits and release work

- The local provider covers transport, fallback and accounting. It is not evidence of semantic quality from a live model. No paid provider calls, SMTP or external CAD integration tests were attempted.
- The live review is bounded to recent or focused data. An absent link is a question for review. Arbitrary semantic contradictions, measurements across different units and inspection of CAD geometry are outside the verified feature set.
- Synchronization uses server reads, invalidation and visible-tab refresh. Existing answers represent their original snapshots. Ask again or refresh after another user changes the project. There is no real-time push guarantee or production-scale latency claim.
- Before release, evaluate live providers under an approved cost limit, validate with non-technical users, conduct an independent security and launch review and confirm the production gate configuration. No merge, deployment or release authorization is implied.

## Verification results · 14 December 2026

Implementation commits 4c4e6fc, bf078d8 and 3f6a481. The subsequent handover commit records verification. The working tree started clean. No unrelated user files, launch settings, deployment configuration, migrations or package manifests were changed.

| Check | Actual result |
|---|---|
| Root typecheck, tests, production build | Passed. 322 tests across four workspaces (44, 111, 107, 60). Vite reported existing bundle size and Tailwind sourcemap warnings. The final server-only change preserving historical labels passed the server build, typecheck, 107 tests, adaptation suite and unified workflow rerun. |
| PostgreSQL 18.4, API, workspace modes | Fresh migrations through 050, general smoke and workspace checks passed. No new schema to upgrade. |
| Journey | Ten-description evaluation, Journey smoke, concurrent adaptation and evidence checks, team approval and stale decision checks passed. |
| Assistant | Status, environment, controlled provider, workspace, personal creation failure and retry suites passed. All three formerly failing scripts retain their assertions. |
| Design | Design Studio API, product CAD, isolated native sketch API and sketch persistence after restart passed. |
| Browser | Chromium personal workspace, Journey UI, pre-launch and unified-project suites passed. Desktop and mobile viewports, native STL, project switching, team work and sign-in recovery exercised. |
| Cross-component state | A saved decision appeared in Orbit, a newer design triggered a mobile warning, drafting did not submit, an outdated approval conflicted, concurrent decisions returned 200 and 409, rejection left the requirement untouched and approval preserved a completed step. Orbit reflected the new recommendation and confirmed audience. The brief retained the earlier decision. Foreign designs were rejected across packaging, research and multidisciplinary projects. |

The first browser selector for the new form did not match the accessible select name. A role-based locator fixed the test. The isolated sketch flag and controlled provider setup above are necessary for those checks. The complete root test suite and the listed application checks were run. Unrelated standalone experimental founder, marketing and infrastructure fixtures are outside this verification. No production deployment was performed.
