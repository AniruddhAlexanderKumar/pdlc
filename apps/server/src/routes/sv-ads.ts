import { Router } from 'express';
import { sql } from 'kysely';
import { z } from 'zod';
import { auth, requireAdmin, requireRole } from '../auth/session.js';
import { db, type Db } from '../db/index.js';
import { badRequest, conflict, forbidden, notFound, parse, route, uuid } from '../lib/http.js';
import { param } from './util.js';
import { adEnabled, adsFlags, placementSchema, targetingSchema, taxonomyTerms } from '../services/ads/policy.js';
import { purgeExpiredAdData } from '../services/ads/catalog.js';

export const adsRouter = Router();
const dashboard = Router();
const administration = Router();
const text = (length: number) => z.string().trim().min(1).max(length);
const https = z.url({ protocol: /^https$/ }).max(2048).refine(value => {
  const url = new URL(value);
  return !url.username && !url.password;
});
const money = z.number().int().min(0).max(2_000_000_000);
const currency = z.string().regex(/^[A-Z]{3}$/);
const campaignInput = z.object({
  name: text(120), startsAt: z.iso.datetime({ offset: true }), endsAt: z.iso.datetime({ offset: true }),
  targeting: targetingSchema, placements: z.array(placementSchema).min(1).max(6),
  creative: z.object({ headline: text(100), description: text(240), destination: https }).strict(),
  budget: z.object({ currency, ceilingMinor: money.min(1) }).strict()
}).strict().refine(data => new Date(data.startsAt) < new Date(data.endsAt), 'The campaign must end after it starts.');

async function saveDraftDetails(trx: Db, campaignId: string, data: z.infer<typeof campaignInput>, actorId: string, action: string) {
  await sql`
    INSERT INTO sv_ads.creatives (campaign_id,headline,description,destination)
    VALUES (${campaignId}::uuid,${data.creative.headline},${data.creative.description},${data.creative.destination})
    ON CONFLICT (campaign_id) DO UPDATE SET headline=excluded.headline,description=excluded.description,destination=excluded.destination
  `.execute(trx);
  await sql`
    INSERT INTO sv_ads.budgets (campaign_id,currency,ceiling_minor)
    VALUES (${campaignId}::uuid,${data.budget.currency},${data.budget.ceilingMinor})
    ON CONFLICT (campaign_id) DO UPDATE SET currency=excluded.currency,ceiling_minor=excluded.ceiling_minor,pricing_id=NULL
  `.execute(trx);
  await sql`DELETE FROM sv_ads.campaign_placements WHERE campaign_id=${campaignId}::uuid`.execute(trx);
  await sql`INSERT INTO sv_ads.campaign_placements SELECT ${campaignId}::uuid,unnest(${[...new Set(data.placements)]}::text[])`.execute(trx);
  await sql`INSERT INTO sv_ads.audit (actor_id,action,subject) VALUES (${actorId}::uuid,${action},${campaignId})`.execute(trx);
}

const requireFlag = (flag: keyof typeof adsFlags) => route(async (_req, _res, next) => {
  if (!adEnabled(flag)) throw notFound('Advertising');
  next();
});

adsRouter.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
adsRouter.delete('/consent', route(async (req, res) => {
  const actor = auth(req);
  await sql`DELETE FROM sv_ads.eligibility WHERE workspace_id=${actor.workspaceId}::uuid AND user_id=${actor.userId}::uuid`.execute(db);
  res.status(204).end();
}));
adsRouter.post('/register', requireFlag('SV_ADVERTISER_REGISTRATION_ENABLED'), requireRole('owner'), route(async (req, res) => {
  const actor = auth(req);
  const { businessName } = parse(z.object({ businessName: text(120) }).strict(), req.body);
  const { rows: [account] } = await sql<{ id: string }>`
    WITH registered AS (
      INSERT INTO sv_ads.advertisers (workspace_id,business_name) VALUES (${actor.workspaceId}::uuid,${businessName})
      ON CONFLICT (workspace_id) DO NOTHING RETURNING id
    ), audit AS (
      INSERT INTO sv_ads.audit (actor_id,action,subject) SELECT ${actor.userId}::uuid,'advertiser.registered',id::text FROM registered
    ) SELECT id FROM registered
  `.execute(db);
  if (!account) throw conflict('An advertiser account already exists for this workspace.');
  res.status(201).json(account);
}));

