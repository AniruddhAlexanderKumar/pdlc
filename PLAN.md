# Orbit AI Project Assistant — Execution & Verification Plan

**Product Identity:** Orbit — *Your AI project companion*  
**Status Snapshot:** Implementation for Phases 1–7 is in place on `main` (uncommitted working tree on top of `c0626d2`). Documentation (`orbit-docs`) and full Phase 8 real-DB/E2E verification (`orbit-verifier`) are currently running in parallel.

---

## 1. Phase 1 — Audit & Baseline Verification Summary

### Environment & Database Findings
- **Local PostgreSQL:** `node_modules/@embedded-postgres/linux-x64/native/lib/` had missing SONAME symlinks because `package.json` `allowScripts` skipped its `postinstall`. Running `(cd node_modules/@embedded-postgres/linux-x64 && node scripts/hydrate-symlinks.js)` restores all 7 symlinks cleanly without `sudo`, allowing `npm run dev:db` (PostgreSQL 18.4 on `127.0.0.1:5433`) and `npm run migrate` (`001`–`045` verified; `046` queued for Phase 8 verification).
- **Playwright Browser:** Cached Chromium exists at `/home/ishaan/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome` (pass via `CHROMIUM_PATH=...`).
- **Docker / System Postgres:** `docker.service` is inactive and system `postgresql` is not installed; `neon` CLI is at project limit 0. Local `embedded-postgres` on port `5433` is the working local test database.

### Key Bugs & Gaps Identified in Audit (Targeted in Phases 2–7)
1. **Unscoped / Server-Admin Positioning:** All 14 `SYSTEM_TOOL_SPECS` defaulted `allowedRoots` to `process.cwd()` (the PDLC server repo) and `/tmp`, while ordinary users had no project-scoped filesystem/dev tools and `No Project` conversations still exposed project tools.
2. **Project Scoping Bypass:** Workspace tools (`tools-workspace.ts`) checked `workspaceId` but allowed referencing other projects/issues inside the same workspace even when bound to a specific `projectId` or `null`.
3. **Security Gaps Fixed:**
   - `shell_exec`, `bg_job_start`, and `StdioMcpConnection` inherited full `process.env`.
   - `classifyShellCommandRisk` did not split compound commands (`&&`, `||`, `;`, `|`, `$(...)`).
   - `isSensitiveSecretPath` missed `~/.aws`, `~/.kube`, `.git/config`, `.npmrc`, `~/.netrc`, `/etc/passwd`.
   - `http_request` / `port_check` / `mcp-client.ts` allowed RFC1918/loopback/redirect SSRF; `db_query` lacked `statement_timeout` and auth-table guards.
4. **SSE & Run Lifecycle Races:** `GET /runs/:runId/stream` fetched DB state before subscribing (`run_started` could fire before HTTP 201), `approveAssistantRun` lacked `AbortController` `signal`, `abortAssistantRun` could emit duplicate `run_aborted`, and crashed `'running'` runs had no startup recovery.
5. **Rate Limiting & Capacity:** In-memory `express-rate-limit` (20 req/min) and rigid `10/day` user-message count did not account for multi-step model calls per run, multi-instance horizontal scaling, 429 exponential backoff, or per-run budgets under a 1,000 RPM provider pool.
6. **UX & Choose Project:** Project selector was hidden inside `Chat details` and disappeared once a conversation started; `No Project` failed to clear `localStorage`; ordinary users saw raw internal tool/risk/JSON jargon (`shell_exec`, `write_reversible`, `awaiting_approval`); `streamingDelta` flickered before query invalidation resolved.

---

## 2. Implemented Architecture (Phases 2–7)

### Database & Config (`orbit-foundation`)
- **Migration:** `apps/server/src/db/migrations/046_orbit_project_assistant.ts` (registered in `apps/server/src/db/migrate.ts`):
  - `projects.workspace_root TEXT NULL`
  - `assistant_runs`: `project_id`, `tokens_used`, `max_tokens_budget` (`64000`), `model_calls_used`, `max_model_calls` (`18`), `sources_json`, `context_hash`
  - `assistant_usage`: `run_id`, `step_index`, `request_kind`, `http_status`, `retry_count`, `latency_ms`, `prompt_tokens`, `completion_tokens`
  - `assistant_rate_buckets`: distributed Postgres token buckets (`bucket_key`, `tokens`, `max_tokens`, `refill_per_sec`, `updated_at`)
