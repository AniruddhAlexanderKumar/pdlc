# Route and API Inventory

**Audit date:** 2026-10-28. This is derived from `apps/web/src/main.tsx` and the Express routers mounted by `apps/server/src/app.ts`.
Updated after the approved initial Projects/Issues slice; source presence does not imply full Jira parity or browser/API integration coverage.

## Web routes

| Path | Page/guard | Notes |
|---|---|---|
| `/` | Public landing when signed out; **Journey** when signed in | Root behavior is selected by `RequireAuth`. Signed-in users land on the Journey workspace (project selector + per-project development path). The landing page leads with **Get Started** and a secondary **Log In**, and carries no pricing surface. |
| `/demo` | Public demo | Standalone expandable-card demo |
| `/request-access` | Public contact form | Available without session; collects no pricing selection while pricing is withdrawn |
| `/login` | Guest-only | Redirects authenticated users; links to Get Started and Forgot password |
| `/signup`, `/register` | Guest-only registration | Account details → onboarding questions + Terms acceptance → first product |
| `/forgot-password` | Public | Self-service password reset request |
| `/verify-email` | Public | Redeems the emailed verification token (fragment) |
| `/terms`, `/privacy` | Public | Legal pages accepted during registration |
| `/pricing`, `/pricing/*` | Redirect | Temporarily withdrawn from public navigation; redirects to `/` (server also returns `308`) |
| `/reset#token` (legacy `/reset/:token`) | Password reset | Token-based |
| `/join/:token` | Invite join | Public token flow |
| `/admin` | Admin-only | System dashboard |
| `/admin/assistant` | Admin-only | Orbit capacity & RPM telemetry dashboard (`OrbitUsageStats`), token allowances, and Autonomous Server Operator console (environment, tools/MCP, background jobs, audit trail) |
| `/analytics` | Admin-only | Admin analytics dashboard route |
| `/assistant` | Authenticated workspace | **Orbit** (*"Your AI project companion"*): Choose Project (Existing/New/No Project), project-scoped workspace & dev tools, live SSE run traces (human-readable for users, technical toggle for admins), and admin Operator mode |
| `/products` | Authenticated workspace | Product portfolio |
| `/products/:id` | Authenticated workspace | Product detail, defaults to overview |
| `/products/:id/:tab` | Authenticated workspace | Product tabs: overview, discover, materials, costs, tasks, improve |
| `/projects` | Authenticated workspace | List workspace projects; workspace owner/admin can create |
| `/projects/:projectId/issues` | Authenticated workspace | Project issue list, search/pagination, issue creation and status updates |
| `/materials` | Authenticated workspace | Materials catalog |
| `/suppliers` | Authenticated workspace | Suppliers and quotes |
| `/achievements` | Authenticated workspace | User achievements/progress |
| `/settings` | Authenticated workspace | Workspace, team, account, privacy settings |
| `/settings/notifications` | Authenticated workspace | Personal notification preferences (assignments, reviews, blockers, stages) |
| `*` under authenticated layout | Redirect to `/` | Fallback is within the authenticated route tree |

## API-wide behavior

- API prefix: `/api`, JSON body limit 200 KB.
- Helmet security headers, cookie parsing, origin verification for writes, general rate limiting, session loading, and Pino request logging are installed before routers.
- `requireAuth` protects workspace/game/dashboard/product/catalog routes. `/api/admin` additionally applies `requireAdmin`. Request-access submission is public but separately rate-limited.
- Inputs are generally validated with Zod and parameter helpers in `routes/util.ts`/`lib/http.ts`. Success/error envelope differs by endpoint; do not assume one universal wrapper.
- `GET /api/health` performs `SELECT 1`; database failure returns 503.

## API endpoint groups

