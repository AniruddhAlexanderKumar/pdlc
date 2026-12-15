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
const owner=cookie;
const other=await api('/projects/personal',{idea:'A mechanical transmission system',requestId:randomUUID()});
const project=await api('/projects/personal',{idea:'A mobile banking application',requestId:randomUUID()});
const root='/journeys/projects/'+project.id;
const step=async()=> (await api(root)).stages.flatMap(s=>s.activities).find(a=>a.completionPolicy.studioRequired);
const activity=await step();
const input={title:'Bank screens',format:'external',projectId:project.id,journeyActivityId:activity.id,productId:null};
for(const projectId of [other.id,project.id]){
 const denied=await api('/designs',{...input,projectId},403);
 assert.match(denied.error,/disabled pending security review/);
}
await api('/designs',{...input,format:'wireframe',projectId:other.id},400);
const {document}=await api('/designs',{...input,format:'wireframe'});
const path='/designs/'+document.id;
const meta={tool:'Figma',version:'v2',description:'Account details and transaction flow',url:'https://example.org/design',issues:'Check text size',subsystem:'Mobile',summary:'Add detail screen',name:'',expectedRevision:1};
async function upload(changes,bytes,status){
 const response=await fetch(origin+'/api'+path+'/external',{method:'POST',headers:{origin,cookie,'Content-Type':'application/octet-stream',
   'X-Design-Metadata':encodeURIComponent(JSON.stringify({...meta,...changes}))},body:bytes});
 const data=await response.json();
 assert.equal(response.status,status,JSON.stringify(data).slice(0,180));return data;
}
for(const url of ['javascript:alert(1)','https://127.0.0.1/x','https://user:pass@example.org','http://example.org',meta.url])
 assert.equal((await upload({url},'',403)).code,'transfer_disabled');
for(const name of ['../doc.pdf','test.exe','x.png','page.svg','interface.pdf'])
 assert.equal((await upload({name},'synthetic',403)).code,'transfer_disabled');
assert.ok((await step()).missingEvidence.length);
cookie='';
await api('/auth/register',{name:'Outsider',email:randomUUID()+'@example.test',password:'Demo9-'+randomUUID(),workspaceMode:'solo',acceptedTerms:true});
await api(path,undefined,404);
assert.equal((await upload({},'',403)).code,'transfer_disabled');
assert.equal((await api(path+'/revisions/1/original',undefined,403)).code,'transfer_disabled');
cookie=owner;
assert.equal((await api(path)).document.headRevision,1);
const frame=await api('/designs',{...input,format:'wireframe',title:'Screen test',journeyActivityId:undefined});
const screens=frame.source.screens;
const el={id:randomUUID(),type:'Button',label:'Next',width:120,height:40,x:0,y:20};
screens[0].elements=[el];
const framePath='/designs/'+frame.document.id;
const checked=await api(framePath+'/check-import',{source:frame.source},200);
assert.deepEqual(checked.source,frame.source);
assert.equal((await api(framePath)).document.headRevision,1);
el.target=randomUUID();
await api(framePath+'/check-import',{source:frame.source},400);
delete el.target;
el.x=390;
await api(framePath+'/check-import',{source:frame.source},400);
await api(root+'/records',{kind:'requirement',label:'Review account',text:'See all balances',state:'To do',activityId:activity.id});
const trace=root+'/records/trace';
const requirement=(await api(trace)).requirements[0];
await api(trace,{designId:document.id,requirementId:requirement.id,designRevision:1,requirementVersion:1,decision:'Use one row per account',previous:null},200);
assert.equal((await api(trace)).links[0].needsReview,false);
const concurrent=await Promise.all(['left','right'].map(side=>fetch(origin+'/api'+path+'/external',{
  method:'POST',headers:{origin,cookie,'content-type':'application/octet-stream','x-design-metadata':
    encodeURIComponent(JSON.stringify({...meta,version:side,expectedRevision:5}))},body:''})));
