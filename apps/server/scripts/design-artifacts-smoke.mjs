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
await api('/designs',{...input,projectId:other.id},400);
const {document}=await api('/designs',input);
const path='/designs/'+document.id;
const meta={tool:'Figma',version:'v2',description:'Account details and transaction flow',url:'https://example.org/design',issues:'Check text size',subsystem:'Mobile',summary:'Add detail screen',name:'',expectedRevision:1};
async function upload(changes,bytes,status){
 const response=await fetch(origin+'/api'+path+'/external',{method:'POST',headers:{origin,cookie,'Content-Type':'application/octet-stream',
   'X-Design-Metadata':encodeURIComponent(JSON.stringify({...meta,...changes}))},body:bytes});
 const data=await response.json();
 assert.equal(response.status,status,JSON.stringify(data).slice(0,180));return data;
}
for(const url of ['javascript:alert(1)','https://127.0.0.1/x','https://user:pass@example.org','http://example.org']) await upload({url},'',400);
await upload({},'',201);
assert.ok((await step()).missingEvidence.length);
meta.expectedRevision=2;
for(const name of ['../doc.pdf','test.exe','x.png','page.svg']) await upload({name},'<script>alert(1)</script>',400);
const pdf=Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF');
await upload({name:'interface.pdf'},pdf,201);
assert.deepEqual((await step()).missingEvidence,[]);
await upload({name:'interface.pdf'},pdf,409);
await upload({name:'copy.pdf',expectedRevision:3},pdf,409);
const revision=path+'/revisions/3';
const getBytes=()=>fetch(origin+'/api'+revision+'/original',{headers:{cookie,origin}});
const download=await getBytes();
assert.match(download.headers.get('content-disposition'),/^attachment/);
assert.match(download.headers.get('content-type'),/^application\/octet-stream/);
assert.equal(download.headers.get('x-content-type-options'),'nosniff');
assert.match(download.headers.get('cache-control'),/no-store/);
assert.match(download.headers.get('content-security-policy'),/sandbox/);
assert.deepEqual(Buffer.from(await download.arrayBuffer()),pdf);
await api(revision+'/events',{action:'submit',reason:'Please review'},201);
await api(revision+'/events',{action:'approve',reason:'Self review'},403);
await api(root+'/records',{kind:'requirement',label:'Review account',text:'See all balances',state:'To do',activityId:activity.id});
const trace=root+'/records/trace';
const requirement=(await api(trace)).requirements[0];
await api(trace,{designId:document.id,requirementId:requirement.id,designRevision:3,requirementVersion:1,decision:'Use one row per account',previous:null},200);
const chat=await api('/assistant/conversations',{projectId:project.id});
const messages='/assistant/conversations/'+chat.id;
await api(messages+'/messages',{content:'Which design revision is current?'});
assert.match((await api(messages)).messages.at(-1).content,/Figma/);
await upload({expectedRevision:3,version:'v3'},'',201);
assert.equal((await api(trace)).links[0].needsReview,true);
assert.ok((await step()).missingEvidence.length);
await api(revision+'/restore',{expectedRevision:4},200);
assert.deepEqual((await step()).missingEvidence,[]);
const finished=await fetch(origin+'/api/journeys/activities/'+activity.id,{method:'PATCH',headers:{origin,cookie,'content-type':'application/json'},body:JSON.stringify({status:'completed'})});
assert.equal(finished.status,200,await finished.text());
assert.equal((await step()).state,'completed');
cookie='';
await api('/auth/register',{name:'Outsider',email:randomUUID()+'@example.test',password:'Demo9-'+randomUUID(),workspaceMode:'solo',acceptedTerms:true});
assert.equal((await getBytes()).status,404);
await api(path,undefined,404);
await upload({expectedRevision:5},'',404);
cookie=owner;
assert.equal((await api(path)).document.headRevision,5);
console.log('PASS external revisions, trace drift, Orbit, evidence, isolation, restore and downloads');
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
const concurrent=await Promise.all(['left','right'].map(side=>fetch(origin+'/api'+path+'/external',{
  method:'POST',headers:{origin,cookie,'content-type':'application/octet-stream','x-design-metadata':
    encodeURIComponent(JSON.stringify({...meta,version:side,expectedRevision:5}))},body:''})));
assert.deepEqual(concurrent.map(r=>r.status).sort(),[201,409]);
assert.equal((await api(revision)).source.external.file.sha256,createHashFor(pdf));
function createHashFor(bytes){return createHash('sha256').update(bytes).digest('hex');}
import {createHash} from 'node:crypto';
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
console.log('PASS native validation, concurrent upload, prior checksum, independent review and project isolation');

// Verify equal progression using a new screen task and a separately documented engineering upload.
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
const engineering=await api('/designs',{...input,projectId:other.id,journeyActivityId:mechStep.id,title:'Assembly envelope'});
const engineeringPath=origin+'/api/designs/'+engineering.document.id;
const mechanicalUpload=async(expectedRevision,name,content)=>{
 const result=await fetch(engineeringPath+'/external',{method:'POST',body:content,headers:{origin,cookie,'content-type':'application/octet-stream',
  'x-design-metadata':encodeURIComponent(JSON.stringify({...meta,expectedRevision,name,url:'',tool:'Specialist CAD',description:'Proposed envelope for assembly clearance review'}))}});
 assert.equal(result.status,201);
};
await mechanicalUpload(1,'table.csv','name,quantity\ncover,1\n');
assert.ok((await task(other.id)).missingEvidence.length);
await mechanicalUpload(2,'cover.stl','solid cover\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid cover');
assert.deepEqual((await task(other.id)).missingEvidence,[]);
console.log('PASS screen progression, invalid saves and discipline-specific external evidence');
