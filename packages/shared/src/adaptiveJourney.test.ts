import assert from 'node:assert/strict';
import test from 'node:test';
import { adaptivePlanSchema, inferAdaptiveCategory } from './adaptiveJourney.js';
import { makeAdaptivePlan } from './adaptiveJourneyTemplates.js';

test('physical and software projects get different instructions, evidence and delivery stages', () => {
  const physical = makeAdaptivePlan({ idea: 'A reusable bottle for kids' });
  const software = makeAdaptivePlan({ idea: 'An app to track class assignments' });
  assert.equal(physical.profile.category, 'physical');
  assert.equal(software.profile.category, 'software');
  assert.equal(physical.stages.length, 9);
  assert.equal(software.stages.length, 9);
  assert.equal(physical.stages[6]?.name, 'Manufacturing');
  assert.equal(software.stages[6]?.name, 'Deployment');
  assert.notEqual(physical.stages[4]?.activities[0]?.title, software.stages[4]?.activities[0]?.title);
  assert.notEqual(physical.stages[5]?.activities[0]?.description, software.stages[5]?.activities[0]?.description);
  assert.equal(inferAdaptiveCategory('Something useful'), undefined);
});

test('project context changes guidance and which work is mandatory', () => {
  const plan = makeAdaptivePlan({
    idea: 'Measure how students learn with a new activity',
    category: 'research',
    stage: 'test',
    resources: 'Paper and a shared classroom',
    budget: 'About $20',
    experience: 'Beginner'
  }, { requireReleaseReview: true });
  assert.match(plan.stages[0]!.activities[0]!.completionPolicy.instructions[0]!, /already did/);
  const budget = plan.stages[2]!.activities.find(step => step.completionPolicy.evidence === 'budget');
  assert.equal(budget?.completionPolicy.optional, false);
  assert.deepEqual(plan.stages[3]!.activities[0]!.dependencies, ['plan-budget']);
  assert.equal(plan.stages[6]!.activities[1]!.completionPolicy.reviewRequired, true);
  assert.equal(plan.stages[7]!.activities[0]!.completionPolicy.optional, true);
  assert.deepEqual(plan.stages[8]!.activities[0]!.dependencies, ['deliver-review']);
});

test('invalid dependency graphs are rejected before project activation', () => {
  const plan = makeAdaptivePlan({ idea: 'An app to track class assignments' });
  const first = plan.stages[0]!.activities[0]!;
  const second = plan.stages[1]!.activities[0]!;
  for (const dependency of ['missing-work', first.key, second.key]) {
    first.dependencies = [dependency];
    assert.equal(adaptivePlanSchema.safeParse(plan).success, false);
  }
  first.dependencies = [];
  second.dependencies = [first.key, first.key];
  assert.equal(adaptivePlanSchema.safeParse(plan).success, false);
  second.dependencies = [first.key];
  assert.equal(adaptivePlanSchema.safeParse(plan).success, true);
});
