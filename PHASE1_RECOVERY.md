# Phase 1 recovery and verification

## Starting point

The recovered Codex work was uncommitted on `phase1/project-workspaces` at `075c82f`. Commit `da951bb` preserves that working tree before the merge of `origin/main` at `1543f50`, which brought in the approved pre-launch gate. The React/Vite frontend and Express/Kysely backend in `apps/` are the active build. The public endpoint served the existing Vite application and a healthy Express API when inspected. The checked-in gate was available in the branch and production activation remains operator-controlled.

[PR #24](https://github.com/AniruddhAlexanderKumar/pdlc/pull/24) and [PR #27](https://github.com/AniruddhAlexanderKumar/pdlc/pull/27) were both open. PR #24 rewrites overlapping signup and session entry code. PR #27 has useful workspace and navigation concepts, but its browser integration job failed. Its migration 050 competes with the recovered migration, and its duplicate handler queries inside a PostgreSQL transaction after a unique violation. Its current form cannot be safely layered over the recovered implementation. Both PRs remain available as references. The recovered route retains one project entity, one creation transaction, and one migration path from main.

## Data and behavior

- `projects.id` is the shared identity. Migration `050_personal_workspaces` adds the original description, creation key, generation source, archive timestamp, the linked product record, and per-user resume state. Existing project IDs and work are preserved. A standalone legacy product stays available under Products where a reliable project relationship cannot be established.
- `POST /api/projects/personal` uses the existing adaptive generator and validates the result before atomically writing the project, Journey, product and stage history. Replay compares the original payload under a PostgreSQL advisory lock scoped to user, workspace and key. Project rename and description edits preserve the original description and existing Journey.
- The project folder and stable URL supply Journey, Design and Orbit context. Server lookups enforce the active workspace. The scoped Orbit experience uses run lineage to verify project ownership. Historical messages without verified run lineage remain accessible through their legacy conversation, outside scoped context. Native Design capabilities reuse the existing editor and artifact APIs.
- Team and demo entry points remain separate. The pre-launch Express gate is inherited from main. `PRE_LAUNCH_MODE=false` is appropriate for isolated test environments.

## Reproduce

Use a disposable PostgreSQL database and install Chromium. Build from this branch using the root package scripts.

```bash
npm run typecheck
npm test
npm run build
npm run migrate
NODE_ENV=test APP_URL=http://localhost:4000 MIGRATIONS_ON_STARTUP=false npm start
```

In a second shell using the same local `DATABASE_URL`, run the browser and API smokes. Set `CHROMIUM_PATH` if using system Chromium.

```bash
PERSONAL_SMOKE_ORIGIN=http://localhost:4000 node apps/web/scripts/personal-workspace-smoke.mjs
node apps/server/scripts/personal-project-failure-smoke.mjs
npm run journey-smoke --workspace @sv/server
JOURNEY_UI_BASE=http://localhost:4000 node apps/web/scripts/journey-ui-smoke.mjs
```

For gate isolation, run a second compiled server with `PORT=4016 PRE_LAUNCH_MODE=true` against the same disposable database, then run `node apps/web/scripts/pre-launch-smoke.mjs`. For an upgrade, migrate a separate disposable database at main through `049_studio_concepts`, seed representative projects and saved work through the application, capture record counts and identifiers, then use this branch's migration runner. The upgrade tested here preserved 4 users, 3 projects, 44 Journey activities, 3 design revisions and 6 records.

The failure smoke exercises valid personalization, malformed output, upstream unavailability, timeouts, conflicting concurrent requests and transaction rollback using a controlled HTTP provider and a PostgreSQL fixture. It does not establish live AI service quality. The browser tests use built-in project-aware Orbit guidance. Production credentials, customer records and external CAD services are outside this verification.
