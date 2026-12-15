// Synthetic historical bytes enter only through a disposable DB fixture.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
const url = new URL(process.env.DATABASE_URL);
const origin = process.env.SMOKE_URL;
assert.equal(url.hostname, '127.0.0.1');
assert.match(url.pathname, /_test$/);
assert.match(origin, /^http:\/\/(localhost|127\.0\.0\.1):\d+$/);
assert.equal(process.env.NODE_ENV, 'test');
let cookie = '';
async function request(method, path, status, body) {
  const result = await fetch(origin+'/api'+path, {
    method, headers: {origin,cookie,'content-type':'application/json'}, body: JSON.stringify(body)
  });
  assert.equal(result.status,status,path);
  cookie = result.headers.get('set-cookie')?.split(';')[0] ?? cookie;
  if (method === 'HEAD') return;
  const value = await result.json();
  if (status === 403) assert.match(value.error,/disabled/);
  return value;
}
await request('GET','/auth/export',401);
await request('POST','/auth/register',201,{name:'Containment',email:randomUUID()+'@example.test',
  password:'Test9-'+randomUUID(),acceptedTerms:true,workspaceMode:'solo'});
const {id:projectId}=await request('POST','/projects/personal',201,{idea:'A classroom organizer',requestId:randomUUID()});
const input={projectId,productId:null,title:'Historical sample'};
await request('POST','/designs',403,{...input,format:'external'});
const {document:{id}}=await request('POST','/designs',201,input);
const path='/designs/'+id;
const client=new pg.Client({connectionString:url.href});
await client.connect();
try {
  await client.query(`insert into design_revisions(document_id,revision,source,original_file,author_id,summary)
    select id,2,jsonb_build_object('external',jsonb_build_object('file',jsonb_build_object(
      'name','sample.txt','sha256',encode(sha256('fixture'::bytea),'hex')))), 'fixture'::bytea,owner_id,'Fixture'
    from design_documents where id=$1`,[id]);
  await client.query('update design_documents set head_revision=2 where id=$1',[id]);
} finally { await client.end(); }
await request('PUT','/designs/preferences/'+projectId,200,{level:'intermediate'});
await request('POST',path+'/external',403,{});
await request('POST',path+'/revisions/2/restore',403,{expectedRevision:2});
assert.equal((await request('GET',path,200)).source.external.file.name,'sample.txt');
await request('POST',path+'/revisions/1/restore',200,{expectedRevision:2});
assert.equal((await request('GET',path+'/revisions',200)).length,3);
const files='/journeys/projects/'+projectId+'/records/files/'+id;
for (const route of [files,path+'/revisions/2/original','/products/'+id+'/cad-model/download',
  '/studio/projects/'+projectId+'/concepts/'+id+'/image']) {
  for (const method of ['GET','HEAD']) await request(method,route,403);
}
for (const route of [files,'/products/'+id+'/cad-model','/voice/transcribe','/voice/process-audio',
  '/studio/projects/'+projectId+'/concepts']) await request('POST',route,403,{image:'fixture'});
console.log('PASS retained metadata, native restore, historical containment, GET/HEAD and upload denial');

const download = await fetch(origin+'/api/auth/export',{headers:{origin,cookie}});
assert.equal(download.status,200);
assert.match(download.headers.get('cache-control'),/no-store/);
assert.match(download.headers.get('content-disposition'),/attachment/);
const data = await download.json();
assert.deepEqual(Object.keys(data.account).sort(),['createdAt','email','id','name','termsAcceptedAt','verifiedAt']);
assert.equal(data.account.name,'Containment');
assert.deepEqual(data.projects.map(p=>p.id),[projectId]);
assert.deepEqual(data.designs.map(d=>d.id),[id]);
assert.deepEqual(data.revisions.map(r=>r.revision).sort(),[1,2,3]);
assert.doesNotMatch(JSON.stringify(data),/sample.txt|password|token|fixture|original_file/i);
cookie='';
await request('POST','/auth/register',201,{name:'Outside',email:randomUUID()+'@example.test',
  password:'Test9-'+randomUUID(),acceptedTerms:true,workspaceMode:'team'});
const outside = await request('GET','/auth/export',200);
assert.equal(outside.personalWorkspace,null);
assert.deepEqual(outside.projects,[]);
assert.deepEqual(outside.designs,[]);
assert.deepEqual(outside.revisions,[]);
assert.deepEqual(outside.journeyHistory,[]);
assert(!JSON.stringify(outside).includes(data.account.email));
console.log('PASS scoped account export, no-store, outsider and team isolation');
