# Solution Velocity Architecture

## Solution Velocity workspace

The deployed React/Vite and Express/Kysely application lives in `apps/`. Its adaptive Journey uses the existing projects, stages, activities, dependencies and evidence records. Onboarding validates a plan before the approved preview is consumed in the project creation transaction. Progression and evidence writes serialize on the project row. Adaptations store impact snapshots and require an owner or admin decision before adding follow-up work. Scoped Assistant context and the downloadable project brief read the same project records under a repeatable-read transaction. Eligible written evidence and completion share one write transaction and the standard progression checks. The native Design Studio supplies scoped design metadata to AI Assistant and versioned evidence to Journey. In team workspaces, owners and admins configure responsibilities, and task completion belongs to the assignee. [Journey architecture and workflows](JOURNEY_FIRST.md)


## Scope and baseline

This document describes the tracked application after the approved first projects/issues slice (2026-10-28). The product remains a product-development-lifecycle workspace, with an additive Jira-inspired project/issue capability. This is a description of the current code, not a claim that every route has been end-to-end tested.

## Technology and workspaces

- **Web:** React 19, TypeScript, Vite, React Router, React Query, and Tailwind CSS. Entry point and route tree: `apps/web/src/main.tsx`.
- **API:** Express 5, TypeScript, Zod request validation, Pino HTTP logging, and `express-rate-limit`. Entry point: `apps/server/src/index.ts`; app/middleware composition: `apps/server/src/app.ts`.
- **Persistence:** PostgreSQL via `pg` and Kysely. Database table types are in `apps/server/src/db/schema.ts`; migrations are statically registered in `apps/server/src/db/migrate.ts`.
- **Shared domain:** `packages/shared/src` exports TypeScript types, lifecycle stages, discovery questions, dashboard layouts, costing, insights, formatting, and gamification logic for the web and API.
- **Deployment/support:** Docker Compose and Dockerfile at the root; Caddy, nginx, and systemd examples under `deploy/`.

The root `package.json` defines the `apps/*` and `packages/*` npm workspaces. The tracked application uses Vite; untracked root Next.js-era files and build artifacts are not part of this architecture and were not inspected as application source.

## Runtime and dependency flow

```text
Browser
  └─ React Router pages/components
       ├─ React Query hooks and API client (same-origin /api)
       └─ shared domain types and pure functions
            ↓
Express middleware: Helmet → JSON/cookies → origin check → rate limit → session load
  └─ route handlers: validation, authorization, orchestration, HTTP mapping
       ├─ services: workspace/product read models, insights, analytics, XP
       └─ Kysely queries/transactions
            ↓
PostgreSQL
```

In development, Vite proxies `/api` to `http://localhost:4000`. In production, the server can serve the built Vite application from `apps/web/dist`. The API's `/api/health` route checks database connectivity.

## Layers and responsibilities

- **Pages and components (`apps/web/src`):** Route-level screens, reusable UI, local state, and React Query data presentation. The web client sends JSON requests and includes same-origin credentials.
- **API client/hooks (`apps/web/src/api`):** `client.ts` maps network and HTTP errors to `ApiError`; `hooks.ts` contains query/mutation integration for application data.
- **Routes (`apps/server/src/routes`):** Validate request bodies and parameters, check access, invoke database/service operations, and map results to API types. A repository/service boundary is used for common product/material read models, but some route modules (notably admin/auth) issue Kysely queries directly.
- **Services (`apps/server/src/services`):** Shared read-model loading, sample data, analytics, insight rules, and XP/health calculations. `routes/util.ts` provides mutation orchestration and XP ledger support.
- **Shared domain (`packages/shared/src`):** Framework-independent lifecycle model, answer validation, derived costs/insights/dashboard settings, assistant operator contracts (`assistant-operator.ts`), and API-facing types.
- **Database (`apps/server/src/db`):** Kysely table types and append-only migration files. PostgreSQL is the supported database.

The current architecture has useful shared services but does not uniformly enforce a dedicated repository layer for every query. Jira-inspired entities should be introduced through additive migrations and explicit tenant-scoped service boundaries rather than extending unrelated route queries ad hoc.

## Current domain model