assert.deepEqual(concurrent.map(r=>r.status),[403,403]);
for(const response of concurrent) assert.equal((await response.json()).code,'transfer_disabled');
assert.equal((await api(path)).document.headRevision,1);
const revision=path+'/revisions/1';
await api(revision+'/events',{action:'submit',reason:'Please review'},201);
await api(revision+'/events',{action:'approve',reason:'Self review'},403);
await api(revision+'/restore',{expectedRevision:1},200);
assert.equal((await api(trace)).links[0].needsReview,true);
cookie='';
await api('/auth/register',{name:'Team',email:randomUUID()+'@example.test',password:'Demo9-'+randomUUID(),workspaceMode:'team',acceptedTerms:true});
const team=cookie;
const invite=await api('/workspace/invites',{role:'admin'});
const teamProject=await api('/projects',{key:'TRIAL',name:'Review design'});
const pref='/designs/preferences/'+teamProject.id;
const setLevel=async level=>{
  const response=await fetch(origin+'/api'+pref,{method:'PUT',headers:{cookie,origin,'content-type':'application/json'},body:JSON.stringify({level})});
  assert.equal(response.status,200);
};
await setLevel('intermediate');
const drawing=await api('/designs',{projectId:teamProject.id,title:'Drawing',productId:null});
const events='/designs/'+drawing.document.id+'/revisions/1/events';
const review=(action,expected=201)=>api(events,{action,reason:'Test of independent review'},expected);
await review('submit');
await review('approve',403);
cookie='';
await api('/auth/register',{name:'Reviewer',email:randomUUID()+'@example.test',password:'Demo9-'+randomUUID(),inviteToken:invite.url.split('/join/')[1],acceptedTerms:true});
const reviewer=cookie;
assert.equal((await api(pref)).level,null);
await setLevel('advanced');
await review('changes');
cookie=team;
assert.equal((await api(pref)).level,'intermediate');
await review('resolve');
await review('submit');
cookie=reviewer;
await review('approve');
assert.deepEqual((await api(events)).map(e=>e.action),['approve','submit','resolve','changes','submit']);
cookie=owner;
await api(events,undefined,404);
await review('approve',404);
console.log('PASS native validation, concurrent denial, unchanged head, independent review and project isolation');

// Verify native progression and blocked engineering evidence.
const native=await api('/projects/personal',{idea:'A mobile application for readers',requestId:randomUUID()});
const task=async id=>(await api('/journeys/projects/'+id)).stages.flatMap(s=>s.activities).find(a=>a.completionPolicy.studioRequired);
const nativeStep=await task(native.id);
const wire=await api('/designs',{...input,format:'wireframe',title:'Reading list',projectId:native.id,journeyActivityId:nativeStep.id});
assert.ok((await task(native.id)).missingEvidence.length);
const write=async(source,status)=>{
 const r=await fetch(origin+'/api/designs/'+wire.document.id,{method:'PUT',headers:{origin,cookie,'content-type':'application/json'},
   body:JSON.stringify({expectedRevision:1,source})});
 assert.equal(r.status,status);
};
await write(frame.source,400);
await write(checked.source,200);
assert.deepEqual((await task(native.id)).missingEvidence,[]);
const mark=await fetch(origin+'/api/journeys/activities/'+nativeStep.id,{method:'PATCH',headers:{origin,cookie,'content-type':'application/json'},body:JSON.stringify({status:'completed'})});
assert.equal(mark.status,200);
assert.equal((await task(native.id)).state,'completed');
const mechStep=await task(other.id);
const engineering=await api('/designs',{...input,projectId:other.id,journeyActivityId:mechStep.id,title:'Assembly envelope'},403);
assert.match(engineering.error,/disabled pending security review/);
assert.ok((await task(other.id)).missingEvidence.length);
console.log('PASS screen progression, invalid saves and blocked external evidence');
