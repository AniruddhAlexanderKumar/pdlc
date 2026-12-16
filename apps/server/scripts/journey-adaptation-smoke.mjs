// Run against a disposable local server and PostgreSQL database.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const server = new URL(process.env.SMOKE_URL ?? 'http://localhost:4000');
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(server.hostname), 'Use a local disposable test service');
const origin = process.env.SMOKE_ORIGIN ?? 'http://localhost:5173';
const run = randomUUID().slice(0, 8);
const password = `Journey-${randomUUID()}9`;

function client() {
  let cookie = '';
  return async (method, path, body, expected, contentType = 'application/json') => {
    const response = await fetch(new URL(`/api${path}`, server), {
      method, headers: { 'content-type': contentType, origin, cookie },
      body: body === undefined || contentType !== 'application/json' ? body : JSON.stringify(body)
    });
    const setCookie = response.headers.get('set-cookie');
    if (setCookie) cookie = setCookie.split(';')[0];
    const data = response.headers.get('content-type')?.includes('application/json') ? await response.json() : await response.text();
    if (expected !== undefined) assert.equal(response.status, expected, `${method} ${path}: ${JSON.stringify(data)}`);
    return { status: response.status, data };
  };
}

const owner = client();
const { data: ownerSession } = await owner('POST', '/auth/register', {
  name: 'Adaptation Owner', email: `adapt-${run}@example.com`, password, workspaceName: 'Adaptation Lab', acceptedTerms: true
}, 201);
const { data: project } = await owner('POST', '/projects', { key: 'ADAPT', name: 'Handheld tester', template: 'hardware' }, 201);
const root = `/journeys/projects/${project.id}`;
const { data: journey } = await owner('GET', root, undefined, 200);
const firstStage = journey.stages[0].id;
const secondStage = journey.stages[1].id;

const { data: plan } = await owner('POST', `${root}/activities`, { kind: 'requirement', title: 'Choose dimensions', stageId: firstStage }, 201);
const { data: design } = await owner('POST', `${root}/activities`, { kind: 'deliverable', title: 'Draw enclosure', stageId: secondStage }, 201);
const { data: test } = await owner('POST', `${root}/activities`, { kind: 'deliverable', title: 'Test enclosure fit', stageId: secondStage }, 201);
const activity = item => `/journeys/activities/${item.id}`;
const assignTo = (item, assigneeId = ownerSession.user.id) => owner('PATCH', activity(item), { assigneeId }, 200);
await assignTo(plan);
await assignTo(design);
await owner('POST', `${activity(design)}/dependencies`, { dependsOnId: plan.id }, 201);
await owner('POST', `${activity(test)}/dependencies`, { dependsOnId: design.id }, 201);
await owner('POST', `${root}/records`, { activityId: plan.id, kind: 'requirement', label: 'Width below 50 mm', state: 'Done' }, 201);
let { data: records } = await owner('GET', `${root}/records`, undefined, 200);
const requirement = records.records.find(item => item.activityId === plan.id && item.kind === 'requirement');
await owner('PATCH', activity(plan), { status: 'completed' }, 200);

const { data: draw } = await owner('POST', '/designs', { title: 'Enclosure drawing', projectId: project.id, productId: null }, 201);
await owner('POST', `${activity(design)}/link`, { artifactType: 'diagram', artifactId: draw.document.id }, 201);
await owner('POST', `${root}/records`, { activityId: design.id, kind: 'note', text: 'Recorded design evidence' }, 201);
await owner('PATCH', activity(design), { status: 'completed' }, 200);

const { data: proposal } = await owner('PATCH', `${root}/records/${requirement.id}`, {
  label: 'Width below 45 mm', text: 'Measure across the widest point.', reason: 'New mounting bracket'
}, 201);
assert.equal(proposal.status, 'pending');
assert.deepEqual(proposal.affectedActivities.map(item => item.id), [plan.id, design.id, test.id]);
assert.equal(proposal.affectedActivities.find(item => item.id === design.id).requiresReview, true);
assert.ok(proposal.relatedRecords.some(item => item.id === draw.document.id && item.revision === 1));
assert.ok(proposal.relatedRecords.some(item => item.kind === 'note'));
({ data: records } = await owner('GET', `${root}/records`, undefined, 200));
assert.equal(records.records.find(item => item.id === requirement.id).label, 'Width below 50 mm');

