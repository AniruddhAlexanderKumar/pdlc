# SV Intelligence

`/intelligence` is the system administrator dashboard for live operations and approved Solution Velocity aggregates. It covers user behaviour, product development, AI interaction, Journey, Design Studio and market intelligence. It presents published time series, group distributions, stage funnels, cohort matrices and their underlying aggregate tables. Each view shows an insufficient-data state when no matching release exists.

## Live operations

GET /api/intelligence/admin/operations calculates a private, fixed snapshot from existing records. Unlike approved releases, these exact internal figures can include small populations and must never be distributed or monetized. No new visitor tracking occurs. The access flag, admin authentication and no-store headers apply to both views.

Active users are distinct currently enabled non-demo accounts with a recorded login, interaction, action or page view over 1, 7 and 30 UTC dates including today. Staff count. Retention is the fraction of the previous 30-day active cohort active again in the current 30 days. Counts reflect available history, analytics preferences and account removals. Signups compare currently enabled accounts by creation date. Feature counts use distinct signed-in viewers of mapped routes. Repeat visits count once per feature.

Inventory covers non-demo workspaces excluding archived projects. Custom product categories are combined. Journey completion requires at least one non-skipped activity and all such activities completed. A 30-day gap in project and remaining activity edits is an inactivity signal, not proof of abandonment. Sourcing measures material links and available supplier quotes rather than purchases. These counts never feed the license API.

## Data boundaries

Migration 048 adds the isolated `sv_intelligence` schema. It creates empty dataset, aggregate-cell, license and audit tables and disabled event contracts. It does not import historical telemetry, project records, Ads data, conversations, CAD files or any other customer records. The application has no event-collection route or live event producer for Intelligence. Published operational reports use separate approved-aggregate releases and are excluded from the external API.

The staged aggregate contract accepts a known metric, one fixed breakdown and closed calendar periods. Each cell must attest to at least 30 distinct eligible contributors and 10 independent businesses. Percentage releases must attest to the same minimum on both sides of the measure. The service rejects small cells and additional fields, rounds approved values and discards contributed group sizes before storage. Releases append later periods and retain the same dimension, cadence and units. Requests can slice published cells by date and one breakdown. They cannot recalculate totals, join filters or construct bespoke cohorts. Reviewers must validate category codes, contributor evidence, metric definitions and cross-release disclosure risk before signing off. Suppression and rounding alone do not establish that a dataset is anonymous.

The future commercial event contract is allowlisted and uses an explicit, expiring adult-business consent assertion from a trusted eligibility service. It rejects minors, students, school workspaces and unknown eligibility. A future integration must establish eligibility and consent, define deletion and retention, and undergo privacy and legal review before collection begins. No user identifiers or private event properties belong in the commercial contract.

## Review and release

- A system admin uses `POST /api/intelligence/admin/datasets` to stage an approved first-party aggregate. `GET /api/intelligence/admin/datasets` lists recent versions and `GET /api/intelligence/admin/datasets/:id/review` shows the draft cells.
- A different system admin reviews the source evidence and calls `POST /api/intelligence/admin/datasets/:id/approve`. Only released operational versions appear under Approved reports. An optional server flag opens CSV export for an approved operational version.
- Commercial dataset staging and approval require the commercial processing flag. External access and API flags both gate enterprise licenses. A platform admin issues a license for one approved commercial dataset version and records a terms reference, purpose and expiry. The API returns the bearer token once and stores only its digest. Licensees can read their fixed version over the API, with no database credentials or arbitrary filters.
- AI training and evaluation each require an explicit purpose on the license and the AI licensing flag. Revocation is available through `DELETE /api/intelligence/admin/licenses/:id`. Successful exports and licensed API reads are audited. The external API limits requests by source and by license.

## Feature flags

| Flag | Default |
| --- | --- |
| `SV_INTELLIGENCE_ENABLED` | true |
| `SV_INTELLIGENCE_COMMERCIAL_COLLECTION_ENABLED` | false |
| `SV_INTELLIGENCE_EXTERNAL_ACCESS_ENABLED` | false |
| `SV_INTELLIGENCE_EXPORT_ENABLED` | false |
| `SV_INTELLIGENCE_API_ENABLED` | false |
| `SV_INTELLIGENCE_AI_LICENSING_ENABLED` | false |

Before enabling any partner access, establish trusted dataset producers and eligibility, data retention and deletion procedures, legal review, and review of the complete set of intended releases for re-identification risk. Use staged, separately approved aggregates for a pilot. Keep commercial flags off during ordinary deployment. GitHub CI exercises these flows with synthetic data in an isolated database.

