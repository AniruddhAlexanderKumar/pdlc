import assert from 'node:assert/strict';
import test from 'node:test';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'postgres://test:test@127.0.0.1:1/disposable';
process.env.AI_BASE_URL = 'http://127.0.0.1:1/v1';

const { draftAdaptiveJourney } = await import('./adaptive-journey.js');
const profile = { idea: 'An app for student volunteers', audience: 'Student volunteers' };

function response(content: string): Response {
  return Response.json({ choices: [{ message: { content } }] });
}

test('applies valid AI guidance without changing required evidence or dependencies', async t => {
  const baseline = await draftAdaptiveJourney(profile, false);
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => response(JSON.stringify({
    name: 'Volunteer app',
    stageDescriptions: [{ key: 'discover', description: 'Learn where volunteers get stuck when signing up.' }],
    guidance: [{ key: 'discover-work', why: 'The steps volunteers already take can shape your first screen.' }]
  })));
  const draft = await draftAdaptiveJourney(profile, true);
  assert.equal(fetchMock.mock.callCount(), 1);
  assert.equal(draft.source, 'ai');
  assert.equal(draft.plan.name, 'Volunteer app');
  assert.match(draft.plan.stages[0]!.description, /signing up/);
  assert.match(draft.plan.stages[0]!.activities[0]!.completionPolicy.why, /first screen/);
  assert.deepEqual(draft.plan.profile, baseline.plan.profile);
  const constraints = (plan: typeof baseline.plan) => plan.stages.flatMap(stage => stage.activities.map(activity => ({
    key: activity.key,
    dependencies: activity.dependencies,
    evidence: activity.completionPolicy.evidence,
    optional: activity.completionPolicy.optional,
    reviewRequired: activity.completionPolicy.reviewRequired
  })));
  assert.deepEqual(constraints(draft.plan), constraints(baseline.plan));
});

test('falls back to the same deterministic plan on malformed, unknown or unavailable AI', async t => {
  const fallback = await draftAdaptiveJourney(profile, false);
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => response('invalid json'));
  assert.deepEqual(await draftAdaptiveJourney(profile, true), fallback);
  fetchMock.mock.mockImplementation(async () => response(JSON.stringify({ guidance: [{ key: 'other-project', why: 'Invalid' }] })));
  assert.deepEqual(await draftAdaptiveJourney(profile, true), fallback);
  fetchMock.mock.mockImplementation(async () => response(JSON.stringify({ name: 'Unsafe proposal', optional: true })));
  assert.deepEqual(await draftAdaptiveJourney(profile, true), fallback);
  fetchMock.mock.mockImplementation(async () => new Response(null, { status: 503 }));
  assert.deepEqual(await draftAdaptiveJourney(profile, true), fallback);
});

test('AI can select approved optional work but cannot remove the professional review gate', async t => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => response(JSON.stringify({
    focus: ['privacy']
  })));
  const plan = await draftAdaptiveJourney(profile, true);
  const focus = plan.plan.stages.flatMap(stage => stage.activities).find(step => step.key === 'focus-privacy');
  assert.equal(focus?.completionPolicy.optional, true);
  const regulated = { idea: 'A regulated medical monitoring concept' };
  const review = await draftAdaptiveJourney(regulated, true);
  assert.deepEqual(review.plan, (await draftAdaptiveJourney(regulated, false)).plan);
  fetchMock.mock.mockImplementation(async () => response(JSON.stringify({
    stageDescriptions: [{ key: 'not-a-stage', description: 'Invalid' }]
  })));
  assert.equal((await draftAdaptiveJourney(profile, true)).source, 'template');
});