const { data: invite } = await owner('POST', '/workspace/invites', { role: 'member' }, 201);
const member = client();
const { data: teamMember } = await member('POST', '/auth/register', {
  name: 'Adaptation Member', email: `adapt-member-${run}@example.com`, password, inviteToken: invite.url.split('/join/')[1], acceptedTerms: true
}, 201);
await member('POST', `${root}/adaptations/${proposal.id}/approve`, {}, 403);

const other = client();
await other('POST', '/auth/register', {
  name: 'Other Owner', email: `adapt-other-${run}@example.com`, password, workspaceName: 'Other Lab', acceptedTerms: true
}, 201);
await other('GET', `${root}/adaptations`, undefined, 404);
const settingsPath = `/projects/${project.id}/settings`;
const settings = { name: 'Updated handheld tester', description: 'Workspace project details' };
await member('PATCH', settingsPath, settings, 403);
await other('PATCH', settingsPath, settings, 404);
await owner('PATCH', settingsPath, settings, 200);
const { data: adminInvite } = await owner('POST', '/workspace/invites', { role: 'admin' }, 201);
const teamAdmin = client();
await teamAdmin('POST', '/auth/register', {
  name: 'Project Admin', email: `adapt-admin-${run}@example.com`, password,
  inviteToken: adminInvite.url.split('/join/')[1], acceptedTerms: true
}, 201);
await teamAdmin('PATCH', settingsPath, { ...settings, name: 'Handheld tester' }, 200);
await teamAdmin('PATCH', settingsPath, { ...settings, key: 'NEWKEY' }, 400);

await other('PATCH', `${root}/records/${requirement.id}`, { label: 'Foreign change' }, 404);

const { data: otherProject } = await owner('POST', '/projects', { key: 'OTHER', name: 'Another product', template: 'software' }, 201);
const otherRoot = `/journeys/projects/${otherProject.id}`;
await owner('POST', `${otherRoot}/adaptations`, { kind: 'requirement', description: 'Use foreign data', recordId: requirement.id }, 404);
const { data: isolated } = await owner('GET', `${otherRoot}/adaptations`, undefined, 200);
assert.deepEqual(isolated.proposals, []);

const { data: stale } = await owner('POST', `${root}/adaptations`, { kind: 'budget', description: 'Budget reduced' }, 201);
assert.equal(stale.source, 'rules');
const { data: approved } = await owner('POST', `${root}/adaptations/${proposal.id}/approve`, {}, 200);
assert.equal(approved.appliedVersion, 2);
await owner('POST', `${root}/adaptations/${stale.id}/approve`, {}, 409);
await owner('POST', `${root}/adaptations/${stale.id}/reject`, {}, 200);
const { data: updated } = await owner('GET', root, undefined, 200);
const activities = updated.stages.flatMap(stage => stage.activities);
assert.equal(activities.find(item => item.id === design.id).status, 'completed');
assert.ok(activities.find(item => item.id === design.id).artifacts.some(item => item.id === draw.document.id));
assert.ok(activities.some(item => item.id === approved.addedActivityId));
assert.ok(updated.summary.readiness.blockers.some(item => item.activityId === approved.addedActivityId));
await owner('PATCH', `/journeys/activities/${approved.addedActivityId}`, { status: 'completed' }, 403);

({ data: records } = await owner('GET', `${root}/records`, undefined, 200));
assert.equal(records.records.find(item => item.id === requirement.id).label, 'Width below 45 mm');
assert.ok(records.records.some(item => item.activityId === design.id && item.data.text === 'Recorded design evidence'));
const { data: history } = await owner('GET', `${root}/records/${requirement.id}/revisions`, undefined, 200);
assert.deepEqual(history.revisions.map(item => item.label), ['Width below 45 mm', 'Width below 50 mm']);
assert.equal(history.revisions[0].proposalId, proposal.id);

const { data: first } = await owner('POST', `${root}/adaptations`, { kind: 'market', description: 'Students now need this' }, 201);
const { data: second } = await owner('POST', `${root}/adaptations`, { kind: 'objective', description: 'Deliver a pilot', activityId: test.id }, 201);
const decisions = await Promise.all([first, second].map(item => owner('POST', `${root}/adaptations/${item.id}/approve`, {})));
assert.deepEqual(decisions.map(item => item.status).sort(), [200, 409]);
const { data: proposals } = await owner('GET', `${root}/adaptations`, undefined, 200);
assert.equal(proposals.version, 3);
assert.equal(proposals.proposals.filter(item => item.status === 'approved').length, 2);
console.log('PASS adaptive Journey impact, evidence preservation, permissions, project isolation, revisions, and concurrent approvals');

