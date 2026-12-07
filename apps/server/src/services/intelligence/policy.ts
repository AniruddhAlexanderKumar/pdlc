import { z } from 'zod';
import { intelligenceDataset, intelligenceFunnelStages as funnelStages, intelligenceMetrics, intelligenceSlug, type IntelligenceDataset } from '@sv/shared';
import { badRequest, parse } from '../../lib/http.js';

export const intelligenceFlags = {
  SV_INTELLIGENCE_ENABLED: true,
  SV_INTELLIGENCE_COMMERCIAL_COLLECTION_ENABLED: false,
  SV_INTELLIGENCE_EXTERNAL_ACCESS_ENABLED: false,
  SV_INTELLIGENCE_EXPORT_ENABLED: false,
  SV_INTELLIGENCE_API_ENABLED: false,
  SV_INTELLIGENCE_AI_LICENSING_ENABLED: false
};
export function intelligenceFlag(flag: keyof typeof intelligenceFlags, env = process.env) {
  return env[flag] === undefined ? intelligenceFlags[flag] : env[flag] === 'true';
}

const event = z.object({
  kind: z.enum(['feature-used','stage-completed','task-completed','workflow-revised','ai-capability-used','design-iteration-completed','project-category-selected','procurement-category-selected']),
  taxonomy: intelligenceSlug,
  day: z.iso.date()
}).strict();
type Eligibility = {
  audience: 'verified-adult-business' | 'minor' | 'student' | 'school' | 'unknown';
  commercialConsent: boolean;
  expiresAt: Date;
};
/** Future trusted callers can validate this contract. No request path calls it. */
export function admitCommercialEvent(input: unknown, eligibility: Eligibility | null, env = process.env, now = new Date()) {
  if (!intelligenceFlag('SV_INTELLIGENCE_ENABLED', env) || !intelligenceFlag('SV_INTELLIGENCE_COMMERCIAL_COLLECTION_ENABLED', env)
    || eligibility?.audience !== 'verified-adult-business' || eligibility.commercialConsent !== true
    || eligibility.expiresAt <= now) return null;
  const result = event.safeParse(input);
  return result.success ? result.data : null;
}

const rounding = { count: 10, percent: 5, minutes: 5, days: 1, average: 1 };
export function prepareDataset(input: unknown, now = new Date()) {
  const parsed = parse(intelligenceDataset, input);
  if (!Object.hasOwn(intelligenceMetrics[parsed.section], parsed.metric)) throw badRequest('Choose an approved metric for this section.');
  const periods = new Set<string>();
  const today = now.toISOString().slice(0,10);
  const step = rounding[parsed.unit];
  const cells = parsed.cells.map(({ period,bucket,value,remainingUsers,remainingBusinesses }) => {
    const date = new Date(period + 'T00:00:00Z');
    if (parsed.cadence === 'week' && date.getUTCDay() !== 1 || parsed.cadence === 'month' && date.getUTCDate() !== 1) {
      throw badRequest('Use the start date of each calendar period.');
    }
    if (parsed.cadence === 'month') date.setUTCMonth(date.getUTCMonth()+1);
    else date.setUTCDate(date.getUTCDate() + (parsed.cadence === 'week' ? 7 : 1));
    if (date.toISOString().slice(0,10) > today) throw badRequest('Only closed reporting periods can be staged.');
    if ((parsed.dimension === 'overall') !== (bucket === 'overall')) throw badRequest('Overall and segmented buckets cannot be mixed.');
    const key = period + ':' + bucket;
    if (periods.has(key)) throw badRequest('Each period and bucket must be unique.');
    periods.add(key);
    if (parsed.unit === 'percent' && (value <= 0 || value >= 100 || remainingUsers === undefined || remainingBusinesses === undefined)) {
      throw badRequest('Percentage metrics require sufficient contributors on both sides of the measure.');
    }
    if (parsed.metric === 'funnel' && (parsed.dimension !== 'stage' || parsed.unit !== 'count' || !funnelStages.includes(bucket))) {
      throw badRequest('Stage funnels use lifecycle stage buckets and same-cohort counts.');
    }
    return { period,bucket,value:Math.round(value/step)*step };
  });
  if (parsed.metric === 'funnel') {
    for (const period of new Set(cells.map(cell => cell.period))) {
      const stages = cells.filter(cell => cell.period === period)
        .sort((a,b) => funnelStages.indexOf(a.bucket)-funnelStages.indexOf(b.bucket));
      if (stages.length < 2 || stages.some((cell,index) => index > 0 && cell.value > stages[index-1].value)) {
        throw badRequest('Each funnel needs at least two ordered, non-increasing stage counts.');
      }
    }
  }
  return { ...parsed,cells };
}
export function permitsLicense(purpose: string, env = process.env) {
  return intelligenceFlag('SV_INTELLIGENCE_ENABLED',env) && intelligenceFlag('SV_INTELLIGENCE_EXTERNAL_ACCESS_ENABLED',env)
    && intelligenceFlag('SV_INTELLIGENCE_API_ENABLED',env)
    && (purpose === 'analytics' || (['ai-training','ai-evaluation'].includes(purpose) && intelligenceFlag('SV_INTELLIGENCE_AI_LICENSING_ENABLED',env)));
}
export type PreparedDataset = Omit<IntelligenceDataset,'cells'> & {
  cells: Pick<IntelligenceDataset['cells'][number],'period'|'bucket'|'value'>[];
};
