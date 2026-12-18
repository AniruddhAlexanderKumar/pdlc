# Solution Velocity

See [Phase 3 handover](PHASE3_HANDOVER.md) for shared project reviews, controlled Assistant checks and the integrated browser test. No extra dependency or schema migration is required.

For isolated adaptive Journey verification, follow [Phase 2 handover](PHASE2_HANDOVER.md). After starting the test stack, run `node apps/server/scripts/phase2-evaluation.mjs` with the built-in planner. This creates a disposable account and ten projects, prints generated paths as JSON lines and tests reviewed changes.

Solution Velocity guides students, founders and teams from a product idea to launch. Personal accounts open **My Workspace**, where each project has its own **Journey**, **Design** and **Orbit**.

1. **Create a product.** Describe the idea in a few lines. Solution Velocity saves the project and a plan shaped around what you want to build. Teams can still use the guided project setup.
2. **Continue a project.** Reopen its last destination, review your progress and follow the next step.
3. **Review changes as you learn.** Preview the impact of a revised requirement or budget. Approved updates add follow-up work and preserve project history.

Design includes the existing editors and revision history. Orbit keeps the project's context and conversations together. Materials, supplier quotes, costing and the configurable dashboard remain available through workspace browsing. [Journey guide](JOURNEY_FIRST.md) · [Orbit guide](AI_ASSISTANT.md)

---

## CI scope and release status

The temporary public countdown is enabled by the server's `PRE_LAUNCH_MODE` flag. See the [release instructions](DEPLOYMENT.md#temporary-pre-launch-page) for both flag settings and staging guidance.

GitHub CI runs the root `apps/*` / `packages/*` Solution Velocity workspace: typechecks, unit tests, production build, Kysely migrations against disposable PostgreSQL 17, Docker image health, and the named API/browser regression smokes. There is currently no root `lint` script. The separate Next/Prisma source tree present on `main` is not built or tested by this workflow; its dependencies and npm scripts are not defined by the current root manifest and require an independent ownership/CI decision. See `docs/design-studio.md` for the built-in editor and Product CAD workflow.

## Stack

| Layer    | Choice                                                                                |
| -------- | ------------------------------------------------------------------------------------- |
| Web      | React 19, Vite, Tailwind CSS 4, TanStack Query, React Router                          |
| API      | Node.js (≥ 22.22), Express 5, Zod validation, Pino logs                                  |
| Database | PostgreSQL (your own server) via Kysely (typed SQL) with versioned migrations          |
| Auth     | Email + password stored in your DB: Argon2id hashes, server-side sessions, httpOnly cookies |
| Shared   | `packages/shared`: stages, question bank, costing, XP rules, insight rules (used by API and web) |

```
apps/
  server/        Express API, also serves the built web app in production
    src/auth/      password hashing, sessions, CSRF origin check
    src/db/        Kysely schema + migrations (run automatically on boot)
    src/routes/    auth, products, materials/suppliers, workspace/team, game
    src/services/  Journey generation, progression, adaptations, assistant context, product insights
  web/           React app
packages/
  shared/        domain logic + unit tests
legacy/          the original single-file prototype (reference only)
deploy/          Caddy and nginx examples
```

## Getting started

Registration is open. Choose **Get Started**, enter your name, email address and
password, and explicitly accept the Terms of Service and Privacy Policy. Workspace
mode, name and currency are optional choices. Once signed in, new owners can go
straight to **What are you building?** in Journey, where they describe their project
once and approve the generated plan. Registration asks for no payment details.

Design Studio provides built-in diagram and simple 3D editors with saved versions
and STL downloads. It opens from a Journey step and supports design-specific AI
Assistant context. In team workspaces, owners and admins assign Journey work.
Only assignees can finish their designated steps.

The policy is configurable with `ACCESS_POLICY` (`beta-open` by default, `registered`,
or `invite-only`); legacy `ALLOW_SIGNUP=false` still means `invite-only`. Email
verification requires a working `RESET_SMTP_*` transport when
`REQUIRE_EMAIL_VERIFICATION=true`. Self-service password recovery is at
`/forgot-password`. See [SERVER_SETUP.md](SERVER_SETUP.md) section F.

**Pricing is temporarily withdrawn from the public site.** The `/pricing` URL redirects
to the landing page, the navigation, footer, landing sections and sitemap contain no
pricing links, and `/request-access` is now a plain contact form. Nothing in the
pricing or billing architecture was deleted: the pricing engines, `access_requests`
intake, proposals, subscription tables and history remain, so pricing can be
reintroduced without rebuilding it.

