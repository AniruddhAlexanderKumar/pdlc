# SV Ads infrastructure

SV Ads is dormant. The product has no mounted sponsorship placements, advertiser navigation, public delivery endpoints, tracking script, advertiser sign-up screen or payments. Migration 047 adds the `sv_ads` PostgreSQL schema, inserts a stopped delivery control and creates disabled placement settings. It adds no campaigns, creatives or advertising profiles. The migration does not rewrite existing data.

## Service boundaries

- The relevance engine reads only explicit taxonomy choices for industry, products, stage, procurement, manufacturing, materials, services and country-level preferences. New terms need no code changes. Every dimension specified by a campaign must match. The input schema rejects unknown fields. No ad module imports project, CAD, Journey or Assistant data.
- Standard sessions protect the API. Platform admins manage advertiser approvals, moderation, category restrictions, placements, frequency settings, pricing and the kill switch. Workspace owners can register a business when registration is enabled. Campaign access requires an approved advertiser in the current workspace and the workspace owner or admin role. Advertisers can create or edit drafts, submit them for review, view daily aggregate performance and view billing records under the appropriate flags.
- A trusted first-party integration must establish adult business eligibility and exclude school accounts, students, minors and unknown-age users. No enrollment or age collection endpoint exists. Eligibility defaults to excluded, expires, and requires contextual consent. Measurement requires separate consent. A signed-in user can delete their own ads eligibility record. Existing sign-up data cannot establish eligibility.
- Impression and click records carry no user, workspace, device, URL history or IP identifier. The internal measurement primitive rejects duplicate event IDs and requires a recent matching impression for each click. Advertiser metrics use closed UTC days and suppress cells with fewer than 20 events. The threshold is an event count, so a production privacy review must assess distinct-user protection before measurement is exposed. No contact or identity data is exported.
- An operator can trigger the expiry purge from the protected admin API. It removes expired eligibility records, raw events after 30 days and operational audit entries after 365 days. Referrals tied to purged events cascade. Billing and moderation retention require a separate operating policy before activation.

## Activation sequence

1. Apply migration 047 and keep all six flags unset. Confirm global delivery is stopped and every placement is off.
2. Before an advertiser pilot, approve the legal, privacy and prohibited-content policies, and designate who verifies businesses, reviews creatives and monitors abuse. Enable registration and dashboard only for the pilot after the business-verification process is ready.
3. Before any sponsorship delivery, connect the trusted eligibility and contextual selection flows to the selected placements. Make sure audience exclusions, explicit opt-in and revocation work end to end. Integrate first-party session frequency counters and enforce the cap at the placement boundary. Test the approved, scheduled campaigns and creative moderation flow.
4. When authorized, set `SV_ADS_ENABLED=true`, enable selected placements and release the global stop. Recommendation placements additionally require `SV_SPONSORED_RECOMMENDATIONS_ENABLED=true`. The global stop in the admin controls takes effect on subsequent decisions without a restart.
5. Schedule retention and provide monitored first-party measurement before setting `SV_AD_TRACKING_ENABLED=true`. Evaluate event abuse and aggregate privacy. Keep `SV_AD_BILLING_ENABLED=false` until commercial terms, spend enforcement, accounting and payment handling are built and approved.

Text creatives and HTTPS destinations are supported in the protected API. Binary creative uploads, signed serving receipts, lead and conversion intake, contact sharing, payment execution and advertiser-facing pages are future integrations. The database pricing, billing and referral models prepare for that work. Technical controls alone do not establish legal compliance.

## Verification

`npm test` covers relevance, consent, audience exclusions, feature flags and placement rendering. GitHub CI runs `apps/server/scripts/sv-ads-smoke.mjs` in a dedicated PostgreSQL database to verify migration, permissions, moderation, campaign lifecycle, accounting, retention and the kill switch.

## Implementation files

| Area | Files |
| --- | --- |
| API and services | `apps/server/src/routes/sv-ads.ts`, `apps/server/src/services/ads/policy.ts`, `apps/server/src/services/ads/catalog.ts`, and the route mounting in `apps/server/src/app.ts` |
| Database | `apps/server/src/db/migrations/047_sv_ads.ts` and the migration registry |
| Placement | `apps/web/src/ads/SponsoredPlacement.tsx` |
| Testing | Ads policy and placement unit tests, `apps/server/scripts/sv-ads-smoke.mjs`, both workspace test scripts and the GitHub CI workflow |
| Operations | `DEPLOYMENT.md`, `SECURITY.md` and this document |
