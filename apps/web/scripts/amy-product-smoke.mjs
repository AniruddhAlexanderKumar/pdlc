import { historicalFile } from '../../server/scripts/historical-file.mjs';
// Run against a disposable local service and its PostgreSQL database.
// Set AMY_BASELINE=true to record behavior of the original release.
// Set AMY_REAL_ORBIT=true only with a real configured provider.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright-core';
import pg from 'pg';

const base = new URL(process.env.AMY_BASE ?? 'http://localhost:5173');
const database = new URL(process.env.DATABASE_URL);
const local = ['localhost', '127.0.0.1'];
assert(local.includes(base.hostname) && local.includes(database.hostname), 'Use a disposable local stack');
const baseline = process.env.AMY_BASELINE === 'true';
const realOrbit = process.env.AMY_REAL_ORBIT === 'true';
const db = new pg.Client({ connectionString: database.href });
await db.connect();
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || process.env.BROWSER_EXECUTABLE,
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
});
const owner = await browser.newPage();
const member = await browser.newPage();
const origin = base.origin;
for (const page of [owner, member]) page.setDefaultTimeout(12000);
const id = randomUUID().slice(0, 8);
const password = `Monitor-Fixture-${randomUUID()}`;
const secret = `FOREIGN-${id}`;

async function api(page, path, data, method = data ? 'POST' : 'GET', expected) {
  const response = await page.request.fetch(`${origin}/api${path}`, { method, data, headers: { origin } });
  if (expected) assert.equal(response.status(), expected, await response.text());
  else assert(response.ok(), `${method} ${path} ${response.status()} ${await response.text()}`);
  return response.json();
}

async function open(page, projectId, activity) {
  await page.goto(`${origin}/?project=${projectId}&step=${activity.id}`);
  const row = page.locator(`[id="${activity.id}"]`);
  await row.waitFor();
  const tour = page.getByRole('button', { name: 'Skip walkthrough' });
  if (await tour.isVisible()) await tour.click();
  return row;
}

async function visit(page, path) {
  await page.goto(origin + path);
  const consent = page.getByRole('button', { name: 'Essential only' });
  if (await consent.isVisible()) await consent.click();
}

