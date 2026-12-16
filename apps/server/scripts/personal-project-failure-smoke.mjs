// Requires a migrated disposable PostgreSQL database and npm run build.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';

const database = new URL(process.env.DATABASE_URL);
assert(['localhost', '127.0.0.1'].includes(database.hostname), 'Use disposable local PostgreSQL');
assert(/test|phase1|personal/.test(database.pathname), 'Use a named test database');
const db = new pg.Client({ connectionString: database.href });
await db.connect();
const marker = 'Transient personal workspace fixture';
let providerMode = 'valid';
let calls = 0;
const provider = createServer(async (req, res) => {
  if (req.url !== '/v1/chat/completions') return res.writeHead(404).end();
  let body = '';
  for await (const chunk of req) body += chunk;
  const profile = JSON.parse(JSON.parse(body).messages[1].content).profile;
  assert(profile.idea, 'The configured adapter should pass the actual description');
  calls++;
  if (providerMode === 'unavailable') return res.writeHead(503, { 'Retry-After': '5' }).end();
  if (providerMode === 'slow') await delay(200);
  if (providerMode === 'limited') return res.writeHead(429, { 'Retry-After': '5' }).end();
  if (providerMode === 'timeout') return;
  const response = providerMode === 'oversized' ? ' '.repeat(35000) + '{"name":"Too large"}'
    : providerMode === 'missing' ? '{"guidance":[{"key":"discover-work"}]}'
    : providerMode === 'cycle' ? '{"stages":[{"key":"a","dependencies":["a"]}]}'
    : providerMode === 'invalid' ? '{broken' : JSON.stringify({
    name: 'Accessible reading hub',
    objective: 'Exchange class reading lists with classmates.',
    statedRequirements: ['It must share course lists', 'invented requirement'],
    assumptions: ['Students can use a shared link.']
  });
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify({ choices: [{ message: { content: response } }] }));
});
provider.listen(0, '127.0.0.1');
await once(provider, 'listening');
const origin = 'http://127.0.0.1:4019';
const child = spawn(process.execPath, [new URL('../dist/index.js', import.meta.url).pathname], {
  env: {
    ...process.env, NODE_ENV: 'test', HOST: '127.0.0.1', PORT: '4019', APP_URL: origin,
    PRE_LAUNCH_MODE: 'false', MIGRATIONS_ON_STARTUP: 'false', ASSISTANT_AI_ENABLED: 'true',
    AI_BASE_URL: `http://127.0.0.1:${provider.address().port}/v1`, AI_TIMEOUT_MS: '500'
  },
  stdio: ['ignore', 'inherit', 'inherit']
});
const exited = once(child, 'exit');
let installedFault = false;
let cookie = '';
async function api(path, data) {
  return fetch(origin + '/api' + path, {
    method: data ? 'POST' : 'GET', headers: { origin, cookie, 'Content-Type': 'application/json' },
    body: data && JSON.stringify(data)
  });
}

