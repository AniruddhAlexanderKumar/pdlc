import { historicalFile } from './historical-file.mjs';
// Run with the built-in planner on a disposable localhost stack.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
const origin = process.env.SMOKE_URL || 'http://localhost:4000';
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

const cases = [
  ['physical','Building a physical water filtration device'],
  ['software','Developing a mobile banking application'],
  ['electronics','Designing an Arduino-based environmental sensor'],
  ['mechanical','Developing a mechanical transmission system'],
  ['digital','Building an AI-powered SaaS platform'],
  ['marketplace','Creating a two-sided staffing marketplace'],
  ['service','Starting an on-demand cleaning service'],
  ['hybrid','Mechanical device with Arduino sensors, firmware and companion app'],
  ['research','Conducting an independent scientific study'],
  ['other','An atlas of borrowed afternoons']
];
const shapes = new Set();
const saved = [];
console.log('# Generated Journey examples\n\nDisposable PostgreSQL · deterministic planner · required Studio and review policies enabled where applicable.');
for (const [category, idea] of cases) {
  const body = { idea, requestId:randomUUID() };
  const project = await api('/projects/personal', body);
  assert.equal(project.source,'template');
  const root = '/journeys/projects/' + project.id;
  const view = await api(root);
  const profile = view.journey.adaptiveProfile;
  assert.equal(profile.category,category);
  assert.equal(profile.provenance.category,category === 'other' ? 'unknown' : 'inferred');
  const trace = await api(root+'/records/trace');
  assert.equal(trace.category,category);
  assert.deepEqual(trace.subsystems,profile.subsystems);
  const steps = view.stages.flatMap(stage=>stage.activities);
  const ids = steps.map(step=>step.id);
  assert.equal(new Set(ids).size,ids.length);
  const next = view.summary.nextAction;
  const first = steps.find(a=>a.id===next.activityId);
  assert.equal(first.state,'available');
  const shape = view.stages.map(s=>s.activities.map(a=>{
    assert.ok(a.completionPolicy.criteria);
    const parents = a.dependencies.map(d=>ids.indexOf(d.id));
    assert.ok(parents.every(index=>index>=0 && index<ids.indexOf(a.id)));
    return [a.completionPolicy.evidence, parents.sort((a,b)=>a-b)];
  }));
  shapes.add(JSON.stringify(shape));
  if (category === 'hybrid') assert.equal(steps.find(a=>/Reconcile subsystem/.test(a.title)).dependencies.length,5);
  if (category === 'research') assert.equal(steps.find(a=>/Compare observations/.test(a.title)).completionPolicy.evidence,'file');
  console.log('\n## '+category+'\n\n'+idea+'\n\nRecommended first action — '+next.title+'\n');
  for (const stage of view.stages) {
    console.log('\n### '+stage.name+'\n');
    for (const step of stage.activities) {
      const policy = step.completionPolicy;
      console.log('- **'+(ids.indexOf(step.id)+1)+'. '+step.title+'** ('+
        [policy.evidence,policy.optional && 'optional',policy.reviewRequired && 'approval',policy.studioRequired && 'Studio'].filter(Boolean).join(', ')+
        '). '+(step.dependencies.length?'After '+step.dependencies.map(d=>ids.indexOf(d.id)+1).sort((a,b)=>a-b).join(', ')+'. ':'')+policy.criteria);
    }
  }
  assert.equal(first.completionPolicy.evidence,'note');
  await api(root+'/records',{kind:'note',activityId:first.id,text:'Initial scope recorded for the disposable evaluation.',complete:true});
  const updated = await api(root);
  assert.equal(updated.stages[0].milestone.achieved,true);
  assert.notEqual(updated.summary.nextAction.activityId,first.id);
  if (category === 'research') {
    // A negative result is valid research evidence. Exercise real uploads and completion checks.
    for (const step of steps.slice(1,9)) {
      const evidence = step.completionPolicy.evidence;
      if (evidence === 'file') {
        const file = await fetch(origin+'/api'+root+'/records/files/'+step.id+'?filename=observations.txt',{
          method:'POST',headers:{origin,cookie,'content-type':'application/octet-stream'},
          body:'Disposable study fixture. No observed difference between groups. Limited sample.'
        });
        assert.equal(file.status,400);
        assert.equal((await file.json()).code,'bad_request','unsupported .txt rejected by format validation');
        const blocked = await fetch(origin+'/api/journeys/activities/'+step.id,{
          method:'PATCH',headers:{origin,cookie,'content-type':'application/json'},body:JSON.stringify({status:'completed'})
        });
        assert.equal(blocked.status,400);
        const pending = (await api(root)).stages.flatMap(s=>s.activities).find(a=>a.id===step.id);
        assert.notEqual(pending.state,'completed');
        assert.ok(pending.missingEvidence.length);
        // A distinct historical state exercises existing evidence without enabling uploads.
        await historicalFile(project.id,step.id,'observations.txt','Synthetic prior study. No observed difference between groups. Limited sample.');
      } else {
        const text = 'Disposable review of study groups, sampling limits and differences.';
        await api(root+'/records',{activityId:step.id,kind:evidence,label:'Study record',text,
          ...(evidence === 'requirement' ? {state:'Done'} : {})});
      }
      const complete = await fetch(origin+'/api/journeys/activities/'+step.id,{
        method:'PATCH',headers:{origin,cookie,'content-type':'application/json'},body:JSON.stringify({status:'completed'})
      });
      assert.equal(complete.status,200,await complete.text());
    }
    const result = await api(root);
    assert.ok(result.stages.flatMap(s=>s.activities).slice(0,9).every(a=>a.state==='completed'));
    assert.ok(result.stages.flatMap(s=>s.activities).some(a=>a.completionPolicy.reviewRequired && a.state!=='completed'));
    saved.push([root,result.stages]);
  } else saved.push([root,updated.stages]);
}
assert.equal(shapes.size,cases.length);
for (const [root,stages] of saved) assert.deepEqual((await api(root)).stages,stages);
console.error('PASS 10 different persisted graphs, recommendations, progression and project switching');
