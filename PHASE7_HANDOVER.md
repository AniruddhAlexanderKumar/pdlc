# Phase 7 recovery
Clean cbde902, baseline 325 tests passing. Existing diagram, simple single solid in mm, fixed frames, external records, review and Orbit metadata are reusable. No per-project skill setting. Advanced kernel acceptance remains unresolved. Preserve the production restrictions and NO-GO verdict. Next extend existing schemas and UI, verify on isolated databases and CI.

Checkpoint 1. Added 053 user/project preference, scoped Studio and Orbit guidance, category tool selection, starter diagrams and bounded document extensions. Migration from 052 passed. Typecheck caught an overlap between optional part IDs and Orbit action IDs. Orbit retains only the four previous editable primitive fields. Next implement actual mesh composition, dimensions and custom screen editing.

Checkpoint 2. Multi-part geometry, unit conversion, SVG drawings, custom screen properties and cross-screen control copies implemented. New matrix passed 30 combinations at 390 and 1280 pixels including persisted switching, isolation, revision integrity and Orbit dimensions. 328 unit tests passed. Populated Phase 6 upgrade matched all non-migration digests. Next complete component organization, level-specific controls and final regression.

Checkpoint 3. Added grouping, selected-only preview, origin distances, tolerance notes and Journey part cost references. Regression scripts passed locally, including separate preferences for team members and all three original quota limits. Added the new browser matrix to Phase 7 CI. Verify the exact pushed technical SHA before release review.

## Final technical handover

Branch [phase7/advanced-design-studio](https://github.com/AniruddhAlexanderKumar/pdlc/tree/phase7/advanced-design-studio) started at Phase 6 `cbde9025bc7ffa8910f340d2396b908505530449` (technical baseline `0e2ca34bfc0171c3d99610e9885f08cac09dbbd8`). [Compare changes](https://github.com/AniruddhAlexanderKumar/pdlc/compare/phase6/market-deployment-readiness...phase7/advanced-design-studio). No pre-existing local edits needed recovery. No merges, production actions, new dependencies, paid services, new licensed assets or changes to launch conditions.

Read [capabilities](DESIGN_STUDIO_CAPABILITIES.md), [acceptance and performance](DESIGN_STUDIO_ACCEPTANCE.md) and [release delta](RELEASE_FINDINGS.md). **Commercial release remains NO-GO.** This is a bounded editor upgrade. The exact CAD gate is still open.

### Technical history

- 4ce9a25 added preference storage, scoped guidance and category menus. Shared types and kit definitions live in packages/shared/src/design.ts. The library and editor use the same React Query key across components, partitioned by workspace, user and project.
- 4900954 extended the existing model, projection and frame editors. Existing documents retain their primary dimensions and optional fields. Multi-part export reuses packages/cad-core. The same server validation limits apply at all levels.
- 5e05892 added organization, part references, isolated preview and CI coverage. Saved documents remain authoritative. No live link to a supplier, quote or external design service is implied.
- 9c9baed fixed two browser locator ambiguities without removing assertions. The remaining handover changes are documentation only.

### Storage and operations

Apply Kysely migration 053_studio_preferences after 052. The only new table stores one constrained level per user/project pair with cascading foreign keys. GET and PUT /api/designs/preferences/:projectId use the authenticated user and workspace. A missing row yields null. Writes upsert a preference, with the last committed choice prevailing. Changing level never calls the revision save endpoint. Existing autosave still applies to independent document edits. Review permissions and optimistic version checks are separate.

Use the [Phase 6 isolated environment instructions](PHASE6_HANDOVER.md#reproduce-with-no-production-secrets) and [.github/workflows/ci.yml](.github/workflows/ci.yml) for separate service ports, gated tests, image checks and test-only databases. With DATABASE_URL targeting a new disposable PostgreSQL database, no provider secrets, and local Chromium installed, run from repository root in Bash.

```sh
set -eu
export NODE_ENV=test HOST=127.0.0.1 PORT=4550 APP_URL=http://localhost:4550
export SMOKE_URL="$APP_URL" CHROMIUM_PATH=/usr/bin/chromium
npm ci
npm run typecheck
npm test
npm run build
npm run migrate
node apps/server/dist/index.js & api=$!
trap 'kill "$api"' EXIT
for i in $(seq 1 40); do
  if curl -fsS "$APP_URL/api/health" >/dev/null; then break; fi
  sleep 1
done
node apps/server/scripts/design-artifacts-smoke.mjs
node --import tsx apps/server/scripts/studio-formats.mjs
node apps/web/scripts/studio-levels.mjs
node apps/web/scripts/studio-disciplines.mjs
node apps/web/scripts/artifact-editor-smoke.mjs
```

For upgrade verification, restore a disposable populated 052 copy, run node apps/server/scripts/release-digest.mjs before and after npm run migrate, compare unchanged rows and originals excluding migration bookkeeping, then run editor tests. The additional whole-database comparison used ordered row hashes on a second restored copy. Local exploratory timing and download probes are reported separately from checked-in scripts.

### Next engineering work

Profile mesh generation and rendering on physical devices. Verify interrupted session recovery under network loss for each editor. Expand user testing of terminology and diagram guidance. Require separate geometry, licensing and interchange acceptance before adding manufacturing functions. Retain review, validation, preference scoping and experimental boundaries during presentation refinement.

Before any release decision obtain authorized live AI quality and cost evidence, real SMTP verification, staging parity, monitored sustained load, production-equivalent backup restoration and compatible rollback, independent privacy and security assessment, user acceptance and legal and business approval. Keep the launch gate active.

## Hosted verification

[GitHub Actions run 49470591551](https://github.com/AniruddhAlexanderKumar/pdlc/actions/runs/49470591551) passed both jobs for exact technical SHA `9c9baed642ced6fc542fc460f5fb77d4b534302e`. Static verification, clean installation, typecheck, tests, build, PostgreSQL migrations, production Docker build and image health, API and browser regressions including the new level matrix passed. Image verification used a test database. This does not authorize deployment. The closing documentation commit is separate from this run.