const { data: draft } = await owner('POST', '/projects/journey-preview', {
  idea: 'An app for borrowing tools', category: 'software', resources: 'Students with laptops'
}, 201);
const { data: adaptive } = await owner('POST', '/projects', {
  key: 'TOOLS', name: 'Tool library', proposalId: draft.proposalId
}, 201);
const adaptiveRoot = `/journeys/projects/${adaptive.id}`;
const { data: adaptiveJourney } = await owner('GET', adaptiveRoot, undefined, 200);
const [discover, validate, planning, architecture, designing] = adaptiveJourney.stages;
const discovery = discover.activities[0];
const research = validate.activities[0];
const [requirements, budget] = planning.activities;
const designTask = designing.activities[0];
assert.equal(designTask.completionPolicy.studioRequired, true);
assert.equal(designTask.state, 'available');
const prototypeTask = adaptiveJourney.stages.flatMap(stage => stage.activities)
  .find(task => task.completionPolicy?.evidence === 'prototype');
assert(prototypeTask?.waitingOn.some(task => task.id === designTask.id && task.required));
await assignTo(research);
await assignTo(requirements);
await assignTo(budget);
await assignTo(designTask);
const addRecord = (task, evidence, status = 201) => owner('POST', `${adaptiveRoot}/records`, { activityId: task.id, ...evidence }, status);
const complete = (task, status = 200) => owner('PATCH', activity(task), { status: 'completed' }, status);
await addRecord(research, { kind: 'research', label: 'Interview notes', text: 'Two volunteers borrowed tools weekly.', complete: true }, 400);
await complete(discovery, 403);
await member('PATCH', activity(discovery), { assigneeId: teamMember.user.id }, 403);
await assignTo(discovery, teamMember.user.id);
await complete(discovery, 403);
await member('PATCH', activity(discovery), { status: 'completed' }, 400);
await addRecord(discovery, { kind: 'note', text: 'Owner attempting to substitute for the assigned person.', complete: true }, 403);
await member('POST', `${adaptiveRoot}/records`, { activityId: discovery.id, kind: 'decision', label: 'Skip discovery', text: 'Try to finish with unrelated evidence.', complete: true }, 400);
const discoveryEvidence = { kind: 'note', text: 'Volunteers need a way to check which tools are available.', complete: true };
const submitDiscovery = (text, expected) => member('POST', `${adaptiveRoot}/records`, { activityId: discovery.id, ...discoveryEvidence, text }, expected);
await Promise.all([submitDiscovery(discoveryEvidence.text, 201), submitDiscovery(discoveryEvidence.text, 201)]);
await submitDiscovery('A second completed submission with different evidence.', 409);
const { data: afterDiscovery } = await owner('GET', adaptiveRoot, undefined, 200);
assert.equal(afterDiscovery.stages[0].activities[0].status, 'completed');
assert.equal(afterDiscovery.stages[0].activities[0].history.filter(entry => entry.action === 'completed').length, 1);
await addRecord(research, { kind: 'research', label: 'Interview notes', text: 'Two volunteers borrowed tools weekly.' });
await complete(research);
await addRecord(requirements, { kind: 'requirement', label: 'Show available tools', state: 'Done', text: 'Compare the app against the current inventory.' });
await complete(requirements);
await addRecord(budget, { kind: 'budget', label: 'Initial budget', text: 'Use existing laptops and USD 20 for hosting.' });
await complete(budget);
await assignTo(prototypeTask);
await owner('PATCH', activity(prototypeTask), { status: 'in_progress' }, 400);
await owner('POST', `${activity(designTask)}/skip`, { reason: 'Try to skip the design' }, 400);
await addRecord(designTask, { kind: 'part', label: 'Test tablet', quantity: 1, text: 'Borrow for usability tests' });
const denied = await owner('POST', `${adaptiveRoot}/records/files/${designTask.id}?filename=external-design.txt`,
  'Sample drawing notes', 400, 'application/octet-stream');