| Entity/table | Role and notable relationships |
|---|---|
| `users` | Account identity, password hash, disabled/lock state, profile, dashboard layout, explicit `is_admin` system privilege |
| `workspaces` | Tenant/team boundary and currency |
| `memberships` | User-to-workspace relationship and `owner`/`admin`/`member` role |
| `sessions` | Hashed session token, user/workspace, expiry, user-agent and IP |
| `invites`, `password_resets` | Hashed one-time tokens, expiry and redemption state |
| `email_verifications` | Hashed single-use email-confirmation tokens for new accounts |
| `workspaces.onboarding` | The two onboarding answers (what is being built, starting point) shared by the workspace |
| `products` | Workspace-scoped PDLC artifact with lifecycle stage, costs, price and description. The first product may be created during registration onboarding. |
| `answers` | Product discovery answers keyed by stable question identifier |
| `tasks` | Product-linked execution checklist; status is `todo`, `in_progress`, or `done` |
| `projects` | Workspace-scoped work project with a unique key within its workspace and transactional next-issue counter. Migration `050_project_creation_phase1` adds `idempotency_key` (unique, nullable — guards against duplicate "Create product" submissions) and `archived_at` (nullable — soft archive; archived projects keep every Journey, design and conversation record). |
| `issues` | Project-scoped Task/Bug/Story with stable project-number key, status, priority, labels, reporter and workspace-member assignee |
| `stage_history` | Product lifecycle stage changes |
| `product_cad_models`, `product_cad_revisions` | Product-linked 3D CAD models and versioned STL binary artifacts |
| `materials`, `suppliers`, `material_quotes`, `product_materials` | Workspace-scoped catalog, quotes, and product BOM |
| `xp_events` | Workspace/user/product progress events |
| `analytics_events` | Product telemetry and admin audit-style activity |
| `access_requests` | Public access intake and admin review state |

Artifacts are generally workspace-scoped. Project keys are unique per workspace; issue numbers are unique and allocated per project. The initial project/issue API checks the active workspace on project and issue reads/writes, and only permits assigning a workspace member. It does not yet have project-specific roles, configurable issue types/workflows, custom fields, issue relationships, comments, attachments, or issue-level change history.

## Access policy, onboarding, and registration

- **Access policy.** `packages/shared/src/access-policy.ts` is the single description of who may register and what an unpaid account receives. `ACCESS_POLICY` (`beta-open` default, `registered`, `invite-only`) selects it at boot; the legacy `ALLOW_SIGNUP=false` still means `invite-only`. `GET /api/auth/config` reports the policy, whether a payment step is required (never, in the shipping policies), whether email verification is enforced, and whether password recovery is available — the UI never promises a capability the deployment lacks.
- **Entitlements vs. policy.** No code path requires a paid subscription to use the standard workspace, and no pricing, subscription, billing-history or entitlement table was removed. The pricing engine (`packages/shared/src/pricing.ts`, `apps/server/src/lib/pricing.ts`), education pricing, `access_requests` intake and admin proposals remain intact; only the public pricing surface was withdrawn. When paid plans are reintroduced they can read the same records.
- **Registration transaction.** Account → workspace → membership (`owner`) → optional invite consumption → workspace profile derived from the onboarding answer → first product at the onboarding starting stage with its `stage_history` row and the ordinary 20 XP `product_created` award. Everything commits together or not at all; the unique email index is the final duplicate guard.
- **Email verification.** Tokens are random, stored only as SHA-256 hashes in `email_verifications`, expire in 24 hours and are single use. A token is issued whenever `RESET_SMTP_*` is configured; verification is *enforced* only when `REQUIRE_EMAIL_VERIFICATION=true`. Sending happens after the registration transaction commits, and a failed delivery downgrades to a session so an account is never stranded unverifiable.
- **Password recovery.** `POST /api/auth/forgot-password` reuses the existing `password_resets` table and `/reset` flow. It answers `202` with the same body for known and unknown addresses (no enumeration) and never reveals whether SMTP is configured.

## Authentication, authorization, and validation

