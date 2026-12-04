# Security Notes

## Solution Velocity Journey permissions

The Design Studio task uses the same server-side assignment and progression checks as other Journey tasks. Prototyping or testing checks the required Studio prerequisite against saved, project-scoped design revisions. A materials entry or uploaded file does not satisfy that prerequisite.

The Express application scopes Journey, design, evidence, proposals and Assistant conversations to the authenticated workspace and selected project. Sign-up requires explicit acceptance of terms for both new workspaces and invitations. When email confirmation is enforced, the verification response is handled before the browser enters the workspace. Project brief downloads require the current workspace session. Workspace owners and admins manage team assignments and approve Journey updates. In teams, Journey activity and stage-linked task writes that advance work verify the effective assignee under the project lock. Review approval and completion are separate actions. Editing a native design directly linked to a team step follows the step's current assignment, including after reassignment. The scoped Assistant validates design IDs against its selected project. In `workspace` mode, both unscoped and project-scoped Assistant chats share the workspace tool registry (`tools-workspace.ts`), which scopes all queries by `workspaceId`, gates `create_project` and `update_project_details` to workspace owners/admins, and enforces `assertCanDoJourneyWork` and project row locking (`lockJourneyProject`) on Journey writes. Temporary demo users remain blocked (`403 demo_restricted`) on all `/api/assistant*` and `/api/assistant-admin*` routes. [Journey scope and approvals](JOURNEY_FIRST.md)


## Founder prototype and Design Studio

The upstream `/api/founders-console` prototype returns sample records and simulated outcomes and lacks a founder-specific authorization boundary. It is unmounted and its namespace is denied for all methods before ordinary session loading; the prototype UI is unavailable. The separate experimental founder flows remain local/test-only and their production security review remains blocked. No founder-management rollout is implied by CI.

The 3D editor runs locally in the browser. CSP limits frames to the application origin. Product exports are generated on the server from a saved model version associated with the same workspace and product. The separate upstream NVIDIA vision service accepts image URLs, falls back from the NVIDIA key to the generic AI key, and logs/returns upstream error text. Its credential routing, data disclosure and error handling require review before production use; the TypeScript fix alone is not security approval.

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
- **Email verification** tokens are 32 random bytes, returned only in the email, carried in a URL fragment, stored only as SHA-256 hashes, single use and valid for 24 hours. Redemption runs in a transaction with a row lock, so a token cannot be consumed twice under concurrency. Verification is enforced (`REQUIRE_EMAIL_VERIFICATION=true`) only when an SMTP transport exists; enforcement is never *silently* dropped because a single message failed — the failure is logged, the token is deleted, and the account receives a session rather than being locked out of an unverifiable account.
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

## Autonomous Server Operator security model

Server operator capabilities (`apps/server/src/services/operator/*`, `assistant-runner.ts`) are strictly gated and audited:

- **Administrator gate (`users.is_admin`):** Switching a conversation to `mode: 'operator'` (`PATCH /api/assistant/conversations/:id`), starting an operator run (`POST /api/assistant/conversations/:id/runs`), inspecting/executing system or external MCP tools (`inspectToolCall`, `executeOperatorTool`), and accessing `/api/assistant-admin/operator/*` (`requireAdmin`) require persisted `users.is_admin = true`. Enabling or starting `operator` mode also requires `ASSISTANT_OPERATOR_ENABLED=true`.
- **Allowed roots & sensitive path blocks (`safety.ts`):** `resolveSafePath` rejects null bytes, expands `~`, enforces containment within `OPERATOR_ALLOWED_ROOTS` (defaulting to `[projectRoot, '/tmp', os.tmpdir()]`), and resolves symlinks (`fs.realpathSync` or nearest existing ancestor) to block symlink escapes. `isSensitiveSecretPath` blocks `.env`, `.env.*` (except `.env.example`), `*.pem`, `*.key`, `id_rsa`/`id_ed25519`/`id_ecdsa`/`id_dsa`, `~/.ssh` / `*/.ssh/*`, `/etc/shadow`, `/etc/gshadow`, `/etc/master.passwd`, and `/proc/*/environ`.
- **Secret redaction:** `redactText` and `redactSecrets` strip PEM private keys, PostgreSQL URI passwords, `Bearer` tokens, sensitive object keys (`password`, `secret`, `api_key`, `database_url`, `dsn`, `authorization`, etc.), and active secret environment variable values (`KEY`, `SECRET`, `PASSWORD`, `TOKEN`, `DATABASE_URL`, `DSN`, `AUTH`, `COOKIE`, `PRIVATE`) before persisting tool arguments/results, recording errors, buffering background job logs, or emitting final operator replies.
- **SSRF & metadata blocking:** `http_request` and `port_check` validate target hostnames and resolved DNS addresses (`dns.lookup`) to block cloud metadata and link-local addresses (`169.254.169.254`, `169.254.*`, `fe80:*`, `metadata.google.internal`, `metadata.goog`, `metadata`, `100.100.100.200`, `fd00:ec2::254`). External HTTP MCP servers (`mcp-client.ts`) additionally require `https://` or loopback `http://`, disallow embedded URL credentials, and enforce the same metadata block.
- **Risk classification & approval pauses:** `classifyShellCommandRisk` and `classifySqlRisk` classify commands and SQL queries dynamically (`read`, `write_reversible`, `destructive_or_external`). Read-only `db_query` queries execute inside a `SET TRANSACTION READ ONLY` transaction. Under `read_only`, all non-`read` tool calls (including external MCP tools) are blocked (`denied`). Under `supervised`, writes and destructive/external tools pause for explicit user approval (`awaiting_approval`). Under `autonomous`, `destructive_or_external` tools pause for approval. Approval claims in `claimPendingApproval` lock the `assistant_runs` row with `SELECT ... FOR UPDATE`.
- **Automatic backups & audit trail:** `fs_write`, `fs_edit`, `fs_move`, and `fs_delete` copy existing target files to `<projectRoot>/.operator-backups/<timestamp>-<hex>/...` before mutating or removing them. All runs, pending/resolved approvals, redacted arguments/results, errors, backup paths, and execution durations are persisted in `assistant_runs` and `assistant_tool_calls` and exposed to system admins at `GET /api/assistant-admin/operator/audit`.
