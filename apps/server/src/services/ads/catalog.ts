import { sql } from 'kysely';
import type { Db } from '../../db/index.js';
import type { AuthContext } from '../../auth/session.js';
import { adDeliveryAllowed, adEnabled, eligibleForAds, relevance, type AdEligibility, type placements } from './policy.js';

type Placement = typeof placements[number];

async function placementControls(db: Db, placement: Placement) {
  const { rows: [control] } = await sql<{ stopped: boolean; enabled: boolean; frequency_limit: number; restricted_categories: string[] }>`
    SELECT c.stopped,c.restricted_categories,p.enabled,p.frequency_limit
    FROM sv_ads.controls c CROSS JOIN sv_ads.placements p WHERE p.key=${placement}
    FOR SHARE OF c,p
  `.execute(db);
  return control;
}

interface ServingContext {
  placement: Placement;
  selectedCategories: unknown;
  eligibility: AdEligibility | null;
  /** Count supplied by a trusted first-party caller for the current session. */
  sessionImpressions: number;
}

/** Only a future trusted verification flow may enroll a verified adult business user. */
export async function loadAdEligibility(db: Db, actor: AuthContext): Promise<AdEligibility | null> {
  if (!adEnabled('SV_ADS_ENABLED') || actor.isDemo) return null;
  const { rows: [row] } = await sql<{
    adult_business_verified: boolean; excluded: boolean; contextual_consent: boolean;
    measurement_consent: boolean; expires_at: Date;
  }>`
    SELECT adult_business_verified,excluded,contextual_consent,measurement_consent,expires_at
    FROM sv_ads.eligibility WHERE workspace_id=${actor.workspaceId}::uuid AND user_id=${actor.userId}::uuid
      AND expires_at > now()
  `.execute(db);
  return row ? {
    audience: row.adult_business_verified ? 'verified-adult-business' : 'unknown', excluded: row.excluded,
    contextualConsent: row.contextual_consent, measurementConsent: row.measurement_consent, expiresAt: row.expires_at
  } : null;
}

/** Internal integration boundary. No application route or project data feeds it. */
export async function selectSponsoredCreative(db: Db, context: ServingContext) {
  if (!adEnabled('SV_ADS_ENABLED') || !eligibleForAds(context.eligibility, new Date())) return null;
  if (!db.isTransaction) return db.transaction().execute(trx => matchCreative(trx, context));
  return matchCreative(db, context);
}

async function matchCreative(db: Db, context: ServingContext) {
  const control = await placementControls(db, context.placement);
  if (!control || !adDeliveryAllowed(context.placement, control.stopped, control.enabled)
    || !Number.isSafeInteger(context.sessionImpressions) || context.sessionImpressions < 0
    || context.sessionImpressions >= control.frequency_limit) return null;

  const { rows } = await sql<{ id: string; headline: string; description: string; destination: string; targeting: unknown }>`
    SELECT c.id,x.headline,x.description,x.destination,c.targeting
    FROM sv_ads.campaigns c JOIN sv_ads.advertisers a ON a.id=c.advertiser_id
    JOIN sv_ads.creatives x ON x.campaign_id=c.id JOIN sv_ads.budgets b ON b.campaign_id=c.id
    JOIN sv_ads.campaign_placements p ON p.campaign_id=c.id
    WHERE p.placement_key=${context.placement} AND a.status='approved' AND c.status='approved'
      AND c.starts_at <= now() AND now() < c.ends_at
    ORDER BY c.id
  `.execute(db);
  let best: typeof rows[number] | undefined;
  let highest = 0;
  for (const row of rows) {
    const score = relevance(row.targeting, context.selectedCategories, control.restricted_categories);
    if (score > highest) {
      best = row;
      highest = score;
    }
  }
  return best ? { campaignId: best.id, headline: best.headline, description: best.description, destination: best.destination } : null;
}

/** First-party measurement primitive. It accepts only an already-authorized serving context. */
export async function recordAdEvent(db: Db, input: ServingContext & {
  eventId: string; campaignId: string;
} & ({ kind: 'impression' } | { kind: 'click'; impressionId: string })) {
  if (!adEnabled('SV_AD_TRACKING_ENABLED') || !eligibleForAds(input.eligibility, new Date(), true)) return false;
  if (db.isTransaction) throw new Error('An independent accounting transaction is required');
  return db.transaction().execute(async trx => {
    const candidate = await selectSponsoredCreative(trx, input);
    if (!candidate || candidate.campaignId !== input.campaignId) return false;
    const result = input.kind === 'impression' ? await sql`
      INSERT INTO sv_ads.events (id,campaign_id,placement_key,kind)
      VALUES (${input.eventId}::uuid,${input.campaignId}::uuid,${input.placement},'impression')
      ON CONFLICT DO NOTHING
    `.execute(trx) : await sql`
      INSERT INTO sv_ads.events (id,campaign_id,placement_key,kind,impression_id)
      SELECT ${input.eventId}::uuid,campaign_id,placement_key,'click',id FROM sv_ads.events
      WHERE id=${input.impressionId}::uuid AND campaign_id=${input.campaignId}::uuid
        AND placement_key=${input.placement} AND kind='impression' AND occurred_at > now()-interval '1 hour'
      ON CONFLICT DO NOTHING
    `.execute(trx);
    return result.numAffectedRows === 1n;
  });
}

export async function purgeExpiredAdData(db: Db) {
  await sql`
    DELETE FROM sv_ads.eligibility WHERE expires_at <= now();
    DELETE FROM sv_ads.events WHERE occurred_at < now() - interval '30 days';
    DELETE FROM sv_ads.audit WHERE created_at < now() - interval '365 days';
  `.execute(db);
}
