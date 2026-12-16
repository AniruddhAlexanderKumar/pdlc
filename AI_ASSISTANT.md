# Orbit (AI Assistant): implementation and operating limits

## Project review and evidence

In a selected project open **Project documents and drafts** and select **Prepare project review**. This prepares a question. Send it to inspect saved requirements, missing evidence, versioned decisions, proposed changes and the next eligible step. Orbit distinguishes recorded claims from recommendations. A prepared draft requires review through Journey updates before the project changes.

The regular run and legacy message paths share a read-only review formatter. The provider gets a bounded selection of saved records, focused work, milestones, recent design versions, pending impacts, prior approvals and open issues. The built-in review flags outdated links and can compare explicit maximum limits with larger numbers in the same units. A flag calls for human comparison of the measure. A lack of flags establishes no compliance. The selection includes up to 15 records per kind, 20 recent design revisions, 30 decision links, 10 pending changes and 12 recent approved changes. The native editor remains authoritative for geometry.

Scoped Orbit receives the viewer's eligible Journey recommendation from the same read model as the project screen. It can use the saved profile, focused activity, evidence summaries, blockers and approved changes. Reading a Journey does not invoke generation. Project-wide summaries without a viewer remain project-level information. No new Orbit actions or integrations are introduced here.

## What is available

**Orbit** (*"Your AI project companion"*, `ASSISTANT_PRODUCT_NAME` / `ASSISTANT_TAGLINE` in `packages/shared/src/assistant-operator.ts`) provides project-specific Orbit views and the authenticated legacy `/assistant` interface. Personal conversations, messages, runs, and proposed actions are stored by user and workspace. **Choose Project** in the legacy interface starts a separate conversation when changing context. Users can search their conversation titles and their own messages, rename, delete or clear conversations. Project deletion cascades to its conversations; completed action audit records remain until their workspace or actor is deleted. Temporary demo users see the navigation entry but cannot use Orbit (`403 demo_restricted`).

**Ask AI** opens a conversation scoped to the selected project. **Help me with this** also supplies the current Journey step and lets you return to it. **Ask about this design** supplies the selected design’s name, kind and saved revision, and links back to the native editor. Quick questions about progress, the next action, blockers and missing readiness checks use saved data and work without an AI provider; when AI providers are unconfigured, runs also return a deterministic project/Help Centre fallback summary.

For AI-backed runs, `loadOrbitProjectContext` (`apps/server/src/services/assistant-project-context.ts`) preloads the selected project's metadata, isolated workspace file listing, Journey stages/activities/readiness/saved records, and open issues (computing a SHA-256 `context_hash` and persisting `sources_json` on `assistant_runs`). Each kind of saved record has a separate limit so recent notes cannot crowd out requirements, and Help Centre excerpts match the caller's role. An unscoped (**No Project**) conversation restricts Orbit to general guidance and `search_help_centre`.

Open **Project documents and drafts** to download a Markdown brief. It summarises the selected project's saved work and is available without an AI provider. Where a section is partial, the brief reports the number of records shown.

The Assistant labels model guidance and offers starters to draft a task, requirement or document or explore a change. You can download the draft or bring it into **Journey updates** as editable text. Saving it as a proposal is an explicit step. Applying the proposal requires a workspace owner or admin. The server can still resolve pending action records saved by earlier versions through the existing confirmation routes.

Personal project folders open a dedicated Orbit view at `/projects/:projectId/orbit`. It restores the most recent chat for the selected project and shows that project's chat history. A new project uses the original idea, saved profile, Journey activity and design references as they become available. The older assistant route supports general chat and project switching. Switching starts a separate chat while previous messages stay in their original conversation.

## Model configuration and token accounting

AI generation is **off by default**. Set `ASSISTANT_AI_ENABLED=true` on the backend and configure `ASSISTANT_PROVIDERS` as a JSON array of up to four objects with `name`, `baseUrl`, `model` and `apiKey` fields, in fallback order. Alternatively, omit `ASSISTANT_PROVIDERS` and configure AI/ML API, OpenRouter and/or Gemini as described below; when neither is configured the existing `AI_BASE_URL`, `AI_MODEL` and `AI_API_KEY` fallback is used. Only HTTPS provider URLs or local loopback HTTP URLs are accepted. Do not commit keys. Keep secrets in the hosting platform's protected environment and configure `APP_URL` correctly. Questions, bounded project context and matching published help may be sent to the selected provider; the interface warns users not to include secrets. Configure provider retention and privacy policies before enabling.