adsRouter.use('/advertiser', requireFlag('SV_ADVERTISER_DASHBOARD_ENABLED'), requireRole('owner', 'admin'), dashboard);
async function advertiser(workspaceId: string) {
  const { rows: [account] } = await sql<{ id: string }>`
    SELECT id FROM sv_ads.advertisers WHERE workspace_id=${workspaceId}::uuid AND status='approved'
  `.execute(db);
  if (!account) throw forbidden('An approved advertiser account is required.');
  return account.id;
}

dashboard.get('/campaigns', route(async (req, res) => {
  const id = await advertiser(auth(req).workspaceId);
  const { rows } = await sql`
    SELECT c.id,c.name,c.status,c.starts_at,c.ends_at,c.targeting,x.headline,x.description,x.destination,
      b.currency,b.ceiling_minor,ARRAY(SELECT placement_key FROM sv_ads.campaign_placements WHERE campaign_id=c.id ORDER BY placement_key) AS placements
    FROM sv_ads.campaigns c JOIN sv_ads.creatives x ON x.campaign_id=c.id JOIN sv_ads.budgets b ON b.campaign_id=c.id
    WHERE c.advertiser_id=${id}::uuid ORDER BY c.created_at DESC LIMIT 100
  `.execute(db);
  res.json(rows);
}));

dashboard.put('/supplier', route(async (req, res) => {
  const actor = auth(req);
  const id = await advertiser(actor.workspaceId);
  const data = parse(z.object({ website: https.nullable(), categories: taxonomyTerms }).strict(), req.body);
  await sql`
    WITH saved AS (
      INSERT INTO sv_ads.supplier_profiles (advertiser_id,public_website,categories)
      VALUES (${id}::uuid,${data.website},${data.categories}::text[])
      ON CONFLICT (advertiser_id) DO UPDATE SET public_website=excluded.public_website,categories=excluded.categories RETURNING advertiser_id
    ) INSERT INTO sv_ads.audit (actor_id,action,subject) SELECT ${actor.userId}::uuid,'supplier.saved',advertiser_id::text FROM saved
  `.execute(db);
  res.status(204).end();
}));

dashboard.post('/campaigns', route(async (req, res) => {
  const actor = auth(req);
  const id = await advertiser(actor.workspaceId);
  const data = parse(campaignInput, req.body);
  const campaign = await db.transaction().execute(async trx => {
    const { rows: [campaign] } = await sql<{ id: string }>`
      INSERT INTO sv_ads.campaigns (advertiser_id,name,starts_at,ends_at,targeting)
      SELECT id,${data.name},${data.startsAt}::timestamptz,${data.endsAt}::timestamptz,${JSON.stringify(data.targeting)}::jsonb
      FROM sv_ads.advertisers WHERE id=${id}::uuid AND status='approved' FOR SHARE RETURNING id
    `.execute(trx);
    if (!campaign) throw forbidden();
    await saveDraftDetails(trx, campaign.id, data, actor.userId, 'campaign.created');
    return campaign;
  });
  res.status(201).json(campaign);
}));

dashboard.put('/campaigns/:id', route(async (req, res) => {
  const actor = auth(req);
  const account = await advertiser(actor.workspaceId);
  const id = parse(uuid, param(req, 'id'));
  const data = parse(campaignInput, req.body);
  await db.transaction().execute(async trx => {
    const updated = await sql`
      UPDATE sv_ads.campaigns SET name=${data.name},starts_at=${data.startsAt}::timestamptz,
        ends_at=${data.endsAt}::timestamptz,targeting=${JSON.stringify(data.targeting)}::jsonb
      WHERE id=${id}::uuid AND advertiser_id=${account}::uuid AND status='draft'
    `.execute(trx);
    if (!updated.numAffectedRows) throw notFound('Draft campaign');
    await saveDraftDetails(trx, id, data, actor.userId, 'campaign.updated');
  });
  res.status(204).end();
}));

