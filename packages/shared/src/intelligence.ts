import { z } from 'zod';

export const intelligenceMetrics = {
  behaviour: {
    daily_active: 'Daily active users', weekly_active: 'Weekly active users', monthly_active: 'Monthly active users',
    session_minutes: 'Average session duration', retention: 'Retention by cohort', adoption: 'Feature adoption',
    returning: 'Returning users', navigation: 'Navigation patterns', abandonment: 'Feature abandonment', interactions: 'Platform interactions'
  },
  development: {
    product_categories: 'Product categories', industries: 'Industry distribution', trends: 'Development trends',
    completion_days: 'Average project completion time', stage_completion: 'Stage completion', bottlenecks: 'Development bottlenecks',
    project_abandonment: 'Abandonment by stage', iterations: 'Average development iterations'
  },
  ai: {
    capabilities: 'AI capabilities used', request_categories: 'AI request categories', assisted_completion: 'AI-assisted task completion',
    acceptance: 'Recommendation acceptance', assistance_categories: 'Development assistance categories',
    satisfaction: 'Recommendation satisfaction', workflow_revisions: 'AI-assisted workflow revisions'
  },
  journey: {
    stage_minutes: 'Average time by stage', transitions: 'Stage transitions', sequences: 'Workflow sequences',
    repeats: 'Repeated stages', tasks: 'Task completion', funnel: 'Stage funnel', modifications: 'Workflow modifications', blockers: 'Development blockers'
  },
  design: {
    capabilities: 'Design capabilities used', iterations: 'Design iterations', categories: 'Design categories',
    adoption: 'Design feature adoption', exports: 'Export formats', session_minutes: 'Average design session duration'
  },
  market: {
    industry_emergence: 'Emerging industries', materials: 'Material demand', manufacturing: 'Manufacturing preferences',
    software: 'Software requirements', procurement: 'Procurement trends', suppliers: 'Supplier demand', industry_growth: 'Industry growth'
  }
} as const;

export const intelligenceSections = ['behaviour','development','ai','journey','design','market'] as const;
export const intelligenceDimensions = ['overall','industry','product','stage','feature','cohort','category'] as const;
export const intelligenceUnits = ['count','percent','minutes','days','average'] as const;
export const intelligenceFunnelStages = ['discover','validate','plan','design','prototype','test','deliver','launch','improve'];
export const intelligenceSlug = z.string().regex(/^[a-z][a-z0-9-]{0,47}$/);
const metricKey = z.string().regex(/^[a-z][a-z0-9_]{0,47}$/);
export const intelligenceCell = z.object({
  period: z.iso.date(), bucket: intelligenceSlug, value: z.number().nonnegative().max(1e9),
  eligibleUsers: z.number().int().min(30).max(1e9), independentBusinesses: z.number().int().min(10).max(1e9),
  remainingUsers: z.number().int().min(30).max(1e9).optional(),
  remainingBusinesses: z.number().int().min(10).max(1e9).optional()
}).strict();
export const intelligenceDataset = z.object({
  scope: z.enum(['operational','commercial']),
  section: z.enum(intelligenceSections),
  metric: metricKey,
  dimension: z.enum(intelligenceDimensions),
  cadence: z.enum(['day','week','month']),
  unit: z.enum(intelligenceUnits),
  provenance: z.enum(['approved-first-party-aggregate']),
  cells: z.array(intelligenceCell).min(1).max(500)
}).strict();
export type IntelligenceDataset = z.infer<typeof intelligenceDataset>;
export type IntelligenceSection = typeof intelligenceSections[number];
export const intelligenceQuery = z.object({
  section: z.enum(intelligenceSections),
  metric: metricKey.optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  dimension: z.enum(intelligenceDimensions).optional(),
  bucket: intelligenceSlug.optional()
}).strict();
export type IntelligenceQuery = z.infer<typeof intelligenceQuery>;
