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
const registered=await api('/auth/register', { name: 'Plan evaluation', email: randomUUID() + '@example.test',
  password: 'Safe9-' + randomUUID(), workspaceMode: 'solo', acceptedTerms: true });
assert.equal(registered.recoveryPack.codes.length,10,'registration returns ten one-time recovery codes');
assert.ok(registered.recoveryPackText.includes(registered.recoveryPack.codes[0]),'downloadable pack text carries the codes');
const owner=cookie;
const other=await api('/projects/personal',{idea:'A mechanical transmission system',requestId:randomUUID()});
const project=await api('/projects/personal',{idea:'A mobile banking application',requestId:randomUUID()});
const root='/journeys/projects/'+project.id;
const step=async()=> (await api(root)).stages.flatMap(s=>s.activities).find(a=>a.completionPolicy.studioRequired);
const activity=await step();
const input={title:'Bank screens',format:'external',projectId:project.id,productId:null};
// External originals are allowed again (allowlist + structure checks below).
const mech=await api('/designs',{...input,projectId:other.id});
assert.ok(mech.document.id,'mechanical project can hold an external design');
await api('/designs',{...input,format:'wireframe',projectId:other.id,journeyActivityId:activity.id},400);
const {document}=await api('/designs',{...input,journeyActivityId:activity.id});
const path='/designs/'+document.id;
const meta={tool:'Figma',version:'v2',description:'Account details and transaction flow',url:'https://example.org/design',issues:'Check text size',subsystem:'Mobile',summary:'Add detail screen',name:'',expectedRevision:1};
async function upload(changes,bytes,status){
 const response=await fetch(origin+'/api'+path+'/external',{method:'POST',headers:{origin,cookie,'Content-Type':'application/octet-stream',
   'X-Design-Metadata':encodeURIComponent(JSON.stringify({...meta,...changes}))},body:bytes});
 const data=await response.json();
 assert.equal(response.status,status,JSON.stringify(data).slice(0,180));return data;
}
for(const url of ['javascript:alert(1)','https://127.0.0.1/x','https://user:pass@example.org','http://example.org'])
 assert.equal((await upload({url,name:''},'',400)).code,'bad_request','unsafe reference URL rejected');
for(const name of ['../doc.pdf','test.exe','x.png','page.svg','interface.pdf'])
 assert.equal((await upload({name,expectedRevision:1},'synthetic',400)).code,'bad_request','unsupported or malformed file rejected');
assert.ok((await step()).missingEvidence.length,'an external design without a qualifying original file is not evidence');
cookie='';
await api('/auth/register',{name:'Outsider',email:randomUUID()+'@example.test',password:'Demo9-'+randomUUID(),workspaceMode:'solo',acceptedTerms:true});
await api(path,undefined,404);
assert.equal((await upload({name:''},'',404)).code,'not_found');
assert.equal((await api(path+'/revisions/1/original',undefined,404)).code,'not_found');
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
    encodeURIComponent(JSON.stringify({...meta,version:side,expectedRevision:1, name:''}))},body:''})));
const concurrentStatuses=concurrent.map(r=>r.status).sort((a,b)=>a-b);
assert.deepEqual(concurrentStatuses,[201,409],'exactly one concurrent write wins, the other sees a revision conflict');
assert.equal((await api(path)).document.headRevision,2,'head advanced exactly once');
const revision=path+'/revisions/2';
await api(revision+'/events',{action:'submit',reason:'Please review'},201);
await api(revision+'/events',{action:'approve',reason:'Self review'},403);
await api(revision+'/restore',{expectedRevision:2},200);
assert.equal((await api(path)).document.headRevision,3);
await api(path+'/revisions/1/restore',{expectedRevision:3},200);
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
const engineering=await api('/designs',{...input,projectId:other.id,journeyActivityId:mechStep.id,title:'Assembly envelope'});
assert.ok(engineering.document.id,'external design with journey link is accepted');
assert.ok((await task(other.id)).missingEvidence.length,'evidence still needs a qualifying original file, not just the design record');
console.log('PASS screen progression, invalid saves and external evidence rules');