- Session tokens are generated as random tokens; only hashes are stored. Cookies are HTTP-only, `SameSite=Lax`, path `/`, and secure when `APP_URL` is HTTPS. Sessions expire and slide forward at most hourly.
- API middleware loads sessions and checks request origin for state-changing requests. API routes use `requireAuth`, workspace roles, or `requireAdmin` as appropriate. System administrator status comes from persisted `users.is_admin`; public registration and email identity do not grant it.
- Workspace route queries generally scope by `workspaceId`; admin routes intentionally operate globally and are mounted behind admin authorization.
- Public registration/login are rate-limited. Passwords are hashed with Argon2id (see `apps/server/src/auth/crypto.ts`); routes validate inputs using Zod.
- Error responses distinguish known HTTP/input errors and malformed/oversized bodies, map unique constraints to conflict, and log unexpected failures.
- **Remediated:** the former fixed `admin@gmail.com` / `admin` login path was removed. System-admin bootstrap now requires the operator-controlled `create-admin --system-admin` CLI option. Migration `005_system_admins` defaults existing accounts to non-admin; operators must explicitly provision/promote the intended system administrator after upgrading. See `SECURITY.md`.

## Critical user flows

1. **Register/sign in:** Public landing → **Get Started** → `/signup` (name, email, password + confirmation, Terms/Privacy acceptance, two onboarding questions) → `/api/auth/register` creates the account, workspace, membership, workspace-setup profile and first product in one transaction → optional verification email → session cookie → `/api/auth/me` → the gamified PDLC journey. Authentication policy (open registration vs. invite-only) is described by `ACCESS_POLICY`; see "Access policy and entitlements" below.
2. **Invite a teammate:** Workspace owner/admin creates a one-time invite → recipient registers/accepts → invite consumed transactionally → membership and session created.
3. **Develop a product:** Create product → answer stage questions → capture BOM/materials and costs → manage tasks and stage → calculate health/insights and XP.
4. **Manage team/catalog:** Settings or catalog pages → workspace-scoped API routes → Kysely transactions where linked data must remain consistent.
5. **Request access:** Public page → rate-limited validated POST → PostgreSQL → admin-only list/status/note endpoints → manual provisioning/contact (approval does not create an account).
6. **Create project issues:** Authenticated workspace member opens Projects → workspace owner/admin creates a project → workspace member creates, searches, paginates, assigns, and updates issue fields/status. This is separate from PDLC products and their checklist tasks.
7. **Design 3D CAD models:** Authenticated workspace member opens Product → 3D CAD tab → creates or opens an editable model in the built-in 3D Design Studio, adds a saved model version to Product STL history, or uploads an existing STL artifact → inspects 3D mesh in interactive WebGL viewer → estimates prototyping costs and adds filament to Bill of Materials → downloads versioned STL snapshots.

## Jira expansion constraint

Preserve the current PDLC product lifecycle, product tasks, signup/session behavior, and workspace authorization. The Jira concepts do not map one-to-one: current workspaces are tenant boundaries, products are PDLC artifacts, and tasks are product checklists. The approved additive domain is workspace → project → issue; it coexists with current PDLC products and product tasks. The first slice is implemented via migration `006_projects_issues`, `/api/projects`, and the Projects/Issues pages. It is an initial capability, not Jira parity: workflow transitions are fixed statuses, and project configuration, hierarchy, boards, comments, history, and project-level permissions remain roadmap items.

## Project Journey work and releases

The Express Journey records service extends the project path with project-owned step records and versioned file content (migration `038_journey_records`). Existing names, progress, review state and diagram/sketch history retain their original rows. Designs can be referenced by several steps while each design keeps one revision history. A release stores a read-consistent snapshot of design revision contents, immutable file version IDs, parts and test results. The API compares a hash of the reviewed snapshot before inserting the release.

Design Studio also stores built-in 3D models in the existing design documents and revisions. Migration `039_native_designs` extends the allowed record types while retaining the previous data. A model revision stores a shape and dimensions in millimetres. The browser and release download use the same STL generator. Models share the existing workspace permissions, version history, Journey links and release snapshots with diagrams.

New adaptive Journey previews use validated variable-length graphs in `packages/shared/src/adaptiveJourney*.ts`. The saved-plan transaction, project lock, evidence checks and review rules continue to govern new and existing Journeys. See [Journey](JOURNEY_FIRST.md).

