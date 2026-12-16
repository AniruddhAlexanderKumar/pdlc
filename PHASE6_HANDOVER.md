# Phase 6 handover · 14 December 2026

**NO-GO. Keep the holding page active.** Read [decision](RELEASE_READINESS_REPORT.md), [findings](RELEASE_FINDINGS.md), [checklist](RELEASE_CHECKLIST.md), [configuration](PRODUCTION_CONFIGURATION.md), [recovery](BACKUP_AND_RECOVERY.md) and [runbook](RELEASE_RUNBOOK.md).

Started from clean phase5/unified-design-studio at a65032defde42035f79a629c6668782421208d4b. Remote main and Phases 1–5 preserved. The candidate branch is phase6/market-deployment-readiness. Recovered checkpoints 46aa83b (defaults, quota and CI), 15a4403 (account policy, migration, mail and workload), and 0e2ca34bfc0171c3d99610e9885f08cac09dbbd8 (origin, operator and recovery). This last SHA is the code baseline. Subsequent reporting changes do not alter the application. [CI evidence](https://github.com/AniruddhAlexanderKumar/pdlc/actions/runs/49329478066) · [Diff](https://github.com/AniruddhAlexanderKumar/pdlc/compare/phase5/unified-design-studio...phase6/market-deployment-readiness).

## Reproduce with no production secrets

Use Node 22 as in CI, PostgreSQL 17 or the locally exercised 18.4 and Chromium. Run from repository root in a clean shell with no real SMTP or AI configuration. Prepare a disposable database called final6test. Set DATABASE_URL to its loopback URL. The scripts create accounts, revisions and projects. Never aim them at a deployed service.

```sh
set -eu
export NODE_ENV=test HOST=127.0.0.1 MIGRATIONS_ON_STARTUP=false
export PORT=4450 APP_URL=http://localhost:4450
export SMOKE_URL=$APP_URL SMOKE_ORIGIN=$APP_URL PERSONAL_SMOKE_ORIGIN=$APP_URL JOURNEY_UI_BASE=$APP_URL
export CHROMIUM_PATH=/usr/bin/chromium
npm ci
npm run typecheck
npm test
npm run build
npm run migrate
node apps/server/scripts/release-config.mjs
node apps/server/scripts/release-mail.mjs
node apps/server/dist/index.js
```

In another terminal with the same exports after health returns 200 run the following. The previous handovers and .github/workflows/ci.yml supply the separate gate, browser fixture, disabled-feature and experimental CAD environments.

```sh
set -eu
npm run smoke -w @sv/server
OPEN_REG_TEST_URL=$SMOKE_URL OPEN_REG_TEST_DB=$DATABASE_URL node apps/server/scripts/open-registration-smoke.mjs
npm run journey-smoke -w @sv/server
for suite in phase2-evaluation product-type-evaluation journey-adaptation-smoke personal-project-failure-smoke assistant-controlled-smoke design-artifacts-smoke
do
  node apps/server/scripts/$suite.mjs
done
node --import tsx apps/server/scripts/assistant-workspace-smoke.mjs
node --import tsx apps/server/scripts/studio-formats.mjs
for suite in personal-workspace-smoke product-type-smoke journey-ui-smoke unified-project-smoke artifact-editor-smoke studio-disciplines
do
  node apps/web/scripts/$suite.mjs
done
npm audit
npm audit --omit=dev --workspace @sv/server
npm audit --omit=dev --workspace @sv/web
```

For quota races restart the local process with just one of DESIGN_USER_MIB, DESIGN_PROJECT_MIB or DESIGN_WORKSPACE_MIB set to 1. Run node apps/server/scripts/release-quota.mjs per configuration. The workload script requires a separate disposable server with APP_URL and SMOKE_URL both set to http://127.0.0.1:4470 and PORT=4470. Run node apps/server/scripts/release-workload.mjs once on an idle fixture. For exact evidence use the recorded environment in the report. For restoration use release-digest.mjs on both sides while writers are stopped.

## Failure and rerun log

- Seven autonomous runner cases expected the old default. The test fixture now opts in explicitly. All 325 passed and the isolated production policy matrix denied privileged operations.
- Personal failure and controlled provider scripts rejected the original database name. Reran on named test databases with no guard changes. Both passed.
- The first quota fixture returned 400 for missing required metadata. Filled the actual contract before rerunning all three cases. A digest preflight on an empty original set refused to pass. The completed recovery fixture had 22 verified originals.
- The first upgrade check started before the old server was ready. Reran the legacy replay with readiness confirmed. The first auth typecheck lacked selected login fields. Corrected the select and reran.
- The synthetic diagram editor timed out waiting for revision 2 during parallel workloads. It passed unchanged in isolation. Treat the timing sensitivity as unresolved test flakiness.
- Local Docker npm installation returned an exit-handler error. An offline scratch build installed dependencies but was canceled before disk exhaustion. The standard Dockerfile subsequently passed build and health on GitHub. Local builds emitted bundle and source map warnings.
- Restored login changed the user digest as expected. Rollback comparison used a new post-login baseline. The old process refused startup and left that baseline intact.

## Next work and Copilot boundaries

The owner should first arrange private staging, approved mail and provider evaluation, restore and rollback drills and legal review. For provider acceptance cap calls and spend in advance. Evaluate software, physical, service, research, hybrid, ambiguous and specialist cases. Record model/version, generation source, latency, usage, relevance, omissions, unsupported claims and safe fallback. Require reproducible structural assertions and independent review. Avoid customer data.

Presentation work may branch from the technical SHA above. Limit edits to apps/web/src/index.css and presentation markup under pages and components, including Journey, Auth and Studio. Preserve accessible labels, focus, pending and failure messages, keyboard behavior and responsive layouts. Keep routing, identifiers, hooks, state transitions, request payloads, cache keys, recovery storage, model and upload logic unchanged. Do not change apps/server, shared contracts, migrations, role checks, approval, evidence, provider, pricing or launch controls. Keep /api/auth, /api/projects, /api/journeys, /api/designs and /api/assistant contracts stable. Repeat full CI, pending email, mobile and desktop project creation, override, evidence, design save and conflict, Orbit scope, resume, gating and accessibility checks after polish.
