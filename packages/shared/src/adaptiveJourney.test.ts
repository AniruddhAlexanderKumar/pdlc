import assert from 'node:assert/strict';
import test from 'node:test';
import { adaptivePlanSchema, inferAdaptiveCategory, type AdaptivePlan } from './adaptiveJourney.js';
import { makeAdaptivePlan } from './adaptiveJourneyTemplates.js';

const work = (plan: AdaptivePlan) => plan.stages.flatMap(stage => stage.activities);
function shape(plan: AdaptivePlan) {
  return plan.stages.map(stage => stage.activities.map(step => ({
    key: step.key,
    evidence: step.completionPolicy.evidence,
    optional: step.completionPolicy.optional,
    review: step.completionPolicy.reviewRequired,
    dependencies: step.dependencies
  })));
}

test('ten different ideas have ten distinct evidence, prerequisite or stage structures', () => {
  const cases = [
    ['A student building a mobile app for class assignments', 'Draw the steps people will take'],
    ['A non-technical founder making a staffing marketplace', 'Talk to hirers and people looking for work'],
    ['A researcher doing a computational aerospace study', 'Choose a published result to compare against'],
    ['A founder launching a sustainable clothing brand', 'Record a fitting with a sample garment'],
    ['A team developing consumer electronics with a smart sensor', 'Map the circuit and enclosure'],
    ['A student starting an educational nonprofit', 'Ask learners and partners what would help'],
    ['A restaurant business', 'Record a tabletop service rehearsal'],
    ['A robotics startup', 'Document a safe simulated behaviour check'],
    ['A regulated medical technology concept', 'Prepare a brief for a qualified reviewer'],
    ['A multidisciplinary app with sensors and a community workshop', 'Document what must work together']
  ];
  const plans = cases.map(([idea, title]) => {
    const plan = makeAdaptivePlan({ idea }, { requireReleaseReview: true });
    assert.ok(work(plan).some(step => step.title === title), idea);
    return plan;
  });
  assert.equal(new Set(plans.map(plan => JSON.stringify(shape(plan)))).size, plans.length);
  assert.ok(new Set(plans.map(plan => plan.stages.length)).size > 2);
  for (const index of [1, 3, 5, 6, 8]) {
    assert.ok(work(plans[index]).every(step => !['design', 'prototype'].includes(step.completionPolicy.evidence)));
  }
  const medical = work(plans[8]);
  assert.equal(medical.find(step => step.key === 'scope-review')?.completionPolicy.reviewRequired, true);
  assert.ok(medical.find(step => step.key === 'validate-work')?.dependencies.includes('scope-review'));
  assert.ok(medical.every(step => step.key !== 'launch-work' && step.key !== 'prototype-work'));
  assert.equal(inferAdaptiveCategory('Something useful'), undefined);
});

test('each of budget, tools, team size, guidance and starting point changes the same idea’s structure', () => {
  const idea = 'An app to track class assignments';
  const baseline = makeAdaptivePlan({ idea });
  for (const variant of [
    { budget: 'About $20' }, { resources: 'One borrowed tablet' }, { teamSize: 5 },
    { experience: 'Beginner' }, { guidance: 'guided' as const }, { stage: 'test' as const }
  ]) assert.notDeepEqual(shape(makeAdaptivePlan({ idea, ...variant })), shape(baseline), JSON.stringify(variant));
  assert.notDeepEqual(shape(makeAdaptivePlan({ idea, budget: '$20' })), shape(makeAdaptivePlan({ idea, budget: '$20,000' })));
  assert.notDeepEqual(shape(makeAdaptivePlan({ idea, teamSize: 2 })), shape(makeAdaptivePlan({ idea, teamSize: 6 })));
  assert.notDeepEqual(shape(makeAdaptivePlan({ idea, experience: 'Beginner' })), shape(makeAdaptivePlan({ idea, experience: 'Experienced engineer' })));
  const advanced = makeAdaptivePlan({ idea, stage: 'test', budget: 'About $20', teamSize: 3 });
  assert.equal(advanced.stages[0].key, 'resume');
  assert.ok(work(advanced).every(step => step.key !== 'prototype-work'));
  const budget = work(advanced).find(step => step.key === 'plan-budget');
  const ownership = work(advanced).find(step => step.key === 'plan-ownership');
  assert.deepEqual(budget?.dependencies, ['resume-evidence']);
  assert.deepEqual(ownership?.dependencies, budget?.dependencies);
  assert.deepEqual(work(advanced).find(step => step.key === 'test-work')?.dependencies, ['plan-tradeoff', 'plan-ownership']);
});

