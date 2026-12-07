import { z } from 'zod';

export const adsFlags = {
  SV_ADS_ENABLED: false,
  SV_ADVERTISER_REGISTRATION_ENABLED: false,
  SV_ADVERTISER_DASHBOARD_ENABLED: false,
  SV_SPONSORED_RECOMMENDATIONS_ENABLED: false,
  SV_AD_BILLING_ENABLED: false,
  SV_AD_TRACKING_ENABLED: false
} as const;
export function adEnabled(flag: keyof typeof adsFlags, env = process.env) {
  return env[flag] === 'true';
}

export const placements = ['journey-stage', 'action-card', 'procurement', 'design-resources', 'supplier-discovery', 'assistant-resources'] as const;
export const placementSchema = z.enum(placements);
export const taxonomyTerm = z.string().trim().min(1).max(64).regex(/^[\p{L}\p{N}][\p{L}\p{N} _.-]*$/u)
  .transform(value => value.normalize('NFKC').toLowerCase().replace(/[ _]+/g, '-'));
export const taxonomyTerms = z.array(taxonomyTerm).max(20);
export const targetingSchema = z.object({
  industries: taxonomyTerms.optional(),
  products: taxonomyTerms.optional(),
  stages: taxonomyTerms.optional(),
  procurement: taxonomyTerms.optional(),
  manufacturing: taxonomyTerms.optional(),
  materials: taxonomyTerms.optional(),
  services: taxonomyTerms.optional(),
  regions: z.array(z.string().trim().regex(/^[A-Za-z]{2}$/).transform(value => value.toUpperCase())).max(20).optional()
}).strict();
export type Targeting = z.infer<typeof targetingSchema>;

export interface AdEligibility {
  audience: 'verified-adult-business' | 'minor' | 'student' | 'school' | 'unknown';
  excluded: boolean;
  contextualConsent: boolean;
  measurementConsent: boolean;
  expiresAt: Date;
}

export function eligibleForAds(eligibility: AdEligibility | null, now: Date, measurement = false) {
  return eligibility?.audience === 'verified-adult-business' && eligibility.excluded === false
    && eligibility.contextualConsent === true && eligibility.expiresAt > now
    && (!measurement || eligibility.measurementConsent === true);
}

export function adDeliveryAllowed(placement: z.infer<typeof placementSchema>, stopped: boolean, enabled: boolean, env = process.env) {
  return adEnabled('SV_ADS_ENABLED', env) && !stopped && enabled
    && (!['procurement', 'supplier-discovery', 'assistant-resources'].includes(placement) || adEnabled('SV_SPONSORED_RECOMMENDATIONS_ENABLED', env));
}

/** A configured dimension must match. Empty targeting has no relevance. */
export function relevance(targeting: unknown, context: unknown, restricted: string[] = []) {
  const target = targetingSchema.safeParse(targeting);
  const input = targetingSchema.safeParse(context);
  if (!target.success || !input.success) return 0;
  const keys = Object.keys(target.data) as (keyof Targeting)[];
  if ([...target.data.industries ?? [], ...target.data.products ?? [], ...input.data.industries ?? [], ...input.data.products ?? []]
    .some(term => restricted.includes(term))) return 0;
  let score = 0;
  for (const key of keys) {
    const terms = target.data[key];
    if (!terms?.length) continue;
    if (!input.data[key]?.some(term => terms.includes(term))) return 0;
    score += key === 'regions' ? 1 : 2;
  }
  return score;
}