### Google AI Studio (Gemini)

Revoke/rotate any keys shared in chat or exposed elsewhere. Store replacement keys only in protected backend environment settings. Set `ASSISTANT_AI_ENABLED=true`, `ASSISTANT_GEMINI_MODEL` to a text model currently supported by your Google AI Studio project, and `ASSISTANT_GEMINI_API_KEY_1` through `_4` for up to four keys. At least one key and a model are required. The assistant uses Google's [OpenAI-compatible endpoint](https://ai.google.dev/gemini-api/docs/openai); Gemini key slots are tried in order under the existing fallback and accounting rules. `ASSISTANT_PROVIDERS` takes precedence if set. Without it, AI/ML API (when configured) is first, followed by OpenRouter and then Gemini; if none is configured, the existing `AI_*` fallback applies. Never put secrets in a browser bundle, commit or shared logs. Verify Google project billing, quotas, access, model availability and data-retention terms before enabling. Different keys may share a project quota, so fallback does not guarantee additional quota. Successful live Gemini connectivity is not verified by the local test provider.

### AI/ML API

To use the provider from the supplied example, revoke and rotate the exposed key and set the replacement as `ASSISTANT_AIMLAPI_KEY` in the protected **backend** environment. Set `ASSISTANT_AI_ENABLED=true` and grant the workspace an assistant token allowance. `ASSISTANT_AIMLAPI_MODEL` defaults to `openai/gpt-5-5`, and may be overridden with a compatible text model available to that account. The provider uses `https://api.aimlapi.com/v1/chat/completions`; it does not expose credentials to the browser. It is first in the configured order, followed by OpenRouter and Gemini when present. Explicit `ASSISTANT_PROVIDERS` overrides these settings. The configured provider names are displayed in the assistant so users can see where their questions and relevant project/help context may be sent. Review the provider's terms, data handling, model access, rate limits and pricing before enabling; the existing token allowance is not a spending cap. This is a single-provider response with fallback, not simultaneous model aggregation; it cannot guarantee better answers. Live connectivity and the selected model's access have not been verified.

### OpenRouter

Rotate any key exposed in chat. Configure the replacement in the protected backend environment as `ASSISTANT_OPENROUTER_KEY`, set `ASSISTANT_OPENROUTER_MODEL` to a compatible OpenRouter model available to the account, and enable the assistant and grant a workspace allowance. The endpoint is `https://openrouter.ai/api/v1/chat/completions`. OpenRouter is tried after AI/ML API and before Gemini; configured `ASSISTANT_PROVIDERS` overrides this order. OpenRouter and its upstream model provider may receive the question and permitted context; review privacy policies and costs. Model access and live connectivity have not been verified. A fallback is a separate provider attempt, not a combined multi-model response.

A global system administrator can grant explicit provider-token credits under **Admin console → Orbit** (`/admin/assistant`). Each new workspace starts at zero when seeded explicitly (note `assistant-ai.ts` reserves from `assistant_allowances` atomically). Before each provider attempt the service reserves a conservative UTF-8 byte budget from `assistant_allowances`; on success it settles against the provider's reported `usage.total_tokens` (falling back to byte-based estimation when `usage.total_tokens` is omitted). On transient `429` or `503` responses, `executeAssistantModelTurn` releases the failed reservation and retries up to 2 times using `Retry-After` or exponential backoff with jitter (`computeBackoffDelayMs`) before failing over to the next configured provider. Provider `401`/`402`/`403`/`429` responses release the reservation; transport failures, `408`/`5xx` errors, or malformed/unaccounted responses retain the reservation as `uncertain` for administrator review. Each attempt records `run_id`, `step_index`, `request_kind`, `http_status`, `retry_count`, `latency_ms`, `prompt_tokens`, and `completion_tokens` in `assistant_usage` (never prompts, responses, keys, or error bodies).

### Centralized rate limiting, concurrency caps, and per-run budgets

`apps/server/src/services/assistant-rate-limiter.ts` enforces multi-instance-safe controls backed by PostgreSQL (`assistant_rate_buckets` and `assistant_runs`):

