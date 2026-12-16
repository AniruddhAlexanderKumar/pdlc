# Remediation evidence

Technical commit [4edfe4947930c9f5f2db0ede56c11f167987862b](https://github.com/AniruddhAlexanderKumar/pdlc/commit/4edfe4947930c9f5f2db0ede56c11f167987862b) on final/release-remediation. Only isolated synthetic accounts and test databases were used. No production credentials, public deployment or live billing.

## Original job and reproduction

Retrieved both complete logs for [49594444704](https://github.com/AniruddhAlexanderKumar/pdlc/actions/runs/49594444704). Static 152720468505 succeeded. Database/browser 152720469243 failed in the aggregate integration step after the production image probe. Each original failure was reproduced locally with the release configuration and each affected script rerun. Initial parallel browser startup timeouts required individual retries. The regular disk became read-only during local execution. Modified files were recovered into a temporary in-memory checkout based on the same commit. No reset was used.

Paths below are relative to apps/web/scripts or apps/server/scripts. Lines refer to the original scripts. All eight corrected scripts passed in [the first remediation run](https://github.com/AniruddhAlexanderKumar/pdlc/actions/runs/49603530461). Local results span the two technical commits. The final hosted run below is the exact revision check.

|Script and original observation|Cause and correction|Regression outcome|
|---|---|---|
|studio-home-integration-smoke.mjs 15, New sketch name timeout|A positive experimental sketch test ran with its API disabled. .github/workflows/ci.yml gives only that unchanged test a separate enabled test process. Release tests run with CAD off.|Sketch geometry, autosave and reload passed. Separate disabled API and navigation checks retained.|
|studio-review-smoke.mjs 54, Lamp mood absent|Automation forced file selection on a disabled field. Image submission was refused. Assert disabled control, 403 and no image, then save the pinned concept without an image.|Concept, isolation, comparison, comment, editor and local inspection passed.|
|journey-ui-smoke.mjs 325, lamp.stl link timeout|Original links and uploads are closed. Seed a historical record in the disposable DB. Require metadata without a link, immutable versions, denied replacement and downloads, and separately test native output.|Release snapshot, approvals, mobile, switching and generated geometry passed. A local Record change timeout under concurrent load cleared on rerun without an assertion or timeout change.|
|amy-product-smoke.mjs 233, prototype-evidence.txt timeout|Disabled attachment input. Use historical metadata and require absence of a live link.|Assignee, pending readiness, owner approval and completion passed. Live Orbit was explicitly skipped.|
|personal-workspace-smoke.mjs 267, 403 vs 201|Upload denied before storage. Require transfer_disabled and no file row. Seed a prior version and verify outsider metadata isolation separately from uniform transfer denial.|Personal and team switching, preserved project, replay, resume, archive and isolation passed.|
|design-artifacts-smoke.mjs 25, 403 vs 400|External creation is denied before linkage validation. Test wrong-project 400 with a native wireframe, 403 for external input and simultaneous writes, and unchanged head.|Native validation, trace drift, review separation, evidence and isolation passed.|
|studio-formats.mjs 44, 403 vs 201|No external document may be created. Test positive format identification, hash, invalid fixtures and blocked writes and reads for each format.|16 extensions passed with no head advance. No positive file transport claimed.|
|journey-adaptation-smoke.mjs 179, 403 vs 201|Denied attachment cannot count as evidence. Assert exact denial and no file record, then require valid pinned native evidence.|Evidence, dependency, scoped fallback, concurrent approval and stale-decision checks passed.|

The shared historical-file.mjs helper requires test mode, loopback and a database ending in _test. It creates only synthetic prior state. product-type-evaluation.mjs separately reproduced a 403 on required research evidence. It now asserts 403, rejected completion and missing evidence before exercising an existing historical record. Ten persisted graphs passed locally. storage-accounting.mjs passed personal, project and workspace contention locally. See [file limitations](FILE_SECURITY_ACCEPTANCE.md).

## Final technical checks

- Local Node 24.22.3 typecheck, production build and unit suites passed. 45 + 114 + 110 + 60 = 329 passed, zero failed or skipped. Local Docker build could not create its cache on the read-only disk. Use hosted Docker evidence below. Bundle-size warnings remain.
- Local final PostgreSQL 17.12 migrations reached 053. release-containment.mjs passed scoped export, unauthenticated denial, historical metadata, native restore, denied original restore and GET/HEAD restrictions. A custom pg_dump archive passed checksum verification and transactional pg_restore into a second empty database. release-digest.mjs matched all 89 public tables and one seven-byte original before any new activity. Archive SHA-256 `db59c29e003ca683e2b88ccb5013f7e8f5442aefef832c2108df60e0a14e89b8`. Both report hashes `73b25ea0e63a51d104dc946ab69cda6a0b5ee827fd3b611b5544cd47163c0450`. This is a synthetic logical restore only.
- Local release-mail.mjs passed on the restored test database with a loopback sink. Delivery rejection, resend, expired and concurrent redemption, login and stale-session invalidation were exercised. No real delivery. Local assistant-environment smoke passed during remediation. The disabled planner test uses a configured endpoint with mocked fetch and requires zero calls and template source. Controlled failure and isolation evidence cannot establish universal egress prevention, actual provider costs or live quality.
- apps/web/public/pre-launch/index.html sets 19 December 2026 at midnight UTC+05:30. countdown.js reads that time element. pre-launch-smoke.mjs checks title, description, displayed date, UTC instant, expiry and continued closure. release-config.mjs tests production origin and explicit authorization combinations.

## Hosted result on 4edfe4947930c9f5f2db0ede56c11f167987862b

[Run 49604697985](https://github.com/AniruddhAlexanderKumar/pdlc/actions/runs/49604697985) completed successfully. Both jobs ran.

- [Static 152757282391](https://github.com/AniruddhAlexanderKumar/pdlc/actions/runs/49604697985/job/152757282391) passed install, credential pattern check, typecheck, production restrictions, 329 tests and build on Node 22.
- [Database and browser 152757282882](https://github.com/AniruddhAlexanderKumar/pdlc/actions/runs/49604697985/job/152757282882) passed PostgreSQL 17 migration, local mail, disabled ads checks, Docker build and health probe, Intelligence admin and isolation, pre-launch, containment and account export, founder boundaries, all eight corrected scripts, workspace and Orbit fixtures, project failure recovery, ten categories, Beginner through Advanced at four widths, ten persisted graphs and three quota races. No job step was skipped. The optional live Orbit subcheck inside amy-product-smoke was explicitly skipped and has no live acceptance result.

This pass applies to a closed release configuration and separate experimental fixture. It does not validate file transfer, live services, public staging, production recovery or independent approval.

## Follow-up verification of the existing remediation branch

The remote already contained both technical commits and documentation through 8104280. A fresh clone fast-forwarded from the verified baseline. GitHub returned success for both jobs in run 49604697985 with no skipped steps. Both logs identify 4edfe4947930c9f5f2db0ede56c11f167987862b. No new technical revision or hosted rerun was needed for this evidence update.

- Reproduced all eight original failure signatures using the verification scripts, including individual retries after startup and parallel navigation failures. Some originals ran against the corrected application's unchanged denial policy. All eight corrected scripts exited zero on loopback PostgreSQL 16 and Chromium. Only the sketch fixture used experimental CAD. Live Orbit remained skipped.
- Node 24 typecheck, 329 unit tests, production build, migrations through 053, release-config, loopback release-mail, release-containment and the three storage races passed. The build emitted source map warnings. Development browser logs showed duplicate React key warnings during concurrent tests. Their source was not isolated.
- A fresh custom pg_dump and single-transaction pg_restore into a second disposable database produced identical release-digest reports with SHA-256 adb2390d9a8e4432b0e8a98c863bc618887fdd41b5a79600d35ea8712342ed68. This does not establish production recovery targets.
- The follow-up local Docker build started on the baseline and was cancelled under disk pressure. The final image build and health evidence comes exclusively from the hosted technical run. No external acceptance changed.

## Current assessment

The remote already included corrections through 6858fb1. The original verification tip and parent matched the supplied hashes. Both original job logs were retrieved again. The eight failures above were reproduced with scripts extracted from a883bbb against the local remediation server with CAD off, using fresh synthetic accounts. This isolates the policy conflict without reverting the app. All four original timeouts matched the original locators and the four failed requests returned 403.

### Additional findings and changes

- CI previously checked that a fixture report existed without restoring it. Commit c599ca1 updates .github/workflows/ci.yml and DEPLOYMENT.md. After integration processes exit, the service's PostgreSQL 17 tools dump the synthetic database and verify the archive checksum. A single-transaction restore into a fresh database must match the source digest report byte for byte. The check includes stored design originals. Failure stops acceptance.
- A repeated React console warning was traced to ProjectTrace and ConceptBoard using the same sibling key on the concepts tab. In bfeee7d, apps/web/src/pages/DesignStudioHome.tsx gives the concept panel a distinct prefix while retaining project-specific remounting. The new assertion in apps/web/scripts/studio-review-smoke.mjs failed before the fix and passed afterward. No layout, file permissions or release settings changed.

### Local evidence

- Node 24.22.3 passed typecheck, production build, release-config and 329 tests across four suites with zero failures and zero skips. Migrations reached 053. Disposable PostgreSQL 17 and Chromium were used. The local mail sink, assistant-environment, assistant-controlled, release-containment and all three corrected server scripts passed. Controlled provider fallback and accounting do not demonstrate live service quality or cost. The optional live Orbit case remained skipped.
- A separate local PostgreSQL 17 container passed migration and containment, then the new CI recovery commands. Archive SHA-256 was `ebe9250b855dc142c62a31d8a19196dcc170129974ec9b1465f7a38e66ccbfd9`. Both reports hashed to `bb62719986c36db2430beee83e58c6e3cacf8c0a751e2c071c68e8a4a7d17535` across 89 tables and one seven-byte original. This synthetic rehearsal preceded the panel-only fix.
- Local Docker builds stopped with an npm exit-handler error. A temporary offline build using cached dependencies compiled the application but ran out of disk during image assembly. No local image health pass is claimed. The hosted job uses the unmodified Dockerfile.
- All five corrected browser scripts passed locally. Journey UI timed out once at Mark step done during disk exhaustion, then passed unchanged after temporary build cache cleanup. The timeout's cause was not established. Only the isolated sketch process enabled CAD. The release configuration kept it off.

### Final technical CI

[Run 49712540907](https://github.com/AniruddhAlexanderKumar/pdlc/actions/runs/49712540907) succeeded. Both logs identify `bfeee7d0081628fb8d882206ca76c24e3f01bddd`. Both jobs executed and no job step was skipped.

- [Static 153136303800](https://github.com/AniruddhAlexanderKumar/pdlc/actions/runs/49712540907/job/153136303800) passed typecheck, configuration, all 329 tests and production build.
- [Database and browser 153136304321](https://github.com/AniruddhAlexanderKumar/pdlc/actions/runs/49712540907/job/153136304321) passed migrations, mail fixture, Docker build and health, administrative checks, all eight corrected scripts, containment, account export, ten categories, three levels at four widths, quota races and the new recovery comparison. The optional live Orbit subcheck was skipped inside the browser script. No live provider, inbox delivery, approved scanner, staging rehearsal or independent sign-off is inferred.