- **Config (`apps/server/src/config.ts`):** `PROJECT_WORKSPACES_ROOT`, `ASSISTANT_GLOBAL_RPM_LIMIT` (`900`), `ASSISTANT_USER_RPM_LIMIT` (`30`), `ASSISTANT_MAX_CONCURRENT_RUNS_USER` (`2`), `ASSISTANT_MAX_CONCURRENT_RUNS_WORKSPACE` (`5`), `ASSISTANT_MAX_CONCURRENT_RUNS_GLOBAL` (`40`), `ASSISTANT_RUN_MAX_MODEL_CALLS` (`18`), `ASSISTANT_RUN_MAX_TOKENS` (`64000`), `ASSISTANT_FAST_MODEL`.
- **Shared Contracts (`packages/shared/src/assistant-operator.ts`):** `ASSISTANT_PRODUCT_NAME = 'Orbit'`, `ASSISTANT_TAGLINE = 'Your AI project companion'`, `ToolScope`, `friendlyLabel`/`friendlyDetail`, `OrbitUsageStats`.

### Tool Scopes & Security (`orbit-tools`)
- **4-Scope Tool Reorganization (`services/operator/registry.ts`):**
  1. `general`: `search_help_centre` (only tool available in **No Project** mode).
  2. `project_workspace`: `get_project_details`, `update_project_details`, `list_project_issues`, `get_issue_details`, `create_issue`, `update_issue`, `get_project_journey`, `list_journey_records`, `create_journey_record`, `list_designs` — strictly locked to the selected `ctx.projectId`.
  3. `project_dev`: `fs_list`, `fs_read`, `fs_search`, `fs_write`, `fs_edit`, `fs_mkdir`, `fs_move`, `fs_delete`, `fs_restore_backup`, `git_inspect`, `git_commit`, `project_run_command` — strictly sandboxed via `realpath` to per-project `projectWorkspaceRoot` (`PROJECT_WORKSPACES_ROOT/<workspaceId>/<projectId>` or validated `projects.workspace_root`), with sanitized subprocess env (`sanitizeSubprocessEnv`), compound command inspection, and `.orbit-backups/` snapshots.
  4. `admin_server` (`users.is_admin === true` + `mode === 'operator'` only): `system_inspect`, `service_inspect`, `service_control`, `db_inspect`, `db_query` (5s `statement_timeout`, credential/session tables blocked), `http_request`, `port_check` (SSRF RFC1918/loopback/redirect-blocked), `shell_exec`, `bg_job_*`, `git_push`, and external `mcp__*`.
- **Unit Tests:** `node --import tsx --test apps/server/src/services/operator/*.test.ts` — **15/15 passed**.

### Rate Limiting, Context & Execution Engine (`orbit-engine`)
- **Centralized Postgres Rate Limiter (`assistant-rate-limiter.ts`):**
  - Atomic Postgres token buckets (`global:provider_rpm` capped at `900` RPM = 10% safety buffer below 1,000 RPM; `user:<id>:rpm` at `30` RPM).
  - Distributed concurrent run caps (`2/user`, `5/workspace`, `40/global`) via `assistant_runs`.
  - 429/503 `Retry-After` + bounded exponential backoff with jitter, lock-free atomic `assistant_allowances` updates, byte-based token fallback when provider omits `usage`, optional `ASSISTANT_FAST_MODEL` for no-tool turns, and `GET /api/assistant-admin/usage/stats`.