- **Distributed token-bucket RPM (`acquireProviderRequestSlot`):** Every upstream model request acquires both a per-user bucket (`user:<userId>:rpm`, default `ASSISTANT_USER_RPM_LIMIT=30`) and the global pool (`global:provider_rpm`, default `ASSISTANT_GLOBAL_RPM_LIMIT=900` — a 10% safety buffer below a 1,000 RPM provider ceiling), sleeping briefly with jitter up to 3 seconds before returning `429 rate_limit_exceeded` and refunding the user token if the global pool is saturated.
- **Concurrency & per-run budgets:** `checkConcurrentRunQuota` caps active `'running'` runs at `ASSISTANT_MAX_CONCURRENT_RUNS_USER=2`, `ASSISTANT_MAX_CONCURRENT_RUNS_WORKSPACE=5`, and `ASSISTANT_MAX_CONCURRENT_RUNS_GLOBAL=40`. Each run is also bounded by `ASSISTANT_RUN_MAX_MODEL_CALLS=18` and `ASSISTANT_RUN_MAX_TOKENS=64000` (returning a partial summary when reached). The legacy 10/day message cap is removed (`dailyMessageLimit: null` on `GET /api/assistant/usage`).
- **Fast model & admin capacity telemetry:** Optional `ASSISTANT_FAST_MODEL` routes tool-less lightweight tasks (`useFastModel !== false && tools.length === 0`) to a faster model. Admins monitor live RPM headroom, active runs, `429` counts, token totals, top workspaces/users, and throughput estimates on `/admin/assistant` via `GET /api/assistant-admin/usage/stats` (`OrbitUsageStats`).

These are explicitly granted token allowances for Orbit, **not** a subscription, a payment purchase, plan entitlement, dollar value or the application's other AI features. The legacy graph, Help and voice AI routes do not yet share this ledger.

## Tool scopes, safety, and workspace isolation

The server authorizes every conversation by user and workspace and validates focused Journey activities and designs against the conversation's project. Orbit exposes tools across four `TOOL_SCOPES` (`packages/shared/src/assistant-operator.ts`, resolved in `apps/server/src/services/operator/registry.ts`):

1. **`general`**: `search_help_centre` — always available, including in **No Project (General mode)**.
2. **`project_workspace`**: 13 PDLC workspace tools (`list_workspace_projects`, `get_project_details`, `update_project_details`, `list_project_issues`, `get_issue_details`, `create_issue`, `update_issue`, `list_products`, `get_project_journey`, `list_journey_records`, `create_journey_record`, `list_designs`, `create_project`). Requires a selected project (or `operator` mode), blocks cross-project `projectId` arguments, gates `create_project`/`update_project_details` to `owner`/`admin`, and enforces `assertCanDoJourneyWork` + project row locking on Journey writes.
3. **`project_dev`**: 12 isolated project development tools (`fs_list`, `fs_read`, `fs_search`, `fs_write`, `fs_edit`, `fs_mkdir`, `fs_move`, `fs_delete`, `fs_restore_backup`, `git_inspect`, `git_commit`, `project_run_command`). Available when a project is selected (or in `operator` mode); confined to the project's isolated workspace root (`projects.workspace_root` or `PROJECT_WORKSPACES_ROOT/<workspaceId>/<projectId>`, resolved via `resolveProjectWorkspaceRoot`) with automatic backups in `.orbit-backups/`, `validateProjectCommandSafety` path/traversal checks, and a 30s max timeout for `project_run_command`.
4. **`admin_server`**: server operator tools (`shell_exec`, `bg_job_start`, `bg_job_list`, `bg_job_logs`, `bg_job_stop`, `system_inspect`, `service_inspect`, `service_control`, `db_inspect`, `db_query`, `http_request`, `port_check`, `git_push`, plus external `mcp__*` tools). Strictly gated to `users.is_admin = true` in `mode: 'operator'` with `ASSISTANT_OPERATOR_ENABLED=true`.

In synchronous `/messages` chat, `generateAssistantReply` (`assistant-ai.ts`) runs up to 12 tool loops (`MAX_REPLY_TOOL_LOOPS`) for read/non-approval tools. Multi-step autonomous runs use `POST /api/assistant/conversations/:id/runs` (`assistant-runner.ts`). The interface renders model Markdown safely (`skipHtml`, links flattened, images suppressed), with server-selected source links shown separately.

