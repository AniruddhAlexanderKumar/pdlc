# Security Notes

Design trace reads require a project in the authenticated workspace. Confirmations additionally require owner or administrator privileges and exact version matches under the project lock. Neither client-submitted IDs nor model text grant access to another project. An annotation cannot bypass evidence, assignment or approval checks. Adaptation approval revalidates the affected record set including the latest decision IDs. Orbit consumes design metadata rather than document geometry for this review. Treat descriptions and decision text as user claims. The local controlled smoke runs with test-only provider URLs and a disposable allowance fixture.

Adaptive Journey recommendations use the authenticated viewer for team assignment and review eligibility. The existing write path independently enforces permissions and evidence requirements. Profile edits accept a fixed list of fields, require a matching proposal kind and use the existing owner or admin approval transaction. Previous values remain in the scoped proposal history. AI output cannot set activity states, approvals, dependencies or confirmed profile edits. Treat natural-language classifier output as preliminary. Specialist routes skip generative guidance and require professional review. Classification cannot guarantee that all regulated cases are detected.

Personal workspace operations derive the tenant from the authenticated session. Project management and resume writes validate project ownership in that tenant. Resume activities must belong to the selected project. The project-scoped Orbit and design references verify the expected project before returning conversation or design data. Project archives preserve all stored records.

SV Intelligence publishes reviewed aggregate cells from a separate schema. The dashboard and review APIs require platform-admin access. External licenses are scoped to an approved commercial dataset version and disabled by default. [SV Intelligence privacy boundaries](SV_INTELLIGENCE.md)

SV Ads uses a separate schema and server-enforced advertiser and platform-admin scopes. It has no live delivery, profiling, billing or tracking endpoint. [SV Ads privacy boundaries](SV_ADS.md)

## Solution Velocity Journey permissions

The Design Studio task uses the same server-side assignment and progression checks as other Journey tasks. Prototyping or testing checks the required Studio prerequisite against saved, project-scoped design revisions. A materials entry or uploaded file does not satisfy that prerequisite.

The Express application scopes Journey, design, evidence, proposals and Assistant conversations to the authenticated workspace and selected project. Sign-up requires explicit acceptance of terms for both new workspaces and invitations. When email confirmation is enforced, the verification response is handled before the browser enters the workspace. Project brief downloads require the current workspace session. Workspace owners and admins manage team assignments and approve Journey updates. In teams, Journey activity and stage-linked task writes that advance work verify the effective assignee under the project lock. Review approval and completion are separate actions. Editing a native design directly linked to a team step follows the step's current assignment, including after reassignment. The scoped Assistant validates design IDs against its selected project. In `workspace` mode, both unscoped and project-scoped Assistant chats share the workspace tool registry (`tools-workspace.ts`), which scopes all queries by `workspaceId`, gates `create_project` and `update_project_details` to workspace owners/admins, and enforces `assertCanDoJourneyWork` and project row locking (`lockJourneyProject`) on Journey writes. Temporary demo users remain blocked (`403 demo_restricted`) on all `/api/assistant*` and `/api/assistant-admin*` routes. [Journey scope and approvals](JOURNEY_FIRST.md)


## Founder prototype and Design Studio

Concept board edits are restricted to the author or workspace managers, and selecting a concept requires a workspace owner or admin. Review notes and resized JPEG references stay inside the active workspace. Copied review URLs still require authentication. [Studio review workflow](docs/design-studio.md)

The upstream `/api/founders-console` prototype returns sample records and simulated outcomes and lacks a founder-specific authorization boundary. It is unmounted and its namespace is denied for all methods before ordinary session loading; the prototype UI is unavailable. The separate experimental founder flows remain local/test-only and their production security review remains blocked. No founder-management rollout is implied by CI.

The 3D editor runs locally in the browser. CSP limits frames to the application origin. Product exports are generated on the server from a saved model version associated with the same workspace and product. The separate upstream NVIDIA vision service accepts image URLs, falls back from the NVIDIA key to the generic AI key, and logs/returns upstream error text. Its credential routing, data disclosure and error handling require review before production use; the TypeScript fix alone is not security approval.

