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
  schedule: z.string().trim().min(1).max(120).optional(),
  provenance: z.partialRecord(z.enum(['category','stage','audience','resources','budget','objective','schedule','teamSize','experience']),
    z.enum(['explicit','inferred','confirmed','unknown'])).optional(),
  budget: z.string().trim().min(1).max(300).optional(),
  objective: shortAnswer,
  statedRequirements: z.array(z.string().trim().min(1).max(300)).max(8).optional(),
  assumptions: z.array(z.string().trim().min(1).max(200)).max(6).optional(),
  experience: shortAnswer,
  teamSize: z.number().int().min(1).max(500).optional(),
  guidance: z.enum(['guided', 'concise']).optional()
});

export type AdaptiveProfile = z.infer<typeof adaptiveProfileSchema>;

export const JOURNEY_INTAKE_TOPICS = ['audience', 'objective', 'resources', 'budget'] as const;
export type JourneyIntakeTopic = typeof JOURNEY_INTAKE_TOPICS[number];

export interface JourneyIntakeReply {
  source: 'ai' | 'rules';
  understanding?: string;
  followUp: { topic: JourneyIntakeTopic; question: string } | null;
}

export const adaptiveCompletionPolicySchema = z.object({
  evidence: z.enum(['note', 'research', 'file', 'requirement', 'budget', 'design', 'prototype', 'test', 'decision']),
  reviewRequired: z.boolean(),
  readinessRequired: z.boolean().optional(),
  studioRequired: z.boolean().optional(),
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
  key: adaptiveKey,
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().min(1).max(600),
  activities: z.array(adaptiveActivitySchema).min(1).max(8)
});

