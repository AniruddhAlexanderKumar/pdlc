# AI Assistant: implementation and operating limits

## What is available

The authenticated `/assistant` interface is in the main navigation (including mobile and collapsed navigation). Personal conversations, messages and proposed actions are stored by user and workspace. Conversation project context is fixed on creation; start a new conversation to choose a different project. Users can search their conversation titles and their own messages, rename, delete or clear conversations. Project deletion cascades to its conversations; completed action audit records remain until their workspace or actor is deleted. Temporary demo users see the navigation entry but cannot use the assistant.

**Ask AI** opens a conversation scoped to the selected project. **Help me with this** also supplies the current Journey step and lets you return to it. **Ask about this design** supplies the selected design’s name, kind and saved revision, and links back to the native editor. Quick questions about progress, the next action, blockers and missing readiness checks use saved data and work without an AI provider.

For other questions, an enabled provider can receive the user's question and up to four earlier questions in that conversation. The selected project context can include onboarding answers, Journey stages and activities, recent approved changes, and bounded excerpts from requirements, decisions, test notes and evidence metadata. It also includes matching published help allowed for the caller's role. Saved evidence is identified by its record or filename. The provider receives excerpts and metadata only. An unscoped conversation can query workspace project summaries and Help Centre articles. Ranked record excerpts include test outcomes, budget notes and other saved evidence. Each kind has a separate limit so recent notes cannot crowd out requirements.

Open **Project documents and drafts** to download a Markdown brief. It summarises the selected project's saved work and is available without an AI provider. Where a section is partial, the brief reports the number of records shown.

The Assistant labels model guidance and offers starters to draft a task, requirement or document or explore a change. You can download the draft or bring it into **Journey updates** as editable text. Saving it as a proposal is an explicit step. Applying the proposal requires a workspace owner or admin. The server can still resolve pending action records saved by earlier versions through the existing confirmation routes.

## Model configuration and token accounting

AI generation is **off by default**. Set `ASSISTANT_AI_ENABLED=true` on the backend and configure `ASSISTANT_PROVIDERS` as a JSON array of up to four objects with `name`, `baseUrl`, `model` and `apiKey` fields, in fallback order. Alternatively, omit `ASSISTANT_PROVIDERS` and configure AI/ML API, OpenRouter and/or Gemini as described below; when neither is configured the existing `AI_BASE_URL`, `AI_MODEL` and `AI_API_KEY` fallback is used. Only HTTPS provider URLs or local loopback HTTP URLs are accepted. Do not commit keys. Keep secrets in the hosting platform's protected environment and configure `APP_URL` correctly. Questions, bounded project context and matching published help may be sent to the selected provider; the interface warns users not to include secrets. Configure provider retention and privacy policies before enabling.

### Google AI Studio (Gemini)

Revoke/rotate any keys shared in chat or exposed elsewhere. Store replacement keys only in protected backend environment settings. Set `ASSISTANT_AI_ENABLED=true`, `ASSISTANT_GEMINI_MODEL` to a text model currently supported by your Google AI Studio project, and `ASSISTANT_GEMINI_API_KEY_1` through `_4` for up to four keys. At least one key and a model are required. The assistant uses Google's [OpenAI-compatible endpoint](https://ai.google.dev/gemini-api/docs/openai); Gemini key slots are tried in order under the existing fallback and accounting rules. `ASSISTANT_PROVIDERS` takes precedence if set. Without it, AI/ML API (when configured) is first, followed by OpenRouter and then Gemini; if none is configured, the existing `AI_*` fallback applies. Never put secrets in a browser bundle, commit or shared logs. Verify Google project billing, quotas, access, model availability and data-retention terms before enabling. Different keys may share a project quota, so fallback does not guarantee additional quota. Successful live Gemini connectivity is not verified by the local test provider.

### AI/ML API

To use the provider from the supplied example, revoke and rotate the exposed key and set the replacement as `ASSISTANT_AIMLAPI_KEY` in the protected **backend** environment. Set `ASSISTANT_AI_ENABLED=true` and grant the workspace an assistant token allowance. `ASSISTANT_AIMLAPI_MODEL` defaults to `openai/gpt-5-5`, and may be overridden with a compatible text model available to that account. The provider uses `https://api.aimlapi.com/v1/chat/completions`; it does not expose credentials to the browser. It is first in the configured order, followed by OpenRouter and Gemini when present. Explicit `ASSISTANT_PROVIDERS` overrides these settings. The configured provider names are displayed in the assistant so users can see where their questions and relevant project/help context may be sent. Review the provider's terms, data handling, model access, rate limits and pricing before enabling; the existing token allowance is not a spending cap. This is a single-provider response with fallback, not simultaneous model aggregation; it cannot guarantee better answers. Live connectivity and the selected model's access have not been verified.