## Product category pilot

Deploy only intelligence/portal as a static Vercel project root on the existing f4-sv-intelligence project to send visitors to the first-party admin dashboard. No proxy, privileged key or data goes to Vercel. The dashboard shows internal operations and approved operational releases. Commercial drafts and licenses stay separate.

After the reviews above, a trusted eligibility provider must expose sv_intelligence.eligible_product_creators in SV PostgreSQL. Require one current row per product_id, user_id and workspace_id, a verified independent business_id, verified-adult-business audience excluding education, students, guests, demo accounts and minors, explicit commercial_consent for product category reporting, granted_at and expires_at (timestamptz) and nullable revoked_at. Exclude deleted accounts and withdrawn grants at source. Do not substitute workspace IDs for businesses. Without the view the query fails closed.

Run intelligence/categories.sql in a restricted read-only session after UTC month end. It counts new, linked products by known category for the previous month, excluding archived projects. It does not measure sales or intent to purchase. Zero rows means no release. Keep draft counts internal. Recheck eligibility and disclosure risk before submission. After evidence review use Prepare last month’s category draft in Licensing. Generic commercial category submissions are rejected. Require independent approval. For internal reporting obtain separate operational authorization and use the operational scope. Never publish draft counts. Discard drafts after review and reassess any affected releases upon withdrawal.

To reproduce the isolated query checks install @electric-sql/pglite in a disposable checkout and run node intelligence/test.mjs from the repository root. No production database is used.

GET /api/intelligence/admin/source is system-admin only. It shows a hostname-based PostgreSQL provider hint, eligibility view visibility and the commercial flag. It reads schema metadata only. Visibility does not verify consent or grant permission to process data. Proxies and aliases may obscure the provider.

## Navigation and subscription estimates

Use /intelligence for Overview, or choose Users, Products, Revenue and Reports. Licensing manages the commercial catalog. The view query parameter supports bookmarking. Directory search and filters run locally and clear on leaving the tab. The Users page is for system administrator support only and uses the existing account directory. Reports retains reviewed releases and source diagnostics.

Revenue summarizes inbound access requests, not product usage. The estimate uses the monthly USD equivalent of each open request’s proposed quote or, if absent, original quote. Only pending, reviewing and needs_info requests contribute. Missing or nonnumeric quotes are excluded. The slider models the share of total quoted value won. Multiple requests from one organization count separately. Approved access does not establish a sale. The calculation never charges anyone or exports customer information.

## Licensing runbook

1. Open /intelligence?view=licensing as a system administrator. The catalog and revocation work while external delivery is off. Never copy directory, activity or support records into approved releases.
2. Before a pilot, provide two restricted PostgreSQL views under sv_intelligence. The product-level eligible_product_creators contract is above. The current verified_business_members view must provide user_id and workspace_id UUIDs, audience text, expires_at and revoked_at timestamps with time zone. Require verified-adult-business, an unexpired assertion and no revocation. Exclude demos, schools, students, minors, unauthorized persons and unknown status in the verifier. No provider is installed by migration 055.
3. Once approved for processing, eligible users can opt into category analytics in Settings. A grant covers only subsequent products in that workspace for one year. Withdrawal deletes the grant. Expired grants are ignored. Include removal of expired grants, withdrawn releases and payment records in the approved retention schedule. Recheck released versions after withdrawals. Individual grants never authorize AI use.
4. Prepare the prior UTC month in Licensing. Groups require at least 30 eligible creators and 10 independent businesses. A different administrator must verify source evidence, consistency and re-identification risk before approval. Recalculation rejects drafts whose rounded results change. Stage and review in the same calendar month. Use Withdraw version to invalidate a draft or revoke a release and its licenses permanently.
5. After a signed agreement and independently confirmed payment, enter the organization, agreed expiration, terms reference, settled USD amount and unique receipt reference. This is a manual fixed-term license. No automatic charges, renewals, taxes, refunds or payment verification are performed. Gross recorded receipts include expired and revoked licenses. Renew by issuing a new license against a new receipt. The legacy API supports non-category licenses without a receipt. Product categories require a receipt and analytics purpose.
6. Give only the contracted buyer the displayed endpoint and bearer token via a secure channel. The API returns only the approved fixed version. Record access reviews and revoke a lost token. Never embed tokens in URLs. Stop external access when needed and use the existing admin access-audit API to investigate.
