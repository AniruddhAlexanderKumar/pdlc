# SV Intelligence

`/intelligence` is the system administrator dashboard for approved Solution Velocity aggregates. It covers user behaviour, product development, AI interaction, Journey, Design Studio and market intelligence. It presents published time series, group distributions, stage funnels, cohort matrices and their underlying aggregate tables. Each view shows an insufficient-data state when no matching release exists.

## Data boundaries

Migration 048 adds the isolated `sv_intelligence` schema. It creates empty dataset, aggregate-cell, license and audit tables and disabled event contracts. It does not import historical telemetry, project records, Ads data, conversations, CAD files or any other customer records. The application has no event-collection route or live event producer for Intelligence. Operational metrics use separate approved-aggregate releases and are excluded from the external API.

The staged aggregate contract accepts a known metric, one fixed breakdown and closed calendar periods. Each cell must attest to at least 30 distinct eligible contributors and 10 independent businesses. Percentage releases must attest to the same minimum on both sides of the measure. The service rejects small cells and additional fields, rounds approved values and discards contributed group sizes before storage. Releases append later periods and retain the same dimension, cadence and units. Requests can slice published cells by date and one breakdown. They cannot recalculate totals, join filters or construct bespoke cohorts. Reviewers must validate category codes, contributor evidence, metric definitions and cross-release disclosure risk before signing off. Suppression and rounding alone do not establish that a dataset is anonymous.

The future commercial event contract is allowlisted and uses an explicit, expiring adult-business consent assertion from a trusted eligibility service. It rejects minors, students, school workspaces and unknown eligibility. A future integration must establish eligibility and consent, define deletion and retention, and undergo privacy and legal review before collection begins. No user identifiers or private event properties belong in the commercial contract.

## Review and release

- A system admin uses `POST /api/intelligence/admin/datasets` to stage an approved first-party aggregate. `GET /api/intelligence/admin/datasets` lists recent versions and `GET /api/intelligence/admin/datasets/:id/review` shows the draft cells.
- A different system admin reviews the source evidence and calls `POST /api/intelligence/admin/datasets/:id/approve`. Only released operational versions appear on the dashboard. An optional server flag opens CSV export for an approved operational version.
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