### OpenRouter

Rotate any key exposed in chat. Configure the replacement in the protected backend environment as `ASSISTANT_OPENROUTER_KEY`, set `ASSISTANT_OPENROUTER_MODEL` to a compatible OpenRouter model available to the account, and enable the assistant and grant a workspace allowance. The endpoint is `https://openrouter.ai/api/v1/chat/completions`. OpenRouter is tried after AI/ML API and before Gemini; configured `ASSISTANT_PROVIDERS` overrides this order. OpenRouter and its upstream model provider may receive the question and permitted context; review privacy policies and costs. Model access and live connectivity have not been verified. A fallback is a separate provider attempt, not a combined multi-model response.

A global system administrator can grant explicit provider-token credits under **Admin console → Assistant token allowances**. Each new workspace starts at zero; there is no automatic free or unlimited model allowance. Before each provider attempt the service atomically reserves a conservative token budget from that workspace; on a successful response it settles against the provider's reported `usage.total_tokens`. Provider 401/402/403/429 responses release the reservation before trying the next configured provider. Transport failures, server errors or malformed/unaccounted responses retain the reservation as `uncertain` for administrator review because the provider may have incurred a charge. Attempts, model, user and token totals are recorded; no prompt, response, key or provider error body is written to the usage log. A provider-reported overrun is charged even if the workspace balance becomes negative, blocking later reservations. Reservations remain reserved if the process terminates mid-request; operators must reconcile them against the provider and, if appropriate, grant a compensating amount. The admin screen shows recent attempts. There is no automatic reconciliation or settlement for abandoned reservations.

These are explicitly granted token allowances for this assistant, **not** a subscription, a payment purchase, plan entitlement, dollar value or the application's other AI features. The legacy graph, Help and voice AI routes do not yet share this ledger. There is no subscription billing, payment integration or extra-credit purchase flow. Do not describe the token balance as a paid subscription balance or enable other AI features assuming this ledger limits them. Process-local per-user rate limits require shared or edge rate limiting for multi-instance deployments.

## Safety, workspace tools, and current limitations

The server authorizes every conversation by user and workspace and validates focused Journey activities and designs against the conversation's project. In both unscoped workspace conversations and project-scoped conversations, `generateAssistantReply` (`apps/server/src/services/assistant-ai.ts`) resolves available tools via `getAvailableToolDefinitions` and runs up to 12 tool loops (`MAX_REPLY_TOOL_LOOPS`). In `workspace` mode, the tool registry (`apps/server/src/services/operator/tools-workspace.ts`, also re-exported by `assistant-mcp.ts`) exposes 9 PDLC read tools (`list_workspace_projects`, `get_project_details`, `list_project_issues`, `get_issue_details`, `list_products`, `get_project_journey`, `list_journey_records`, `list_designs`, `search_help_centre`) and 5 role-checked `write_reversible` tools (`create_project`, `update_project_details`, `create_issue`, `update_issue`, `create_journey_record`). The interface renders model Markdown as text and formatting (`skipHtml`, links flattened, images suppressed), with server-selected source links shown separately. Review drafts and assumptions before incorporating them into project work.

Apply the registered Kysely migrations before starting the release. In addition to the assistant tables in migrations `020` to `022` and `044_assistant_workspace_batches`, migration `045_assistant_operator` adds `mode` and `operator_policy` to `assistant_conversations`, `run_id` to `assistant_messages`, and creates `assistant_runs` and `assistant_tool_calls`. Project context also reads adaptive Journey and approved change records added in `040` and `042`. See [Journey setup and test commands](JOURNEY_FIRST.md).

## Autonomous Server Operator

System administrators (`users.is_admin = true`) can switch a conversation from `workspace` mode to `operator` mode when `ASSISTANT_OPERATOR_ENABLED=true` (default). Shared constants and stream/run contracts live in `packages/shared/src/assistant-operator.ts`.

### Modes and operator policies

- **Modes (`ASSISTANT_MODES`):**
  - `workspace` (default): available to all non-demo workspace users; exposes PDLC workspace tools only (`WORKSPACE_TOOL_SPECS`).
  - `operator` (admin-only): injects a live `OperatorSystemSnapshot` (host, OS/arch, Node version, PID, project root, allowed roots, CPU/memory, git branch/SHA/dirty state, database health, active background job count, and available CLIs) into the system prompt and enables system operator tools and configured external MCP tools in addition to workspace tools.