test('plain-language cues change the plan unless the user explicitly supplies a different answer', () => {
  const idea = 'I already built a prototype of an app for students. Our team of 6 has a budget of $70.';
  const plan = makeAdaptivePlan({ idea });
  assert.equal(plan.profile.audience, 'students');
  assert.equal(plan.profile.budget, '$70');
  assert.equal(plan.stages[0].key, 'resume');
  assert.ok(work(plan).some(step => step.key === 'plan-handoffs'));
  assert.ok(work(plan).some(step => step.key === 'plan-tradeoff'));
  const override = makeAdaptivePlan({ idea, stage: 'discover', teamSize: 1, budget: '$10,000' });
  assert.equal(override.stages[0].key, 'discover');
  assert.ok(work(override).every(step => !['plan-handoffs', 'plan-tradeoff'].includes(step.key)));
});

test('required Studio work can start early and gates the next build or test', () => {
  const cases = [
    { idea: 'A student building a mobile app for class assignments' },
    { idea: 'A founder launching a sustainable clothing brand' },
    { idea: 'A modular desk lamp', stage: 'test' as const }
  ];
  for (const profile of cases) {
    const activities = work(makeAdaptivePlan(profile, { requireStudio: true }));
    const studio = activities.filter(step => step.completionPolicy.studioRequired);
    assert.equal(studio.length, 1);
    assert.deepEqual(studio[0].dependencies, []);
    assert.equal(studio[0].completionPolicy.optional, false);
    const gate = activities.find(step => step.key === (profile.stage ? 'test-work' : 'prototype-work'));
    assert.ok(gate?.dependencies.includes(studio[0].key));
    assert.ok(gate?.dependencies.some(key => key === 'plan-work' || key === 'design-work' && key !== studio[0].key));
  }
  assert.ok(work(makeAdaptivePlan({ idea: 'A regulated medical technology concept' }, { requireStudio: true }))
    .every(step => !step.completionPolicy.studioRequired));
});

test('invalid dependency graphs and optional prerequisites on required work are rejected', () => {
  const plan = makeAdaptivePlan({ idea: 'An app to track class assignments' });
  const [first, second] = work(plan);
  for (const dependency of ['missing-work', first.key, second.key]) {
    first.dependencies = [dependency];
    assert.equal(adaptivePlanSchema.safeParse(plan).success, false);
  }
  first.dependencies = [];
  second.dependencies = [first.key, first.key];
  assert.equal(adaptivePlanSchema.safeParse(plan).success, false);
  second.dependencies = [first.key];
  first.completionPolicy.optional = true;
  assert.equal(adaptivePlanSchema.safeParse(plan).success, false);
  first.completionPolicy.optional = false;
  assert.equal(adaptivePlanSchema.safeParse(plan).success, true);
  plan.stages[1].key = plan.stages[0].key;
  assert.equal(adaptivePlanSchema.safeParse(plan).success, false);
});

test('release intent retains validation and does not require a replacement build', () => {
  const idea = 'I have already built the first version of an educational website and want to launch it.';
  const plan = makeAdaptivePlan({ idea }, { requireStudio: true, requireReleaseReview: true });
  assert.equal(plan.stages[0].key, 'resume');
  assert.equal(plan.profile.provenance?.stage, 'inferred');
  assert.ok(work(plan).every(a => !a.completionPolicy.studioRequired && a.key !== 'prototype-work'));
  assert.deepEqual(work(plan).find(a => a.key === 'deliver-work')?.dependencies, ['pilot-results']);
  assert.ok(work(plan).some(a => a.completionPolicy.reviewRequired));
});

test('reported design and supplier leave sample work outstanding', () => {
  for (const idea of [
    "I have designed a reusable packaging concept but haven't manufactured a prototype.",
    'I already have a clothing supplier and want to validate my brand.'
  ]) {
    const plan = makeAdaptivePlan({ idea });
    assert.equal(plan.stages[0].key, 'resume');
    assert.ok(work(plan).some(a => a.key === 'prototype-work'));
  }
});

test('schedule decisions and sourcing have independent prerequisites', () => {
  const plan = makeAdaptivePlan({ idea: 'Reusable packaging within 2 weeks on a tight budget' });
  assert.equal(plan.profile.schedule, 'within 2 weeks');
  assert.equal(plan.profile.provenance?.audience, 'unknown');
  assert.equal(plan.profile.budget, 'tight budget');
  assert.deepEqual(work(plan).find(a => a.key === 'material-options')?.dependencies, []);
  for (const key of ['material-options', 'schedule-scope', 'plan-tradeoff']) {
    assert.ok(work(plan).find(a => a.key === 'design-work')?.dependencies.includes(key));
  }
});

test('unbuilt prototypes stay in scope and reported constraints do not become audience labels', () => {
  const plan = makeAdaptivePlan({ idea: "I haven't built a prototype for students within two weeks on a limited budget." });
  assert.equal(plan.profile.audience, 'students');
  assert.equal(plan.profile.provenance?.stage, 'unknown');
  assert.ok(work(plan).some(step => step.key === 'prototype-work'));
  assert.equal(makeAdaptivePlan({ idea: "I don't have a prototype." }).profile.stage, undefined);
});