dashboard.patch('/campaigns/:id', route(async (req, res) => {
  const actor = auth(req);
  const account = await advertiser(actor.workspaceId);
  const id = parse(uuid, param(req, 'id'));
  const data = parse(z.union([
    z.object({ submit: z.literal(true) }).strict(),
    z.object({ startsAt: z.iso.datetime({ offset: true }), endsAt: z.iso.datetime({ offset: true }) }).strict()
  ]), req.body);
  if ('startsAt' in data && new Date(data.startsAt) >= new Date(data.endsAt)) throw badRequest('The campaign must end after it starts.');
  const result = await sql`
    WITH changed AS (
      UPDATE sv_ads.campaigns SET ${'submit' in data ? sql`status='submitted'` :
        sql`starts_at=${data.startsAt}::timestamptz,ends_at=${data.endsAt}::timestamptz`}
      WHERE id=${id}::uuid AND advertiser_id=${account}::uuid AND status='draft' RETURNING id
    ) INSERT INTO sv_ads.audit (actor_id,action,subject)
      SELECT ${actor.userId}::uuid,${'submit' in data ? 'campaign.submitted' : 'campaign.rescheduled'},id::text FROM changed
  `.execute(db);
  if (!result.numAffectedRows) throw notFound('Draft campaign');
  res.status(204).end();
}));

dashboard.get('/performance', requireFlag('SV_AD_TRACKING_ENABLED'), route(async (req, res) => {
  const account = await advertiser(auth(req).workspaceId);
  const { rows } = await sql`
    SELECT p.* FROM sv_ads.performance p JOIN sv_ads.campaigns c ON c.id=p.campaign_id
    WHERE c.advertiser_id=${account}::uuid AND p.day >= (now() AT TIME ZONE 'UTC')::date-30 ORDER BY p.day DESC LIMIT 1000
  `.execute(db);
  res.json(rows);
}));
dashboard.get('/billing', requireFlag('SV_AD_BILLING_ENABLED'), route(async (req, res) => {
  const account = await advertiser(auth(req).workspaceId);
  const { rows } = await sql`
    SELECT b.id,b.campaign_id,b.amount_minor,p.currency,p.model,b.created_at FROM sv_ads.billing_records b
    JOIN sv_ads.campaigns c ON c.id=b.campaign_id JOIN sv_ads.pricing p ON p.id=b.pricing_id
    WHERE c.advertiser_id=${account}::uuid ORDER BY b.created_at DESC LIMIT 100
  `.execute(db);
  res.json(rows);
}));