- **Policies (`OPERATOR_POLICIES`):**
  - `autonomous` (default): executes `read` and `write_reversible` tools immediately; pauses the run (`awaiting_approval`) before executing `destructive_or_external` tools.
  - `supervised`: executes `read` tools immediately; pauses for explicit human approval on both `write_reversible` and `destructive_or_external` tools.
  - `read_only`: allows `read` tools only (including read-only `shell_exec` commands, read-only `db_query` statements, and localhost `GET`/`HEAD` `http_request` probes); blocks all `write_reversible`, `destructive_or_external`, and external MCP calls (`denied`).

### Risk tiers, backups, and secret redaction

Every tool call is inspected (`inspectToolCall`) and classified into one of three risk tiers (`TOOL_RISK_LEVELS`):

- `read`: non-mutating inspections and probes.
- `write_reversible`: reversible workspace or local filesystem/git/process mutations.
- `destructive_or_external`: deletions (`fs_delete`), destructive shell patterns (`rm`, `dd`, `mkfs`, `sudo`, `kill`, `git reset --hard`, `git clean`, `docker rm/stop`, piped `curl | sh`, etc.), mutating/DDL SQL (`DROP`, `TRUNCATE`, `DELETE`, `ALTER`, `UPDATE`, `INSERT`, `CREATE`, etc.), `service_control`, `git_push`, external or mutating `http_request` calls, and all external MCP tool calls (`mcp__*`).

Before `fs_write`, `fs_edit`, `fs_move` (when overwriting a destination file), or `fs_delete` (for regular files) modifies an existing file, `createBackupBeforeWrite` copies the prior file into `<projectRoot>/.operator-backups/<timestamp>-<hex>/...` and records `backup_path` on `assistant_tool_calls`. `fs_restore_backup` restores a file from a saved backup path within allowed roots.

All tool arguments, tool results, background job logs, error messages, and final `operator` responses are passed through `redactText` / `redactSecrets` (`apps/server/src/services/operator/safety.ts`) to mask PEM private keys, PostgreSQL connection passwords, `Bearer` tokens, sensitive object keys, and active secret environment variable values. Path resolution (`resolveSafePath`) restricts access to `OPERATOR_ALLOWED_ROOTS`, follows symlinks to prevent escapes, and blocks sensitive secret paths (`.env`, `.env.*` except `.env.example`, `*.pem`, `*.key`, `id_rsa`/`id_ed25519`/`id_ecdsa`/`id_dsa`, `.ssh`, `/etc/shadow`, `/etc/gshadow`, `/etc/master.passwd`, and `/proc/*/environ`).

### Tool categories (`TOOL_CATEGORIES`)

| Category | Tools / Source | Notes |
| --- | --- | --- |
| `filesystem` | `fs_list`, `fs_read`, `fs_write`, `fs_edit`, `fs_mkdir`, `fs_move`, `fs_delete`, `fs_search`, `fs_restore_backup` | Path-confined; ripgrep search with Node fallback; automatic `.operator-backups` snapshots |
| `shell` | `shell_exec` | Runs `/bin/bash -lc` in a safe `cwd`; dynamic risk classification (`classifyShellCommandRisk`); bounded output (`64 KB`), timeout, and abort tree cleanup |
| `process` | `bg_job_start`, `bg_job_list`, `bg_job_logs`, `bg_job_stop` | Managed background jobs (`process-manager.ts`, up to 20 concurrent, 100 stored, 500-line / 128 KB redacted ring buffer), optional `waitForPort` / `waitForPattern` |
| `system` | `system_inspect`, `service_inspect`, `service_control` | Host/disk/git/DB/CLI inspection (`system_inspect` can list env key names, never values); `systemctl`/`journalctl` inspect and gated service control |
| `database` | `db_inspect`, `db_query` | Schema/tables/indexes/`kysely_migration` inspection; `db_query` runs read-only `SELECT`/`WITH`/`EXPLAIN`/`SHOW` inside `SET TRANSACTION READ ONLY` and requires approval for mutating/DDL SQL |
| `network` | `http_request`, `port_check` | Blocks cloud metadata & link-local IPs/hosts (`169.254.*`, `metadata.google.internal`, `100.100.100.200`, `fe80:*`, `fd00:ec2::254`, including DNS resolution checks) |
| `git` | `git_inspect`, `git_commit`, `git_push` | Local status/diff/log/branch inspection, local commit, and approval-gated `git push` |
| `workspace` | 14 PDLC tools (`tools-workspace.ts`) | Workspace reads and role-checked project/issue/Journey record mutations |
| `mcp` | `mcp__<server>__<tool>` (`mcp-client.ts`) | External stdio or HTTP (`https://` or localhost `http://`) MCP servers configured via `OPERATOR_MCP_SERVERS` |