assert.equal(denied.data.code, 'bad_request', 'unsupported .txt is rejected by format validation');
assert.equal((await owner('GET', adaptiveRoot + '/records', undefined, 200)).data.records.some(r => r.kind === 'file'), false);
await complete(designTask, 400);
const { data: diagram } = await owner('POST', '/designs', { title: 'Tool screen', projectId: adaptive.id, productId: null }, 201);
await addRecord(designTask, { kind: 'diagram', designId: diagram.document.id });
await complete(designTask, 400);
await owner('PUT', `/designs/${diagram.document.id}`, {
  expectedRevision: 1,
  source: { ...diagram.source, nodes: [{ id: randomUUID(), label: 'Available tools', x: 0, y: 0 }] }
}, 200);
await complete(designTask, 400);
await addRecord(designTask, { kind: 'diagram', designId: diagram.document.id });
await complete(designTask);
// A saved screen alone cannot unlock a software build.
await owner('PATCH', activity(prototypeTask), { status: 'in_progress' }, 400);
const [story, access] = architecture.activities;
assert.deepEqual(architecture.activities.map(a => a.completionPolicy.evidence), ['requirement','decision']);
await assignTo(story);
await assignTo(access);
await addRecord(story, { kind:'requirement', label:'Borrowing flow', state:'Done', text:'A borrower can reserve an available tool but cannot double book.' });
await complete(story);
await addRecord(access, { kind:'decision', label:'Access rules', text:'Only librarians can edit inventory to avoid accidental changes.', complete:true });
await owner('PATCH', activity(prototypeTask), { status: 'in_progress' }, 200);
const { data: completed } = await owner('GET', adaptiveRoot, undefined, 200);
assert.ok(completed.summary.percent > 0 && completed.summary.percent < 100);
assert.equal(completed.summary.readiness.state, 'not_ready');

const { data: chat } = await owner('POST', '/assistant/conversations', { projectId: adaptive.id }, 201);
await owner('POST', `/assistant/conversations/${chat.id}/messages`, {
  content: 'What do I need to do for this step?', activityId: design.id
}, 404);
await owner('POST', `/assistant/conversations/${chat.id}/messages`, {
  content: 'What do I need to do for this step?', activityId: designTask.id
}, 201);
const { data: conversation } = await owner('GET', `/assistant/conversations/${chat.id}`, undefined, 200);
assert.match(conversation.messages.at(-1).content, /Saved Journey step/);
assert.ok(conversation.messages.at(-1).sources.some(source => source.url.includes(`step=${designTask.id}`)));
await owner('POST', `/assistant/conversations/${chat.id}/messages`, { content: 'What am I missing?' }, 201);
const { data: readinessChat } = await owner('GET', `/assistant/conversations/${chat.id}`, undefined, 200);
assert.match(readinessChat.messages.at(-1).content, /readiness checks are met/);
assert.ok(readinessChat.messages.at(-1).sources.every(source => source.url.startsWith(`/?project=${adaptive.id}`)));
console.log('PASS evidence gates, locked writes, pinned design revisions, readiness and scoped Assistant fallback');

const { data: brief } = await owner('GET', `${adaptiveRoot}/records/brief`, undefined, 200);
for (const value of ['# Tool library', 'Show available tools', 'USD 20 for hosting', 'Tool screen', 'version 2']) {
  assert.ok(brief.includes(value), value);
}
assert.doesNotMatch(brief, /Handheld tester|Width below/);
await other('GET', `${adaptiveRoot}/records/brief`, undefined, 404);

const { data: suggestion } = await owner('POST', `${adaptiveRoot}/adaptations`, {
  kind: 'feature', description: 'Compare the inventory list with what volunteer staff can maintain.',
  followUpTitle: 'Check the inventory update process', activityId: designTask.id
}, 201);
assert.equal(suggestion.suggestedActivity.title, 'Check the inventory update process');
assert.ok(!(await owner('GET', adaptiveRoot, undefined, 200)).data.stages.flatMap(stage => stage.activities)
  .some(task => task.title === suggestion.suggestedActivity.title));
const { data: applied } = await owner('POST', `${adaptiveRoot}/adaptations/${suggestion.id}/approve`, {}, 200);
const changedWork = (await owner('GET', adaptiveRoot, undefined, 200)).data.stages.flatMap(stage => stage.activities);
assert.ok(changedWork.some(task => task.id === applied.addedActivityId && task.title === suggestion.suggestedActivity.title));
assert.equal(changedWork.find(task => task.id === designTask.id).status, 'completed');
assert.ok(changedWork.some(task => task.waitingOn.some(dependency => dependency.id === applied.addedActivityId)));
console.log('PASS one-step completion, retry, authorized brief, and approved custom follow-up');

