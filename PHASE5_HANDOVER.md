# Phase 5 · Unified Design Studio

## Recovery and scope

Work started from clean phase4/product-type-intelligence at 660b2ac5347d2a522f8f4f556c0c8975e75862ec with 325 tests passing. No divergent local implementation was found. Work resumed from checkpoints b96dbce and 0cf7e92 on phase5/unified-design-studio. Use git rev-parse HEAD on that branch for the delivery revision. [Compare with Phase 4](https://github.com/AniruddhAlexanderKumar/pdlc/compare/phase4/product-type-intelligence...phase5/unified-design-studio).

Phase 4 chose the development path. Studio now uses that project's type to offer documentation fields and tools and to evaluate design evidence. Existing projects keep their identity and plans. Express, Kysely, PostgreSQL and React/Vite remain authoritative. The legacy application, launch gate, production settings, experimental CAD switch and previous branches were left alone.

## What changed

[Editor instructions, limits and per-format compatibility matrix](docs/design-studio/03-project-artifacts.md) cover upload, original retrieval, preview, native editing, export and revision support separately.

- The existing library, assignment checks, project routing, document locks, revision notes, restoration and requirement links serve both workflows. Shared design types extend diagram sources with structured entries, screen sets or external metadata. No second document store or separate project identity.
- In apps/web/src/design-studio, DiagramGuide adds editable discipline records alongside diagram boxes. ModelEditor adds dimensioned primitive projections. Wireframes and ArtifactEditor support screens, controls, linked playback, layout changes, undo and redo, revision saves and external submissions. ImportSource checks structured data before applying a draft. Recovery offers tab-local drafts. DesignReview exposes comments, original downloads and decisions. Existing concept boards, primitive solids, STL inspection and experimental sketches remain separate tools.
- In apps/server/src/routes/designs.ts, POST /api/designs accepts optional wireframe or external format for a project. POST /api/designs/:id/check-import validates without writing. POST /api/designs/:id/external accepts raw bytes and encoded JSON in X-Design-Metadata. Revision checks and duplicate detection protect prior work. GET /api/designs/:id/revisions/:revision/original returns a sandboxed attachment. GET and POST under the same revision's /events endpoint list and record decisions. Editors submit or resolve. A different authorized owner or admin can request changes or approve. New revisions require their own review.
- Server services studio-artifacts, journey-progression, journey-records and project-review check sources, evidence and version links. A qualifying file or populated screen can satisfy the relevant Studio prerequisite. Links alone, CSV, generic JSON and empty placeholders cannot. Completing work still requires the Journey action and applicable gates. Restoring creates a revision. A new head may change eligibility and flag an older requirement link for review. Historical completion stays recorded.
- Orbit uses authorized saved metadata, tool, version, unresolved issues, review history and trace gaps through existing context and assistant paths. No geometry reasoning, external fetching, autonomous operation or professional signoff. User descriptions are claims. Design review does not certify a prototype, verify testing or authorize release.

## Storage and operations

Migration 051_design_artifacts adds nullable design_revisions.original_file (bytea, 10 MiB maximum) and design_review_events with a composite revision foreign key and history index. Events are appended by the application and cascade on deletion of the parent revision. No backfill or destructive conversion. Run migration before starting the new server. No new dependency, vendor credential or production environment setting. No licensing change introduced. Plan for database growth, backups, restore tests and retention before enabling large-scale uploads.

## Evidence from isolated verification

| Area | Status | Observed result |
|---|---|---|
| Build and regression | IMPLEMENTED AND VERIFIED | npm run typecheck, npm test (325 passing, zero failures), npm run build passed. Vite bundle size and source map warnings remain. |
| Database compatibility | IMPLEMENTED AND VERIFIED | Local disposable PostgreSQL on 55441, fresh 001–051 and 050 upgrade passed. Phase 4 fixture hashes matched for four documents, eight revisions and 36 activities excluding the new nullable column. Its notes and Journey records tables were empty. Separate Phase 3 compatibility replay preserved legacy classification, progress and evidence. |
| Project and Journey | IMPLEMENTED AND VERIFIED | General API, personal workspace browser and failure checks, prelaunch, Journey smoke, adaptation, Journey UI, Phase 2 evaluation, unified project, product type matrix and product browser passed. Assistant status, environment, workspace and controlled responses, workspace modes, design studio and product CAD checks passed. |
| Native and mobile workflows | IMPLEMENTED AND VERIFIED | Chromium diagram editor, autosave integration, Studio home browser and integration, review, sketch editor and tools, Design Studio, artifact editor and discipline checks passed within the tested scope. Experimental CAD document persistence and reopen passed across restart. |
| External storage and security | IMPLEMENTED AND VERIFIED | API checks covered conflicting writes, duplicate submission, old checksums, restore, separate identities, trace drift, Orbit context, independent approval and requested changes, resolution, eligibility and invalid saves. Sixteen extension cases passed byte transport checks plus malformed, oversized and active-content rejection cases. Small synthetic fixtures establish handling only. |
| Full interoperability and editor breadth | PARTIALLY IMPLEMENTED | Manual file and HTTPS workflows. Saved STL mesh preview. Limited native exports and structured import. No general conversion. |
| External review of usability and scale | BLOCKED | No independent user panel, representative production workload or third-party application round trip available. |
| Live provider quality | BLOCKED | Controlled or deterministic services only. No authorized live provider evaluation performed. |
| Vendor synchronization and advanced engineering | NOT IMPLEMENTED | No OAuth connector, bidirectional sync, parametric exchange editing, PCB simulator or manufacturing certification. |

Earlier failures were investigated. PNG export hit the content security policy with a blob image and now uses a data URL. Older fixtures needed current project setup and labels. Orbit's initial design handler intercepted unrelated prompts and was narrowed. A Journey browser timeout passed on isolated rerun. The diagram browser check raced autosave during downloads and passed after explicitly saving before export. Experimental CAD restart initially refused a connection and passed after waiting for readiness. These reruns retain state assertions.

## Reproducible demonstrations

The scripts below create disposable accounts and inspect persisted state. In studio-disciplines.mjs each case creates a project, adds a record and box, waits for revision 2, checks the saved fields and project, then reloads the editor.

| Project | Saved example | Local workflow time |
|---|---|---|
| Physical water filter | Filter housing holds cartridge | 8.6 s |
| Mechanical transmission | Cover clearance and separate primitive projection view | 12.9 s |
| Electronics sensor | Display and reading status | 7.9 s |
| Cleaning service | Request a visit and show available slots | 8.9 s |
| Independent study | Visitor arrival question and arrival time | 8.1 s |
| Connected sensor and app | Device interface owned by app team | 7.5 s |

Times include navigation, autosave waits and concurrent testing on one local machine. They are not server latency benchmarks.

In artifact-editor-smoke.mjs a mobile banking project exercised linked screens, validated JSON import, prototype playback, SVG download, interrupted save and reload recovery. Mobile Chromium uploaded a PNG labelled with an external tool, opened the saved version and submitted review. A mechanical project exported a native STL, registered it as an external revision, opened the viewer, completed the task and returned to the step. The script checked Journey state through the API. No vendor session was involved.

## Reproduction

Use the existing Phase 1–4 handovers for local server configuration, controlled Assistant fixtures, prelaunch and legacy replay. Use only disposable databases. With dependencies installed, DATABASE_URL pointing at the isolated database and the built-in planner selected, run from repository root.

```sh
npm run typecheck
npm test
npm run build
npm run migrate
export PORT=4350 APP_URL=http://localhost:4350
node apps/server/dist/index.js
```

In a second terminal with the same environment and a ready local server run the following.

```sh
export SMOKE_URL=http://localhost:4350 SMOKE_ORIGIN=http://localhost:4350
export CHROMIUM_PATH=/usr/bin/chromium
npm run smoke -w @sv/server
npm run journey-smoke -w @sv/server
node apps/server/scripts/product-type-evaluation.mjs
node apps/web/scripts/product-type-smoke.mjs
node apps/server/scripts/design-artifacts-smoke.mjs
node --import tsx apps/server/scripts/studio-formats.mjs
node apps/web/scripts/artifact-editor-smoke.mjs
node apps/web/scripts/studio-disciplines.mjs
```

The older Studio scripts used a separate local instance on 5173 with CAD_NATIVE_EXPERIMENTAL=true for isolated testing only. Set STUDIO_PLAYWRIGHT_MODULE to the absolute playwright-core/index.mjs path and STUDIO_CHROMIUM_MODULE to a local ES module exporting a default object with executablePath returning the Chromium path asynchronously and args for local SwiftShader rendering.

```sh
export STUDIO_TEST_URL=http://localhost:5173 BROWSER_EXECUTABLE=/usr/bin/chromium
export CAD_BROWSER_URL=$STUDIO_TEST_URL STUDIO_REVIEW_BASE=$STUDIO_TEST_URL DESIGN_BROWSER_URL=$STUDIO_TEST_URL
for suite in design-editor-browser design-autosave-integration studio-home-browser studio-home-integration studio-review cad-sketch-editor cad-sketch-tools design-studio
do
  node apps/web/scripts/$suite-smoke.mjs || exit 1
done
```

## Release boundaries

- The experimental kernel's advanced acceptance gates remain unresolved. Sketch smoke results do not change that. Projections describe primitive extents only. No general assembly solver, tolerance validation, geometry diff, electrical simulation or native specialist format editing. Comparisons summarize saved properties. Wireframes do not implement responsive runtime behavior, multi-selection or freehand drawing.
- Guidance is deterministic and English-language. No automatic design generation. Recovery is scoped to the current tab and available storage. External files must be reselected. Check history after ambiguous network failures. Model editing has fewer recovery controls.
- Upload checks inspect signatures and envelopes. They cannot establish file safety or specialist correctness. Public HTTPS checks cannot guarantee destination safety. No server retrieval. Keep downloads untrusted. Review malware controls, cumulative quotas, retention and concurrency under load. The upload limiter is 20 per minute per user.
- Verify real vendor samples, live AI, mail delivery, accessibility, mobile devices, user comprehension and specialist requirements separately. Conduct an independent security and release review. The comprehensive deployment-readiness audit can begin with these open findings. No production signoff, merge, launch gate change or deployment.
