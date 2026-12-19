// Use a disposable local database and synthetic aggregates only.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';

const target = new URL(process.env.DATABASE_URL);
assert.ok(['localhost','127.0.0.1'].includes(target.hostname) && /^\/sv_intelligence_check(?:_[a-z0-9]+)?$/.test(target.pathname));
const base = new URL(process.env.APP_URL);
assert.ok(['localhost','127.0.0.1'].includes(base.hostname));
const { createApp } = await import('../src/app.ts');
const { db } = await import('../src/db/index.ts');
const { migrateToLatest } = await import('../src/db/migrate.ts');
const { sql } = await import('kysely');
await migrateToLatest(() => {});
const server = createApp().listen(Number(base.port),'127.0.0.1');
await once(server,'listening');
const root = '/intelligence';
try {
  function client() {
    let cookie;
    return {
      get cookie() { return cookie; },
      async call(method,path,expected,body,token) {
        const r = await fetch(new URL('/api'+path,base),{
          method,headers:{origin:base.origin,'content-type':'application/json',
            ...(cookie ? {cookie} : {}),...(token ? {authorization:'Bearer '+token} : {})},
          body:body === undefined ? undefined : JSON.stringify(body)
        });
        cookie = r.headers.get('set-cookie')?.split(';')[0] ?? cookie;
        const data = r.status === 204 ? undefined : r.headers.get('content-type')?.includes('application/json') ? await r.json() : await r.text();
        assert.equal(r.status,expected,`${method} ${path}: ${JSON.stringify(data)}`);
        return data;
      }
    };
  }
  async function account(name, isAdmin = false) {
    const session = client();
    const profile = await session.call('POST','/auth/register',201,{
      name,email:`intelligence-${randomUUID()}@example.test`,password:'Synthetic-Local-Test-721x!',workspaceName:name,acceptedTerms:true
    });
    if (isAdmin) await sql`UPDATE public.users SET is_admin=true WHERE id=${profile.user.id}::uuid`.execute(db);
    return session;
  }
  const viewer = await account('Ordinary owner');
  const editor = await account('Draft administrator',true);
  const reviewer = await account('Review administrator',true);
  const guest = client();
  await guest.call('GET',root+'/admin/operations',401);
  await viewer.call('GET',root+'/admin/operations',403);
  // The test target above is a disposable local database.
  await guest.call('GET',root+'/admin/pipeline',401);
  await viewer.call('GET',root+'/admin/pipeline',403);
  const marker = randomUUID();
  await sql`INSERT INTO access_requests (name,email,organization,role,industry,team_size,product_stage,goals,status,pricing_snapshot,proposed_pricing_snapshot)
    SELECT 'example','test@example.invalid',${marker},'lead','sample','small','idea','trial',state,
      '{"currency":"USD","effectiveMonthlyCents":1000}'::jsonb,
      '{"currency":"USD","effectiveMonthlyCents":2000}'::jsonb
    FROM (VALUES ('pending'),('declined'),('approved')) s(state)`.execute(db);
  const pipeline = await editor.call('GET',root+'/admin/pipeline',200);
  assert.equal(pipeline.monthly,2000);
  assert.equal(pipeline.priced,1);
  assert.equal(pipeline.declined,1);
  assert.ok(!JSON.stringify(pipeline).includes(marker));
  await sql`DELETE FROM access_requests WHERE organization=${marker}`.execute(db);
  const member = await viewer.call('GET','/auth/me',200);
  await sql`INSERT INTO analytics_events(event_type,event_name,user_id,page_path,created_at)
    SELECT 'page_view','page_view',${member.user.id}::uuid,'/projects/private-example/journey',now()-age*interval '24 hours'
    FROM (VALUES(0),(0),(35)) days(age)`.execute(db);
  await sql`INSERT INTO products(workspace_id,name,category,stage)
    VALUES (${member.workspace.id}::uuid,'private-example','private-example','Idea')`.execute(db);
  const ops = await editor.call('GET',root+'/admin/operations',200);
  assert.equal(ops.features.Journey,1);
  assert.equal(ops.retained,1);
  assert.ok(ops.categories['Other or custom'] >= 1);
  assert.ok(!JSON.stringify(ops).includes('private-example'));
  assert.equal(ops.trend.length,14);
  assert.ok(ops.accounts >= 3);
  assert.equal(ops.daily,ops.trend.at(-1).value);
  await guest.call('GET',root+'/admin/dashboard?section=market',401);
  await viewer.call('GET',root+'/admin/dashboard?section=market',403);
  await guest.call('GET',root+'/licensed/'+randomUUID(),404);
  const query = root+'/admin/dashboard?section=market';
  const endpoint = root+'/admin/datasets';
  assert.deepEqual((await editor.call('GET',query,200)).cells,[]);
  await editor.call('GET',query+'&industry=hardware&product=light',400);
  const sample = {
    scope:'operational',section:'market',metric:'materials',dimension:'category',cadence:'month',unit:'count',
    provenance:'approved-first-party-aggregate',cells:[
      { period:'2024-01-01',bucket:'polymers',value:37,eligibleUsers:40,independentBusinesses:12 },
      { period:'2024-02-01',bucket:'polymers',value:55,eligibleUsers:50,independentBusinesses:12 },
      { period:'2024-02-01',bucket:'metals',value:90,eligibleUsers:75,independentBusinesses:17 }
    ]
  };
  await editor.call('POST',endpoint,404,{...sample,scope:'commercial'});
  await editor.call('POST',endpoint,400,{...sample,cells:[{...sample.cells[0],eligibleUsers:29}]});
  await editor.call('POST',endpoint,400,{...sample,cells:[{...sample.cells[0],cadFile:'private'}]});
  const staged = await editor.call('POST',endpoint,201,sample);
  await editor.call('POST',endpoint+'/'+staged.id+'/approve',400);
  const draft = await reviewer.call('GET',endpoint+'/'+staged.id+'/review',200);
  assert.equal(draft.cells.length,3);
  assert.deepEqual((await editor.call('GET',query,200)).cells,[]);
  await reviewer.call('POST',endpoint+'/'+staged.id+'/approve',204);
  const fetched = await editor.call('GET',query+'&dimension=category&bucket=polymers&from=2024-02-01',200);
  assert.equal(fetched.cells.length,1);
  assert.equal(fetched.cells[0].value,60);
  assert.equal('eligibleUsers' in fetched.cells[0],false);
  const overlap = await editor.call('POST',endpoint,201,sample);
  await reviewer.call('POST',endpoint+'/'+overlap.id+'/approve',409);
  const alternate = await editor.call('POST',endpoint,201,{...sample,dimension:'industry',cells:[{...sample.cells[0],period:'2024-03-01'}]});
  await reviewer.call('POST',endpoint+'/'+alternate.id+'/approve',409);
  await editor.call('GET',endpoint+'/'+staged.id+'/export',404);
  process.env.SV_INTELLIGENCE_EXPORT_ENABLED='true';
  assert.match(await editor.call('GET',endpoint+'/'+staged.id+'/export',200),/polymers,60/);

  process.env.SV_INTELLIGENCE_COMMERCIAL_COLLECTION_ENABLED='true';
  const permission={notice:'category-analytics-v1',agree:true};
  await viewer.call('POST',root+'/permission',404,permission);
  await sql`CREATE TABLE sv_intelligence.verified_business_members(user_id uuid,workspace_id uuid,audience text,expires_at timestamptz,revoked_at timestamptz)`.execute(db);
  await sql`INSERT INTO sv_intelligence.verified_business_members SELECT
    ${member.user.id}::uuid AS user_id,${member.workspace.id}::uuid AS workspace_id,
    'verified-adult-business' AS audience, now()+interval '1 day' AS expires_at, NULL::timestamptz AS revoked_at`.execute(db);
  await viewer.call('POST',root+'/permission',204,permission);
  assert.ok((await viewer.call('GET',root+'/permission',200)).permission.expiresAt);
  await viewer.call('DELETE',root+'/permission',204);
  assert.equal((await viewer.call('GET',root+'/permission',200)).permission,null);
  await viewer.call('GET',root+'/admin/licensing',403);
  await guest.call('GET',root+'/admin/licensing',401);
  const commercial = await editor.call('POST',endpoint,201,{...sample,scope:'commercial'});
  await reviewer.call('POST',endpoint+'/'+commercial.id+'/approve',204);
  assert.equal((await reviewer.call('GET',query,200)).cells.length,3);
  process.env.SV_INTELLIGENCE_EXTERNAL_ACCESS_ENABLED='true';
  const licenseInput = {datasetId:commercial.id,organization:'Synthetic enterprise',termsReference:'synthetic-terms',
    purpose:'analytics',expiresAt:new Date(Date.now()+3600_000).toISOString()};
  await reviewer.call('POST',root+'/admin/licenses',404,licenseInput);
  process.env.SV_INTELLIGENCE_API_ENABLED='true';
  await reviewer.call('POST',root+'/admin/licenses',404,{...licenseInput,purpose:'ai-training'});
  const license = await reviewer.call('POST',root+'/admin/licenses',201,licenseInput);
  await guest.call('GET',root+'/licensed/'+staged.id,401,undefined,license.token);
  const release = await guest.call('GET',root+'/licensed/'+commercial.id,200,undefined,license.token);
  assert.equal(release.cells.length,3);
  assert.equal('actor_id' in release.cells[0],false);
  await reviewer.call('DELETE',root+'/admin/licenses/'+license.id,204);
  await guest.call('GET',root+'/licensed/'+commercial.id,401,undefined,license.token);
  const { rows: [history] } = await sql`SELECT count(*) AS total FROM sv_intelligence.audit WHERE dataset_id=${commercial.id}::uuid`.execute(db);
  assert.equal(history.total,5);
  const paid={...licenseInput,receipt:{reference:'verified-invoice-123',usdCents:50000}};
  const paidLicense=await reviewer.call('POST',root+'/admin/licenses',201,paid);
  await reviewer.call('POST',root+'/admin/licenses',400,paid);
  const catalog=await reviewer.call('GET',root+'/admin/licensing',200);
  assert.equal(catalog.licenses.length,2);
  assert.equal(catalog.licenses.find(l=>l.id===paidLicense.id).usd_cents,50000);
  assert.ok(!JSON.stringify(catalog).includes(paidLicense.token));
  await guest.call('GET',root+'/licensed/'+commercial.id,200,undefined,paidLicense.token);
  await reviewer.call('DELETE',root+'/admin/catalog/'+commercial.id,204);
  await reviewer.call('POST',root+'/admin/licenses',404,licenseInput);
  await guest.call('GET',root+'/licensed/'+commercial.id,401,undefined,paidLicense.token);
  await viewer.call('GET',root+'/admin/access-audit',403);
  assert.ok((await reviewer.call('GET',root+'/admin/access-audit',200))
    .some(entry => entry.license_id === license.id && entry.action === 'licensed-read'));

  if (process.env.SVI_BROWSER === 'true') {
    const { chromium } = await import('playwright-core');
    const browser = await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']});
    try {
      const page = await browser.newPage({viewport:{width:390,height:844}});
      const errors = [];
      page.on('pageerror',error => errors.push(error.message));
      const session = editor.cookie;
      const separator = session.indexOf('=');
      await page.context().addCookies([{name:session.slice(0,separator),value:session.slice(separator+1),url:base.origin}]);
      await page.goto(new URL('/intelligence',base).href);
      await page.getByRole('heading',{name:'SV Intelligence'}).waitFor();
      await page.getByRole('heading',{name:'Live operations'}).waitFor();
      await page.getByRole('button',{name:'Refresh activity'}).click();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      const openView = name => page.getByRole('link',{name,exact:true}).click();
      await openView('Users');
      await page.getByLabel('Search accounts').fill('Ordinary owner');
      await page.getByText('1 of 3 accounts').waitFor();
      await page.getByText('Ordinary owner',{exact:false}).first().click();
      await openView('Products');
      await page.getByRole('heading',{name:'Products and sourcing'}).waitFor();
      await openView('Revenue');
      await page.getByRole('heading',{name:'Subscription opportunities'}).waitFor();
      await page.getByRole('slider').fill('50');
      await page.getByText('Assumed share of quoted value won · 50%').waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await openView('Licensing');
      await page.getByRole('heading',{name:'Data licensing'}).waitFor();
      await page.getByText('Withdrawn',{exact:true}).waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await openView('Reports');
      await page.getByText('Insufficient approved data for these filters.').waitFor();
      await page.getByRole('button',{name:'Market Intelligence',exact:true}).click();
      await page.getByLabel('Metric').selectOption('materials');
      await page.getByRole('heading',{name:'Group activity heatmap'}).waitFor();
      await page.getByLabel('Group').selectOption('polymers');
      await page.getByRole('button',{name:'2024-01-01: 40'}).click();
      await page.getByText('2024-01-01 · 40',{exact:true}).waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      // Exercise actual administrator data and controls under the existing test identity.
      for (const route of ['/admin','/analytics','/admin/assistant']) {
        const assistant = route === '/admin/assistant';
        const endpoint = assistant ? '/api/assistant-admin/usage/stats' : '/api/admin/overview';
        const loaded = page.waitForResponse(response => response.url().endsWith(endpoint));
        await page.goto(new URL(route,base).href);
        assert.equal((await loaded).status(),200);
        const refresh = page.getByRole('button',{name:assistant ? 'Refresh stats' : 'Refresh admin records'});
        await refresh.waitFor();
        const updated = page.waitForResponse(response => response.url().endsWith(endpoint));
        await refresh.click();
        assert.equal((await updated).status(),200);
        for (const width of [340,390,768,1280]) {
          await page.setViewportSize({width,height:844});
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),route+' at '+width);
        }
        await page.setViewportSize({width:390,height:844});
      }
      assert.deepEqual(errors,[]);
    } finally { await browser.close(); }
  }
  // Local-only fixtures for the trusted eligibility source and the previous reporting month.
  await reviewer.call('POST',root+'/admin/category-drafts',404,{reviewed:true});
  await sql`CREATE TABLE sv_intelligence.eligible_product_creators(
    user_id uuid,workspace_id uuid,product_id uuid,business_id int,audience text,
    commercial_consent boolean,granted_at timestamptz,expires_at timestamptz,revoked_at timestamptz)`.execute(db);
  await sql`WITH people AS (
    INSERT INTO users (name,email,password_hash)
    SELECT 'Fixture', 'pilot-'||n||'@example.invalid','!' FROM generate_series(1,30) n RETURNING id
  ), projects_new AS (
    INSERT INTO projects(workspace_id,project_key,name,created_by)
    SELECT ${member.workspace.id}::uuid,'PX'||row_number() over(), 'Sample',id FROM people
    RETURNING id,workspace_id,created_by
  ), items AS (
    INSERT INTO products(workspace_id,project_id,created_by,name,category,stage,created_at)
    SELECT workspace_id,id,created_by,'Sample','Software or application','Idea',
      (date_trunc('month',now() at time zone 'UTC')-interval '5 days') at time zone 'UTC' FROM projects_new
    RETURNING id,workspace_id,created_by
  ) INSERT INTO sv_intelligence.eligible_product_creators
    SELECT created_by,workspace_id,id,row_number() over()::int,'verified-adult-business',true,
      now()-interval '60 days',now()+interval '30 days',null FROM items`.execute(db);
  await sql`INSERT INTO sv_intelligence.verified_business_members
    SELECT user_id,workspace_id,audience,expires_at,revoked_at FROM sv_intelligence.eligible_product_creators`.execute(db);
  await reviewer.call('POST',root+'/admin/category-drafts',400,{reviewed:true});
  await sql`INSERT INTO sv_intelligence.category_permissions(user_id,workspace_id,granted_at)
    SELECT user_id,workspace_id,granted_at FROM sv_intelligence.eligible_product_creators`.execute(db);
  const pilot=await editor.call('POST',root+'/admin/category-drafts',201,{reviewed:true});
  await sql`UPDATE sv_intelligence.eligible_product_creators SET revoked_at=now() WHERE business_id=1`.execute(db);
  await reviewer.call('POST',endpoint+'/'+pilot.id+'/approve',400);
  await sql`UPDATE sv_intelligence.eligible_product_creators SET revoked_at=null WHERE business_id=1`.execute(db);
  await reviewer.call('POST',endpoint+'/'+pilot.id+'/approve',204);
  await reviewer.call('POST',root+'/admin/licenses',400,{...licenseInput,datasetId:pilot.id});
  await reviewer.call('POST',root+'/admin/licenses',201,{...licenseInput,datasetId:pilot.id,receipt:{reference:'pilot-test',usdCents:1000}});
  process.env.SV_INTELLIGENCE_ENABLED='false';
  await reviewer.call('GET',query,404);
  console.log('PASS SV Intelligence migration, admin access, approved aggregates, suppression, fixed breakdowns, exports, isolation, licenses and audit');
} finally {
  server.close();
  await db.destroy();
}