try {
  let ready = false;
  for (let i = 0; i < 30 && !ready && child.exitCode === null; i++) {
    ready = (await api('/health').catch(() => null))?.ok ?? false;
    if (!ready) await delay(200);
  }
  assert(ready, 'Bundled application is healthy');
  const registration = await api('/auth/register', {
    name: 'New product fixture', email: `phase1-${randomUUID()}@example.test`,
    password: `Test-9${randomUUID()}`, workspaceMode: 'solo', acceptedTerms: true
  });
  assert.equal(registration.status, 201);
  cookie = registration.headers.get('set-cookie').split(';')[0];

  const create = (idea) => api('/projects/personal', { idea, requestId: randomUUID() });
  const valid = await create('An educational website. It must share course lists.');
  assert.equal(valid.status, 201);
  const personalized = await valid.json();
  assert.equal(personalized.source, 'ai');
  assert.equal(personalized.name, 'Accessible reading hub');
  const profile = (await (await api(`/journeys/projects/${personalized.id}`)).json()).journey.adaptiveProfile;
  assert.deepEqual(profile.statedRequirements, ['It must share course lists']);
  assert(profile.assumptions.includes('Students can use a shared link.'));
  // Exercise the additional upstream errors on a separate account to respect the creation limit.
  const originalCookie = cookie;
  const second = await api('/auth/register', {
    name: 'Provider errors', email: `phase2-${randomUUID()}@example.test`,
    password: `Test-9${randomUUID()}`, workspaceMode: 'solo', acceptedTerms: true
  });
  assert.equal(second.status, 201);
  cookie = second.headers.get('set-cookie').split(';')[0];
  for (const mode of ['invalid', 'unavailable', 'timeout', 'limited', 'oversized', 'missing', 'cycle']) {
    providerMode = mode;
    const result = await create(`A classroom reading website. Test ${mode}.`);
    assert.equal(result.status, 201, mode);
    assert.equal((await result.json()).source, 'template', mode);
  }
  cookie = originalCookie;
  assert.equal(calls, 8);
  for (let i = 0; i < 3; i++) assert.equal((await api(`/journeys/projects/${personalized.id}`)).status, 200);
  assert.equal(calls, 8, 'Reads must not regenerate the plan');

  providerMode = 'slow';
  const retry = { idea: 'A shared book index for students.', requestId: randomUUID() };
  const duplicate = await Promise.all([api('/projects/personal', retry), api('/projects/personal', retry)]);
  assert.deepEqual(duplicate.map(response => response.status), [201, 201]);
  assert.equal((await duplicate[0].json()).id, (await duplicate[1].json()).id);
  assert.equal(calls, 9, 'Overlapping identical retries should share a single provider call');

  const createdChat = await api('/assistant/conversations', { projectId: personalized.id });
  assert.equal(createdChat.status, 201);
  const chat = await createdChat.json();
  await db.query("UPDATE assistant_conversations SET title = 'Unverified legacy title' WHERE id = $1", [chat.id]);
  await db.query("INSERT INTO assistant_messages (conversation_id, role, content) VALUES ($1, 'user', 'Legacy message without project evidence')", [chat.id]);
  assert.deepEqual(await (await api(`/assistant/conversations?projectId=${personalized.id}`)).json(), []);
  assert.equal((await api(`/assistant/conversations/${chat.id}?projectId=${personalized.id}`)).status, 404);
  const legacyChat = await (await api(`/assistant/conversations/${chat.id}`)).json();
  assert(legacyChat.messages.some(message => message.content === 'Legacy message without project evidence'));

  // Reject the last linked row after the project and Journey have already been built.
  await db.query(`
    CREATE FUNCTION phase1_smoke_reject_product() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.description = 'Transient personal workspace fixture' THEN
        RAISE EXCEPTION 'Deliberate test failure';
      END IF;
      RETURN NEW;
    END;
    $$;
    CREATE TRIGGER phase1_smoke_reject_product BEFORE INSERT ON products
      FOR EACH ROW EXECUTE FUNCTION phase1_smoke_reject_product();
  `);
  installedFault = true;
  const request = { idea: marker, requestId: randomUUID() };
  providerMode = 'invalid';
  const failed = await api('/projects/personal', request);
  assert.equal(failed.status, 500);
  const afterFailure = await db.query('SELECT id FROM projects WHERE initialization_key = $1', [request.requestId]);
  assert.equal(afterFailure.rowCount, 0);
  await db.query('DROP TRIGGER phase1_smoke_reject_product ON products; DROP FUNCTION phase1_smoke_reject_product()');
  installedFault = false;
  const retried = await api('/projects/personal', request);
  assert.equal(retried.status, 201);
  const saved = await retried.json();
  assert(saved.productId);
  const repeated = await api('/projects/personal', request);
  assert.equal((await repeated.json()).id, saved.id);

  const race = { idea: 'Build a library catalogue app.', requestId: randomUUID() };
  const results = await Promise.all([
    api('/projects/personal', race),
    api('/projects/personal', { ...race, idea: 'Build a shoe repair kit.' })
  ]);
  assert.deepEqual(results.map(response => response.status).sort(), [201, 409]);
  const rows = await db.query('SELECT id FROM projects WHERE initialization_key = $1', [race.requestId]);
  assert.equal(rows.rowCount, 1);
  console.log('PASS controlled provider personalization, invalid output, provider outage, timeout, scoped legacy chat isolation, transaction rollback, retry and conflicting concurrent requests');
} finally {
  if (installedFault) await db.query('DROP TRIGGER phase1_smoke_reject_product ON products; DROP FUNCTION phase1_smoke_reject_product()');
  child.kill();
  await exited;
  provider.closeAllConnections();
  provider.close();
  await db.end();
}
