// Run with the built-in planner on a disposable localhost stack.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
let origin = process.env.PHASE3_URL || 'http://localhost:4000';
assert(['localhost', '127.0.0.1'].includes(new URL(origin).hostname));
let cookie = '';
async function api(path, body, expected = body ? 201 : 200) {
  const response = await fetch(origin + '/api' + path, {
    method: body ? 'POST' : 'GET', headers: { origin, cookie, 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });
  cookie = response.headers.get('set-cookie')?.split(';')[0] ?? cookie;
  assert.equal(response.status, expected, path);
  return response.json();
}
await api('/auth/register', { name: 'Plan evaluation', email: randomUUID() + '@example.test',
  password: 'Safe9-' + randomUUID(), workspaceMode: 'solo', acceptedTerms: true });
const body = {idea:'A local service marketplace',requestId:randomUUID()};
const project = await api('/projects/personal',body);
const root = '/journeys/projects/'+project.id;
const activityId = (await api(root)).summary.nextAction.activityId;
await api(root+'/records',{activityId,kind:'note',text:'Prior project discovery',complete:true});
const before = await api(root);
assert.equal(before.journey.adaptiveProfile.category,'hybrid');
const records = await api(root+'/records');
origin = process.env.SMOKE_URL || 'http://localhost:4210';
assert(['localhost','127.0.0.1'].includes(new URL(origin).hostname));
assert.equal((await api('/projects/personal',body)).id,project.id);
const after = await api(root);
assert.deepEqual(after.journey,before.journey);
assert.deepEqual(after.stages,before.stages);
assert.deepEqual(await api(root+'/records'),records);
assert.equal(after.stages[0].activities[0].state,'completed');
console.log('PASS Phase 3 replay preserves legacy hybrid classification, identity, stages, progress and evidence');