export const adaptivePlanSchema = z.object({
  name: z.string().trim().min(1).max(120),
  profile: adaptiveProfileSchema.required({ category: true }),
  stages: z.array(adaptiveStageSchema).min(1).max(16)
}).superRefine((plan, ctx) => {
  const previous = new Map<string, AdaptiveActivity>();
  const stageKeys = new Set<string>();
  for (const [stageIndex, stage] of plan.stages.entries()) {
    if (stageKeys.has(stage.key)) {
      ctx.addIssue({ code: 'custom', path: ['stages', stageIndex, 'key'], message: 'Stage keys must be unique.' });
    }
    stageKeys.add(stage.key);
    for (const [activityIndex, activity] of stage.activities.entries()) {
      const path = ['stages', stageIndex, 'activities', activityIndex];
      if (previous.has(activity.key)) {
        ctx.addIssue({ code: 'custom', path: [...path, 'key'], message: 'Activity keys must be unique.' });
      }
      if (activity.dependencies.some(key => !previous.has(key)) || new Set(activity.dependencies).size !== activity.dependencies.length) {
        ctx.addIssue({ code: 'custom', path: [...path, 'dependencies'], message: 'Each dependency must refer to a different earlier activity.' });
      }
      if (!activity.completionPolicy.optional && activity.dependencies.some(key => previous.get(key)?.completionPolicy.optional)) {
        ctx.addIssue({ code: 'custom', path: [...path, 'dependencies'], message: 'Required work cannot depend on optional work.' });
      }
      previous.set(activity.key, activity);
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
  ['software', /\b(apps?|applications?|software|websites?|web\s?app|platform|saas|dashboard|digital tool|video game|online service)\b/i],
  ['mechanical', /\b(mechanical|mechanism|gearbox|hinges?|robotics|fixture|machine|assembly|actuator)\b/i],
  ['research', /\b(research|science fair|thesis|experiment|lesson plan|classroom kit|curriculum)\b/i],
  ['physical', /\b(clothing|apparel|bottles?|furniture|chairs?|desks?|consumer product|wearables?|packaging|toys?|backpacks?|lamps?|reading lights?|holders?|physical product|containers?|pens?)\b/i]
];

export function inferAdaptiveCategory(idea: string): AdaptiveCategory | undefined {
  const matches = categorySignals.filter(([, signal]) => signal.test(idea));
  if (matches.length > 1) return 'hybrid';
  return matches[0]?.[0];
}

/** Extract cues users already gave in plain language. Explicit answers take precedence. */
export function interpretAdaptiveProfile(input: AdaptiveProfile): AdaptiveProfile {
  const { idea } = input;
  const audience = idea.match(/\bfor ((?:students?|teachers?|learners?|gardeners?|parents?|patients?|customers?|workers?|volunteers?|diners?|researchers?|children|kids)\b[^.!?,;]{0,100})/i)?.[1]?.split(/\s+(?:within|with a budget|on a (?:tight|limited) budget|by \d|in \d+ (?:days|weeks|months))\b/i)[0]?.trim();
  const budget = idea.match(/\b(?:budget (?:of |is )?|can spend |up to )((?:[$€£₹]\s*[\d,.]+|[\d,.]+\s*(?:USD|EUR|CAD|GBP|INR|dollars|rupees)))/i)?.[1]?.trim().replace(/[.,]+$/, '');
  const teamSize = Number(idea.match(/\b(?:team|group) of (\d{1,3})\b/i)?.[1]);
  const experience = /\b(?:first (?:project|time)|non.technical|complete beginner|no (?:coding|technical) experience)\b/i.test(idea)
    ? 'Beginner' : undefined;
  const schedule = idea.match(/\b(?:within|in) (?:\d{1,3}|one|two|three|four|six) (?:days?|weeks?|months?)\b|\bby (?:\d{4}-\d\d-\d\d|(?:\d{1,2} )?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(?: \d{1,4})?)\b/i)?.[0];
  const supplier = idea.match(/\b(?:already have|have secured) (?:a |an )?(?:clothing |fabric |garment )?supplier\b/i)?.[0];
  // Do not treat a negated build claim as a working version.
  const progress = idea.replace(/\b(?:do not|don't|doesn't|does not) have\b/gi, '').replace(/\b(?:not|never|haven't|hasn't|hadn't|yet to)\s+(?:yet\s+)?(?:built|designed|made|launched)\b/gi, '');
  const hasVersion = [
    /\bcurrently testing\b/i,
    /\b(?:already (?:built|have|made)|have built|built|have) (?:a |an |the )?(?:working |functional |early )?(?:prototype|first version|demo)\b/i,
    /\b(?:already built (?:the |a |an )?|existing (?:functional |working )?|have (?:a |an )?(?:working|functional) )(?:educational |web |mobile )?(?:software|website|app|application|version)\b/i,
    /\b(?:working|functional) (?:educational |web |mobile )?(?:application|website|app) (?:preparing|ready)\b/i
  ].some(pattern => pattern.test(progress));
  const stage = /\b(?:already launched|already in use|already selling)\b/i.test(progress) ? 'improve'
    : hasVersion ? 'test'
    : /\b(?:have designed|already designed)\b/i.test(progress) ? 'prototype'
    : supplier ? 'design' : undefined;
  const result: AdaptiveProfile = {
    ...input,
    schedule: input.schedule ?? schedule,
    resources: input.resources ?? supplier,
    audience: input.audience ?? audience,
    budget: input.budget ?? (budget && budget.length <= 300 ? budget : undefined) ?? idea.match(/\b(?:limited|tight|zero|no) budget\b/i)?.[0],
    teamSize: input.teamSize ?? (teamSize >= 1 && teamSize <= 500 ? teamSize : undefined),
    stage: input.stage ?? stage,
    experience: input.experience ?? experience
  };
  const fields = ['category','stage','audience','resources','budget','objective','schedule','teamSize','experience'] as const;
  result.provenance = Object.fromEntries(fields.map(key => [key, input[key] !== undefined ? 'explicit'
    : key === 'category' || result[key] !== undefined ? 'inferred' : 'unknown'])) as AdaptiveProfile['provenance'];
  return result;
}