// ── Original file formats, download hardening, share confirmation, journey evidence ──
cookie=team;
const fileDoc=await api('/designs',{title:'Concept board',format:'external',projectId:teamProject.id,productId:null});
const filePath='/designs/'+fileDoc.document.id;
const revPath=filePath+'/revisions/2'; // the upload below creates revision 2
const fileMeta={tool:'Figma',version:'v3',description:'Concept board for the review flow',url:'https://example.org/concepts',issues:'Check spacing',subsystem:'Mobile',summary:'Concept board',name:'board.csv',expectedRevision:1};
async function fileUpload(name,bytes,status){
  const response=await fetch(origin+'/api'+filePath+'/external',{method:'POST',headers:{origin,cookie,'Content-Type':'application/octet-stream',
    'X-Design-Metadata':encodeURIComponent(JSON.stringify({...fileMeta,name,expectedRevision:1}))},body:bytes});
  const data=await response.json();
  assert.equal(response.status,status,name+': '+JSON.stringify(data).slice(0,160));
  return data;
}
// High-risk and malformed payloads stay disabled without a scanner.
for(const [name,bytes] of [
  ['payload.exe',Buffer.from('MZ\x90\x00fake executable')],
  ['page.html',Buffer.from('<html><script>alert(1)</script></html>')],
  ['bundle.zip',Buffer.from('PK\x03\x04fake archive')],
  ['bad.png',Buffer.from('not a png at all')],
  ['../escape.csv',Buffer.from('a,b\n1,2\n')]
]) await fileUpload(name,bytes,400);
// A structurally valid, non-executable file is accepted with explicit metadata.
const csvBytes=Buffer.from('feature,priority\ncheckout,high\nrefund,medium\n');
const uploaded=await fileUpload('board.csv',csvBytes,201);
assert.equal(uploaded.file.name,'board.csv');
assert.equal(uploaded.file.bytes,csvBytes.length);
assert.match(uploaded.file.sha256,/^[0-9a-f]{64}$/);
assert.equal(uploaded.file.scanStatus,'unscanned');
assert.match(uploaded.file.warning,/has not undergone antivirus certification/);
// Author download carries attachment hardening and an honest scan status.
const ownDownload=await fetch(origin+'/api'+revPath+'/original',{headers:{origin,cookie}});
assert.equal(ownDownload.status,200);
assert.match(ownDownload.headers.get('content-disposition'),/attachment/);
assert.match(ownDownload.headers.get('content-disposition'),/board\.csv/);
assert.equal(ownDownload.headers.get('x-content-type-options'),'nosniff');
assert.equal(ownDownload.headers.get('x-file-scan-status'),'unscanned');
assert.match(ownDownload.headers.get('x-file-warning'),/has not undergone antivirus certification/);
assert.match(ownDownload.headers.get('content-security-policy'),/default-src 'none'/);
assert.match(ownDownload.headers.get('cache-control'),/no-store/);
assert.deepEqual(Buffer.from(await ownDownload.arrayBuffer()),csvBytes);
// A project member cannot download the unscanned original until the uploader confirms sharing.
cookie=reviewer;
const blocked=await fetch(origin+'/api'+revPath+'/original',{headers:{origin,cookie}});
assert.equal(blocked.status,403);
assert.equal((await blocked.json()).code,'share_confirmation_required');
// Wrong acknowledgement text is refused; only the exact sentence is accepted.
cookie=team;
const wrongAck=await fetch(origin+'/api'+revPath+'/file-share-ack',{method:'POST',headers:{origin,cookie,'content-type':'application/json'},
  body:JSON.stringify({acknowledgement:'I agree to share.'})});
assert.equal(wrongAck.status,400);
const nonAuthorAck=await (async()=>{const saved=cookie;cookie=reviewer;
  const r=await fetch(origin+'/api'+revPath+'/file-share-ack',{method:'POST',headers:{origin,cookie,'content-type':'application/json'},
    body:JSON.stringify({acknowledgement:'I understand this file has not undergone antivirus certification, may contain malware, and I choose to share it with project members under my responsibility.'})});
  cookie=saved;return r;})();
assert.equal(nonAuthorAck.status,403,'only the original uploader can acknowledge sharing');
const ackResponse=await fetch(origin+'/api'+revPath+'/file-share-ack',{method:'POST',headers:{origin,cookie,'content-type':'application/json'},
  body:JSON.stringify({acknowledgement:'I understand this file has not undergone antivirus certification, may contain malware, and I choose to share it with project members under my responsibility.'})});
assert.equal(ackResponse.status,200);
assert.equal((await ackResponse.json()).acknowledged,true);
cookie=reviewer;
const shared=await fetch(origin+'/api'+revPath+'/original',{headers:{origin,cookie}});
assert.equal(shared.status,200,'after the uploader confirms, members can download');
assert.equal(shared.headers.get('x-content-type-options'),'nosniff');
assert.match(shared.headers.get('content-disposition'),/attachment/);
assert.deepEqual(Buffer.from(await shared.arrayBuffer()),csvBytes);
console.log('PASS file allowlist, download hardening and share confirmation');

// ── Journey evidence files use the same allowlist and hardening ─────────────
cookie=owner;
const evidenceBase=origin+'/api'+root+'/records/files/'+activity.id;
const evUpload=async(filename,bytes,status)=>{
  const response=await fetch(evidenceBase+'?filename='+encodeURIComponent(filename),{method:'POST',headers:{origin,cookie,'Content-Type':'application/octet-stream'},body:bytes});
  const data=await response.json();
  assert.equal(response.status,status,filename+': '+JSON.stringify(data).slice(0,160));
  return data;
};
await evUpload('run.exe',Buffer.from('MZ\x90\x00fake'),400);
const evidence=await evUpload('evidence.csv',csvBytes,201);
assert.match(evidence.file.sha256,/^[0-9a-f]{64}$/);
assert.equal(evidence.file.scanStatus,'unscanned');
const evDownload=await fetch(origin+'/api'+root+'/records/files/'+evidence.file.id,{headers:{origin,cookie}});
assert.equal(evDownload.status,200);
assert.equal(evDownload.headers.get('x-content-type-options'),'nosniff');
assert.match(evDownload.headers.get('content-disposition'),/attachment/);
assert.match(evDownload.headers.get('x-file-warning'),/has not undergone antivirus certification/);
assert.deepEqual(Buffer.from(await evDownload.arrayBuffer()),csvBytes);
console.log('PASS journey evidence upload, allowlist and hardened download');