Apply the registered Kysely migrations before starting the release: `020`–`022`, `044_assistant_workspace_batches`, `045_assistant_operator`, and `046_orbit_project_assistant` (adding `projects.workspace_root`, run budgets/sources/context hash on `assistant_runs`, provider telemetry columns on `assistant_usage`, and `assistant_rate_buckets`). See [Journey setup and test commands](JOURNEY_FIRST.md).

## Autonomous Server Operator & run traces

System administrators (`users.is_admin = true`) can switch a conversation from `workspace` mode to `operator` mode when `ASSISTANT_OPERATOR_ENABLED=true` (default).

### Modes and operator policies

- **Modes (`ASSISTANT_MODES`):**
  - `workspace` (default): available to all non-demo workspace users; exposes `general` tools when no project is bound, or `general` + `project_workspace` + `project_dev` tools when bound to a project.
  - `operator` (admin-only): injects a live `OperatorSystemSnapshot` (host, OS/arch, Node version, PID, project root, allowed roots, CPU/memory, git branch/SHA/dirty state, database health, active background job count, and available CLIs) into the system prompt and adds `admin_server` tools and configured external MCP tools.
- **Policies (`OPERATOR_POLICIES`):**
  - `autonomous` (default): executes `read` and `write_reversible` tools immediately; pauses the run (`awaiting_approval`) before executing `destructive_or_external` tools.
  - `supervised`: executes `read` tools immediately; pauses for explicit human approval on both `write_reversible` and `destructive_or_external` tools.
  - `read_only`: allows `read` tools only (including read-only `shell_exec`/`project_run_command` commands, read-only `db_query` statements, and `GET`/`HEAD` `http_request` probes); blocks all `write_reversible`, `destructive_or_external`, and external MCP calls (`denied`).

### Risk tiers, backups, and security hardening

Every tool call is inspected (`inspectToolCall`) and classified into one of three risk tiers (`TOOL_RISK_LEVELS`): `read`, `write_reversible`, or `destructive_or_external`.

- **Backups:** `fs_write`, `fs_edit`, `fs_move`, and `fs_delete` copy existing files into `<projectWorkspaceRoot>/.orbit-backups/<timestamp>-<hex>/...` (or `<OPERATOR_PROJECT_ROOT>/.operator-backups/...` in host operator mode) and record `backup_path` on `assistant_tool_calls`. `fs_restore_backup` restores from a saved snapshot within allowed roots.
- **Path, env & redaction guards (`apps/server/src/services/operator/safety.ts`):** `resolveSafePath` enforces root containment and symlink resolution; `isSensitiveSecretPath` blocks `.env`, `.env.*` (except `.env.example`), `*.pem`, `*.key`, `id_rsa`/`id_ed25519`/`id_ecdsa`/`id_dsa`, `.ssh`, `.aws`, `.kube`, `.git/config`, `.npmrc`, `.netrc`, `/etc/shadow`, `/etc/gshadow`, `/etc/passwd`, `/etc/master.passwd`, and `/proc/*/environ`. `sanitizeSubprocessEnv` strips host secrets (`DATABASE_URL`, `AI_API_KEY`, `AI_NVIDIA_API_KEY`, `SV_FOUNDER_*`, `ASSISTANT_*`, `OPERATOR_*`, `PROJECT_WORKSPACES_ROOT`) from spawned processes. `redactText` / `redactSecrets` mask PEM keys, Postgres URI passwords, `Bearer` tokens, sensitive object keys, and active secret env values.
- **SSRF, shell, SQL & git hardening:** `safeFetchWithSsrfGuard` and `assertSafeNetworkTarget` block private/loopback/CGNAT/link-local/ULA/metadata hosts and IPs, validate DNS resolution (`dns.lookup`), disallow embedded credentials, disable auto-redirects (`redirect: 'manual'`), and check every redirect hop (max 5). `classifyShellCommandRisk` inspects compound shell chains (`&&`, `||`, `;`, `|`, newlines) and `$()` / backtick subshells. `db_query` blocks restricted auth tables/columns (`BLOCKED_DB_QUERY_IDENTIFIERS_RE`: `sessions`, `password_resets`, `email_verifications`, `founder_sessions`, `password_hash`) and runs read-only queries in `SET TRANSACTION READ ONLY` with a `5000ms` timeout. In host repo mode, `git_commit` disables `git add -A` and refuses direct commits to `main`/`master`.

