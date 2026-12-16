# Phase 8 · UI/UX acceptance

**Result: PARTIAL.** This is a bounded polish slice, not completion of the product-wide Phase 8 brief. All local tests below used a disposable PostgreSQL 17 database and local application processes; they are not production evidence.

## Verified

| Area | Evidence |
|---|---|
| Type safety | `npm run typecheck` passed for CAD core, shared, server and web workspaces. |
| Unit regression | `npm test` passed: 45 CAD-core, 114 shared, 109 server and 60 web tests; 328 total. A first run exposed an environment commit-signing restriction inside an existing test that creates a temporary Git commit. The unchanged test suite passed when the environment signing hook was disabled for that test process. |
| Production build | `npm run build` passed for web and server. Existing large-chunk and Tailwind sourcemap warnings remain. |
| Design Studio category and level matrix | `apps/web/scripts/studio-levels.mjs` passed for Physical, Mechanical, Electronics, Software, Digital, Service, Marketplace, Research, Hybrid and Other. Each category was checked at Beginner, Intermediate and Advanced at 390×844, 768×1024, 1280×800 and 1440×900. The script asserts category-specific model/wireframe options, preference persistence, level-selection copy and no document-width overflow. |
| Studio data integrity | The same regression passed outsider preference read/write denial, saved-level reload, no revision change on level switching, supported mm/inch conversion, part editing/undo, Orbit dimension context, and wireframe sizing/style/copy/alignment persistence. |
| Disposable database | Migrations through `053_studio_preferences` applied to PostgreSQL 17. The local API health endpoint returned `{"status":"ok"}`. |

## Not yet independently checked

- The public site was unavailable from this environment (`ERR_NAME_NOT_RESOLVED`); before/after production screenshots and production-console inspection could not be performed.
- Authentication, Journey approvals/progression, file review/download, Orbit permission boundaries, and workspace isolation were not rerun as an end-to-end Phase 1–7 suite in this Phase 8 session. Preference isolation is covered in the Design Studio browser test. Existing automated CI includes broader Phase 1–7 regression coverage.
- GitHub Actions was triggered for technical commit `f1790c3caac04e4cac5bbbb7b89e290d3368b1f9`, but run [49536705515](https://github.com/AniruddhAlexanderKumar/pdlc/actions/runs/49536705515) completed as `action_required` with zero jobs. CI therefore has not executed; repository-side approval/action is required. Do not treat CI as passing.
- No complete responsive audit of every route, assistive-technology test, contrast evaluation, real-device test, or user study was performed. The four viewport matrix applies to the Studio landing/selection and existing Studio behavior in its script, not every UI.
- No browser screenshots are committed. The network restriction prevented screenshots of the public website.
- No production configuration, data, launch gate or live environment was accessed or changed.
- The repository secret-scanning API returned 403 (not authorized for this integration). A local pattern scan of all changed files and `git diff --check` completed without findings; this is not equivalent to GitHub secret scanning.

## Release status

Solution Velocity remains **NO-GO** for commercial release. See `RELEASE_FINDINGS.md`, `RELEASE_CHECKLIST.md`, `RELEASE_READINESS_REPORT.md` and `PHASE7_HANDOVER.md` for outstanding independent Phase 6 operations/security/legal/provider gates and the unresolved Phase 7 CAD acceptance boundary.
