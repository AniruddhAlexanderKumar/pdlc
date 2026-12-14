// Local-only provider fallback and accounting fixture. Requires the compiled server.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
const db = new URL(process.env.DATABASE_URL);
assert(['localhost','127.0.0.1'].includes(db.hostname) && /test/.test(db.pathname));
const provider = createServer(async (req, res) => {
  if (req.url.startsWith('/first/')) return res.writeHead(401).end();
  let body = '';
  for await (const chunk of req) body += chunk;
  const invalid = body.includes('badusage');
  res.setHeader('Content-Type','application/json');
  res.end(JSON.stringify({
    choices: [{ message: { content: invalid ? 'Untrusted unaccounted answer' : 'test AI interpretation' } }],
    usage: { total_tokens: invalid ? -1 : 37, prompt_tokens: 30, completion_tokens: 7 }
  }));
});
provider.listen(0,'127.0.0.1');
await once(provider,'listening');
const origin = 'http://localhost:4087';
const providers = ['first','second'].map(name => ({
  name, model: 'controlled', baseUrl: 'http://127.0.0.1:' + provider.address().port + '/' + name
}));
const server = spawn(process.execPath, [new URL('../dist/index.js',import.meta.url).pathname], {
  env: { ...process.env, NODE_ENV: 'test', HOST: '127.0.0.1', PORT: '4087', APP_URL: origin,
    MIGRATIONS_ON_STARTUP: 'false', ASSISTANT_AI_ENABLED:'true', ASSISTANT_PROVIDERS: JSON.stringify(providers) },
  stdio: 'inherit'
});
try {
  for (let i=0;i<60;i++) {
    if (server.exitCode !== null) throw new Error('Test server exited');
    if ((await fetch(origin+'/api/health').catch(()=>null))?.ok) break;
    await delay(150);
  }
  assert.equal(server.exitCode,null);
  process.env.ASSISTANT_TEST_URL = origin;
  process.env.ASSISTANT_TEST_DB = db.href;
  await import('./assistant-smoke.mjs');
} finally {
  server.kill();
  provider.close();
}