test('unfamiliar concepts preserve uncertainty and specialist projects keep review gates', () => {
  for (const idea of ['A memory loom for neighbourhood stories', 'A folding library of sounds', 'An index of vanishing colours']) {
    const plan = makeAdaptivePlan({ idea });
    assert.equal(plan.profile.idea, idea);
    assert.equal(plan.profile.budget, undefined);
    assert.equal(plan.profile.schedule, undefined);
    assert.ok(plan.profile.assumptions?.length);
    assert.equal(work(plan)[0].dependencies.length, 0);
  }
  for (const idea of ['An existing clinical app', 'A radiation monitoring concept', 'A surgical planning website', 'A life support concept for patients']) {
    const steps = work(makeAdaptivePlan({ idea }, { requireStudio: true }));
    assert.ok(steps.some(a => a.key === 'scope-review' && a.completionPolicy.reviewRequired));
    assert.ok(steps.every(a => !a.completionPolicy.studioRequired && a.key !== 'launch-work'));
  }
});

test('product matrix distinguishes graphs even with names and identifiers removed', () => {
  const cases = [
    ['Building a physical water filtration device', 'physical', 'supply-limits', 'research'],
    ['Developing a mobile banking application', 'software', 'security', 'decision'],
    ['Designing an Arduino-based environmental sensor', 'electronics', 'system-test', 'test'],
    ['Developing a mechanical transmission system', 'mechanical', 'tolerances', 'decision'],
    ['Building an AI-powered SaaS platform', 'digital', 'model-evaluation', 'file'],
    ['Creating a two-sided staffing marketplace', 'marketplace', 'margin', 'budget'],
    ['Starting an on-demand cleaning service', 'service', 'staff', 'decision'],
    ['Developing a companion app and connected physical device', 'hybrid', 'interface-contract', 'decision'],
    ['Conducting an independent scientific study', 'research', 'replicate', 'file'],
    ['A whisper index', 'other', 'plan-work', 'decision']
  ] as const;
  const graphs = new Set();
  for (const [idea, category, key, evidence] of cases) {
    const plan = makeAdaptivePlan({ idea }, { requireStudio:true, requireReleaseReview:true });
    assert.equal(plan.profile.category, category);
    const steps = work(plan);
    assert.equal(steps.find(step => step.key === key)?.completionPolicy.evidence, evidence);
    assert.ok(steps.every(step => step.completionPolicy.criteria.length > 15));
    graphs.add(JSON.stringify(plan.stages.map(stage => stage.activities.map(step =>
      [step.completionPolicy.evidence, step.dependencies.map(d => steps.findIndex(s => s.key === d))]))));
    const resumed = makeAdaptivePlan({ idea, stage:'test' }, { requireReleaseReview:true });
    assert.equal(resumed.stages[0].key, 'resume');
    assert.ok(!work(resumed).some(a => a.key === 'prototype-work'));
    assert.ok(work(resumed).some(a => a.completionPolicy.reviewRequired));
  }
  assert.equal(graphs.size, cases.length);
});

test('deliverable, industry, technology and explicit type are independent', () => {
  assert.equal(inferAdaptiveCategory('Software platform serving hardware manufacturers'), 'software');
  assert.equal(inferAdaptiveCategory('A dashboard for electronics suppliers'), 'software');
  assert.equal(inferAdaptiveCategory('An app or a cleaning service'), undefined);
  const profile = makeAdaptivePlan({idea:'An AI-powered SaaS platform for banking'}).profile;
  assert.deepEqual([profile.industry, profile.technology, profile.businessModel], ['banking','AI','SaaS']);
  const override = makeAdaptivePlan({idea:'Clothing marketplace', category:'software'});
  assert.equal(override.profile.provenance?.category, 'explicit');
  assert.ok(work(override).some(a => a.key === 'security'));
  assert.ok(!work(override).some(a => a.key === 'margin' || a.key === 'fabric-supply'));
  for (const idea of ['Aviation device','High-voltage app','Hazardous materials service','Medical platform','Aerospace concept']) {
    const steps = work(makeAdaptivePlan({idea, category:'software'}, {requireStudio:true}));
    assert.ok(steps.some(a => a.key === 'scope-review' && a.completionPolicy.reviewRequired));
    assert.ok(!steps.some(a => a.key === 'prototype-work' || a.completionPolicy.studioRequired));
  }
});

test('hybrid integration waits for each applicable subsystem, including when resuming', () => {
  for (const stage of ['discover','test'] as const) {
    const plan = makeAdaptivePlan({idea:'Mechanical device with Arduino sensors, firmware and companion app', stage});
    const activities = work(plan);
    assert.equal(plan.profile.subsystems?.length,5);
    assert.deepEqual(activities.find(a=>a.key === 'interface-contract')?.dependencies,
      plan.profile.subsystems?.map(part => 'part-' + part));
    const before = activities.find(a=>a.key === (stage === 'test' ? 'test-work' : 'design-work'));
    assert.ok(before?.dependencies.includes('interface-contract'));
  }
});
