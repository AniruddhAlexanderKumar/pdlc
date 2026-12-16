// Disposable local instance only. Set one DESIGN_*_MIB limit to 1 per run.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
const origin=process.env.SMOKE_URL;
assert.match(origin,/^http:\/\/(localhost|127\.0\.0\.1):\d+$/);
let cookie='';
async function post(path,body,status=201){
  const res=await fetch(origin+'/api'+path,{method:'POST',headers:{cookie,origin,'content-type':'application/json'},body:JSON.stringify(body)});
  cookie=res.headers.get('set-cookie')?.split(';')[0]??cookie;
  assert.equal(res.status,status,path);
  return res.json();
}
await post('/auth/register',{name:'Quota test',email:randomUUID()+'@example.test',password:'Test9-'+randomUUID(),workspaceMode:'solo',acceptedTerms:true});
const project=await post('/projects/personal',{idea:'A mechanical gearbox',requestId:randomUUID()});
const paths=[];
for(const title of ['Left','Right']){
  const {document}=await post('/designs',{title,format:'external',projectId:project.id,productId:null});
  paths.push('/designs/'+document.id);
}
const file=Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n'+' '.repeat(600000)+'%%EOF');
const metadata={tool:'Review',version:'v1',subsystem:'',issues:'',url:'',description:'Housing plan for review',summary:'Initial plan',name:'plan.pdf',expectedRevision:1};
const replies=await Promise.all(paths.map(path=>fetch(origin+'/api'+path+'/external',{method:'POST',
  headers:{cookie,origin,'Content-Type':'application/octet-stream','X-Design-Metadata':encodeURIComponent(JSON.stringify(metadata))},body:file})));
assert.deepEqual(replies.map(r=>r.status).sort(),[201,409]);
const saved=paths[replies.findIndex(r=>r.ok)];
const rejected=await replies.find(r=>!r.ok).json();
assert.match(rejected.error,/file limit of 1 MiB/);
const restore=await post(saved+'/revisions/2/restore',{expectedRevision:2},409);
assert.equal(restore.error,rejected.error);
const original=await fetch(origin+'/api'+saved+'/revisions/2/original',{headers:{cookie}});
assert.deepEqual(Buffer.from(await original.arrayBuffer()),file);
console.log('PASS concurrent upload, restore and retained bytes',rejected.error);
