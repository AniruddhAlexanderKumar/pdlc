// Run on a disposable, provider-free local instance only. Creates 85 accounts by default or 120 with --sustained.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
const origin=process.env.SMOKE_URL;
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const database=new URL(process.env.DATABASE_URL);
assert.equal(database.hostname,'127.0.0.1');
assert.match(database.pathname,/test/);
assert.equal(process.env.NODE_ENV,'test');
const db=new pg.Client({connectionString:database.href});
await db.connect();
async function size(){
  return (await db.query('SELECT pg_database_size(current_database())::text bytes, (SELECT coalesce(sum(octet_length(original_file)),0) FROM design_revisions) originals')).rows[0];
}
let failed=0;
// Pace repeated ten-client cohorts so slower runs do not overlap.
const sustained=process.argv.includes('--sustained');
const cohorts=sustained?Array(12).fill(10):[10,25,50];
for(const [index,users] of cohorts.entries()){
  if(sustained && index) await new Promise(resolve=>setTimeout(resolve,8000));
  const samples={}, before=await size();
  let peak=0, errors=0;
  const timer=setInterval(async()=>{
    const {rows:[r]}=await db.query("SELECT count(*) n FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid()");
    peak=Math.max(peak,Number(r.n));
  },250);
  const start=performance.now();
  await Promise.all(Array.from({length:users},async()=>{
    let cookie='';
    async function call(key,path,data,binary=false){
      const t=performance.now();
      const headers={cookie,origin,'content-type':'application/json'};
      if(binary) {
        headers['content-type']='application/octet-stream';
        headers['X-Design-Metadata']=encodeURIComponent(JSON.stringify({tool:'Documentation',version:'1',subsystem:'',issues:'',url:'',
          description:'Screen navigation review',summary:'Initial plan',expectedRevision:1,name:'review.pdf'}));
      }
      try {
        const r=await fetch(origin+'/api'+path,{headers,method:data?'POST':'GET',body:binary?data:JSON.stringify(data),redirect:'error',signal:AbortSignal.timeout(60000)});
        cookie=r.headers.get('set-cookie')?.split(';')[0]??cookie;
        if(!r.ok)throw Error(key+' '+r.status);
        return key==='download'?Buffer.from(await r.arrayBuffer()):await r.json();
      } finally {(samples[key]??=[]).push(performance.now()-t);}
    }
    try {
      const credentials={email:randomUUID()+'@example.test',password:'Test9-'+randomUUID()};
      await call('register','/auth/register',{...credentials,name:'Local reviewer',acceptedTerms:true,workspaceMode:'solo'});
      cookie='';
      await call('login','/auth/login',credentials);
      await call('workspace','/auth/me');
      const project=await call('create','/projects/personal',{idea:'An educational web application for students',requestId:randomUUID()});
      const root='/journeys/projects/'+project.id;
      const journey=await call('journey',root);
      const activityId=journey.summary.nextAction.activityId;
      await call('progress',root+'/records',{activityId,kind:'note',text:'Students lose their place when a device changes.',complete:true});
      assert.equal((await call('refresh',root)).stages[0].activities[0].state,'completed');
      const chat=await call('chat','/assistant/conversations',{projectId:project.id});
      await call('orbit','/assistant/conversations/'+chat.id+'/messages',{content:'What should I work on next?'});
      const {document}=await call('design','/designs',{title:'Screens',projectId:project.id,productId:null,format:'external'});
      const path='/designs/'+document.id;
      const bytes=Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n'+' '.repeat(262144)+'%%EOF');
      await call('upload',path+'/external',bytes,true);
      assert.equal((await call('read',path)).document.headRevision,2);
      assert.deepEqual(await call('download',path+'/revisions/2/original'),bytes);
    } catch(e){if(!errors++) console.error(String(e).slice(0,100));}
  }));
  clearInterval(timer);
  const seconds=(performance.now()-start)/1000;
  const all=Object.values(samples).flat();
  function stats(values){
    values.sort((a,b)=>a-b);
    return [0.5,0.95].map(p=>Math.round(values[Math.ceil(values.length*p)-1]));
  }
  console.log(JSON.stringify({cohort:index+1,users,errors,count:all.length,seconds:+seconds.toFixed(2),rps:+(all.length/seconds).toFixed(1),
    peak,before,after:await size(),overall:stats(all),ms:Object.fromEntries(Object.entries(samples).map(([k,v])=>[k,stats(v)]))}));
  failed+=errors;
  if(errors)break;
}
await db.end();
assert.equal(failed,0);