### Persistent runs, SSE streaming, and UI

Operator conversations execute asynchronously via `POST /api/assistant/conversations/:id/runs` (`apps/server/src/services/assistant-runner.ts`), persisting run state (`assistant_runs`) and each tool call (`assistant_tool_calls`) across up to `OPERATOR_MAX_STEPS` steps. The web UI (`apps/web/src/pages/Assistant.tsx`, `OperatorRunTrace.tsx`, `OperatorApprovalCard.tsx`, `OperatorStatusPanel.tsx`, and `/admin/assistant`) subscribes to live Server-Sent Events on `GET /api/assistant/runs/:runId/stream` (events: `run_started`, `run_step`, `assistant_delta`, `tool_call_started`, `tool_call_completed`, `approval_required`, `run_completed`, `run_failed`, `run_aborted`, plus 15s heartbeats) with automatic polling fallback to `GET /api/assistant/runs/:runId`. Runs paused in `awaiting_approval` resume on `POST /api/assistant/runs/:runId/approve` or `/deny` (preserving any remaining tool calls from a multi-tool turn), and active runs can be cancelled via `POST /api/assistant/runs/:runId/abort`.

### Operator environment variables

| Variable | Default | Notes |
| --- | --- | --- |
| `ASSISTANT_OPERATOR_ENABLED` | `true` | Master toggle for admin `operator` mode |
| `OPERATOR_PROJECT_ROOT` | `''` (`process.cwd()`) | Base working root and `.operator-backups` location |
| `OPERATOR_ALLOWED_ROOTS` | `''` (`[projectRoot, '/tmp', os.tmpdir()]`) | Comma-separated filesystem roots allowed for operator tools, or `'*'` |
| `OPERATOR_MAX_STEPS` | `25` | Maximum autonomous model/tool steps per run (`1`–`50`) |
| `OPERATOR_COMMAND_TIMEOUT_MS` | `60000` | Default timeout (ms) for `shell_exec` (`1000`–`300000`) |
| `OPERATOR_MCP_SERVERS` | `''` | Optional JSON array of external MCP server definitions (`stdio` or `http`) |

## Other AI features

The product insight, graph interpretation and voice routes use their own separately configured legacy model paths; they do not use assistant providers or the assistant token allowance. The unused raw `/api/ai` endpoints are restricted to system administrators. Voice processing no longer substitutes invented products, costs, materials or tasks when its model is unavailable: it returns an error. Model-generated voice drafts may still be inaccurate and must be reviewed; unknown required numeric fields may appear as zero. Voice import creates a project, so only owners/admins may import. The transcript is sent to the separately configured voice provider.

Journey previews and optional adaptation explanations use the generic OpenAI-compatible provider and run independently of the Assistant token ledger. Preview guidance uses the idea, onboarding answers and stage/task labels. If `INSIGHTS_PROVIDER=ai`, adaptation explanations use the change type and submitted description. Built-in templates and rules handle unavailable or invalid responses. [Journey configuration](JOURNEY_FIRST.md)

The Assistant opens as a message thread with a composer. **Chats** opens saved conversations. **Chat details** holds the project picker for new chats, usage details, project draft tools, and the option to clear messages. Links back to a Journey step or design remain available from the chat.

## Change workspace data from chat

Open the relevant project in **Chat details**. Try `Rename this project to "Pilot build"`, `Create a task called "Check dimensions"`, or `Set Journey guidance to concise`. `Use compact navigation` and `Reset my layout` save personal preferences immediately. When a provider is configured, the Assistant can interpret coordinated edits to project details, stage order and labels, Journey step deadlines and assignments, task status and priority, prerequisites, and built-in model dimensions. Confirm a preview to apply the whole batch. A completed batch offers **Undo batch** and **Redo batch**. Later changes to the same fields can prevent an undo or redo.

Provider output is parsed as a bounded list of registered actions. It cannot supply permissions or execute writes. The server scopes targets to the signed-in user and selected project. It rechecks workspace roles, dependencies and current values at execution. Saved model edits appear as new design revisions. The chat shows batch results and retains a server-side action history.

Initial project and task creation use a separate confirmation card. Project creation currently requires an explicit name and short key. Creation actions fall outside batch undo. Permanent deletion, milestone creation or removal, subtasks, document editing, product specifications, requirement and budget changes, release criteria and external CAD actions still use their existing manual flows. Consequential Journey changes outside the registered edits use the Journey updates and approval workflow.
