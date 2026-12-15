# Commercial configuration contract

Applies to the root Dockerfile, apps/server and apps/web only. No production configuration was inspected or changed. See [deployment](DEPLOYMENT.md) for proxy and migration setup. Historical Prisma bundles are outside this contract.

| Setting | Required decision |
|---|---|
| NODE_ENV, APP_URL | production and the single canonical HTTPS origin. Exact browser write origin including port. Redirect aliases at the edge. No origin means a nonbrowser client must also lack Fetch Metadata. |
| PRE_LAUNCH_MODE, PUBLIC_RELEASE_AUTHORIZED | Keep true and false respectively. Production opens only with explicit false, true and HTTPS. Countdown expiry has no authority. Use an isolated staging environment with separate secrets. |
| DATABASE_URL, DATABASE_POOL_MAX | Private PostgreSQL, verified TLS when remote. Use separate migration credentials, restrict runtime privileges. Default pool 10 per instance. Reserve administrative capacity. |
| MIGRATIONS_ON_STARTUP | Use false after a single controlled migration through 052. Startup checks exact history. Legacy default true. |
| TRUST_PROXY | Default zero in app, Compose defaults to one hop. Set to observed trusted topology, overwrite inbound forwarding headers at the edge and deny direct backend access. |
| ACCESS_POLICY, ALLOW_SIGNUP | Confirm effective policy via auth/config on private staging. Prefer invite-only for pilot. ALLOW_SIGNUP=false preserves invite-only semantics with default policy. Bootstrap first owner under private access. |
| REQUIRE_EMAIL_VERIFICATION | Explicitly enable for verified enrollment after mail acceptance tests. Default false. Compose forwards the setting. Pending accounts retain their obligation across restarts and policy changes. |
| RESET_SMTP_HOST, RESET_SMTP_FROM, RESET_SMTP_PORT, RESET_SMTP_SECURE, RESET_SMTP_USER, RESET_SMTP_PASSWORD | Backend secret store only. Verify TLS, delivery, expiry, rejection and sender authentication with an approved mailbox. Missing transport with required verification blocks signup. |
| DESIGN_USER_MIB, DESIGN_PROJECT_MIB, DESIGN_WORKSPACE_MIB | Proposed initial ceilings 250, 500, 1000 MiB of original bytes. Positive integer overrides. Existing history stays readable over limit. These limits exclude native JSON, backups and other files. |
| ASSISTANT_OPERATOR_ENABLED, OPERATOR_MCP_SERVERS | Leave false and empty. Production disables operator and project filesystem tools even for admins. No local shell, MCP endpoint or workspace root needed. |
| CAD_NATIVE_EXPERIMENTAL, FOUNDER_AUTH_EXPERIMENTAL, FOUNDER_MANAGEMENT_EXPERIMENTAL | Disabled in production. Leave ads, optional intelligence experiments and unreviewed integrations off. |
| Assistant providers | Keep AI off, credentials absent and paid endpoints inaccessible until approved. See [Orbit](AI_ASSISTANT.md). Require approved provider, data handling terms, model, bounded test set, usage reconciliation, spend caps and a kill switch. |
| Logs and assets | Exclude cookies, authentication headers, reset URLs, prompts, uploads and database connection strings from telemetry. Restrict exports, backups and logs. Serve the built client through the gated server. |

Use a single instance for the initial private pilot. The API IP limit is 600/min in normal mode. Strict account routes share 100/15 min per IP. Personal creation is 12/min per user. Original uploads and downloads are 20 and 60/min per user respectively. Express counters are process-local. Verify NAT effects and apply shared edge limits before horizontal scaling. Journey operations may share general limits. Orbit has PostgreSQL rate buckets, run counts and usage records. Defaults include 30 calls/min per user, 900 globally, 2/5/40 concurrent runs per user/workspace/global and 18 calls or 64k tokens per run. These controls do not establish a universal billing cap across providers, retries and generation paths.

No new dependency or paid infrastructure. Do not copy real environment files into build contexts or CI. Dockerfile uses Node 22 Alpine tags. Record a verified immutable image digest and lockfile checksum before promotion. Validate Compose with docker compose --env-file .env.production.example config --quiet. Production secrets must be supplied privately.