adsRouter.use('/admin', requireAdmin, administration);
administration.get('/controls', route(async (_req, res) => {
  const [controls, placements] = await Promise.all([
    sql`SELECT stopped,restricted_categories FROM sv_ads.controls`.execute(db),
    sql`SELECT * FROM sv_ads.placements ORDER BY key`.execute(db)
  ]);
  res.json({ flags: Object.fromEntries(Object.keys(adsFlags).map(flag => [flag, adEnabled(flag as keyof typeof adsFlags)])),
    controls: controls.rows[0], placements: placements.rows });
}));
administration.put('/controls', route(async (req, res) => {
  const data = parse(z.object({ stopped: z.boolean(), restrictedCategories: taxonomyTerms }).strict(), req.body);
  await sql`
    WITH changed AS (UPDATE sv_ads.controls SET stopped=${data.stopped}, restricted_categories=${data.restrictedCategories}::text[] RETURNING id)
    INSERT INTO sv_ads.audit (actor_id,action,subject) SELECT ${auth(req).userId}::uuid,${data.stopped ? 'delivery.stopped' : 'delivery.enabled'},'global' FROM changed
  `.execute(db);
  res.status(204).end();
}));
administration.put('/placements/:key', route(async (req, res) => {
  const key = parse(placementSchema, param(req, 'key'));
  const data = parse(z.object({ enabled: z.boolean(), frequencyLimit: z.number().int().min(1).max(20) }).strict(), req.body);
  await sql`
    WITH changed AS (UPDATE sv_ads.placements SET enabled=${data.enabled},frequency_limit=${data.frequencyLimit} WHERE key=${key} RETURNING key)
    INSERT INTO sv_ads.audit (actor_id,action,subject) SELECT ${auth(req).userId}::uuid,'placement.configured',key FROM changed
  `.execute(db);
  res.status(204).end();
}));
administration.get('/review', route(async (_req, res) => {
  const [advertisers, campaigns] = await Promise.all([
    sql`SELECT id,business_name,status FROM sv_ads.advertisers ORDER BY id LIMIT 100`.execute(db),
    sql`SELECT c.id,c.advertiser_id,c.status,c.name,c.targeting,x.headline,x.description,x.destination
      FROM sv_ads.campaigns c JOIN sv_ads.creatives x ON x.campaign_id=c.id
      WHERE c.status IN ('submitted','approved','suspended') ORDER BY c.created_at DESC LIMIT 100`.execute(db)
  ]);
  res.json({ advertisers: advertisers.rows, campaigns: campaigns.rows });
}));
administration.patch('/advertisers/:id', route(async (req, res) => {
  const id = parse(uuid, param(req, 'id'));
  const { status } = parse(z.object({ status: z.enum(['approved','suspended']) }).strict(), req.body);
  const changed = await sql`
    WITH changed AS (UPDATE sv_ads.advertisers SET status=${status} WHERE id=${id}::uuid RETURNING id)
    INSERT INTO sv_ads.audit (actor_id,action,subject) SELECT ${auth(req).userId}::uuid,${'advertiser.' + status},id::text FROM changed
  `.execute(db);
  if (!changed.numAffectedRows) throw notFound('Advertiser');
  res.status(204).end();
}));
administration.patch('/campaigns/:id', route(async (req, res) => {
  const id = parse(uuid, param(req, 'id'));
  const { decision, reason } = parse(z.object({ decision: z.enum(['approved','suspended','rejected']), reason: text(280) }).strict(), req.body);
  const changed = await sql`
    WITH changed AS (
      UPDATE sv_ads.campaigns SET status=${decision} WHERE id=${id}::uuid
      AND status IN ('submitted','approved','suspended') RETURNING id
    ), moderated AS (
      INSERT INTO sv_ads.moderation (campaign_id,actor_id,decision,reason)
      SELECT id,${auth(req).userId}::uuid,${decision},${reason} FROM changed
    ) INSERT INTO sv_ads.audit (actor_id,action,subject) SELECT ${auth(req).userId}::uuid,${'campaign.' + decision},id::text FROM changed
  `.execute(db);
  if (!changed.numAffectedRows) throw notFound('Campaign eligible for review');
  res.status(204).end();
}));
administration.post('/pricing', route(async (req, res) => {
  const data = parse(z.object({
    model: z.enum(['cpm','cpc','cpl','cpa','affiliate','fixed','subscription','category']),
    currency, unitAmountMinor: money
  }).strict(), req.body);
  const result = await sql<{ id: string }>`
    WITH price AS (
      INSERT INTO sv_ads.pricing (model,currency,unit_amount_minor)
      VALUES (${data.model},${data.currency},${data.unitAmountMinor}) RETURNING id
    ), audit AS (
      INSERT INTO sv_ads.audit (actor_id,action,subject) SELECT ${auth(req).userId}::uuid,'pricing.created',id::text FROM price
    ) SELECT id FROM price
  `.execute(db);
  res.status(201).json(result.rows[0]);
}));
administration.get('/revenue', requireFlag('SV_AD_BILLING_ENABLED'), route(async (_req, res) => {
  const { rows } = await sql`
    SELECT p.currency,sum(b.amount_minor)::text AS total_minor FROM sv_ads.billing_records b
    JOIN sv_ads.pricing p ON p.id=b.pricing_id GROUP BY p.currency ORDER BY p.currency
  `.execute(db);
  res.json(rows);
}));
administration.get('/audit', route(async (_req, res) => {
  const { rows } = await sql`SELECT actor_id,action,subject,created_at FROM sv_ads.audit ORDER BY id DESC LIMIT 100`.execute(db);
  res.json(rows);
}));
administration.get('/traffic-review', requireFlag('SV_AD_TRACKING_ENABLED'), route(async (_req, res) => {
  // A review queue, not a fraud verdict. It exposes only campaign-level totals.
  const { rows } = await sql`
    SELECT campaign_id,placement_key,day,
      sum(total) FILTER (WHERE kind='impression') AS impressions,
      sum(total) FILTER (WHERE kind='click') AS clicks
    FROM sv_ads.performance
    WHERE day >= (now() AT TIME ZONE 'UTC')::date-30
    GROUP BY campaign_id,placement_key,day
    HAVING sum(total) FILTER (WHERE kind='impression') >= 50
      AND sum(total) FILTER (WHERE kind='click') >= (sum(total) FILTER (WHERE kind='impression')) * 0.8
    ORDER BY day DESC LIMIT 100
  `.execute(db);
  res.json(rows);
}));
administration.delete('/expired-data', route(async (_req, res) => {
  await purgeExpiredAdData(db);
  res.status(204).end();
}));