The Assistant translates explicit chat instructions into bounded actions using the workspace action registry in `apps/server/src/services/assistant-workspace.ts`. Preview, execution and undo/redo share field validation and scope checks. A selected project is locked during each transaction. Batch payloads retain before and after values and results record apply, undo and redo events.

## Phase 1: project-centric personal workspace

The product is the project. Every product becomes its own workspace containing three capabilities that share one canonical project identity: **Journey**, **Design** and **Orbit [Project Name]**.

- **Personal workspace** (`/workspace`): the signed-in entry point. Prominent **Create new product** opens the description-based `NewProjectModal` ("What do you want to build?"), which drives the existing adaptive journey-intake → journey-preview → `POST /api/projects` flow. **Continue project** lists project folders built from real data (`GET /api/projects`), each showing the current stage, progress percent (`GET /api/journeys/projects/:id`), last activity and recommended next action.
- **Project-scoped routes** (`/projects/:projectId/journey|design|orbit`) resolve to the existing project-aware screens (`/?project=`, `/designs?project=`, `/assistant?project=`), preserving the legacy `?project=` deep links. `/projects/new` redirects to `/workspace`.
- **Project navigation**: the sidebar `My Projects` menu and the in-context `ProjectHeader` (Journey / Design / Orbit [Project Name]) keep the active project visible and switchable everywhere; the selected project is persisted per workspace in `lib/projectContext.ts` and synced with the `?project=` param.
- **Idempotent creation**: `POST /api/projects` accepts an optional `idempotencyKey`; a duplicate (refresh, double click, retry) returns the original project instead of creating a second one, with the `projects.idempotency_key` UNIQUE index as the concurrent-write backstop.
- **Minimal project management**: `POST /api/projects/:projectId/archive` and `/restore` soft-archive/restore a project (owner/admin), preserving all associated Journey, design and conversation records; `GET /api/projects` reports `archived`.
- The existing `projects` → `project_journeys` → stages/activities, Design Studio documents and `assistant_conversations` relationships already back the three capabilities; Phase 1 adds the navigation and lifecycle layers without replacing the Journey engine, Design Studio or Orbit.

## Orbit (AI Assistant) & Autonomous Server Operator architecture

Migrations `045_assistant_operator` and `046_orbit_project_assistant` (alongside `020`–`022` and `044`) back **Orbit** (*"Your AI project companion"*):

- `projects.workspace_root`: optional custom workspace directory for per-project development tools (defaulting under `PROJECT_WORKSPACES_ROOT/<workspaceId>/<projectId>`).
- `assistant_conversations`: adds `mode` (`workspace` | `operator`) and `operator_policy` (`autonomous` | `supervised` | `read_only`), with live project switching via `PATCH /api/assistant/conversations/:id` (`projectId`).
- `assistant_runs`: persists each multi-step run (`project_id`, `mode`, `policy`, `status`, `step_count`, `max_steps`, `tokens_used`, `max_tokens_budget`, `model_calls_used`, `max_model_calls`, `sources_json`, `context_hash`, `model_messages_json`, `pending_approval_json`, `environment_snapshot_json`, `summary`, `error`).
- `assistant_tool_calls`: records every tool invocation (`step_index`, `tool_call_id`, `tool_name`, `category`, `risk_level`, redacted `arguments_json`, `status`, redacted `result_json`, `error_text`, `backup_path`, `duration_ms`).
- `assistant_usage` & `assistant_rate_buckets`: tracks provider telemetry (`run_id`, `step_index`, `request_kind`, `http_status`, `retry_count`, `latency_ms`, `prompt_tokens`, `completion_tokens`) and distributed PostgreSQL token-bucket RPM limits (`global:provider_rpm`, `user:<userId>:rpm`).

Key modules across shared, server, and web workspaces:

