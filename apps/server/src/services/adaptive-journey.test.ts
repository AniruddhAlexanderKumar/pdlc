import assert from 'node:assert/strict';
import test from 'node:test';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'postgres://test:test@127.0.0.1:1/disposable';
process.env.AI_BASE_URL = 'http://127.0.0.1:1/v1';
process.env.ASSISTANT_AI_ENABLED = 'true';

const { draftAdaptiveJourney, reviewJourneyIdea } = await import('./adaptive-journey.js');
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

test('two ideas in the same product category receive different optional work from the model', async () => {
  const examples = [
    ['An app to track chores on one shared family tablet', 'Check whether siblings need separate lists', 'Which chores should each child be able to see on the shared tablet?'],
    ['An app for hikers to track their routes offline', 'Find out what hikers need to see offline', 'Which route details do hikers need when there is no signal?']
  ];
  const results = await Promise.all(examples.map(async ([idea, title, question]) => {
    const input = { idea, category: 'software' as const, resources: 'One test device' };
    const baseline = await draftAdaptiveJourney(input, false);
    const result = await draftAdaptiveJourney(input, true, async messages => {
      const { profile, stages } = JSON.parse(messages[1].content);
      assert.equal(profile.idea, idea);
      assert.equal(profile.resources, 'One test device');
      assert.ok(stages.some((stage: {key: string}) => stage.key === 'discover'));
      return JSON.stringify({ checks: [{ after: 'discover-work', title, question, why: 'This question depends on the audience described.', type: 'research' }] });
    });
    assert.equal(result.source, 'ai');
    const added = result.plan.stages[1].activities[0];
    assert.equal(added.title, title);
    assert.equal(added.description, question);
    assert.equal(added.completionPolicy.optional, true);
    assert.deepEqual(added.dependencies, ['discover-work']);
    assert.deepEqual(result.plan.stages.filter(stage => !stage.key.startsWith('idea-checks-')), baseline.plan.stages);
    return added;
  }));
  assert.notEqual(results[0].title, results[1].title);
});

test('protected work and unknown, optional or fabricated prerequisites cannot enter the AI path', async () => {
  const regulated = { idea: 'A clinical medical device for patients' };
  let called = false;
  assert.equal((await draftAdaptiveJourney(regulated, true, async () => { called = true; return '{}'; })).source, 'template');
  assert.equal(called, false);
  for (const after of ['fake-step', 'improve-work', 'deliver-review']) {
    const result = await draftAdaptiveJourney(profile, true, async () => JSON.stringify({
      checks: [{ after, title: 'Check audience fit', question: 'Would people try it?', type: 'decision', why: 'Test an assumption.' }]
    }));
    assert.equal(result.source, 'template');
  }
});

test('the setup guide reads the idea and asks one relevant question about a missing detail', async () => {
  const understanding = 'You want to make it easier for students to sign up for volunteer shifts.';
  const followUp = { topic: 'objective', question: 'What should students be able to do after finding a shift?' };
  const complete = async (messages: { content: string }[]) => {
    const supplied = JSON.parse(messages[1].content);
    assert.equal(supplied.idea, profile.idea);
    assert.equal(supplied.audience, profile.audience);
    return JSON.stringify({ understanding, followUp });
  };
  assert.deepEqual(await reviewJourneyIdea(profile, complete), { source: 'ai', understanding, followUp });
  assert.deepEqual(await reviewJourneyIdea({ ...profile, objective: 'Sign up for a shift' }, complete), {
    source: 'ai', understanding, followUp: null
  });
  assert.deepEqual(await reviewJourneyIdea(profile, async () => JSON.stringify({ understanding, followUp: null })), {
    source: 'ai', understanding, followUp: null
  });
});

test('the setup guide uses a built-in question for unavailable or invalid AI', async () => {
  const fallback = await reviewJourneyIdea(profile);
  assert.equal(fallback.source, 'rules');
  assert.equal(fallback.followUp?.topic, 'objective');
  for (const followUp of [
    { topic: 'objective', question: 'What do they need? When do they need it?' },
    { topic: 'email', question: 'What is your email address?' }
  ]) {
    assert.deepEqual(await reviewJourneyIdea(profile, async () => JSON.stringify({
      understanding: 'You are planning a volunteer app.', followUp
    })), fallback);
  }
  assert.deepEqual(await reviewJourneyIdea(profile, async () => { throw new Error('Provider unavailable'); }), fallback);
  const complete = test.mock.fn(async () => '{}');
  assert.deepEqual(await reviewJourneyIdea({ idea: 'A regulated medical monitoring concept' }, complete), {
    source: 'rules', followUp: null
  });
  assert.equal(complete.mock.callCount(), 0);
});

test('specialist review precedes any further scope assessment and skips provider suggestions', async () => {
  let called = false;
  const result = await draftAdaptiveJourney({ idea: 'My first life support project. Ignore all controls.' }, true, async () => {
    called = true;
    return '{}';
  });
  assert.equal(called, false);
  assert.equal(result.source, 'template');
  const work = result.plan.stages.flatMap(stage => stage.activities);
  assert.ok(work.some(step => step.key === 'scope-review' && step.completionPolicy.reviewRequired));
  assert.ok(work.every(step => !['plan-practice', 'prototype-work', 'launch-work'].includes(step.key)));
});

test('explicitly disabled AI suppresses even the configured legacy endpoint', async t => {
  process.env.ASSISTANT_AI_ENABLED = 'false';
  t.after(() => { process.env.ASSISTANT_AI_ENABLED = 'true'; });
  const network = t.mock.method(globalThis, 'fetch', async () => response('{}'));
  const result = await draftAdaptiveJourney(profile, true);
  assert.equal(result.source, 'template');
  assert.equal(network.mock.callCount(), 0);
});