| Method and path | Access | Purpose |
|---|---|---|
| `GET /api/health` | Public | Liveness/readiness database probe |
| `GET /api/auth/config` | Public | Access policy: whether self-registration is open, whether payment is required (never), whether email verification is enforced/available, whether password recovery is available |
| `POST /api/auth/register` | Public, rate-limited | Create account/workspace (open registration by default) or join by invite; requires `acceptedTerms`, optionally runs onboarding and creates the first product, then establishes a session (or returns `202` when email verification is enforced) |
| `POST /api/auth/forgot-password` | Public, rate-limited | Request a self-service reset link; always `202` with the same body |
| `POST /api/auth/verify-email/resend` | Authenticated | Re-issue the verification email for the signed-in account |
| `POST /api/auth/verify-email` | Public, rate-limited | Redeem a single-use verification token; signs the user in when no session exists |
| `POST /api/auth/onboarding` | Authenticated | Complete the two-question onboarding for accounts that skipped it; idempotent |
| `POST /api/auth/login` | Public, rate-limited | Authenticate, establish session, record login analytics |
| `POST /api/auth/logout` | Public/session-aware | Revoke session and clear cookie |
| `GET /api/auth/me` | Public/session-aware | Current user and workspace context |
| `POST /api/auth/switch-workspace` | Authenticated | Switch current workspace session |
| `PATCH /api/auth/profile` | Authenticated | Update profile |
| `POST /api/auth/password` | Authenticated | Change password |
| `GET /api/auth/invite/:token` | Public | Inspect invite |
| `POST /api/auth/accept-invite` | Public | Redeem invite |
| `GET /api/auth/reset/:token` | Public | Inspect password-reset token |
| `POST /api/auth/reset` | Public | Redeem reset token |
| `POST /api/access-requests` | Public, five/hour per IP outside test | Validate and persist access request; returns 201 with ID/status |
| `GET /api/admin/overview` | Admin | Global user/workspace/product counts and recent records |
| `GET /api/admin/access-requests` | Admin | List access requests |
| `PATCH /api/admin/access-requests/:id` | Admin | Update request status and internal note |
| `GET /api/admin/users` | Admin | Global users and membership/product summaries |
| `POST /api/admin/users` | Admin | Create user |
| `PATCH /api/admin/users/:id` | Admin | Update user |
| `DELETE /api/admin/users/:id` | Admin | Delete user |
| `GET /api/admin/workspaces` | Admin | List workspaces and related summaries |
| `POST /api/admin/workspaces` | Admin | Create workspace |
| `PATCH /api/admin/workspaces/:id` | Admin | Update workspace |
| `DELETE /api/admin/workspaces/:id` | Admin | Delete workspace |
| `POST /api/admin/workspaces/:id/members` | Admin | Add workspace member |
| `PATCH /api/admin/workspaces/:id/members/:userId` | Admin | Update membership |
| `DELETE /api/admin/workspaces/:id/members/:userId` | Admin | Remove membership |
| `GET /api/admin/products` | Admin | List all products |
| `PATCH /api/admin/products/:id` | Admin | Update product |
| `DELETE /api/admin/products/:id` | Admin | Delete product |
| `POST /api/analytics/track` | Public/session-aware | Record analytics event |
| `GET /api/analytics/overview` | Admin | Analytics summary |
| `GET /api/analytics/logins` | Admin | Login records |
| `GET /api/analytics/activity` | Admin | Activity records |
| `GET /api/products/:id/activities` | Authenticated | Journey with ownership, blockers and ranked next-action recommendations |
| `GET /api/products/:id/team` | Authenticated | Per-member activity counts (descriptive, no scores) |
| `GET /api/products/:id/activities/:key/comments` | Authenticated | Activity comment thread |
| `POST /api/products/:id/activities/:key/comments` | Authenticated | Add a comment |
| `PATCH /api/products/:id/activities/:key/assignee` | Authenticated (self-assign) / owner+admin (others) | Assign or release an activity |
| `PATCH /api/products/:id/activities/:key/status` | Authenticated (own/unassigned work) | Set activity status; `completed` refused until approval and real completion |
| `POST /api/products/:id/activities/:key/submit-review` | Authenticated (assignee) | Submit a sign-off activity for review |
| `POST /api/products/:id/activities/:key/review` | Owner/admin | Approve or request changes |
| `POST /api/products/:id/activities/:key/dependencies` | Authenticated | Add a prerequisite (cycles rejected) |
| `DELETE /api/products/:id/activities/:key/dependencies/:dependsOnKey` | Authenticated | Remove a prerequisite |
| `GET /api/notifications` | Authenticated | Own notification feed and unread count |
| `POST /api/notifications/read` | Authenticated | Mark one or all notifications read |
| `GET`, `PATCH /api/notifications/preferences` | Authenticated | Read or update own notification preferences |
| `GET /api/analytics/users` | Admin | Analytics by user |
| `GET /api/workspace/data` | Authenticated | Load current workspace products/materials/suppliers |
| `PATCH /api/workspace` | Workspace owner/admin | Update workspace settings |
| `POST /api/workspace/sample-data` | Authenticated | Load examples only into empty workspace |
| `GET /api/workspace/members` | Authenticated | List current workspace members |
| `PATCH /api/workspace/members/:userId` | Workspace owner/admin | Change membership role |
| `DELETE /api/workspace/members/:userId` | Authenticated with role rules | Leave/remove member |
| `POST /api/workspace/members/:userId/reset-link` | Workspace owner/admin | Email a password reset link directly to a workspace member |
| `GET /api/workspace/invites` | Workspace owner/admin | List active invites |
| `POST /api/workspace/invites` | Workspace owner/admin | Create invite |
| `DELETE /api/workspace/invites/:id` | Authenticated with role rules | Revoke invite |
| `GET /api/game/me` | Authenticated | Current player stats |
| `GET /api/game/leaderboard` | Authenticated | Workspace leaderboard |
| `GET /api/dashboard` | Authenticated | Resolve user's dashboard preset/layout |
| `PUT /api/dashboard` | Authenticated | Save a supported dashboard preset |
| `POST /api/products` | Authenticated | Create a product in current workspace |
| `PATCH /api/products/:id` | Authenticated | Update product fields/lifecycle stage |
| `DELETE /api/products/:id` | Authenticated | Delete current-workspace product |
| `PUT /api/products/:id/answers/:key` | Authenticated | Save/remove validated discovery answer |
| `PUT /api/products/:id/materials/:materialId` | Authenticated | Add/update BOM line |
| `DELETE /api/products/:id/materials/:materialId` | Authenticated | Remove BOM line |
| `POST /api/products/:id/tasks` | Authenticated | Create product task |
| `PATCH /api/products/:id/tasks/:taskId` | Authenticated | Update product task |
| `DELETE /api/products/:id/tasks/:taskId` | Authenticated | Delete product task |
| `GET /api/products/:id/insights` | Authenticated | Calculate product insight suggestions |
| `POST /api/products/:id/insights/apply` | Authenticated | Apply an insight action |
| `GET /api/materials` | Authenticated | List current-workspace materials |
| `POST /api/materials` | Authenticated | Create material and optional supplier quotes |
| `PATCH /api/materials/:id` | Authenticated | Update material/quotes |
| `DELETE /api/materials/:id` | Authenticated | Delete material |
| `GET /api/suppliers` | Authenticated | List current-workspace suppliers |
| `POST /api/suppliers` | Authenticated | Create supplier and optional material quotes |
| `PATCH /api/suppliers/:id` | Authenticated | Update supplier/quotes |
| `DELETE /api/suppliers/:id` | Authenticated | Delete supplier |
| `GET /api/projects` | Authenticated | List projects in current workspace with issue counts |
| `POST /api/projects` | Workspace owner/admin | Create project with workspace-unique key |
| `GET /api/projects/:projectId/issues` | Authenticated | Search/filter by status and paginate a workspace project's issues |
| `POST /api/projects/:projectId/issues` | Authenticated | Create Task/Bug/Story with priority, labels, reporter and optional workspace-member assignee |
| `PATCH /api/projects/:projectId/issues/:issueId` | Authenticated | Update issue fields, assignee, or fixed status |
| `GET /api/journeys/projects/:projectId` | Authenticated (workspace) | Full journey view for a project: summary (percent, stage/issue/activity counts, blockers, pending approvals, next action, upcoming milestones) plus stages with units, issues, activities, dependencies and linked artifacts. Lazily seeds the project's journey from its template on first access. |
| `GET /api/journeys/projects/:projectId/members` | Authenticated (workspace) | Workspace members available as activity assignees |
| `POST /api/journeys/projects/:projectId/stages` | Authenticated (workspace) | Append a custom stage |
| `PATCH /api/journeys/stages/:stageId` | Authenticated (workspace) | Update stage name/description/order |
| `POST /api/journeys/projects/:projectId/activities` | Authenticated (workspace) | Create an activity in a stage (kind, title, assignee, due, review/milestone flags) |
| `PATCH /api/journeys/activities/:activityId` | Authenticated (workspace) | Update status/blocker/due/review/assignee/progress fields |
| `DELETE /api/journeys/activities/:activityId` | Authenticated (workspace) | Delete a journey activity |
| `POST /api/journeys/activities/:activityId/review` | Authenticated (workspace) | Request/approve/request-changes on review activities; approve completes the activity |
| `POST /api/journeys/activities/:activityId/dependencies` | Authenticated (workspace) | Add a prerequisite (cycles rejected) |
| `DELETE /api/journeys/activities/:activityId/dependencies/:dependsOnId` | Authenticated (workspace) | Remove a prerequisite |
| `POST /api/journeys/activities/:activityId/link` | Authenticated (workspace) | Link a journey artifact (task/diagram/sketch/document) to the activity |
| `DELETE /api/journeys/activities/:activityId/link/:artifactType/:artifactId` | Authenticated (workspace) | Unlink an artifact |
| `GET /api/assistant/conversations` | Authenticated (non-demo) | List/search user's Orbit conversations in the active workspace (`mode`, `operatorPolicy`) |
| `POST /api/assistant/conversations` | Authenticated (non-demo) | Create a workspace- or project-scoped Orbit conversation |
| `GET /api/assistant/conversations/:id` | Authenticated (non-demo) | Fetch conversation, messages, pending/completed actions, persisted `runs`, and `capabilities` |
| `PATCH /api/assistant/conversations/:id` | Authenticated (non-demo) | Update `title`, `projectId` (switch or unbind project), `mode` (`operator` requires `is_admin` and `ASSISTANT_OPERATOR_ENABLED=true`), or `operatorPolicy` |
| `DELETE /api/assistant/conversations/:id` | Authenticated (non-demo) | Cancel pending actions and delete conversation |
| `DELETE /api/assistant/conversations/:id/messages` | Authenticated (non-demo) | Cancel pending actions and clear conversation messages |
| `GET /api/assistant/usage` | Authenticated (non-demo) | Provider availability, workspace token balance, per-user RPM & active-run state (`rateLimitRpm`, `remainingRpm`, `activeRuns`, `maxConcurrentRuns`), `dailyMessageLimit: null`, and recent usage |
| `GET /api/assistant/operator/capabilities` | Authenticated (non-demo) | Orbit capability summary (`aiEnabled`, `projectToolsEnabled`, scoped tool descriptors, rate-limit config, MCP server status; `projectRoot`/`allowedRoots`/`admin_server` omitted unless `is_admin`) |
| `GET /api/assistant/conversations/:id/runs` | Authenticated (non-demo) | List persisted Orbit runs and tool calls for a conversation |
| `POST /api/assistant/conversations/:id/runs` | Authenticated (non-demo), rate-limited | Start a persisted multi-step run (checks concurrent run quota; `operator` requires `is_admin` + `ASSISTANT_OPERATOR_ENABLED=true`); returns `201 { userMessage, run }` |
| `GET /api/assistant/runs/:runId` | Authenticated (non-demo) | Poll a run and its persisted tool calls |
| `GET /api/assistant/runs/:runId/stream` | Authenticated (non-demo) | Server-Sent Events (`text/event-stream`) stream replaying `runEventHistory` / DB state and emitting live `AssistantStreamEvent`s with 15s heartbeats |
| `POST /api/assistant/runs/:runId/approve` | Authenticated (non-demo), rate-limited | Approve a paused (`awaiting_approval`) tool call and resume the run |
| `POST /api/assistant/runs/:runId/deny` | Authenticated (non-demo), rate-limited | Deny a paused tool call with optional reason and resume the run |
| `POST /api/assistant/runs/:runId/abort` | Authenticated (non-demo) | Abort an active or paused run via `AbortController` |
| `POST /api/assistant/conversations/:id/messages` | Authenticated (non-demo), rate-limited | Send a workspace-mode chat message (handles quick Journey answers, action/batch proposals, and AI replies with workspace tools) |
| `POST /api/assistant/actions/:id/confirm` | Authenticated (non-demo), rate-limited | Confirm a pending `assistant_actions` proposal or `workspace_batch` |
| `POST /api/assistant/actions/:id/history/:operation` | Authenticated (non-demo), rate-limited | `undo` or `redo` a completed `workspace_batch` |
| `POST /api/assistant/actions/:id/cancel` | Authenticated (non-demo) | Cancel a pending `assistant_actions` record |
| `GET /api/assistant-admin/usage/stats` | Admin (`requireAdmin`) | Live `OrbitUsageStats` (global/user RPM limits & usage, active runs, 1m/5m/1h requests, `429` count, tokens 1h/24h, top workspaces/users, capacity estimates) |
| `GET /api/assistant-admin/allowances` | Admin (`requireAdmin`) | List workspaces and remaining assistant token credits |
| `GET /api/assistant-admin/allowances/:id/usage` | Admin (`requireAdmin`) | List recent provider usage attempts for a workspace |
| `POST /api/assistant-admin/allowances/:id/grant` | Admin (`requireAdmin`) | Grant provider-token credits to a workspace |
| `GET /api/assistant-admin/operator/status` | Admin (`requireAdmin`) | Live `OperatorSystemSnapshot`, `OperatorCapabilitySummary`, and active background jobs |
| `GET /api/assistant-admin/operator/jobs` | Admin (`requireAdmin`) | List managed background jobs |
| `GET /api/assistant-admin/operator/jobs/:jobId/logs` | Admin (`requireAdmin`) | Fetch redacted tail logs for a managed background job |
| `POST /api/assistant-admin/operator/jobs/:jobId/stop` | Admin (`requireAdmin`) | Stop a running managed background job |
| `GET /api/assistant-admin/operator/audit` | Admin (`requireAdmin`) | Query recent `assistant_runs` and `assistant_tool_calls` audit records |

Journey routes (`/api/journeys`) are workspace-scoped through the project: every handler resolves the project's workspace membership first and returns 404 for foreign workspaces. Project/issue routes are separate from `/api/products` and its product task API. Projects are workspace scoped; members can create/update issues, while project creation is owner/admin-only. No project-level permissions are implemented yet. Unknown API paths return JSON 404. See `apps/server/src/routes` for request schema details and precise response types.

## Unverified runtime concerns

- The route inventory is source-derived. Typecheck/build/shared unit tests passed, but no HTTP/API integration or browser tests are configured. Isolated PostgreSQL migration verification status is tracked in `REGRESSION_TEST_PLAN.md`.
- Several existing list endpoints return complete collections and use local search/filter. The project issue endpoint has bounded pagination, but query-plan and large-dataset performance are not established by this audit.
- API mutations are often coordinated by `mutate()` and XP ledger logic; verify transaction boundaries when adding new cross-entity operations.