### Tool categories (`TOOL_CATEGORIES`)

| Category | Tools / Source | Notes |
| --- | --- | --- |
| `filesystem` | `fs_list`, `fs_read`, `fs_write`, `fs_edit`, `fs_mkdir`, `fs_move`, `fs_delete`, `fs_search`, `fs_restore_backup` | Path-confined (`project_dev` or `operator` allowed roots); ripgrep search with Node fallback; automatic `.orbit-backups` / `.operator-backups` snapshots |
| `shell` | `project_run_command`, `shell_exec` | Runs `/bin/bash -lc` in a sanitized env; `project_run_command` is sandboxed to `projectWorkspaceRoot` (`30s` max); compound risk classification (`classifyShellCommandRisk`); bounded output (`64 KB`) |
| `process` | `bg_job_start`, `bg_job_list`, `bg_job_logs`, `bg_job_stop` | Managed background jobs (`process-manager.ts`, up to 20 concurrent, 100 stored, 500-line / 128 KB redacted ring buffer), optional `waitForPort` / `waitForPattern` (`admin_server`) |
| `system` | `system_inspect`, `service_inspect`, `service_control` | Host/disk/git/DB/CLI inspection (`system_inspect` can list env key names, never values); `systemctl`/`journalctl` inspect and gated service control (`admin_server`) |
| `database` | `db_inspect`, `db_query` | Schema/tables/indexes/`kysely_migration` inspection; `db_query` blocks sensitive auth tables/columns and runs read-only queries inside `SET TRANSACTION READ ONLY` (`admin_server`) |
| `network` | `http_request`, `port_check` | Blocks private, loopback, link-local, ULA, CGNAT, and cloud metadata IPs/hosts across DNS and HTTP redirects (`admin_server`) |
| `git` | `git_inspect`, `git_commit`, `git_push` | Local status/diff/log/branch inspection & local commit (`project_dev`); approval-gated `git_push` (`admin_server`) |
| `workspace` | 14 PDLC tools (`tools-workspace.ts`) | `search_help_centre` (`general`) + 13 workspace/project/issue/Journey tools (`project_workspace`) |
| `mcp` | `mcp__<server>__<tool>` (`mcp-client.ts`) | External stdio or HTTP (`https://` or localhost `http://`) MCP servers configured via `OPERATOR_MCP_SERVERS` (`admin_server`) |

### Persistent runs, SSE streaming, and user vs. admin traces

Conversations execute asynchronously via `POST /api/assistant/conversations/:id/runs` (`apps/server/src/services/assistant-runner.ts`), persisting run state (`assistant_runs`) and each tool call (`assistant_tool_calls`). On server boot (`apps/server/src/index.ts`), `recoverStaleAssistantRuns` marks orphaned `'running'` runs as `'failed'` so concurrency quotas stay accurate.

The web UI (`apps/web/src/pages/Assistant.tsx`, `OperatorRunTrace.tsx`, `OperatorApprovalCard.tsx`, `OperatorStatusPanel.tsx`, `ChooseProjectModal.tsx`, and `/admin/assistant`) subscribes to live Server-Sent Events on `GET /api/assistant/runs/:runId/stream` (backed by an in-memory `runEventHistory` ring buffer via `subscribeToRunWithHistory` and polling fallback to `GET /api/assistant/runs/:runId`). Runs paused in `awaiting_approval` resume on `POST /api/assistant/runs/:runId/approve` or `/deny` (preserving remaining tool calls), and active runs cancel via `POST /api/assistant/runs/:runId/abort`.

By default, `OperatorRunTrace` and `OperatorApprovalCard` show ordinary users a **human-readable activity summary** (`friendlyLabel`, `friendlyDetail`, plain-language status badges like *Working* / *Needs confirmation* / *Done*). System administrators (`users.is_admin`) see an inline **Technical details** toggle to inspect raw tool names, risk/category badges, step counts, redacted JSON arguments, `stdout`/`stderr`, SQL previews, and `.orbit-backups` / `.operator-backups` paths.

### Orbit & operator environment variables

