// Separate processes verify the real startup parser without reading production settings.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
for (const [gate, approval, expected] of [
  [undefined,undefined,true], ['false',undefined,true], [undefined,'true',true],
  ['true','true',true], ['false','true',false]
]) {
  const env = {PATH:process.env.PATH,NODE_ENV:'production',DATABASE_URL:'postgres://localhost/disposable',
    ASSISTANT_OPERATOR_ENABLED:'true', CAD_NATIVE_EXPERIMENTAL:'true',
    FOUNDER_AUTH_EXPERIMENTAL:'true', FOUNDER_MANAGEMENT_EXPERIMENTAL:'true'};
  if(gate) env.PRE_LAUNCH_MODE=gate;
  if(approval) env.PUBLIC_RELEASE_AUTHORIZED=approval;
  const result=spawnSync(process.execPath,['--import','tsx','--input-type=module','-e',`
    import {config as c} from './src/config.ts';
    import {isOperatorEnabled} from './src/services/operator/safety.ts';
    console.log(JSON.stringify([c.PRE_LAUNCH_MODE,c.ASSISTANT_OPERATOR_ENABLED,isOperatorEnabled(),
      c.CAD_NATIVE_EXPERIMENTAL,c.FOUNDER_AUTH_EXPERIMENTAL,c.FOUNDER_MANAGEMENT_EXPERIMENTAL]));
  `],{cwd:fileURLToPath(new URL('../',import.meta.url)),env,encoding:'utf8'});
  assert.equal(result.status,0,result.stderr);
  assert.deepEqual(JSON.parse(result.stdout),[expected,false,false,false,false,false]);
}
console.log('PASS production gate and restricted capabilities');
