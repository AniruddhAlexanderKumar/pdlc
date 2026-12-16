// No outbound delivery. Bind a minimal test mail sink to loopback only.
import assert from 'node:assert/strict';
import pg from 'pg';
import {randomUUID} from 'node:crypto';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
const db=new URL(process.env.DATABASE_URL);
assert.equal(db.hostname,'127.0.0.1');
assert.match(db.pathname,/test/);
let delivery=false, message='';
// Age only the synthetic account's records, never the test server's clock.
async function expire(table, email) {
  const client=new pg.Client({connectionString:db.href});
  await client.connect();
  try {
    const aged=await client.query(`UPDATE ${pg.escapeIdentifier(table)} SET expires_at=now()-interval '1 minute'
      WHERE user_id=(SELECT id FROM users WHERE email=$1)`,[email]);
    assert(aged.rowCount>0);
  } finally {await client.end();}
}
const sink=createServer(socket=>{
  socket.setEncoding('utf8');
  socket.on('error',()=>{});
  socket.write('220 localhost\r\n');
  let buffer='',data=false;
  socket.on('data',chunk=>{
    buffer+=chunk;
    while(buffer.includes('\r\n')){
      const end=buffer.indexOf('\r\n'),line=buffer.slice(0,end);
      buffer=buffer.slice(end+2);
      if(data && line!=='.'){message+=line+'\n';continue;}
      if(line==='DATA'){data=true;message='';socket.write('354 send\r\n');continue;}
      if(line==='QUIT'){socket.end('221 bye\r\n');return;}
      data=false;
      socket.write(!delivery && line.startsWith('RCPT')?'550 unavailable\r\n':'250 OK\r\n');
    }
  });
});
sink.listen(0,'127.0.0.1');
await once(sink,'listening');
const origin='http://127.0.0.1:4491';
const account=()=>({email:randomUUID()+'@example.test',password:'Test9-'+randomUUID(),acceptedTerms:true,workspaceMode:'solo',name:'Mail check'});
const post=(path,body)=>fetch(origin+'/api/auth/'+path,{method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify(body)});
function token(){
  const value=message.replace(/=\n/g,'').match(/#([a-zA-Z0-9_-]+)/)?.[1];
  assert.ok(value);return value;
}
try{
  for(const configured of [false,true]){
    const child=spawn(process.execPath,['apps/server/dist/index.js'],{env:{PATH:process.env.PATH,PORT:'4491',
      NODE_ENV:'test',HOST:'127.0.0.1',APP_URL:origin,DATABASE_URL:db.href,MIGRATIONS_ON_STARTUP:'false',
      REQUIRE_EMAIL_VERIFICATION:'true',RESET_SMTP_HOST:configured?'127.0.0.1':'',RESET_SMTP_FROM:'test@example.test',
      RESET_SMTP_PORT:String(sink.address().port)},stdio:'ignore'});
    try{
      for(let i=0;i<100;i++){
        if(child.exitCode!==null)throw Error('Test server exited');
        if(await fetch(origin+'/api/health').then(r=>r.ok).catch(()=>false))break;
        await sleep(200);
      }
      // B1: registration always opens a workspace session — no verification gate.
      const first=account();
      const r=await post('register',first);
      assert.equal(r.headers.has('set-cookie'),true);
      if(!configured){
        // Without SMTP, account creation and sign-in must still work (email optional).
        assert.equal(r.status,201);
        assert.equal((await r.json()).emailDelivery,'not_required');
        assert.equal((await post('login',first)).status,200);
        continue;
      }
      assert.equal(r.status,201);
      assert.equal((await r.json()).emailDelivery,'failed');
      // A rejected verification mail never blocks access to the new account.
      assert.equal((await post('login',first)).status,200);
      delivery=true;
      // Fresh account while the sink accepts mail: token lifecycle coverage.
      const credentials=account();
      const happy=await post('register',credentials);
      assert.equal(happy.headers.has('set-cookie'),true);
      assert.equal(happy.status,201);
      assert.equal((await happy.json()).emailDelivery,'sent');
      const expired=token();
      await expire('email_verifications',credentials.email);
      assert.equal((await post('verify-email',{token:expired})).status,410);
      // An expired verification token never blocks sign-in either.
      const pendingLogin=await post('login',credentials);
      assert.equal(pendingLogin.status,200);
      const pendingCookie=pendingLogin.headers.get('set-cookie').split(';')[0];
      // Mint a fresh token through the resend endpoint for the single-use check.
      const resent=await fetch(origin+'/api/auth/verify-email/resend',{method:'POST',headers:{origin,cookie:pendingCookie}});
      assert.equal(resent.status,202);
      const verify={token:token()};
      const verified=await Promise.all([post('verify-email',verify),post('verify-email',verify)]);
      assert.deepEqual(verified.map(r=>r.status).sort(),[200,410]);
      const login=await post('login',credentials);
      assert.equal(login.status,200);
      const cookie=login.headers.get('set-cookie').split(';')[0];
      assert.equal((await post('forgot-password',{email:credentials.email})).status,202);
      const stale=token();
      await expire('password_resets',credentials.email);
      assert.equal((await post('reset',{token:stale,newPassword:'Unused9-'+randomUUID()})).status,410);
      assert.equal((await post('forgot-password',{email:credentials.email})).status,202);
      const reset={token:token(),newPassword:'New9-'+randomUUID()};
      const replies=await Promise.all([post('reset',reset),post('reset',reset)]);
      assert.deepEqual(replies.map(r=>r.status).sort(),[200,410]);
      assert.equal((await fetch(origin+'/api/auth/me',{headers:{cookie}})).status,401);
      assert.equal((await post('login',{...credentials,password:reset.newPassword})).status,200);
      const active=await post('login',{...credentials,password:reset.newPassword});
      assert.equal(active.status,200);
      const latest=active.headers.get('set-cookie').split(';')[0];
      await expire('sessions',credentials.email);
      assert.equal((await fetch(origin+'/api/auth/me',{headers:{cookie:latest}})).status,401);
      console.log('PASS absent transport keeps signup and login working, rejected mail never blocks access, single-use verification and reset, session revocation');
    }finally{if(child.exitCode===null){child.kill();await once(child,'exit');}}
  }
}finally{sink.close();}