- **Context & Run Fixes (`assistant-project-context.ts`, `assistant-runner.ts`, `routes/assistant.ts`, `index.ts`):**
  - `PATCH /api/assistant/conversations/:id` supports switching `projectId` (`string | null`) with server-side ownership validation.
  - Preloads project metadata, Journey progress/blockers, records, recent issues, and top-level workspace files + `context_hash` before first model call.
  - Eliminated SSE race via `runEventHistory` ring buffer + subscribe-before-fetch + `setImmediate` start; fixed `approveAssistantRun` abort `signal`, single `run_aborted` emission, `sources` persistence, AI-disabled deterministic fallback, and `recoverStaleAssistantRuns()` at server startup.
- **Unit Tests:** `npm run typecheck --workspace @sv/server` (0 errors); `npm test --workspace @sv/server` — **99/99 passed**.

### Orbit UI & Choose Project (`orbit-web`)
- **Branding & UX:** Updated UI across `Layout.tsx`, `Assistant.tsx`, `AssistantAdmin.tsx`, `AssistantChatBubble.tsx`, `QuickActions.tsx`, `Journey.tsx`, `HelpCentre.tsx`, `Landing.tsx`, `WorkspaceWalkthrough.tsx`, `StageDetail.tsx`, and `journey-ui-smoke.mjs` to **Orbit** (*"Your AI project companion"*).
- **Choose Project (`ChooseProjectModal.tsx` + `Assistant.tsx`):** Prominent header **Choose Project** button + active badge with **Existing Project**, **New Project** (`NewProjectModal` inline without leaving chat), and **No Project** (properly clears `localStorage` and sets `projectId: null`).
- **Human-Readable Runs & Admin Capacity (`OperatorRunTrace.tsx`, `OperatorApprovalCard.tsx`, `AssistantAdmin.tsx`):** Ordinary users see plain-language progress (`friendlyLabel`/`friendlyDetail`), clean confirmation cards, single **Stop** button, friendly errors with **Retry**, and flicker-free markdown streaming; admins keep `"Technical details"` toggle, `OperatorStatusPanel`, and `OrbitUsageStats` capacity dashboard.
- **Unit & Build Checks:** `npm --workspace=@sv/web run typecheck` (passed), `npm --workspace=@sv/web run test` (**57/57 passed**), `npm --workspace=@sv/web run build` (passed).

---

## 3. API Capacity Model (1,000 RPM Provider Pool, 900 RPM Effective Budget)

| Avg Model Calls / User Message | Max User Messages / Min (at 900 RPM) | Est. Concurrent Active Users (at ~2 msgs/min/user) |
| --- | --- | --- |
| 2 calls (simple Q&A + tool) | 450 msgs/min | ~225 active users |
| 4 calls (standard project edit) | 225 msgs/min | ~112 active users |
| 6 calls (multi-step build/debug) | 150 msgs/min | ~75 active users |
| 8 calls (complex investigation) | 112 msgs/min | ~56 active users |

---

## 4. Remaining Work & Verification Checklist

1. **Documentation Sync (`orbit-docs` — in progress):** Update `AI_ASSISTANT.md`, `ARCHITECTURE.md`, `SECURITY.md`, `DEPLOYMENT.md`, `README.md`, and `ROUTE_AND_API_INVENTORY.md`.
2. **Full Phase 8 Verification (`orbit-verifier` — in progress):**
   - [ ] `npm run typecheck` (all workspaces)
   - [ ] `npm test` (all workspaces)
   - [ ] `npm run build` (all workspaces)
   - [ ] Real PostgreSQL 18.4 startup + `npm run migrate` (`001`–`046`)
   - [ ] `node --import tsx apps/server/scripts/assistant-workspace-smoke.mjs`
   - [ ] `CHROMIUM_PATH=/home/ishaan/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome node apps/web/scripts/journey-ui-smoke.mjs`
   - [ ] Live end-to-end integration test against real Postgres + local stub AI (`PATCH /conversations/:id` project switching, No-Project tool isolation, non-admin `403` on `operator` mode, SSE `/stream`, `approve`/`abort`, `assistant_rate_buckets`, and `GET /api/assistant-admin/usage/stats`).
3. **Git Commit:** Stage and commit all modified/added Orbit files once `orbit-docs` and `orbit-verifier` complete cleanly.