The contact form at `/request-access` still stores submissions in PostgreSQL and
reviews them in the **Access Requests** tab of `/admin`; it no longer collects a plan or
billing preference. Public submissions are rate-limited.

---

## Run it locally

Use Node.js 22.22.0 or later. The development database can run without Docker or a system PostgreSQL installation.

```bash
npm install
cp .env.example .env
```

In one terminal, start a local PostgreSQL. It runs from `node_modules` and keeps its data in `.data/postgres`:

```bash
npm run dev:db
```

In a second terminal, start the API and the web app. Migrations apply automatically:

```bash
npm run dev
```

Open [the local app](http://localhost:5173) and create an account. Open **Journey** and choose **New project** to review a plan for your idea. The legacy onboarding endpoint still supports earlier clients that supply product onboarding answers.

### Checks

```bash
npm run typecheck
```

```bash
npm test
npm run build
```

The open-registration flow can be exercised against a disposable local server and
database (no SMTP provider required):

```bash
OPEN_REG_TEST_URL=http://localhost:4000 \
OPEN_REG_TEST_DB=postgres://velocity:velocity@localhost:5433/velocity \
npm run open-registration-smoke --workspace @sv/server
```

The following checks require a running local app and a disposable PostgreSQL database. The browser script uses Playwright Chromium or the executable supplied in `CHROMIUM_PATH`.

```bash
npm run smoke --workspace @sv/server
npm run journey-smoke --workspace @sv/server
node apps/web/scripts/journey-ui-smoke.mjs
```

---

## Deploy on your server

> **Server managers:** follow [SERVER_SETUP.md](SERVER_SETUP.md). It is the complete step-by-step guide (Docker or bare metal, HTTPS, first admin, upgrades, backups, troubleshooting). The summary below is for developers.

### Option A: Docker Compose (app + Postgres)

```bash
cp .env.production.example .env.production
```

Set `APP_URL` (your real `https://` address) and a long random `POSTGRES_PASSWORD` in `.env.production`, then:

```bash
docker compose --env-file .env.production up -d --build
```

Create the first owner and system administrator account. The generated password is printed once, so change it after signing in:

```bash
docker compose exec app node dist/scripts/create-admin.js --email you@company.com --name "Your Name" --workspace "Your Company" --system-admin
```

The app listens on `127.0.0.1:4000`. Put a TLS reverse proxy in front: [deploy/Caddyfile](deploy/Caddyfile) gets certificates automatically, or use [deploy/nginx.conf](deploy/nginx.conf).

### Option B: Node directly, with your existing PostgreSQL

```bash
npm ci
```

```bash
npm run build
```

Set the environment (see [.env.example](.env.example)), at minimum:

```
NODE_ENV=production
APP_URL=https://velocity.yourcompany.com
DATABASE_URL=postgres://user:pass@db-host:5432/velocity
TRUST_PROXY=1
ALLOW_SIGNUP=false
```

Then start it under systemd, pm2 or similar:

```bash
npm start
```

The server applies pending migrations on start under a database lock. For a separate migration job, run the command below before startup and set `MIGRATIONS_ON_STARTUP=false` on the app. Apply Journey migrations `040` through `042` together with this release. See [deployment details](DEPLOYMENT.md#deploying-the-solution-velocity-workspace).

```bash
npm run migrate
```

### Configuration

| Variable              | Default                 | Notes                                                                       |
| --------------------- | ----------------------- | --------------------------------------------------------------------------- |
| `APP_URL`             | `http://localhost:5173` | Public URL. Used for invite/reset links and the CSRF origin check. `https://` turns on secure cookies and HSTS. |
| `DATABASE_URL`        | required                | Add `?sslmode=require` for TLS to a remote database.                        |
| `ALLOW_SIGNUP`        | `true`                  | `false` = invite-only (recommended in production).                          |
| `TRUST_PROXY`         | `0`                     | Set to `1` behind nginx, Caddy or a load balancer so rate limits see real IPs. |
| `SESSION_TTL_DAYS`    | `30`                    | Sessions slide forward while in use.                                        |
| `DATABASE_POOL_MAX`   | `10`                    |                                                                             |
| `LOG_LEVEL`           | `info`                  | JSON logs to stdout. Cookies and passwords are redacted.                    |
| `AI_BASE_URL`, `AI_MODEL`, `AI_API_KEY` | Local model defaults | Optional OpenAI-compatible Journey preview guidance and other model features. The preview uses built-in templates when the provider is unavailable. |
| `INSIGHTS_PROVIDER`   | `rules`                 | Set to `ai` to enable optional model-written explanations for proposed Journey changes. |
| `ASSISTANT_AI_ENABLED` | Disabled                | Turn on Orbit AI generation with a configured provider. Saved Journey summaries work with generation disabled. See [Orbit / AI Assistant setup](AI_ASSISTANT.md). |
| `ASSISTANT_OPERATOR_ENABLED` | `false` (nonproduction only)            | Enables Autonomous Server Operator mode for `users.is_admin` accounts. See [Orbit / AI Assistant setup](AI_ASSISTANT.md). |
| `PROJECT_WORKSPACES_ROOT` | `<tmp>/orbit-project-workspaces` | Base directory for isolated per-project development workspaces (`project_dev`). |
| `OPERATOR_PROJECT_ROOT` | `process.cwd()`        | Base working directory and `.operator-backups` root for `operator` mode.     |
| `OPERATOR_ALLOWED_ROOTS` | Project root + tmp    | Comma-separated filesystem roots allowed for operator tools, or `'*'`.      |
| `OPERATOR_MAX_STEPS`  | `25`                     | Maximum autonomous steps per run (`1`–`50`).                                |
| `OPERATOR_COMMAND_TIMEOUT_MS` | `60000`          | Default timeout in ms for operator shell commands (`1000`–`300000`).        |
| `OPERATOR_MCP_SERVERS` | `''`                    | Optional JSON array of external MCP server definitions (`stdio` or `http`). |
| `ASSISTANT_GLOBAL_RPM_LIMIT` | `900`             | Global PostgreSQL token-bucket RPM ceiling (buffer below 1,000 RPM).        |
| `ASSISTANT_USER_RPM_LIMIT` | `30`                | Per-user PostgreSQL token-bucket RPM ceiling.                               |
| `ASSISTANT_MAX_CONCURRENT_RUNS_USER` / `_WORKSPACE` / `_GLOBAL` | `2` / `5` / `40` | Active `'running'` Orbit concurrency caps. |
| `ASSISTANT_RUN_MAX_MODEL_CALLS` / `ASSISTANT_RUN_MAX_TOKENS` | `18` / `64000` | Per-run model call and token budgets. |
| `ASSISTANT_FAST_MODEL` | `''`                    | Optional fast model override for tool-less Orbit calls.                     |

### Operations

- **Health check:** `GET /api/health` returns 200 when the database is reachable. The Docker image uses it.
- **Backups:** `pg_dump` the database on a schedule. Everything (users, products, XP) lives there.
- **Locked-out owner:** run `create-admin` again with the same email. It resets that password and signs them out everywhere. Add `--system-admin` only when intentionally granting system-wide admin access.
- **Forgotten passwords:** an owner or admin opens **Settings → Team → Send reset email**. The server emails a one-time link (valid 24 hours) directly to the member’s registered address. Configure `RESET_SMTP_HOST`, `RESET_SMTP_FROM`, and any needed SMTP credentials; see [SECURITY.md](SECURITY.md).

---

## Security model

- Passwords are hashed with scrypt (N=2¹⁵, per-hash salt; parameters are stored with each hash so they can be raised later). The policy is at least 10 characters, mixing letters with numbers or symbols.
- Sessions use a random 256-bit token in an `httpOnly`, `SameSite=Lax` cookie (`__Host-` prefixed and `Secure` on https). Only the token's SHA-256 is stored, and sessions can be revoked server-side. Changing or resetting a password revokes other sessions.
- Login and sign-up are rate-limited. An account locks for 15 minutes after 8 failed attempts, and unknown emails take the same time as known ones.
- CSRF: every state-changing request must come from `APP_URL`'s origin, bodies must be JSON, and cookies are SameSite.
- Every query is scoped to the caller's workspace, and roles are enforced server-side: **owner** (everything, including ownership), **admin** (settings, invites, members, reset links), **member** (product work).
- Helmet sets security headers: a strict CSP (`script-src 'self'`), `frame-ancestors 'none'`, nosniff, and HSTS on https.
- Invite and reset links are single-use, expire, and are stored hashed.
- System-wide admin access is stored on the user record and can only be granted through the explicit `create-admin --system-admin` operator command. A matching email address alone never grants privileges; system admin accounts cannot be disabled or deleted through the user-management UI.

---

## Gamification rules

| Action                                   | XP                     |
| ---------------------------------------- | ---------------------- |
| Create a product                         | 20                     |
| Answer a discovery question              | 5–15 (per question)    |
| Complete a task                          | 15                     |
| Add a material to a product              | 5                      |
| Set a price / fill in all costs          | 10 / 20                |
| Move a product forward a stage           | 50                     |
| Complete a stage quest                   | 100                    |
| Apply an improvement suggestion          | 25                     |
| Add a supplier / library material        | 10 / 5                 |

Each award has a unique reference (for example, the product plus question key), so editing an answer or toggling a task never pays out twice. Levels need `50 × L × (L − 1)` total XP (L2 = 100, L3 = 300, L4 = 600…). The rules live in [packages/shared/src/gamification.ts](packages/shared/src/gamification.ts).

### Adding or changing questions

Edit [packages/shared/src/questions.ts](packages/shared/src/questions.ts). Keys are stored with answers, so **never rename a key**. Add a new question instead, and mark old ones `retired: true`. Supported types are text, longtext, number, money, date, yes/no, 1–5 scale, single choice and multi choice. `syncsTo` writes an answer into a product field (price, description, category).

---

## Adding AI later

The seam is already in place:

- [apps/server/src/services/insights.ts](apps/server/src/services/insights.ts) defines an `AiProvider` interface with `insights()` (market research, supplier discovery, pricing advice) and an optional `followUpQuestions()`. Implement it, return it from `aiProvider()`, and set `INSIGHTS_PROVIDER=ai` plus `AI_API_KEY`/`AI_MODEL`.
- The provider receives the product, every discovery answer, the bill of materials, supplier quotes and the workspace currency. That context is what the question decks are designed to collect.
- AI suggestions merge after the rule-based ones, are tagged with an **AI** badge in the UI, and time out after 15 s with a fallback to rules. The server only *applies* actions it can re-derive and verify itself, so AI output is advisory unless you add a verified action type.

Good first AI features: researching market prices from the Research answers, suggesting suppliers for the most expensive materials, generating follow-up questions from vague answers, and drafting launch plans.

---

## Roadmap ideas

- Email (SMTP) for invitations and self-serve password reset requests (administrator-initiated reset emails are supported when configured)
- SSO (OIDC/SAML) alongside password login
- File uploads for product images (currently image URLs)
- Activity feed and comments per product
- CSV import of materials and suppliers
- Create additional workspaces from the UI (today: invites, or one per sign-up)

### Personal and team workspaces

At sign-up, choose a **personal** workspace for one member or a **team** workspace for collaboration. Existing workspaces remain team workspaces. Workspace type is fixed: to collaborate from a personal workspace, create a separate team workspace under Settings → Workspace & account. The same screen lets you switch workspaces, including on mobile. Each workspace has its own products and projects; creating one does not copy or move data. Owners and admins can invite members only to team workspaces. Personal workspaces allow only one member, including through admin membership APIs. System administrators retain their existing administrative access.

Run the Assistant workspace integration check against a disposable local stack with `DATABASE_URL` set to the same PostgreSQL database as the running API.

```sh
node --import tsx apps/server/scripts/assistant-workspace-smoke.mjs
```

For the Phase 7 candidate, see [Studio capabilities](DESIGN_STUDIO_CAPABILITIES.md) and [acceptance evidence](DESIGN_STUDIO_ACCEPTANCE.md). After migration and startup on a disposable local stack run node apps/web/scripts/studio-levels.mjs with SMOKE_URL and CHROMIUM_PATH set as described in the handover.

## SV Core release remediation

See [SV Core remediation](FINAL_REMEDIATION_HANDOVER.md). Historical attachment and storage accounting fixtures require NODE_ENV=test and a disposable PostgreSQL database on 127.0.0.1 with a name ending in _test. Use the exact commands in .github/workflows/ci.yml.

### Materializr in Design Studio

Open a saved 3D model and choose **Export Materializr sketches**. Drag the downloaded .mzr onto [Materializr](https://github.com/materializr-cad/materializr) or use File → Open Project. Each part is an editable sketch in millimetres on its own positioned plane. Extrude in the positive normal direction by the height in its name. For a mesh of the whole assembly use Download STL in version history. To check a mesh exported from Materializr, select **Inspect an STL locally**.

This is a one-way sketch export. It does not sync edits, import .mzr files, generate solid feature history or transfer materials, notes, constraints, tolerances or approvals. Save a version before exporting. Check dimensions before use.
