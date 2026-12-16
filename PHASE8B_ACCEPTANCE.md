# Phase 8B verification register

**Technical tree** e76fa43c71c3bda01d9d20e2fe260d254082df42 at ecab9b30d7503cb5e55b6cc5a87a18870eb19045. Earlier exploratory runs are distinguished below. The branch also contains a subsequent evidence commit.

## Environment and scope

Node 24.22.3, Chromium 156, disposable local PostgreSQL 18.4 migrated through 053. Compiled Express and Vite workspace, local-only mail sink, no live provider. Reproduction commands and variables are in PHASE6_HANDOVER.md and PHASE7_HANDOVER.md. Use a new local database named with test, NODE_ENV=test, localhost origins, SMOKE_URL matching the application and CHROMIUM_PATH pointing at Chromium. Browser fixtures create synthetic records. Never run them against production.

| Check | Result and evidence |
|---|---|
| Installation and static checks | npm ci, npm run typecheck and npm run build passed. Existing Vite chunk size and Tailwind sourcemap warnings remain. |
| Unit tests | npm test passed 328 tests across CAD core 45, shared 114, server 109 and web 60. No test was removed or weakened. |
| Authentication | smoke, open-registration-smoke and release-mail passed. Registration, duplicate rejection, logout/login, pending verification, resend, one-use verification and reset, session revocation and mail rejection. |
| Workspace | personal-project-failure-smoke, personal-workspace-smoke and workspace-modes-smoke passed. Interrupted creation, idempotent continuation, cross-session return, rename, archive, restore, invites, role and isolation checks. |
| Journey | journey-ui-smoke, journey-smoke, phase2-evaluation, journey-adaptation-smoke and unified-project-smoke passed. Includes evidence gates, assignments, stale decisions, replay and scoped access. The amy-product-smoke fixture also exercised attachment, owner approval, assignee closure and retained prerequisites during development. |
| Product types | product-type-smoke at 390 and 1280 px, product-type-evaluation and the category-specific Studio matrix passed. |
| Studio | studio-levels passed for physical, mechanical, electronics, software, digital, service, marketplace, research, hybrid and other. Beginner, Intermediate and Advanced each checked at four widths. 120 checks of level and category visibility, not 120 complete editing sessions. Preference reload, outsider denial, inch conversion, selected parts, undo, projection text, persistent typography and cross-screen copy verified. |
| Studio persistence | studio-disciplines, design-studio-smoke, studio-formats, artifact-editor-smoke and design-artifacts-smoke passed. Covered structured records, format rejection, validated import, linked screens, SVG, interrupted save recovery, upload, original download, older versions, restoration and review submission. |
| Orbit | assistant-workspace-smoke and assistant-controlled-smoke passed. Cross-account isolation, scoped help, confirmation, atomic rollback, idempotent changes and provider fallback tested. Live AI intentionally absent. |
| Release | release-config and pre-launch-smoke passed. Countdown, expiry, gate and existing workspace preservation checked on isolated servers. |
| Earlier local regression passes | External-review OTP, token expiry, revocation and role checks. Three separate release-quota races with 1 MiB user, project and workspace limits. Isolated release-workload with 10, 25 and 50 users reported zero errors. Sketch editor and tools, design-editor browser, Studio home integration, Studio review and home browser tests passed on the development branch. These are development evidence, not independent release clearance. |

## Responsive and accessibility evidence

| CSS pixels | Evidence |
|---|---|
| 390 × 844 | Phone navigation, Journey stage focus, personal project, Studio, Orbit, login, notifications and gated page. |
| 768 × 1024 | Tablet stage selection, stacked model editor, screen and external controls, team and product pages. |
| 1280 × 800 | Laptop layout, wide editor, stage sidebar, chat and project management. |
| 1440 × 900 | Desktop navigation, editor panels, public and team sweep, gated page. |
| 340 × 740 and 320 × 568 | Extra 340 px core workflow checks. 320 px isolated holding page check. |

The final personal sweep and separate editor probes recorded document width equal to viewport width for all five personal widths. Interactions included login reveal via Space, entering an idea, jumping to the second returned stage on phone and tablet with H3 focus, toggling a switch, editing a dimension, keyboard rotation and Home reset, zoom button, Space selection of a wireframe control and entering an external tool. A simulated HTTP 503 for notification preferences presented retry and recovered when the response was restored. Team project dialog opened with Enter, kept Shift+Tab inside and restored focus on Escape.

Axe-core 4.14.1 was installed temporarily outside the repository. Chromium checks used the WCAG 2 A/AA, 2.1 A/AA and 2.2 AA tags at 390 × 844. Earlier findings included pale registration text, dark hints, status contrast and visible name mismatches. The final scan returned zero violations on landing, signup, login, forgot password and seven authenticated views in both light and dark (workspace, creation, Journey, Design home, Orbit, settings and notifications). These are 18 snapshots. Incomplete rules and full assistive technology operation have not been independently adjudicated. Reduced motion was emulated for the personal checks. No WCAG certification.

[24 local screenshots](docs/phase8b/README.md) include phone and laptop views, plus full-page captures of the holding page. File dimensions can exceed the viewport for full-page captures.

## Reruns and boundaries

- Initial compilation caught a hook referencing a variable before declaration. Corrected before the first technical push.
- Local workspace and external review fixtures initially lacked the isolated URL, database and mail settings. Reran with a loopback sink and disposable test secrets. Sketch creation required the existing experimental test configuration. The default gate was kept separate.
- During concurrent testing Journey project switching, personal Design entry and Orbit text waits timed out in separate attempts. Reruns used unchanged test files. One local Journey invocation was made from the wrong directory and did not run. Treat timing sensitivity as a residual risk.
- Manual responsive probes used scoped selectors after duplicate names were encountered in hidden desktop navigation and the project menu. The browser measurements are snapshots and do not prove every combination of content or permissions.

## GitHub Actions

[Phase 8 technical run 49536705515](https://github.com/AniruddhAlexanderKumar/pdlc/actions/runs/49536705515) was a push event, attempt 1. Its check suite 133905568972 returned action_required with no jobs or check runs. The approvals and pending deployment endpoints returned empty arrays. These responses do not identify a particular organization policy, billing event or maintainer approval. No policy change or approval bypass was attempted. The Phase 8 push trigger excluded the new branch, so the new branch name was added to the same workflow. There is no evidence that this filter caused the older run’s conclusion.

[Run 49543886844](https://github.com/AniruddhAlexanderKumar/pdlc/actions/runs/49543886844) **passed** on ecab9b30d7503cb5e55b6cc5a87a18870eb19045. Both [static checks](https://github.com/AniruddhAlexanderKumar/pdlc/actions/runs/49543886844/job/152539970364) and [PostgreSQL integration, browser and production image](https://github.com/AniruddhAlexanderKumar/pdlc/actions/runs/49543886844/job/152539971092) executed. Hosted success covers the checked-in workflow only. The historical cause and remaining release limitations are independent of this result.
