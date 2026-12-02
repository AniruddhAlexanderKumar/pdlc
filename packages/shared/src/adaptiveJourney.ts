import { z } from 'zod';
import { JOURNEY_ACTIVITY_KINDS } from './projectJourney.js';
import { ISSUE_PRIORITIES } from './projects.js';

export const ADAPTIVE_CATEGORIES = ['physical', 'software', 'electronics', 'mechanical', 'research', 'hybrid'] as const;
export type AdaptiveCategory = typeof ADAPTIVE_CATEGORIES[number];

export const ADAPTIVE_CATEGORY_LABELS: Record<AdaptiveCategory, string> = {
  physical: 'Physical consumer product',
  software: 'Software or application',
  electronics: 'Electronics or IoT',
  mechanical: 'Mechanical or engineering product',
  research: 'Education or research project',
  hybrid: 'Other or hybrid project'
};

export const ADAPTIVE_LIFECYCLE = ['discover', 'validate', 'plan', 'design', 'prototype', 'test', 'deliver', 'launch', 'improve'] as const;
export type AdaptiveLifecycle = typeof ADAPTIVE_LIFECYCLE[number];

export const ADAPTIVE_LIFECYCLE_LABELS: Record<AdaptiveLifecycle, string> = {
  discover: 'Discover',
  validate: 'Validate',
  plan: 'Plan',
  design: 'Design',
  prototype: 'Prototype',
  test: 'Test',
  deliver: 'Manufacture or deploy',
  launch: 'Launch',
  improve: 'Improve'
};

const shortAnswer = z.string().trim().min(1).max(400).optional();

export const adaptiveProfileSchema = z.object({
  idea: z.string().trim().min(1, 'Describe what you are building.').max(2000),
  category: z.enum(ADAPTIVE_CATEGORIES).optional(),
  audience: shortAnswer,
  stage: z.enum(ADAPTIVE_LIFECYCLE).optional(),
  resources: shortAnswer,
  budget: z.string().trim().min(1).max(120).optional(),
  objective: shortAnswer,
  experience: shortAnswer
});

export type AdaptiveProfile = z.infer<typeof adaptiveProfileSchema>;

export const adaptiveCompletionPolicySchema = z.object({
  evidence: z.enum(['note', 'research', 'file', 'requirement', 'budget', 'design', 'prototype', 'test', 'decision']),
  reviewRequired: z.boolean(),
  readinessRequired: z.boolean().optional(),
  optional: z.boolean(),
  instructions: z.array(z.string().trim().min(1).max(240)).min(1).max(5),
  why: z.string().trim().min(1).max(300),
  effortMinutes: z.number().int().min(5).max(480),
  example: z.string().trim().min(1).max(300),
  criteria: z.string().trim().min(1).max(300)
});

export type AdaptiveCompletionPolicy = z.infer<typeof adaptiveCompletionPolicySchema>;

const adaptiveKey = z.string().regex(/^[a-z][a-z0-9-]{1,39}$/);
const adaptiveActivitySchema = z.object({
  key: adaptiveKey,
  kind: z.enum(JOURNEY_ACTIVITY_KINDS),
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().min(1).max(600),
  priority: z.enum(ISSUE_PRIORITIES),
  dependencies: z.array(adaptiveKey).max(8),
  completionPolicy: adaptiveCompletionPolicySchema
});

const adaptiveStageSchema = z.object({
  key: z.enum(ADAPTIVE_LIFECYCLE),
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().min(1).max(600),
  activities: z.array(adaptiveActivitySchema).min(1).max(4)
});

export const adaptivePlanSchema = z.object({
  name: z.string().trim().min(1).max(120),
  profile: adaptiveProfileSchema.required({ category: true }),
  stages: z.array(adaptiveStageSchema).length(ADAPTIVE_LIFECYCLE.length)
}).superRefine((plan, ctx) => {
  const previous = new Set<string>();
  for (const [stageIndex, stage] of plan.stages.entries()) {
    if (stage.key !== ADAPTIVE_LIFECYCLE[stageIndex]) {
      ctx.addIssue({ code: 'custom', path: ['stages', stageIndex, 'key'], message: 'Stages must follow lifecycle order.' });
    }
    for (const [activityIndex, activity] of stage.activities.entries()) {
      const path = ['stages', stageIndex, 'activities', activityIndex];
      if (previous.has(activity.key)) {
        ctx.addIssue({ code: 'custom', path: [...path, 'key'], message: 'Activity keys must be unique.' });
      }
      if (activity.dependencies.some(key => !previous.has(key)) || new Set(activity.dependencies).size !== activity.dependencies.length) {
        ctx.addIssue({ code: 'custom', path: [...path, 'dependencies'], message: 'Each dependency must refer to a different earlier activity.' });
      }
      previous.add(activity.key);
    }
  }
});

export type AdaptivePlan = z.infer<typeof adaptivePlanSchema>;
export type AdaptiveActivity = z.infer<typeof adaptiveActivitySchema>;
export type AdaptiveStage = z.infer<typeof adaptiveStageSchema>;

export interface AdaptiveJourneyProposal {
  proposalId: string;
  source: 'ai' | 'template';
  plan: AdaptivePlan;
}

const categorySignals: ReadonlyArray<[Exclude<AdaptiveCategory, 'hybrid'>, RegExp]> = [
  ['electronics', /\b(iot|microcontroller|arduino|raspberry pi|pcb|smart sensor|embedded|electronics|battery-powered)\b/i],
  ['software', /\b(apps?|software|websites?|web\s?app|platform|saas|dashboard|digital tool|video game|online service)\b/i],
  ['mechanical', /\b(mechanical|mechanism|gearbox|hinges?|robotics|fixture|machine|assembly|actuator)\b/i],
  ['research', /\b(research|science fair|thesis|experiment|lesson plan|classroom kit|curriculum)\b/i],
  ['physical', /\b(bottles?|furniture|chairs?|desks?|consumer product|wearables?|packaging|toys?|backpacks?|holders?|physical product|containers?|pens?)\b/i]
];

export function inferAdaptiveCategory(idea: string): AdaptiveCategory | undefined {
  const matches = categorySignals.filter(([, signal]) => signal.test(idea));
  if (matches.length > 1) return 'hybrid';
  return matches[0]?.[0];
}
