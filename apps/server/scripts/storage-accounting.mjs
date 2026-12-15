// Race the actual transaction guard with synthetic historical bytes. No transfer endpoints are enabled.
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { sql } from 'kysely';
import { db } from '../src/db/index.ts';
import { checkStorage } from '../src/routes/design-storage.ts';

const url = new URL(process.env.DATABASE_URL);
assert.equal(process.env.NODE_ENV,'test');
assert.equal(url.hostname,'127.0.0.1');
assert.match(url.pathname,/_test$/);
const origin = process.env.SMOKE_URL;
assert.match(origin,/^http:\/\/(localhost|127\.0\.0\.1):\d+$/);
const scope = process.argv[2];
assert(['personal','project','workspace'].includes(scope));
let cookie = '';
async function create(path, body) {
  const response = await fetch(origin+'/api'+path, {
    method:'POST', headers:{cookie,origin,'content-type':'application/json'},body:JSON.stringify(body)
  });
  assert.equal(response.status,201,path);
  cookie = response.headers.get('set-cookie')?.split(';')[0] ?? cookie;
  return response.json();
}

try {
  await create('/auth/register',{name:'Storage fixture',email:randomUUID()+'@example.test',
    password:'Test9-'+randomUUID(),acceptedTerms:true,workspaceMode:'solo'});
  const {id:project} = await create('/projects/personal',{idea:'A mechanical gearbox',requestId:randomUUID()});
  const actor = await db.selectFrom('projects').select(['created_by as userId','workspace_id as workspaceId'])
    .where('id','=',project).executeTakeFirstOrThrow();
  const documents = [];
  for (const title of ['Left','Right']) {
    documents.push((await create('/designs',{title,projectId:project,productId:null})).document.id);
  }
  const bytes = Buffer.alloc(600000, 65);
  const hash = createHash('sha256').update(bytes).digest('hex');
  const source = JSON.stringify({external:{file:{name:'synthetic.txt',sha256:hash}}});
  const write = id => db.transaction().execute(async trx => {
    await checkStorage(trx,actor,project,bytes.length);
    await sql`INSERT INTO design_revisions(document_id,revision,source,original_file,author_id,summary)
      VALUES (${id},2,${source}::jsonb,${bytes},${actor.userId},'Historical fixture')`.execute(trx);
    await sql`UPDATE design_documents SET head_revision=2 WHERE id=${id}`.execute(trx);
  });
  const results = await Promise.allSettled(documents.map(write));
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  const failure = results.find(r=>r.status==='rejected').reason;
  assert.equal(failure.status,409);
  assert.match(failure.message,new RegExp(scope+' file limit of 1 MiB'));
  const {rows} = await sql`SELECT head_revision,encode(sha256(original_file),'hex') AS digest
    FROM design_documents d JOIN design_revisions r ON d.id=r.document_id AND r.revision=d.head_revision
    WHERE d.project_id=${project} ORDER BY head_revision`.execute(db);
  assert.deepEqual(rows,[{head_revision:1,digest:null},{head_revision:2,digest:hash}]);
  console.log('PASS concurrent storage accounting and retained hash',scope);
} finally {
  await db.destroy();
}