| Variable | Default | Notes |
| --- | --- | --- |
| `ASSISTANT_OPERATOR_ENABLED` | `false` (nonproduction only) | Master toggle for admin `operator` mode |
| `PROJECT_WORKSPACES_ROOT` | `''` (`<os.tmpdir()>/orbit-project-workspaces`) | Base directory for isolated per-project development workspaces |
| `OPERATOR_PROJECT_ROOT` | `''` (`process.cwd()`) | Base working root and `.operator-backups` location in `operator` mode |
| `OPERATOR_ALLOWED_ROOTS` | `''` (`[projectRoot, '/tmp', os.tmpdir()]`) | Comma-separated filesystem roots allowed for operator tools, or `'*'` |
| `OPERATOR_MAX_STEPS` | `25` | Maximum autonomous model/tool steps per run (`1`–`50`) |
| `OPERATOR_COMMAND_TIMEOUT_MS` | `60000` | Default timeout (ms) for `shell_exec` (`1000`–`300000`) |
| `OPERATOR_MCP_SERVERS` | `''` | Optional JSON array of external MCP server definitions (`stdio` or `http`) |
| `ASSISTANT_GLOBAL_RPM_LIMIT` | `900` | Global PostgreSQL token-bucket RPM ceiling (10% buffer under 1,000 RPM) |
| `ASSISTANT_USER_RPM_LIMIT` | `30` | Per-user PostgreSQL token-bucket RPM ceiling |
| `ASSISTANT_MAX_CONCURRENT_RUNS_USER` | `2` | Maximum concurrent `'running'` Orbit runs per user |
| `ASSISTANT_MAX_CONCURRENT_RUNS_WORKSPACE` | `5` | Maximum concurrent `'running'` Orbit runs per workspace |
| `ASSISTANT_MAX_CONCURRENT_RUNS_GLOBAL` | `40` | Maximum concurrent `'running'` Orbit runs globally |
| `ASSISTANT_RUN_MAX_MODEL_CALLS` | `18` | Maximum model calls per run (`1`–`50`) |
| `ASSISTANT_RUN_MAX_TOKENS` | `64000` | Maximum token budget per run (`1000`–`500000`) |
| `ASSISTANT_FAST_MODEL` | `''` | Optional faster model override for tool-less Orbit calls |

## Other AI features

The product insight, graph interpretation and voice routes use their own separately configured legacy model paths; they do not use assistant providers or the assistant token allowance. The unused raw `/api/ai` endpoints are restricted to system administrators. Voice processing no longer substitutes invented products, costs, materials or tasks when its model is unavailable: it returns an error. Model-generated voice drafts may still be inaccurate and must be reviewed; unknown required numeric fields may appear as zero. Voice import creates a project, so only owners/admins may import. The transcript is sent to the separately configured voice provider.

Journey previews and optional adaptation explanations use the generic OpenAI-compatible provider and run independently of the Assistant token ledger. Preview guidance uses the idea, onboarding answers and stage/task labels. If `INSIGHTS_PROVIDER=ai`, adaptation explanations use the change type and submitted description. Built-in templates and rules handle unavailable or invalid responses. [Journey configuration](JOURNEY_FIRST.md)

Orbit opens as a message thread with a composer. In the legacy interface, **Choose Project** switches context while keeping previous chats with their original project. **Chats** opens saved conversations. **Chat details** holds usage/RPM details, project draft tools, and the option to clear messages. Links back to a Journey step or design remain available from the chat.

## Change workspace data from chat

Open the relevant project in **Chat details**. Try `Rename this project to "Pilot build"`, `Create a task called "Check dimensions"`, or `Set Journey guidance to concise`. `Use compact navigation` and `Reset my layout` save personal preferences immediately. When a provider is configured, the Assistant can interpret coordinated edits to project details, stage order and labels, Journey step deadlines and assignments, task status and priority, prerequisites, and built-in model dimensions. Confirm a preview to apply the whole batch. A completed batch offers **Undo batch** and **Redo batch**. Later changes to the same fields can prevent an undo or redo.

Provider output is parsed as a bounded list of registered actions. It cannot supply permissions or execute writes. The server scopes targets to the signed-in user and selected project. It rechecks workspace roles, dependencies and current values at execution. Saved model edits appear as new design revisions. The chat shows batch results and retains a server-side action history.

Initial project and task creation use a separate confirmation card. Project creation currently requires an explicit name and short key. Creation actions fall outside batch undo. Permanent deletion, milestone creation or removal, subtasks, document editing, product specifications, requirement and budget changes, release criteria and external CAD actions still use their existing manual flows. Consequential Journey changes outside the registered edits use the Journey updates and approval workflow.
