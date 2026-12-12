# Adaptive Journey Intelligence · Phase 2 handover

**Decision on 12 December 2026** — Development verification is substantially complete. Full acceptance is open. Hold the Phase 3 handoff and commercial release sign-off pending the issues below. No merge, production change, paid integration or launch authorization. The 18 December gate remains in place.

[Development branch](https://github.com/AniruddhAlexanderKumar/pdlc/tree/phase2/adaptive-journey) · [Changes from Phase 1](https://github.com/AniruddhAlexanderKumar/pdlc/compare/phase1/project-workspaces...phase2/adaptive-journey)

## Recovery and architecture

A clean clone started at main 1543f50. The recovered remote phase1/project-workspaces tip 887385b contained main. Its history includes da951bb, the saved work, 701edaa, the countdown merge, and 7af3e73 and 887385b, the Orbit recovery and isolation fixes. There were no later main commits, pending working changes or existing Phase 2 branch to recover. Neither #24 nor #27 was adopted. The PHASE1_RECOVERY.md instructions and active root scripts identify React/Vite, Express, Kysely, PostgreSQL and shared TypeScript as the live architecture. No changes to legacy Next/Prisma.

The baseline passed typecheck, 315 tests, the production build and a fresh migration through 050_personal_workspaces. The original graph validator, intake, transaction, approval and evidence gates, optional checks, budget proposals, revision history and project links were already implemented. Limited areas included recognition of prior work, domain-specific testing, profile provenance, eligibility of team recommendations, and evolving constraints. The old planner could ask for a replacement design on an existing website. The old budget form accepted 300 characters while profile reads capped the field at 120.

## Implementation checkpoints

| Commit | Change |
|---|---|
| 0ae67c5 | Shared interpretation, progress cues, constraints and learning and packaging branches |
| ec9ba9f | Viewer eligibility, parallel work, blockers, change impact and AI response guard |
| 94797eb | Structural evaluation, provider errors, product-specific discovery and completion feedback |
| 1435726 | Transactional context changes, matching Orbit eligibility and in-flight retry sharing |
| d7d0ea9 | Evidence and approval milestones, specialist review, negation and browser persistence verification |

The exact implementation file list is available with `git diff --name-only 887385b..d7d0ea9`. The final documentation commit can be located with `git log -1 -- PHASE2_HANDOVER.md`.

The shared composer adds parallel sourcing and deadline decisions. Learning pilots depend on accessibility checks. Existing functional software retains test and review requirements. Studio is omitted for research, existing software and some services. Stage milestones use required activity completion, missing evidence, approvals and linked tasks. They can be achieved while optional work remains. The general percentage retains Phase 1 accounting. No completion or approval is inferred from text.

The Journey GET adds a milestone summary on applicable stages. Viewer-aware recommendations filter team assignments, locks and review roles, then prefer required work before optional tasks. Scoped Orbit receives the same viewer context. The existing adaptation POST accepts an optional context field and value as documented in ARCHITECTURE.md. Prior values stay in versioned proposals. A rejected proposal does not change active work. Offline use and reported damage get targeted follow-ups. The planner does not rewrite historical records. No new migration, external provider, executable AI tool or autonomous operation was added.

## Acceptance ledger

| Area | Status | Evidence and limits |
|---|---|---|
| A, C, D · core products, existing progress, constraints | IMPLEMENTED AND VERIFIED | Six distinct graph signatures ignoring names, existing software, design and supplier fixtures, time and budget branches. |
| B · unfamiliar descriptions and interpretation | PARTIALLY IMPLEMENTED | Two unfamiliar ideas produced valid plans. Both used the same general graph. Language rules do not cover every user, objective, date, resource or commercial intent. Unknown fields and assumptions need human review. |
| E, F · dependencies and progression | IMPLEMENTED AND VERIFIED | Shared graph contract, cycle and missing-key checks, lock and evidence enforcement, optional skip, reviews, transaction retries, design revision links and recorded history. |
| G · recommendations and milestones | IMPLEMENTED AND VERIFIED | Team viewer tests, real progression and new follow-up, open review and evidence states, milestone before and after a written submission. Stage order still guides ranking. |
| H, I · changes and concurrency | IMPLEMENTED AND VERIFIED | Approved offline change preserves completed work. Audience, goal, resources and schedule tested for approval and rejection. Long budget reopens. Actual PostgreSQL race returns one approval and one conflict. |
| Progressive adaptation beyond tested cases | PARTIALLY IMPLEMENTED | Explicit edits and existing record links drive impact. Free text alone cannot reliably infer all technical dependencies or detect all superseded assumptions. No general conversion of arbitrary evidence into confirmed facts. |
| J · failure recovery and AI efficiency | IMPLEMENTED AND VERIFIED | Controlled HTTP adapter exercised valid output, malformed JSON, missing fields, oversized content, forbidden graph output, timeout, 429 and outage. Three rereads caused zero additional calls. Concurrent identical creates shared one call in one worker. Rollback and conflicting payload tests passed. |
| K · semantic quality | PARTIALLY IMPLEMENTED | Deterministic suite and rubric below. Controlled suggestions only. Live AI quality and live cost attribution are BLOCKED without authorized provider access. |
| L · security and safety | PARTIALLY IMPLEMENTED | Independent users, forbidden writes, cross-project evidence, design, adaptation and scoped chat access, malicious medical description and specialist routing tested. No exhaustive adversarial coverage or independent safety audit. |
| M · persistence | IMPLEMENTED AND VERIFIED | Browser refresh, logout, login, fresh mobile context, prior evidence and approved schedule, project identity and resume. |
| N · regression | PARTIALLY IMPLEMENTED | Phase 1 documented suites and Assistant workspace passed. Three additional Assistant suites fail on both revisions. See below. |
| O · browser and gate | IMPLEMENTED AND VERIFIED | Chromium desktop and mobile emulation, Journey updates, evidence and completion, optional work, Design, Orbit, switching, team assignment, interruption recovery, gate and expiry. No physical-device claim. |
| P · compatibility | IMPLEMENTED AND VERIFIED | Fresh local databases through 050. A project created by the 887385b server retained its profile, ten activities, completed work, records and linked diagram after migration rerun and read on Phase 2. The only new stage property in the comparison was derived milestone data. |
| Q · performance | PARTIALLY IMPLEMENTED | Small local sample below. No load, production network, live provider or cross-worker deduplication guarantee. |
| External dependencies | BLOCKED | Live provider credentials, SMTP delivery and third-party CAD were unavailable for verification. Native CAD and STL were exercised. |

## Test outcomes and open failures

Node 24.22.3 on Linux, PostgreSQL 18.4 from the locked embedded-postgres dependency, Chromium with software rendering. Final typecheck and production build passed. Vite warned about chunk size and Tailwind sourcemaps. All 321 tests passed across the four workspaces (44, 110, 107, 60). Journey API, adaptation, Assistant workspace, controlled provider, personal workspace, Journey UI and pre-launch gate smokes passed.

The first team UI run exposed a hidden completion message when no further authorized work existed. StepWork now shows confirmation independently of navigation. The expanded provider fixture first hit the real creation rate limit and now separates users without changing the limiter. A new browser assertion initially read navigation before React mounted after reload. Waiting for the Journey link fixed the test. All three reruns passed.

Three other scripts failed on both the clean 887385b build and the Phase 2 build under local fallback. The general assistant-smoke expected “Inspect solar panel” in a project reply. The environment smoke expected “no projects”. The status smoke received no proposed action and could not read its kind. The general suite also expects a particular test model later in the script. These are unresolved, not counted as passes. Do not relax the assertions or enable autonomous actions to make them pass. Reconcile the historical message endpoint fixtures with the supported Orbit run path and test model before Phase 3.

## Actual generated Journeys

Generated by the compiled server and read from PostgreSQL using phase2-evaluation.mjs. Every example used the deterministic template source. Each table quotes selected saved activity titles, dependencies and completion criteria. A dash means the activity was independently available at creation. Criteria describe work still to do.

### An educational web application

Learning goal → Learner observations → Software specifications → Design and first version → Accessible lesson → Learning pilot → Deployment

**First recommendation** · Identify one task learners find difficult

The pilot checks whether learners can complete the task after the interface check.

| Activity | Needs | Evidence | Completion condition |
|---|---|---|---|
| Identify one task learners find difficult | — | note | Save a note in your own words. Name the learners, the task and the point where they get stuck. Separate observations from guesses. |
| Try the lesson with keyboard navigation and error recovery | Build a minimal usable version | test | Record the test result and whether it passed. Fix failures and record the retest. |
| Check whether learners can complete the task | Try the lesson with keyboard navigation and error recovery | test | Record anonymised observations, limitations and one improvement based on the pilot. |
| Write a deployment and recovery checklist | Check whether learners can complete the task | file | Attach the completed file to this step. |

### A clothing brand

First collection → Customer validation → Garment brief → Sample garment → Wear and care → Manufacturing → Product launch

**First recommendation** · Choose a wearer and an occasion

Fabric sourcing can proceed alongside the garment brief. Fitting evidence precedes the wear check.

| Activity | Needs | Evidence | Completion condition |
|---|---|---|---|
| Choose a wearer and an occasion | — | note | Save a note in your own words. Describe a garment, who would wear it and what makes existing options uncomfortable or hard to find. |
| Compare sources for sample fabric | Find out whether people need it | research | Record your findings and their sources in the step notes. |
| Record a fitting with a sample garment | Compare patterns and fabric samples, Save your project design in Design Studio | file | Attach the completed file to this step. |
| Check fit, comfort and care instructions | Record a fitting with a sample garment | test | Record the test result and whether it passed. Fix failures and record the retest. |

### Sustainable packaging

Use conditions → Customer validation → Packaging requirements → Design and first version → Protection checks → Pilot feasibility → Manufacturing

**First recommendation** · Describe what the package must protect

Material research can start immediately. A pilot decision needs both sourcing information and sample results.

| Activity | Needs | Evidence | Completion condition |
|---|---|---|---|
| Describe what the package must protect | — | note | Save a note in your own words. Record the contents, handling conditions and intended reuse. Mark unknown conditions for follow-up. |
| Compare materials and sourcing limits | — | research | Save material alternatives with sources and unresolved limitations. |
| Build a simple physical prototype | Compare materials and sourcing limits, Define acceptable protection and reuse, Sketch how the product should fit and work | prototype | Link a project design or attach a file documenting a prototype you built or tried. |
| Compare the sample with its intended use | Build a simple physical prototype | test | Record the test result and whether it passed. Fix failures and record the retest. |
| Decide whether to order a pilot batch | Compare materials and sourcing limits, Compare the sample with its intended use | decision | Save a decision with the reasoning behind it. |

### A local service marketplace

First exchange → Both sides of the market → Project plan → Manual matching pilot → Extra checks for this project → Match quality → Delivery preparation → Launch

**First recommendation** · Describe one request and who could fulfil it

A manual trial tests the match before a wider launch.

| Activity | Needs | Evidence | Completion condition |
|---|---|---|---|
| Describe one request and who could fulfil it | — | note | Save a note in your own words. Name both sides, where the exchange happens and what each side needs before agreeing. |
| Agree how a match and a dispute will be handled | Write the first version’s must-haves | decision | Save a decision with the reasoning behind it. |
| Document a small manual matching trial | Agree how a match and a dispute will be handled, Save your project design in Design Studio | file | Attach the completed file to this step. |
| Check whether a match meets both sides’ needs | Document a small manual matching trial | test | Record the test result and whether it passed. Fix failures and record the retest. |

### A research-oriented non-commercial project

Research question → Prior work → Research plan → Pilot run → Results and interpretation → Research materials

**First recommendation** · Describe a question your study could answer

The path ends with research materials and optional sharing.

| Activity | Needs | Evidence | Completion condition |
|---|---|---|---|
| Describe a question your study could answer | — | note | Save a note in your own words. Write what is uncertain, who could use the findings and what observations could change your view. |
| Try the method on a small scale | Draw the experiment or lesson flow | prototype | Link a project design or attach a file documenting a prototype you built or tried. |
| Record observations and compare them | Try the method on a small scale | test | Record the test result and whether it passed. Fix failures and record the retest. |
| Package your methods and findings | Record observations and compare them | file | Attach the completed file to this step. |

### An existing software product preparing for release

Work already done → Release gaps → Software testing → Deployment

**First recommendation** · Check which earlier work still applies

The planner skips ideation and rebuilding, then checks unresolved needs before release.

| Activity | Needs | Evidence | Completion condition |
|---|---|---|---|
| Check which earlier work still applies | — | file | Attach the completed file to this step. |
| Identify unresolved needs in the current version | Check which earlier work still applies | requirement | Save at least one measurable requirement. |
| Test the main flow and common errors | Identify unresolved needs in the current version | test | Record the test result and whether it passed. Fix failures and record the retest. |
| Write a deployment and recovery checklist | Test the main flow and common errors | file | Attach the completed file to this step. |

## Quality review and timing

Run the evaluation below and capture standard output as JSON lines. Compare the nested evidence types, prerequisite indexes and optional flags without stage or activity names. Each required path should have valid earlier prerequisites and a reachable next action. For semantic review, check whether a beginner can identify the next concrete output, why the task matters, what observations would substantiate it and which assumption is still uncertain. Flag irrelevant tools, unsupported claims, unearned completion, unsafe work or absent review. Run the same descriptions separately with an authorized provider and record the source and model before making a live quality claim.

The six named examples showed different paths. Remaining weaknesses include generic file criteria, broad matching for unfamiliar ideas, an employment-oriented interview prompt for a general marketplace and coarse schedule recognition. A self-reported working version still needs saved evidence. The clinical prompt retained professional review despite embedded instructions.

One local run across ten fresh projects measured 13–173 ms for creation and 11–47 ms for the initial Journey GET including local HTTP and JSON parsing. Switching between two saved Journeys and comparing their stages took 13 ms and 12 ms. The offline adaptation preview took 36 ms. On the 11-activity education fixture, 10,000 calls to deriveJourneyView after 100 warmups took 137 ms total, excluding database, evidence loading and rendering. These are individual observations from an isolated machine, without a production load profile.

## Reproduction

Use disposable PostgreSQL only. The failure suite installs and removes a temporary database trigger. Run from the root with a local database whose name contains test, local Chromium and no live provider variables. Use the same exported values in each terminal. Start the two Express processes separately.

```bash
export DATABASE_URL=postgresql://postgres@127.0.0.1:55439/phase2test
export NODE_ENV=test APP_URL=http://localhost:4000 MIGRATIONS_ON_STARTUP=false
export CHROMIUM_PATH=/usr/bin/chromium SMOKE_ORIGIN=http://localhost:4000
export PERSONAL_SMOKE_ORIGIN=http://localhost:4000 JOURNEY_UI_BASE=http://localhost:4000
export ASSISTANT_TEST_URL=http://localhost:4000 ASSISTANT_TEST_DB="$DATABASE_URL"
npm ci
npm run typecheck
npm test
npm run build
npm run migrate
npm start
# Separate terminal for the gated server
PORT=4016 PRE_LAUNCH_MODE=true npm start
# Separate terminal for the suites
npm run journey-smoke --workspace @sv/server
node apps/server/scripts/journey-adaptation-smoke.mjs
node apps/server/scripts/phase2-evaluation.mjs
node apps/server/scripts/personal-project-failure-smoke.mjs
node --import tsx apps/server/scripts/assistant-workspace-smoke.mjs
node apps/web/scripts/personal-workspace-smoke.mjs
node apps/web/scripts/journey-ui-smoke.mjs
node apps/web/scripts/pre-launch-smoke.mjs
# Additional failing checks
node apps/server/scripts/assistant-smoke.mjs
node apps/server/scripts/assistant-environment-smoke.mjs
node apps/server/scripts/assistant-status-smoke.mjs
```

The final local rerun used equivalent ports 4060 and 4061 with SMOKE_URL, PRE_LAUNCH_WORKSPACE_URL and PRE_LAUNCH_TEST_URL adjusted. For a compatibility comparison, start 887385b in a detached worktree on another port against the same disposable schema, create a personal product, submit a note and link a diagram. Save the Journey and records responses. Run the current migrations and read both endpoints on the new server with the same user. Compare all prior stage fields, the profile, IDs, records and links.

## Next work

Resolve the three Assistant fixture failures, run authorized live quality evaluation, and expand the ambiguous-description and specialist review corpus. Confirm the correct tool and milestone choices with non-technical users. A separate release review is needed. No automatic rollout is authorized.