const { data: signoff } = await owner('POST', `${root}/activities`, {
  kind: 'approval', title: 'Team sign-off', stageId: firstStage, assigneeId: teamMember.user.id
}, 201);
await owner('POST', `${activity(signoff)}/review`, { action: 'request' }, 403);
await member('POST', `${activity(signoff)}/review`, { action: 'request' }, 200);
await member('POST', `${activity(signoff)}/review`, { action: 'approve' }, 403);
await owner('POST', `${activity(signoff)}/review`, { action: 'approve' }, 200);
const awaitingCompletion = (await owner('GET', root, undefined, 200)).data.stages
  .flatMap(stage => stage.activities).find(step => step.id === signoff.id);
assert.equal(awaitingCompletion.reviewState, 'approved');
assert.notEqual(awaitingCompletion.status, 'completed');
await owner('PATCH', activity(signoff), { status: 'completed' }, 403);
await member('PATCH', activity(signoff), { status: 'completed' }, 200);

const { data: issue } = await owner('POST', `/projects/${project.id}/issues`, {
  type: 'Task', priority: 'Medium', summary: 'Team responsibility fixture', stageId: firstStage, assigneeId: teamMember.user.id
}, 201);
const issuePath = `/projects/${project.id}/issues/${issue.id}`;
await owner('PATCH', issuePath, { status: 'Done' }, 403);
await member('PATCH', issuePath, { stageId: null, status: 'Done' }, 403);
await member('PATCH', issuePath, { status: 'Done' }, 200);
const { data: teamDesign } = await owner('POST', '/designs', {
  title: 'Handed-off model', kind: 'model', projectId: adaptive.id, productId: null, journeyActivityId: designTask.id
}, 201);
await assignTo(designTask, teamMember.user.id);
const write = { expectedRevision: 1, source: { ...teamDesign.source, height: 18 } };
await owner('PUT', `/designs/${teamDesign.document.id}`, write, 403);
await member('PUT', `/designs/${teamDesign.document.id}`, write, 200);
await owner('POST', `/assistant/conversations/${chat.id}/messages`, {
  content: 'Open the other project’s design', designId: draw.document.id
}, 404);
await owner('POST', `/assistant/conversations/${chat.id}/messages`, {
  content: 'Summarise this design', designId: teamDesign.document.id
}, 201);
const { data: designChat } = await owner('GET', `/assistant/conversations/${chat.id}`, undefined, 200);
assert.match(designChat.messages.at(-1).content, /Saved design · Handed-off model/);
assert.match(designChat.messages.at(-1).content, /version 2/);
console.log('PASS mandatory team assignment, separated approval and completion, and stage-linked task access');

const tracePath = adaptiveRoot + '/records/trace';
const {data: trace} = await owner('GET',tracePath,undefined,200);
const inventory = trace.requirements.find(r=>r.label==='Show available tools');
const decision = { requirementId:inventory.id, requirementVersion:inventory.version, designId:teamDesign.document.id,
  designRevision:2, decision:'Use the inventory view for the availability check.', previous:null };
await member('POST',tracePath,decision,403);
await other('GET',tracePath,undefined,404);
await owner('POST',tracePath,decision,200);
const {data: change} = await owner('PATCH',adaptiveRoot+'/records/'+inventory.id,{
  label:'Show tools by location',text:'Include the pickup site.'
},201);
assert(change.relatedRecords.some(r=>r.id===teamDesign.document.id && r.revision===2));
assert(change.affectedActivities.some(a=>a.id===designTask.id));
const {data: linked} = await member('GET',tracePath,undefined,200);
assert.equal(linked.links.length,1);
await owner('POST',tracePath,{...decision,decision:'Use the recorded pickup location.',previous:linked.links[0].id},200);
await owner('POST',adaptiveRoot+'/adaptations/'+change.id+'/approve',{},409);
assert.equal((await owner('GET',tracePath,undefined,200)).data.requirements.find(r=>r.id===inventory.id).version,inventory.version);
console.log('PASS decision permissions, explicit design impact and stale decision conflict');