## Pre-launch access

When enabled, the public launch gate allows only the landing page, its named assets and `GET` or `HEAD /api/health`. Workflow requests are blocked before session loading or API handlers, including requests carrying existing session cookies. The gate has no bypass, and the existing authorization chain still applies when it is switched off. Test the workspace on a separate access-controlled environment. [Launch gate operations](DEPLOYMENT.md#temporary-pre-launch-page)

## Authentication and authorization

- Passwords use the hashing implementation in `apps/server/src/auth/crypto.ts`; credentials are never stored in plaintext.
- Session tokens are random, stored hashed, and issued in HTTP-only cookies. Session validity, expiry, user-disabled state, workspace membership, and system-admin status are loaded server-side.
- Workspace roles (`owner`, `admin`, `member`) and global system-admin access are distinct. Global admin access is stored in `users.is_admin`; an email address does not confer privileges.
- System-admin access is provisioned only through the operator-controlled `create-admin` script with the explicit `--system-admin` option. The option is not accepted by public registration or admin user-creation APIs.
- System-admin accounts cannot be disabled or deleted through the regular admin user-management API. Password reset/credential rotation remains available through the CLI.
- State-changing API calls enforce an origin check. Cookies use `SameSite=Lax`; HTTPS deployment enables Secure cookies and HSTS.
- Public authentication and access-request routes are rate-limited; request bodies have a global size cap and are validated with Zod.
- Open registration (the default `ACCESS_POLICY=beta-open`) does not weaken any of the above. Registration still hashes passwords with the same scrypt implementation, enforces a unique lower-cased email at the database index level (a racing duplicate is mapped to `409`, not a server error), validates inputs with Zod, requires explicit server-side Terms/Privacy acceptance (`acceptedTerms: true` is a schema-level requirement; the client cannot imply consent by omission), and is rate-limited per IP alongside login and password reset.
- Every new account is created as `owner` of its own workspace. It gains no system-admin flag, no membership of another workspace and no ability to read any other workspace; workspace isolation is enforced by the same `workspace_id` scoping used for all existing data.
- **Email verification** tokens are 32 random bytes, returned only in the email, carried in a URL fragment, stored only as SHA-256 hashes, single use and valid for 24 hours. Redemption runs in a transaction with a row lock, so a token cannot be consumed twice under concurrency. When REQUIRE_EMAIL_VERIFICATION=true, missing transport blocks enrollment. Failed delivery leaves a pending account without a session. Signing in with valid credentials requests another link. Resetting the password cannot clear this obligation. Existing accounts keep their prior access.
- **Self-service password recovery** reuses `password_resets` (hashed, single use, expiring, session-revoking) and answers identically for known and unknown addresses, so it cannot be used to enumerate accounts. The response never discloses whether SMTP is configured.
- Existing accounts are unaffected: `email_verified_at` and `terms_accepted_at` are nullable and default to `NULL` for pre-existing rows, no user is asked to re-accept, re-verify or re-register, and `email_verifications`/`workspaces.onboarding` are additive.
- Project and issue APIs require an authenticated workspace session and scope projects by the active workspace. Assignees must be members of that same workspace. Project creation is restricted to workspace owners/admins; issue creation and updates are available to workspace members. Project-specific roles and permission schemes are not implemented.

## System-admin bootstrap / upgrade

The schema migration `005_system_admins` adds `users.is_admin` with a safe default of `false`. It intentionally does not promote users by email. After deploying the migration, an operator must explicitly create/promote the intended system administrator:

```bash
npm run create-admin -- --email admin@example.com --name "System Administrator" --workspace "Admin" --system-admin
```

For production, run the equivalent built script through the documented deployment procedure. Let it generate a temporary password, deliver it through a secure channel, and change it after signing in. `ADMIN_PASSWORD` can instead be supplied through the protected operator environment; never put it in source control or a command transcript.

The former hardcoded `admin@gmail.com` / `admin` login path has been removed. Existing accounts are not automatically granted global privileges; use the explicit CLI option to promote the intended account. Only a fresh disposable local database was migrated for verification; no pre-existing or production database was modified.

## Security follow-up

- Add API integration tests for unauthorized/forbidden admin routes, system-admin promotion/retention, and project/issue cross-workspace access.
- Use a disposable PostgreSQL database to verify migration `005_system_admins` and existing-user preservation before production rollout.
- Rotate credentials if the former fixed admin password was ever used outside a disposable development instance.
- Blueprint & manifest credential hygiene: secrets like `DATABASE_URL` must never be hardcoded into blueprint files like `render.yaml` (`sync: false` must be specified). CI enforces verification to prevent committing database URIs with credentials. Leaked credentials must be immediately rotated at the provider and updated via environment variables.

## Workspace password-reset email

Owners and workspace admins can send a single-use, 24-hour password reset link to another eligible member's registered email from Settings > Team. Members cannot send links, admins cannot target owners, and self-service password changes use Account settings. The server never returns the reset token to the requesting admin. Reset links are carried in the browser URL fragment, are hashed in the database, and are invalidated after use or password change; successful reset revokes existing sessions and outstanding links. Legacy path-based links remain supported. Reset-email generation is rate-limited per administrator; production multi-instance deployments should also use shared or edge rate limiting.

Configure `RESET_SMTP_HOST`, `RESET_SMTP_FROM`, optional `RESET_SMTP_PORT` (default 587), `RESET_SMTP_SECURE` (`true` for implicit TLS), and, when required, both `RESET_SMTP_USER` and `RESET_SMTP_PASSWORD`. Production requires TLS. Set `APP_URL` to the public application origin. SMTP credentials belong in the hosting environment, never source control. If email is not configured or delivery fails, the UI reports the error; a failed send does not leave an active new token. SMTP acceptance does not guarantee inbox delivery. Workspace administrators should confirm addresses and advise members to ignore unexpected requests.

## Journey file and release access

The Journey records API resolves the project in the caller's current workspace before reading or writing records, then verifies that the step belongs to that project. File downloads also verify version ownership through the project record. Uploads accept up to 10 MB as raw bytes and downloads use attachment disposition and `application/octet-stream`. The legacy design association endpoints require the same edit authority as the design editors and cannot move a design out of another project. The Journey review route records approvals. In team workspaces, only the assignee can subsequently complete the approved step.

Built-in STL downloads resolve the design through the existing workspace access check before reading its exact revision. Downloaded bytes are generated from validated shape parameters. Model saves and restores use the same owner/admin authorization and expected revision checks as diagrams.

Assistant workspace edits use a strict action registry. Only exact personal layout commands execute immediately. Other edits require confirmation against the actor's workspace and selected project. Execution and undo/redo recheck authorization, current values and relevant dependencies. The model receives bounded project context as data. For standard `workspace` mode users, raw SQL, system configuration, credentials, external communications, and permanent deletion remain outside the tool and action registries.

The Journey planner sends the idea, optional setup answers and bounded draft plan to the configured provider. This request has no tools. The server validates proposed optional checks and keeps required evidence and approvals under server control. Projects flagged for professional review use the built-in planner.

## Orbit & Autonomous Server Operator security model

Orbit's 4 tool scopes (`general`, `project_workspace`, `project_dev`, `admin_server`) and operator capabilities (`apps/server/src/services/operator/*`, `assistant-runner.ts`, `assistant-rate-limiter.ts`) are strictly gated, sandboxed, and audited:

- **Scope & administrator gates:**
  - `general` (`search_help_centre`): available in all authenticated non-demo conversations, including **No Project (General mode)**.
  - `project_workspace` (PDLC read/write tools in `tools-workspace.ts`): requires a selected project belonging to the caller's workspace (or `operator` mode), rejects cross-project `projectId` arguments (`inspectToolCall`), gates `create_project` and `update_project_details` to workspace `owner`/`admin`, and enforces `assertCanDoJourneyWork` + project row locking on Journey writes.
  - `project_dev` (`fs_*`, `git_inspect`, `git_commit`, `project_run_command`): requires a selected project and confines all file/git/command operations to that project's isolated workspace root (`resolveProjectWorkspaceRoot` under `PROJECT_WORKSPACES_ROOT`, which blocks system prefixes `/etc`, `/root`, `/proc`, `/sys`, path traversal, symlink escapes, and any overlap with the host server repository or `.env`). `validateProjectCommandSafety` blocks `..` traversal outside the project root, `~` home paths, non-workspace absolute paths, and sensitive paths in `project_run_command`.
  - `admin_server` (`shell_exec`, `bg_job_*`, `system_inspect`, `service_*`, `db_*`, `http_request`, `port_check`, `git_push`, external `mcp__*`) and `/api/assistant-admin/*` (`requireAdmin`): require persisted `users.is_admin = true` and `ASSISTANT_OPERATOR_ENABLED=true` when switching to `mode: 'operator'` (`PATCH /api/assistant/conversations/:id`), starting an operator run, or inspecting/executing tools. Non-admins receive empty `projectRoot` and `allowedRoots` from `getOperatorCapabilities`.
- **Allowed roots & sensitive path blocks (`safety.ts`):** `resolveSafePath` rejects null bytes, expands `~`, enforces containment within `OPERATOR_ALLOWED_ROOTS` (or `[projectWorkspaceRoot]` in `project_dev`), and resolves symlinks (`fs.realpathSync` or nearest existing ancestor) to block symlink escapes. `isSensitiveSecretPath` blocks `.env`, `.env.*` (except `.env.example`), `*.pem`, `*.key`, `id_rsa`/`id_ed25519`/`id_ecdsa`/`id_dsa`, `.ssh`, `.aws`, `.kube`, `.git/config`, `.npmrc`, `.netrc`, `/etc/shadow`, `/etc/gshadow`, `/etc/passwd`, `/etc/master.passwd`, and `/proc/*/environ`.
- **Subprocess environment sanitization & secret redaction:** `sanitizeSubprocessEnv` strips host secrets (`DATABASE_URL`, `AI_API_KEY`, `AI_NVIDIA_API_KEY`, `SV_FOUNDER_*`, `ASSISTANT_*`, `OPERATOR_*`, `PROJECT_WORKSPACES_ROOT`) before spawning shells or git commands and sets an isolated `HOME`. `redactText` and `redactSecrets` strip PEM private keys, PostgreSQL URI passwords, `Bearer` tokens, sensitive object keys, and active secret env values before persisting tool arguments/results, recording errors, buffering background job logs, or emitting final replies.
- **SSRF, DNS, IP & redirect blocking:** `isBlockedNetworkHostOrIp`, `assertSafeNetworkTarget`, and `safeFetchWithSsrfGuard` validate both URL hostnames and resolved DNS addresses (`dns.lookup(..., { all: true })`), disallow embedded URL credentials and non-`http:`/`https:` schemes, disable automatic redirects (`redirect: 'manual'`), and re-validate every redirect hop (max 5) to block loopback (`127.0.0.0/8`, `::1`, `localhost`, `*.localhost`), RFC1918 private networks (`10/8`, `172.16/12`, `192.168/16`), CGNAT (`100.64/10`), link-local / cloud metadata (`169.254.169.254`, `metadata.google.internal`, `metadata.goog`, `metadata`, `100.100.100.200`, `fd00:ec2::254`, `fe80::/10`), ULA (`fc00::/7`), IPv4-mapped IPv6 (`::ffff:127.0.0.1`), and `.local`/`.internal` hosts. External HTTP MCP servers (`mcp-client.ts`) require `https://` or loopback `http://` and enforce the same metadata/credential checks.
- **Compound shell inspection, DB query guards & `git_commit` protections:** `classifyShellCommandRisk` splits compound shell chains (`&&`, `||`, `;`, `|`, newlines) and `$()` / backtick subshells, elevating the entire command to the highest segment risk and flagging sensitive path references, `env`/`printenv`/`export`, `python -c`, `node -e`, `curl | sh`, `rm`, `sudo`, `psql` mutations, and `git push`/`reset --hard`. `db_query` blocks queries referencing restricted authentication identifiers (`BLOCKED_DB_QUERY_IDENTIFIERS_RE`: `sessions`, `password_resets`, `email_verifications`, `founder_sessions`, `password_hash`), runs read-only queries inside `SET TRANSACTION READ ONLY` with a `5000ms` `statement_timeout`, and requires approval for writes/DDL. In host repository mode, `git_commit` disables `git add -A` and refuses direct commits to `main`/`master`.
- **Approval pauses, rate limits, backups & audit trail:** Under `read_only`, all non-`read` calls are blocked; under `supervised`, writes and `destructive_or_external` calls pause (`awaiting_approval`); under `autonomous`, `destructive_or_external` calls pause for confirmation. `claimPendingApproval` locks `assistant_runs` with `SELECT ... FOR UPDATE`. Pre-write backups are stored in `<projectWorkspaceRoot>/.orbit-backups/` (or `<OPERATOR_PROJECT_ROOT>/.operator-backups/`). Centralized PostgreSQL token buckets (`assistant_rate_buckets`) and concurrency/per-run caps prevent upstream saturation. All runs, approvals, redacted arguments/results, backup paths, and durations are persisted in `assistant_runs` and `assistant_tool_calls` (admin audit at `GET /api/assistant-admin/operator/audit`).

## Commercial release controls

Production always disables privileged host operator tools and experimental founder and native CAD switches. The public gate requires two settings to open. See [production configuration](PRODUCTION_CONFIGURATION.md) for isolation, storage limits and review requirements.

Studio design level is a user preference. It cannot grant edit rights. Model placement and size, identity uniqueness and screen style and frame bounds are validated independently on the server. Orbit model actions retain the existing four-field allowlist. The CAD flag, Journey permissions, file quotas and independent review requirements remain separate.

## Final verification branch

Original transfers and external design references are closed without a runtime override. See routes/file-policy.ts and release-containment.mjs. Historical data stays in PostgreSQL. Treat backups as untrusted and isolate them. Native structured design data and generated exports still require independent review. AI requests through the legacy planner and chat services now require explicit ASSISTANT_AI_ENABLED=true. Keep outbound access denied by default.

## SV Core release remediation

GET /api/auth/export uses session identity and active membership, denies demo accounts, and restricts project metadata to sole-owner personal workspaces. See [rights scope](ACCOUNT_DATA_RIGHTS.md) and [original containment](FILE_SECURITY_ACCEPTANCE.md).

SV Intelligence source diagnostics use the existing authenticated admin router and no-store policy. Only a fixed provider label and two booleans leave the server. Never log connection URLs or parser errors.

System administrators can open /admin/login for SV Intelligence. The dedicated form uses the regular SV session and existing server-side system role checks. A workspace administrator who lacks that role can sign out and switch accounts.

Live operations at GET /api/intelligence/admin/operations are restricted to authenticated system administrators with Intelligence enabled. The no-store, rate-limited snapshot contains exact internal counts including small populations. Keep these confidential. It accepts no reporting filters, returns only fixed labels and numbers with dates, and has no export or commercial license path. Account management and activity logs retain their separate existing authorization.

The Intelligence Users tab reuses the system-admin directory for support. No search terms are placed in URLs. The separate no-store /api/intelligence/admin/pipeline endpoint returns aggregate request counts and quote totals only. It does not join user activity, contact details or private projects to commercial estimates.

## Commercial category pilot

Migration 055 enables no external access. Only a trusted verifier may provide verified_business_members and eligible_product_creators. Never grant members the ability to write eligibility. Verify age, independent business authority, non-education status and ongoing eligibility outside SV. Category permissions are workspace specific, expire in one year and can be removed from Settings even when commercial processing is disabled. A withdrawal excludes future drafts. Review and withdraw affected prior releases as appropriate. Records released externally cannot be recalled by the API.

The system-admin-only Licensing panel accepts payment references, never payment credentials. Settlement is verified by a human outside SV. API credentials are displayed once, stored as digests and must be transferred securely. Restrict the admin role and review audit entries. Revoking access does not issue a refund. No individual account records, project names or designs are commercial catalog entries.