try {
  const ownerSession = await api(owner, '/auth/register', {
    name: 'Amy', email: `amy-${id}@example.test`, password, acceptedTerms: true, workspaceMode: 'team'
  });
  const invite = await api(owner, '/workspace/invites', { role: 'member' });
  const memberSession = await api(member, '/auth/register', {
    name: 'Prototype teammate', email: `teammate-${id}@example.test`, password,
    acceptedTerms: true, inviteToken: new URL(invite.url).pathname.split('/').pop()
  });
  const project = await api(owner, '/projects', {
    key: 'MONITOR', name: 'Air-quality monitor', template: 'hardware',
    description: 'A tabletop air-quality monitor for a shared classroom.'
  });
  const root = `/journeys/projects/${project.id}`;
  const readJourney = () => api(owner, root);
  const list = view => view.stages.flatMap(stage => stage.activities);
  const original = await readJourney();
  const named = title => {
    const step = list(original).find(activity => activity.title === title);
    assert(step, `Missing fixture step ${title}`);
    return step;
  };
  const requirements = named('Draft functional requirements');
  const design = named('Detailed CAD and drawings');
  const parts = named('Bill of materials');
  const prototype = named('First working prototype');
  const test = named('Test plan and results');
  const release = named('Production release');
  const addedReview = await api(owner, root + '/activities', {
    kind: 'approval', title: 'Prototype evidence review', stageId: design.stageId
  });
  const review = { id: addedReview.id };
  await api(owner, `/journeys/activities/${release.id}/dependencies`, { dependsOnId: review.id });
  const assigned = [requirements, design, parts, test, prototype];
  for (const step of assigned) await api(owner, `/journeys/activities/${step.id}`, { assigneeId: ownerSession.user.id }, 'PATCH');
  await api(owner, root + '/records', {
    activityId: requirements.id, kind: 'requirement', label: 'PM2.5 threshold 37 µg/m³',
    text: 'Verify the amber indicator turns on at 37 µg/m³ using a reference sensor.', state: 'Done'
  });
  await api(owner, root + '/records', { activityId: parts.id, kind: 'part', label: 'Existing cable tie', quantity: 2, text: '' });
  await api(owner, root + '/records', {
    activityId: test.id, kind: 'test', label: 'USB bench test passed', text: 'Stable readings over USB. The amber indicator threshold remains untested.', fix: '', fixed: false
  });
  const earlierIds = [...original.stages.slice(0, 3).flatMap(stage => stage.activities.map(activity => activity.id)), prototype.id];
  // Seed completed work already present when Amy starts. All audited changes use the UI.
  await db.query(`UPDATE journey_activities SET status='completed', completed_at=now(),
    review_state=CASE WHEN kind='approval' THEN 'approved' ELSE review_state END
    WHERE project_id=$1 AND id=ANY($2::uuid[])`, [project.id, earlierIds]);

  await visit(owner, '/suppliers');
  for (const supplier of ['North Sensor Supply', 'South Sensor Supply']) {
    await owner.getByRole('button', { name: 'New supplier' }).click();
    const form = owner.getByRole('dialog');
    await form.getByLabel('Name', { exact: true }).fill(supplier);
    await form.getByRole('button', { name: 'Add supplier' }).click();
    await form.waitFor({ state: 'hidden' });
  }
  await visit(owner, '/materials');
  await owner.getByRole('button', { name: 'New material' }).first().click();
  const material = owner.getByRole('dialog');
  await material.getByLabel('Name', { exact: true }).fill('Optical PM sensor');
  await material.getByLabel('Unit', { exact: true }).selectOption('pcs');
  await material.getByLabel('Price per unit').fill('20');
  for (const [index, price] of ['14.50', '11.25'].entries()) {
    await material.getByRole('button', { name: 'Add quote' }).click();
    await material.getByLabel('Quoted price').nth(index).fill(price);
  }
  await material.getByLabel('Minimum order quantity').nth(1).fill('5');
  await material.getByRole('button', { name: 'Add material' }).click();
  await material.waitFor({ state: 'hidden' });
  const catalog = await api(owner, '/workspace/data');
  const sensor = catalog.materials.find(entry => entry.name === 'Optical PM sensor');
  assert.deepEqual(sensor.suppliers.map(quote => quote.quotedPrice).sort((a, b) => a - b), [11.25, 14.5]);

  const partRow = await open(owner, project.id, parts);
  await partRow.getByLabel('Quantity', { exact: true }).fill('3');
  await partRow.getByLabel('Part or material name').fill('Optical PM sensor');
  if (baseline) {
    assert.equal(await partRow.getByText('Compare supplier quotes').count(), 0);
  } else {
    await partRow.getByText('Compare supplier quotes', { exact: true }).click();
    await partRow.getByLabel('Catalog material').selectOption(sensor.id);
    const quoteBox = partRow.getByLabel('Supplier quote');
    const options = (await quoteBox.locator('option').allTextContents()).join(' ');
    assert.match(options, /11\.25.*per pcs.*minimum 5.*14\.50.*per pcs/);
    await quoteBox.selectOption(sensor.suppliers.find(quote => quote.quotedPrice === 11.25).supplierId);
    await partRow.getByText(/Estimated part cost .*33\.75 for 3 pcs/).waitFor();
  }
  await partRow.getByRole('button', { name: 'Add part' }).click();
  await partRow.getByText('Optical PM sensor', { exact: true }).waitFor();
  await owner.reload();
  await partRow.getByText('Optical PM sensor', { exact: true }).waitFor();
  if (!baseline) {
    await partRow.getByText('Quantity 3 pcs', { exact: true }).waitFor();
    await partRow.getByText(/Project quoted parts total .*33\.75.*1 unpriced part/).waitFor();
    await partRow.getByText(/Minimum order 5 pcs .*56\.25 to order/).waitFor();
    await partRow.getByText('Optical PM sensor', { exact: true }).locator('..').getByRole('button', { name: 'Edit part' }).click();
    await partRow.getByLabel('Quantity', { exact: true }).fill('4');
    await partRow.getByRole('button', { name: 'Save part' }).click();
    await partRow.getByText(/Project quoted parts total .*45/).waitFor();
  }
  console.log(baseline ? 'BEFORE quotes saved in catalog, Journey part had no quote or cost' : 'PASS compare two quotes, select price per pcs, show order minimum, reload and recost quantity');

  const designRow = await open(owner, project.id, design);
  await designRow.getByRole('link', { name: 'Open Design Studio' }).click();
  await owner.getByLabel('Design name').fill('Monitor enclosure');
  await owner.getByRole('button', { name: 'Create 3D model' }).click();
  await owner.getByLabel('Width (mm)').fill('83');
  await owner.getByRole('button', { name: 'Save a version' }).click();
  await owner.getByText('Version 2 · Saved', { exact: true }).waitFor();
  const model = (await api(owner, root + '/records')).designs.find(item => item.label === 'Monitor enclosure');
  assert.equal(model.activityId, design.id);
  await owner.getByLabel('Width (mm)').fill('72');
  await owner.getByRole('button', { name: 'Save a version' }).click();
  await owner.getByText('Version 3 · Saved', { exact: true }).waitFor();
  await visit(owner, `/designs?project=${project.id}&step=${design.id}`);
  const card = owner.getByRole('article').filter({ has: owner.getByRole('link', { name: 'Monitor enclosure', exact: true }) });
  await card.getByRole('link', { name: 'Review version' }).click();
  await owner.locator('select').filter({ has: owner.getByRole('option', { name: /Version 2/ }) }).first().selectOption('2');
  await owner.getByText('Design review · Version 2', { exact: true }).waitFor();
  assert.equal((await api(owner, `/designs/${model.id}/revisions/2`)).source.width, 83);
  assert.equal((await api(owner, `/designs/${model.id}/revisions/3`)).source.width, 72);
  console.log('PASS linked 3D model, earlier version reopen, both dimensions retained');

  const budget = () => api(owner, root + '/adaptations');
  const journeyUrl = `/?project=${project.id}`;
  await visit(owner, journeyUrl);
  await owner.getByRole('button', { name: 'Journey updates' }).click();
  if (baseline) assert.equal(await owner.getByLabel('New build budget (optional)').count(), 0);
  else await owner.getByLabel('New build budget (optional)').fill('$750');
  await owner.getByLabel('Describe the change').fill('Reduce the build budget from $1,200 to $750. Compare the sensor choices and enclosure.');
  const before = await readJourney();
  await owner.getByRole('button', { name: 'Preview impact' }).click();
  await owner.getByText('Journey update ready for review.').waitFor();
  const pending = (await budget()).proposals.find(proposal => proposal.status === 'pending');
  assert.equal(pending.status, 'pending');
  assert.deepEqual(list(await readJourney()).map(step => [step.id, step.status]), list(before).map(step => [step.id, step.status]));
  if (!baseline) {
    await owner.getByText('Proposed build budget', { exact: true }).waitFor();
    assert(pending.affectedActivities.some(activity => activity.id === parts.id));
    assert(pending.relatedRecords.some(record => record.id === model.id && record.revision === 3));
    assert.equal((await budget()).currentBudget, null);
  }
  await owner.getByRole('button', { name: 'Approve update' }).click();
  await owner.getByText('Journey update applied.').waitFor();
  const approved = (await budget()).proposals.find(proposal => proposal.id === pending.id);
  assert(approved.addedActivityId);
  if (!baseline) {
    assert.equal((await budget()).currentBudget, '$750');
    await owner.getByText(/Current build budget \$750/).waitFor();
  }
  const after = list(await readJourney());
  for (const previous of list(before).filter(step => step.status === 'completed')) {
    assert.equal(after.find(step => step.id === previous.id).completedAt, previous.completedAt);
  }
  assert(after.find(step => step.id === approved.addedActivityId).history.some(event => event.action === 'adaptation_approved'));
  const followUp = await open(owner, project.id, { id: approved.addedActivityId });
  await followUp.getByLabel('Assign this step').selectOption(memberSession.user.id);
  await followUp.getByText('Only Prototype teammate can finish this step.').waitFor();
  console.log(baseline ? 'BEFORE preview and approved follow-up worked, no saved budget field' : 'PASS budget preview leaves work and current budget intact; approval applies budget, preserves completed work, adds and assigns follow-up');

  await visit(member, '/');
  const assignedFollowUp = await open(member, project.id, { id: approved.addedActivityId });
  await assignedFollowUp.getByLabel('Step notes').fill('Compare the lower sensor quote and check the narrower enclosure before launch.');
  await assignedFollowUp.getByRole('button', { name: 'Save and finish step' }).click();
  const followUpStatus = assignedFollowUp.locator(':scope > button');
  if (baseline) {
    await followUpStatus.getByText('Needs revision', { exact: true }).waitFor();
    assert.equal(list(await readJourney()).find(step => step.id === approved.addedActivityId).status, 'completed');
    console.log('BEFORE completed legacy-project follow-up incorrectly appeared to need revision');
    // Keep the old readiness defect from obstructing the independent review audit.
    await db.query('UPDATE journey_activities SET completion_policy=NULL WHERE id=$1 AND project_id=$2', [approved.addedActivityId, project.id]);
  } else {
    await followUpStatus.getByText('Done', { exact: true }).waitFor();
  }
  const ownerReview = await open(owner, project.id, review);
  await ownerReview.getByLabel('Assign this step').selectOption(memberSession.user.id);
  await ownerReview.getByText('Only Prototype teammate can finish this step.').waitFor();
  const memberReview = await open(member, project.id, review);
  assert.equal(await memberReview.getByLabel('Assign this step').count(), 0);
  await memberReview.locator('summary').filter({ hasText: 'Files and designs' }).click();
  assert(await memberReview.locator('input[type="file"]').isDisabled());
  await historicalFile(project.id, review.id, 'prototype-evidence.txt', 'Synthetic prior bench evidence');
  await member.reload();
  await open(member, project.id, review);
  await memberReview.locator('summary').filter({ hasText: 'Files and designs' }).click();
  await memberReview.getByText('File versions (1)').click();
  await memberReview.getByText('Version 1 · prototype-evidence.txt').waitFor();
  assert.equal(await memberReview.getByRole('link', { name: 'prototype-evidence.txt' }).count(),0);
  await memberReview.getByRole('button', { name: 'Ask for approval', exact: true }).click();
  await memberReview.getByText('Waiting for approval.', { exact: true }).waitFor();
  assert.equal(await memberReview.getByRole('button', { name: 'Approve', exact: true }).count(), 0);
  const pendingView = await readJourney();
  const readiness = pendingView.summary.readiness;
  if (baseline) {
    assert(!readiness.blockers.some(blocker => blocker.activityId === review.id));
  } else {
    assert.equal(readiness.state, 'not_ready');
    assert.equal(readiness.blockers.find(blocker => blocker.activityId === review.id).reason, 'Waiting for approval.');
    await owner.reload();
    await owner.locator('summary').filter({ hasText: 'Ready to release?' }).click();
    await owner.getByRole('button', { name: 'Prototype evidence review', exact: true }).waitFor();
  }
  await open(owner, project.id, review);
  await ownerReview.getByLabel('Review notes').fill('Reviewed the saved record and bench results.');
  await ownerReview.getByRole('button', { name: 'Approve', exact: true }).click();
  await ownerReview.getByText('Approved.', { exact: true }).waitFor();
  await open(member, project.id, review);
  await memberReview.getByRole('button', { name: 'Finish approved step' }).click();
  await memberReview.locator(':scope > button').getByText('Done', { exact: true }).waitFor();
  if (!baseline) {
    const reviewed = (await readJourney()).summary.readiness;
    assert(!reviewed.blockers.some(blocker => blocker.activityId === review.id));
    assert(reviewed.blockers.some(blocker => blocker.title === 'Final design sign-off'));
  }
  console.log(baseline ? 'BEFORE team review worked but readiness omitted the pending release review' : 'PASS assigned teammate requests review with retained file metadata, owner approves, assignee closes; readiness clears that review and keeps remaining prerequisites');

  if (realOrbit) {
    const other = await api(owner, '/projects', { key: 'FOREIGN', name: secret, description: 'Unrelated threshold 91 ppm' });
    assert.notEqual(other.id, project.id);
    await db.query('INSERT INTO assistant_allowances(workspace_id,remaining_tokens) VALUES($1,100000) ON CONFLICT(workspace_id) DO UPDATE SET remaining_tokens=100000', [ownerSession.workspace.id]);
    await visit(owner, `/assistant?project=${project.id}`);
    const message = owner.getByRole('textbox', { name: 'Message Orbit' });
    const prompt = 'Recommend one concrete bench test for this project. Cite the exact numeric requirement in the saved work and use the previous recorded USB bench result to explain why this test is next.';
    await message.fill(prompt);
    const [response] = await Promise.all([
      owner.waitForResponse(res => /\/assistant\/conversations\/[^/]+\/runs$/.test(res.url()) && res.request().method() === 'POST'),
      message.press('Enter')
    ]);
    assert.equal(response.status(), 201, await response.text());
    const { run } = await response.json();
    const conversationPath = new URL(response.url()).pathname.replace(/^\/api/, '').replace(/\/runs$/, '');
    let answer = '';
    for (let i = 0; i < 240; i++) {
      const saved = await api(owner, conversationPath);
      answer = saved.messages.find(item => item.role === 'assistant' && item.runId === run.id)?.content ?? '';
      if (answer) break;
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
    assert(answer, 'Orbit did not return an answer');
    const { rows } = await db.query("SELECT provider, status FROM assistant_usage WHERE workspace_id=$1 AND status='success' ORDER BY created_at DESC LIMIT 1", [ownerSession.workspace.id]);
    assert(rows[0]?.provider, 'No successful real provider usage for this workspace');
    assert.match(answer, /37/);
    assert.match(answer, /amber|indicator|threshold/i);
    assert.match(answer, /USB/i);
    await owner.getByRole('log', { name: 'Messages' }).getByText(/37/).first().waitFor();
    assert(!answer.includes(secret) && !/91\s*ppm/i.test(answer), answer);
    assert.equal((await api(owner, conversationPath)).conversation.project_id, project.id);
    console.log('PASS real Orbit provider', rows[0].provider, JSON.stringify(answer));
  } else {
    console.log('SKIP live Orbit provider check. Set AMY_REAL_ORBIT=true with a real configured provider.');
  }
} catch (error) {
  for (const [role, page] of [['owner', owner], ['member', member]]) {
    const alerts = await page.getByRole('alert').allTextContents().catch(() => []);
    console.error(role, new URL(page.url()).pathname, alerts);
  }
  throw error;
} finally {
  await browser.close();
  await db.end();
}
