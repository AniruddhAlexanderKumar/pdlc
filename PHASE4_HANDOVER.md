# Product-type intelligence

Development branch [phase4/product-type-intelligence](https://github.com/AniruddhAlexanderKumar/pdlc/tree/phase4/product-type-intelligence). [Generated examples](PHASE4_EXAMPLES.md) contain all stages, activity titles, evidence types, criteria, approval flags, prerequisite numbers and actual initial recommendations returned by the local API. Activity numbers are local to each example.

## Baseline and recovery

Started at clean phase3/unified-project-intelligence, 56d9cad9c2d8f1d0c0c05b2ef456611f722d1f51. Remote Phase 1 was 887385b, Phase 2 was 9e21c60 and Phase 3 matched. There was no Phase 4 branch or unfinished diff. Read PHASE3_HANDOVER.md and inspected shared planning, solo initialization, team previews, activation, project trace, scoped Orbit and existing regression coverage. No merge, launch gate change, production access or deployment. Run `git diff --stat 56d9cad..HEAD` for the complete inventory.

## Changes since Phase 3

- The shared adaptiveJourney module previously returned hybrid for multiple signals and the generator used hybrid as its unknown fallback. The new inference function weighs the subject of the description, audience boundaries, contrasting alternatives, combinations and specific intent phrases. Unresolved input returns undefined. The plan stores other with unknown provenance and a clarification prompt. An explicit type takes priority. Risk checks remain independent of that choice.
- The adaptive profile holds optional industry, technology, businessModel and subsystems in existing JSON. The first three record provenance separately. Subsystems describe proposed areas to review. No migrations, package changes, extra provider calls or replacement CAD implementation. Existing projects keep their persisted graphs and category IDs. A legacy hybrid without subsystems remains labelled Other or hybrid project in the shared trace.
- The shared adaptiveJourneyTemplates module composes specialized stages, parallel evidence records and gates around the existing budget, team, experience, schedule, stage and review logic. The shared schema still rejects invalid dependencies. Existing stage milestones and server recommendations follow the saved graph. Reported working versions start with prior evidence and retain validation. A subsystem agreement is a decision record, never automatic proof of integration.
- PersonalWorkspace shows the suggested type while typing. Users can select another or continue with the suggested path. The personal POST accepts an optional category enum. Local retry storage and concurrent request sharing include the choice. A conflicting explicit choice for an already committed creation key is rejected. NewProjectModal lets team users change the type and regenerate their preview before creation. Unedited suggestions retain inferred provenance.
- Server adaptive-journey maps new types onto existing template ancestry. The existing project-trace read returns the saved category, source and subsystems to ProjectTrace in Studio, Journey and Orbit. The project-review formatter shows scope and interface checks alongside actual blockers and the eligible next step. Studio uses existing diagrams, sketches, models and supported evidence uploads. No circuit simulation or CAD geometry inspection is implied.

## Method selection

| Saved type | Distinctive work and evidence |
|---|---|
| physical | Compare material and component suppliers before sampling. Check manufacturing quality and plan returns. Clothing and packaging retain dedicated checks. |
| electronics | Document interfaces and sourcing in parallel. Check bench results before system verification. |
| mechanical | Select fabrication constraints, develop an assembly, measure fit and record drawing changes before handover. Robotics retains specialist simulation guidance. |
| software | Capture user stories, acceptance cases and access decisions before the build. Plan monitoring and recovery. Educational applications retain their learner pilot. |
| digital | Extend software work with platform role boundaries or AI evaluation cases and fallback planning. |
| service | Define the service promise. Record coverage and cost before handoffs and pilot operations. Nonprofit and food overlays remain available. |
| marketplace | Check both sides before setting matching targets. Record safeguards and dispute rules before the manual pilot. Review transaction economics before expansion. |
| research | Record the question, prior work, protocol, pilot, dataset, analysis and replication. Negative findings are acceptable in the general study route. The existing computational benchmark route retains reference checks. |
| hybrid | Review device and software interfaces plus indicated mechanics, electronics and firmware concurrently. Reconcile all before integration. Test disconnection and recovery. |
| other | Compare formats, gather reactions and decide what warrants further investigation. No mandatory Studio work. |

## Verification

On 14 December 2026 the local stack used Node 24.22.3, PostgreSQL 18.4, built Express and Vite apps, Chromium and controlled or disabled providers. The server and web workspaces build through the root build. Shared has no independent build script. PostgreSQL was the disposable Phase 3 cluster, already current through migration 050.

- Root typecheck and production build passed. Vite reported large bundles and a Tailwind sourcemap warning. Root tests passed 325 across four workspaces (44, 114, 107, 60).
- The new unit matrix compared evidence and dependency indices without titles or keys, tested stage resume, ambiguous and conflicting descriptions, user overrides, specialist gates and subsystem joins. A separate local generation sweep passed 1,080 schema parses across ten types, nine starting stages, six descriptions and two budgets with team, guidance, schedule, Studio and optional checks enabled. This checks validity, not semantic accuracy.
- The PostgreSQL evaluation passed ten distinct saved graphs, valid prerequisites, eligible recommendations, completion with evidence and persistence after project switching. It also uploaded files and completed nine study activities including negative findings while preserving pending review.
- The compatibility test created and advanced a marketplace on an isolated server built from 56d9cad and replayed the request through Phase 4 against the same test database. Legacy hybrid, project ID, Journey, stages, completion and records matched.
- General API, Phase 2 evaluation, Journey, adaptation, creation failure and retry, workspace modes, Assistant status, environment, controlled provider and workspace checks passed. Studio and Product CAD passed. The separate experimental sketch API passed including restart on a test-only server.
- The new browser script passed at 1280 and 390 pixels. It checked the clarification prompt, suggestion, explicit override across reload, activity evidence, Studio context, Orbit response and retained completion. Unified project, pre-launch, personal workspace and Journey UI suites passed, including permissions, stale decisions, project isolation, mobile workflows and native STL.

### Failures found during development

Two initial shared assertions caught lost direct planning and pilot prerequisites. Both edges were restored. The adaptation smoke assumed Design was stage four. It now exercises the new software stage and checks that a saved design alone cannot start a build. The new requirement fixture initially tried one-step completion and received 400. Saving then completing matches the existing requirement contract. The first concurrent browser pass timed out clicking Mark step done. An unchanged standalone rerun and subsequent full suite passed. No assertions or authorization checks were removed.

## Reproduction

Use the isolated environment variables, disposable database, application servers and commands in [PHASE3_HANDOVER.md](PHASE3_HANDOVER.md#reproduction). Run root typecheck, tests, build and migrate. Use the normal local origin as SMOKE_URL. Keep live providers disabled for the examples. For the compatibility check, build a separate clean 56d9cad checkout and run its server on localhost port 4230 against the same disposable database with matching session configuration. Never point the smoke scripts at production.

```bash
node apps/server/scripts/product-type-evaluation.mjs > PHASE4_EXAMPLES.md
node apps/web/scripts/product-type-smoke.mjs
PHASE3_URL=http://localhost:4230 node apps/server/scripts/product-type-compatibility.mjs
```

## Limits and release work

The classifier uses English rules and can miss unfamiliar phrasing, multiple deliverables, negation or a market mentioned before the product. The optional dimensions capture selected cues, not a complete business model. Verify suggestions with users. Changing type after creation does not regenerate saved plans. Existing adaptation controls remain available. A recorded file or decision is evidence of submission, not independent validation. The matrix advances each first activity and exercises selected deeper paths. It does not certify every activity across every combination or measure production load.

Live AI quality, external CAD services, SMTP, independent usability, specialist and release reviews remain outstanding. No live model evaluation or paid requests were made. Keep the launch gate in place pending explicit release authorization.
