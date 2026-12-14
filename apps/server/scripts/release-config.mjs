// Separate processes verify the real startup parser without reading production settings.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
for (const [gate, approval, expected, secure=true] of [
  [undefined,undefined,true], ['false',undefined,true], [undefined,'true',true],
  ['true','true',true], ['false','true',false], ['false','true',true,false]
]) {
  const env = {PATH:process.env.PATH,APP_URL:secure?'https://example.test':'http://example.test',NODE_ENV:'production',DATABASE_URL:'postgres://localhost/disposable',
    ASSISTANT_OPERATOR_ENABLED:'true', CAD_NATIVE_EXPERIMENTAL:'true',
    FOUNDER_AUTH_EXPERIMENTAL:'true', FOUNDER_MANAGEMENT_EXPERIMENTAL:'true'};
  if(gate) env.PRE_LAUNCH_MODE=gate;
  if(approval) env.PUBLIC_RELEASE_AUTHORIZED=approval;
  const result=spawnSync(process.execPath,['--import','tsx','--input-type=module','-e',`
    import {config as c} from './src/config.ts';
    import {isOperatorEnabled} from './src/services/operator/safety.ts';
    import {verifyOrigin} from './src/auth/session.ts';
    import assert from 'node:assert/strict';
    for(const origin of [c.appOrigin,'https://other.test',c.appOrigin+':9001']){
      verifyOrigin({method:'POST',get:k=>k==='origin'?origin:null},{},err=>assert.equal(!err,origin===c.appOrigin));
    }
    if(!c.PRE_LAUNCH_MODE){
      const {getAvailableToolDefinitions,inspectToolCall}=await import('./src/services/operator/registry.ts');
      for(const isAdmin of [false,true]){
        const actor={workspaceId:'fixture',userId:'fixture',isAdmin};
        const {descriptors}=await getAvailableToolDefinitions(actor,'workspace','autonomous','fixture');
        assert.ok(descriptors.some(d=>d.scope==='project_workspace'));
        assert.ok(!descriptors.some(d=>['admin_server','project_dev'].includes(d.scope)));
        for(const name of ['fs_list','project_run_command']){
          const plan=await inspectToolCall(name,{},'autonomous',actor,'workspace','fixture');
          assert.ok(plan.blockedByPolicy);
        }
      }
    }
    console.log(JSON.stringify([c.PRE_LAUNCH_MODE,c.ASSISTANT_OPERATOR_ENABLED,isOperatorEnabled(),
      c.CAD_NATIVE_EXPERIMENTAL,c.FOUNDER_AUTH_EXPERIMENTAL,c.FOUNDER_MANAGEMENT_EXPERIMENTAL]));
  `],{cwd:fileURLToPath(new URL('../',import.meta.url)),env,encoding:'utf8'});
  assert.equal(result.status,0,result.stderr);
  assert.deepEqual(JSON.parse(result.stdout),[expected,false,false,false,false,false]);
}
console.log('PASS production gate and restricted capabilities');