- **Shared contracts (`packages/shared/src/assistant-operator.ts`, re-exported from `packages/shared/src/index.ts`):** Defines `ASSISTANT_PRODUCT_NAME` (`'Orbit'`), `ASSISTANT_TAGLINE`, `ASSISTANT_MODES`, `OPERATOR_POLICIES`, `TOOL_RISK_LEVELS`, `TOOL_SCOPES` (`general`, `project_workspace`, `project_dev`, `admin_server`), `TOOL_CATEGORIES`, `ASSISTANT_RUN_STATUSES`, `ASSISTANT_TOOL_CALL_STATUSES`, `ASSISTANT_STREAM_EVENT_TYPES`, `AssistantRunRecord`, `AssistantToolCallRecord`, `AssistantStreamEvent`, `OperatorSystemSnapshot`, `BackgroundJobSummary`, `OperatorCapabilitySummary`, and `OrbitUsageStats`.
- **Rate limiter & provider client (`apps/server/src/services/assistant-rate-limiter.ts`, `assistant-ai.ts`, `assistant-project-context.ts`):** `acquireProviderRequestSlot` and `checkConcurrentRunQuota` enforce distributed PostgreSQL RPM token buckets (default `900` global RPM buffer under 1,000 RPM) and user/workspace/global active-run caps; `executeAssistantModelTurn` handles `429`/`503` `Retry-After` / exponential backoff retries, byte-based token estimation fallback, optional `ASSISTANT_FAST_MODEL`, and atomic `assistant_allowances` reserve/settle accounting; `loadOrbitProjectContext` preloads full project, Journey, issue, and workspace file context with a SHA-256 `contextHash`.
- **Execution engine (`apps/server/src/services/assistant-runner.ts`):** `createAssistantRunner` drives persistent multi-step runs (bounded by `OPERATOR_MAX_STEPS`, `ASSISTANT_RUN_MAX_MODEL_CALLS`, and `ASSISTANT_RUN_MAX_TOKENS`), handles `awaiting_approval` pause/resume (`approveAssistantRun` with `SELECT ... FOR UPDATE`, `denyAssistantRun`, `abortAssistantRun`), replays SSE history via `runEventHistory` / `subscribeToRunWithHistory`, and recovers interrupted runs at startup via `recoverStaleAssistantRuns` (`apps/server/src/index.ts`).
- **Operator & workspace tool services (`apps/server/src/services/operator/*`):**
  - `registry.ts`: maps tools across the 4 `TOOL_SCOPES` (`general`, `project_workspace`, `project_dev`, `admin_server`), unifying `tools-workspace.ts` (`WORKSPACE_TOOL_SPECS`, also wrapped by `assistant-mcp.ts`), `tools-system.ts` (`SYSTEM_TOOL_SPECS`, including `project_run_command`), and `mcp-client.ts` external MCP tools behind `getAvailableToolDefinitions`, `getOperatorCapabilities`, `inspectToolCall` (with `formatToolFriendlyDescription`), and `executeOperatorTool`.
  - `safety.ts`: enforces per-project workspace isolation (`resolveProjectWorkspaceRoot`, `ensureProjectWorkspaceDir`), `OPERATOR_ALLOWED_ROOTS` and symlink-safe path resolution (`resolveSafePath`), expanded sensitive path blocking (`isSensitiveSecretPath`), pre-write backups in `.orbit-backups` / `.operator-backups` (`createBackupBeforeWrite`, `restoreBackup`), secret redaction (`redactText`, `redactSecrets`), sanitized subprocess environments (`sanitizeSubprocessEnv`), SSRF DNS/IP/redirect guards (`assertSafeNetworkTarget`, `safeFetchWithSsrfGuard`), and compound shell / SQL risk classification (`classifyShellCommandRisk`, `classifySqlRisk`).
  - `environment.ts`, `process-manager.ts`, `mcp-client.ts`: capture live host snapshots, manage background jobs with redacted log ring buffers, and invoke external `stdio` or validated `http` MCP servers.
- **Web UI (`apps/web/src/pages/Assistant.tsx`, `pages/admin/AssistantAdmin.tsx`, `components/assistant/*`):** Provides the **Choose Project** modal (`ChooseProjectModal.tsx`), human-readable run traces and confirmation cards (`OperatorRunTrace.tsx`, `OperatorApprovalCard.tsx`) with an admin-only **Technical details** toggle, live SSE `EventSource` streaming with polling fallback, and the Orbit capacity & operator dashboard (`GET /api/assistant-admin/usage/stats`, `OperatorStatusPanel.tsx`).
