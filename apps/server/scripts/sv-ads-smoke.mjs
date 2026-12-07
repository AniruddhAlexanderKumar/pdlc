// Run only against a disposable Postgres database with the sv_ads_check prefix.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';

const database = new URL(process.env.DATABASE_URL);
assert.ok(['localhost', '127.0.0.1'].includes(database.hostname) && /^\/sv_ads_check(?:_[a-z0-9]+)?$/.test(database.pathname));
const base = new URL(process.env.APP_URL);
assert.ok(['localhost', '127.0.0.1'].includes(base.hostname));
const { createApp } = await import('../src/app.ts');
const { migrateToLatest } = await import('../src/db/migrate.ts');
const { db } = await import('../src/db/index.ts');
const { sql } = await import('kysely');
const { loadAdEligibility, selectSponsoredCreative, recordAdEvent, purgeExpiredAdData } = await import('../src/services/ads/catalog.ts');

const server = createApp().listen(Number(base.port), '127.0.0.1');
await once(server, 'listening');
try {
  await migrateToLatest(() => {});
  function client() {
    let cookie;
    return async (method, path, body, expected) => {
      const response = await fetch(new URL('/api' + path, base), {
        method, headers: { origin: base.origin, 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body)
      });
      cookie = response.headers.get('set-cookie')?.split(';')[0] ?? cookie;
      const data = response.status === 204 ? undefined : await response.json();
      assert.equal(response.status, expected, `${method} ${path}: ${JSON.stringify(data)}`);
      return data;
    };
  }
  async function register(client, name) {
    return client('POST','/auth/register',{
      name, email: `ads-${randomUUID()}@example.test`, password: 'Synthetic-workspace-Password-721',
      workspaceName: name, workspaceMode: 'team', acceptedTerms: true
    },201);
  }
  const owner = client(), outsider = client(), admin = client();
  const ownerSession = await register(owner, 'Test supplier');
  await register(outsider, 'Other workspace');
  const adminSession = await register(admin, 'Test administrator');
  await sql`UPDATE public.users SET is_admin=true WHERE id=${adminSession.user.id}::uuid`.execute(db);
  const prefix = '/sv-ads';
  const control = () => admin('GET',prefix+'/admin/controls',undefined,200);
  assert.equal((await control()).controls.stopped,true);
  await owner('POST',prefix+'/register',{ businessName:'Synthetic supplier' },404);
  await owner('GET',prefix+'/advertiser/campaigns',undefined,404);
  await owner('GET',prefix+'/admin/review',undefined,403);
  await client()('GET',prefix+'/admin/controls',undefined,401);
  const landingBefore = await fetch(base);
  assert.equal(landingBefore.status, 200, 'Build the web app before running the smoke test');
  const baselineHtml = await landingBefore.text();

  process.env.SV_ADVERTISER_REGISTRATION_ENABLED = 'true';
  process.env.SV_ADVERTISER_DASHBOARD_ENABLED = 'true';
  process.env.SV_ADS_ENABLED = 'true';
  const ownerActor = { workspaceId: ownerSession.workspace.id, userId: ownerSession.user.id, isDemo: false };
  assert.equal(await loadAdEligibility(db, ownerActor), null);
  const context = { placement:'journey-stage', selectedCategories:{ industries:['Mycelial packaging'] },
    sessionImpressions:0, eligibility:{ audience:'verified-adult-business', excluded:false,
      contextualConsent:true, measurementConsent:true, expiresAt:new Date(Date.now()+60_000) } };
  assert.equal(await selectSponsoredCreative(db,context),null);
  await admin('PUT',prefix+'/admin/controls',{ stopped:false, restrictedCategories:[] },204);
  await admin('PUT',prefix+'/admin/placements/journey-stage',{ enabled:true,frequencyLimit:2 },204);
  assert.equal(await selectSponsoredCreative(db,context),null);
  assert.equal(await (await fetch(base)).text(), baselineHtml);
  const advertiser = await owner('POST',prefix+'/register',{ businessName:'Synthetic supplier' },201);
  const otherAdvertiser = await outsider('POST',prefix+'/register',{ businessName:'Other synthetic supplier' },201);
  await owner('GET',prefix+'/advertiser/campaigns',undefined,403);
  for (const id of [advertiser.id,otherAdvertiser.id]) await admin('PATCH',prefix+'/admin/advertisers/'+id,{ status:'approved' },204);
  const input = {
    name:'Test campaign', startsAt:new Date(Date.now()-3_600_000).toISOString(), endsAt:new Date(Date.now()+86_400_000).toISOString(),
    targeting:{ industries:['Mycelial packaging'] }, placements:['journey-stage'],
    creative:{ headline:'Synthetic product', description:'Synthetic only', destination:'https://example.test/' },
    budget:{ currency:'USD',ceilingMinor:500 }
  };
  await owner('POST',prefix+'/advertiser/campaigns',{...input,targeting:{...input.targeting,projectDescription:'Confidential'}},400);
  const campaign = await owner('POST',prefix+'/advertiser/campaigns',input,201);
  const path = prefix+'/advertiser/campaigns/'+campaign.id;
  assert.deepEqual(await outsider('GET',prefix+'/advertiser/campaigns',undefined,200),[]);
  await outsider('PUT',path,input,404);
  await outsider('PATCH',path,{ submit:true },404);
  await owner('PUT',path,{...input,name:'Updated test campaign'},204);
  await owner('PATCH',path,{ startsAt:input.startsAt,endsAt:input.endsAt },204);
  await owner('PATCH',path,{ submit:true },204);
  await owner('PUT',path,input,404);
  await owner('PATCH',path,{ submit:true },404);
  await admin('PATCH',prefix+'/admin/campaigns/'+campaign.id,{ decision:'approved',reason:'Reviewed synthetic fixture' },204);
  assert.equal((await selectSponsoredCreative(db,context)).campaignId,campaign.id);
  assert.equal(await selectSponsoredCreative(db,{...context,sessionImpressions:2}),null);
  assert.equal(await selectSponsoredCreative(db,{...context,eligibility:null}),null);
  await admin('PUT',prefix+'/admin/controls',{ stopped:false,restrictedCategories:['mycelial packaging'] },204);
  assert.equal(await selectSponsoredCreative(db,context),null);
  await admin('PUT',prefix+'/admin/controls',{ stopped:false,restrictedCategories:[] },204);

  const impression = { ...context, eventId:randomUUID(), campaignId:campaign.id, kind:'impression' };
  assert.equal(await recordAdEvent(db,impression),false);
  process.env.SV_AD_TRACKING_ENABLED = 'true';
  assert.equal(await recordAdEvent(db, {...impression,eligibility:{...context.eligibility,measurementConsent:false}}),false);
  assert.deepEqual((await Promise.all([recordAdEvent(db,impression),recordAdEvent(db,impression)])).sort(),[false,true]);
  const click = { ...impression, eventId: randomUUID(), kind: 'click', impressionId: impression.eventId };
  assert.equal(await recordAdEvent(db,{...click,impressionId:randomUUID()}),false);
  assert.equal(await recordAdEvent(db,click),true);
  assert.equal(await recordAdEvent(db,{...click,eventId:randomUUID()}),false);
  assert.deepEqual(await owner('GET',prefix+'/advertiser/performance',undefined,200),[]);
  for (let index = 0; index < 19; index++) {
    assert.equal(await recordAdEvent(db,{...impression,eventId:randomUUID()}),true);
  }
  await sql`UPDATE sv_ads.events SET occurred_at=now()-interval '2 days' WHERE campaign_id=${campaign.id}::uuid`.execute(db);
  const [dailyTotals] = await owner('GET',prefix+'/advertiser/performance',undefined,200);
  assert.equal(dailyTotals.total,20);
  assert.equal(dailyTotals.kind,'impression');
  assert.deepEqual(await outsider('GET',prefix+'/advertiser/performance',undefined,200),[]);
  await sql`UPDATE sv_ads.events SET occurred_at=now()-interval '31 days' WHERE campaign_id=${campaign.id}::uuid`.execute(db);
  await purgeExpiredAdData(db);
  const { rows: [remaining] } = await sql`SELECT count(*) AS total FROM sv_ads.events WHERE campaign_id=${campaign.id}::uuid`.execute(db);
  assert.equal(Number(remaining.total),0);
  await admin('PUT',prefix+'/admin/controls',{ stopped:true,restrictedCategories:[] },204);
  assert.equal(await selectSponsoredCreative(db,context),null);
  assert.equal(await recordAdEvent(db,{...impression,eventId:randomUUID()}),false);
  await sql`INSERT INTO sv_ads.eligibility
    (workspace_id,user_id,adult_business_verified,excluded,contextual_consent,expires_at)
    VALUES (${ownerActor.workspaceId}::uuid,${ownerActor.userId}::uuid,true,false,true,now()+interval '1 day')`.execute(db);
  assert.equal((await loadAdEligibility(db, ownerActor)).audience,'verified-adult-business');
  await owner('DELETE',prefix+'/consent',undefined,204);
  assert.equal(await loadAdEligibility(db, ownerActor),null);
  await owner('GET',prefix+'/advertiser/billing',undefined,404);
  await admin('GET',prefix+'/admin/traffic-review',undefined,200);
  await admin('PATCH',prefix+'/admin/advertisers/'+advertiser.id,{ status:'suspended' },204);
  await owner('GET',prefix+'/advertiser/campaigns',undefined,403);
  console.log('PASS SV Ads migration, disabled defaults, protected routes, tenant access, moderation, eligibility, empty delivery, measurement, retention and kill switch');
} finally {
  server.close();
  await db.destroy();
}
