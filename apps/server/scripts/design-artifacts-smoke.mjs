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
