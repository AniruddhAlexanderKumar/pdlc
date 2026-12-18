import { operations, pipeline } from '../services/intelligence/operations.js';
import { config } from '../config.js';
import { providerHint } from '../services/intelligence/provider.js';
import { randomBytes, createHash } from 'node:crypto';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { sql } from 'kysely';
import { z } from 'zod';
import { intelligenceQuery } from '@sv/shared';
import { auth, requireAdmin, requireAuth } from '../auth/session.js';
import { db } from '../db/index.js';
import { HttpError, badRequest, notFound, parse, route, unauthorized, uuid } from '../lib/http.js';
import { param } from './util.js';
import { approveDataset, audit, readOperational, readRelease, stageDataset } from '../services/intelligence/datasets.js';
import { intelligenceFlag, permitsLicense, prepareDataset } from '../services/intelligence/policy.js';

export const intelligenceRouter = Router();
const internal = Router();
const digest = (token: string) => createHash('sha256').update(token).digest('hex');

intelligenceRouter.use((_req,res,next) => {
  res.set('Cache-Control','no-store').set('X-Robots-Tag','noindex, nofollow');
  if (!intelligenceFlag('SV_INTELLIGENCE_ENABLED')) return next(notFound('Intelligence'));
  next();
});
intelligenceRouter.use('/admin',requireAuth,requireAdmin,internal);

internal.get('/pipeline', rateLimit({ windowMs: 60_000, limit: 30 }), route(async (_req,res) => {
  res.json(await pipeline());
}));

internal.get('/operations', rateLimit({ windowMs: 60_000, limit: 30 }), route(async (_req,res) => {
  res.json(await operations());
}));

internal.get('/source',route(async (_req,res) => {
  const { rows } = await sql<{ visible: boolean }>`
    SELECT EXISTS (
      SELECT 1 FROM information_schema.views
      WHERE table_schema='sv_intelligence' AND table_name='eligible_product_creators'
    ) AS visible
  `.execute(db);
  res.json({
    provider: providerHint(config.DATABASE_URL),
    eligibilityViewVisible: rows[0]?.visible === true,
    commercialEnabled: intelligenceFlag('SV_INTELLIGENCE_COMMERCIAL_COLLECTION_ENABLED')
  });
}));

internal.get('/dashboard',route(async (req,res) => {
  const query = parse(intelligenceQuery, req.query);
  if ((query.from && query.to && query.from > query.to) || (query.bucket && !query.dimension)) throw badRequest('Choose a valid range and one breakdown for any bucket.');
  res.json({ ...(await readOperational(query)), exportEnabled:intelligenceFlag('SV_INTELLIGENCE_EXPORT_ENABLED') });
}));

internal.post('/datasets',route(async (req,res) => {
  const data = prepareDataset(req.body);
  if (data.scope === 'commercial' && !intelligenceFlag('SV_INTELLIGENCE_COMMERCIAL_COLLECTION_ENABLED')) throw notFound('Commercial intelligence');
  res.status(201).json(await stageDataset(data, auth(req).userId));
}));
internal.get('/datasets',route(async (_req,res) => {
  const commercial = intelligenceFlag('SV_INTELLIGENCE_COMMERCIAL_COLLECTION_ENABLED');
  const { rows } = await sql`
    SELECT id,version,scope,section,metric,dimension,cadence,unit,provenance,staged_at,approved_at
    FROM sv_intelligence.datasets WHERE scope='operational' OR ${commercial}
    ORDER BY version DESC LIMIT 100
  `.execute(db);
  res.json(rows);
}));
internal.get('/datasets/:id/review',route(async (req,res) => {
  const id = parse(uuid,param(req,'id'));
  const commercial = intelligenceFlag('SV_INTELLIGENCE_COMMERCIAL_COLLECTION_ENABLED');
  const { rows: [draft] } = await sql`
    SELECT id,version,scope,section,metric,dimension,cadence,unit,provenance,staged_at,
      (SELECT jsonb_agg(c ORDER BY c.period,c.bucket) FROM (
        SELECT period,bucket,value FROM sv_intelligence.cells WHERE dataset_id=d.id
      ) c) AS cells
    FROM sv_intelligence.datasets d WHERE id=${id}::uuid AND approved_at IS NULL AND (scope='operational' OR ${commercial})
  `.execute(db);
  if (!draft) throw notFound('Draft dataset');
  res.json(draft);
}));
internal.post('/datasets/:id/approve',route(async (req,res) => {
  await approveDataset(parse(uuid,param(req,'id')),auth(req).userId,intelligenceFlag('SV_INTELLIGENCE_COMMERCIAL_COLLECTION_ENABLED'));
  res.status(204).end();
}));
internal.get('/datasets/:id/export',route(async (req,res) => {
  if (!intelligenceFlag('SV_INTELLIGENCE_EXPORT_ENABLED')) throw notFound('Intelligence export');
  const id = parse(uuid,param(req,'id'));
  const cells = await db.transaction().execute(async trx => {
    const rows = await readRelease(id,'operational',trx);
    await audit(trx,'export',id,auth(req).userId);
    return rows;
  });
  const lines = cells.map(cell => [cell.version,cell.section,cell.metric,cell.dimension,cell.cadence,cell.unit,cell.period,cell.bucket,cell.value].join(','));
  res.attachment(`sv-intelligence-${id}.csv`).type('text/csv')
    .send(['version,section,metric,dimension,cadence,unit,period,bucket,value',...lines].join('\r\n'));
}));

const issueLicense = z.object({
  datasetId: uuid, organization: z.string().trim().min(1).max(120), termsReference: z.string().trim().min(1).max(160),
  purpose: z.enum(['analytics','ai-training','ai-evaluation']), expiresAt: z.iso.datetime({offset:true})
}).strict();
internal.get('/access-audit',route(async (_req,res) => {
  const { rows } = await sql`
    SELECT id,action,dataset_id,license_id,created_at FROM sv_intelligence.audit ORDER BY id DESC LIMIT 100
  `.execute(db);
  res.json(rows);
}));
internal.post('/licenses',route(async (req,res) => {
  if (!permitsLicense('analytics')) throw notFound('Intelligence licensing');
  const data = parse(issueLicense,req.body);
  if (!permitsLicense(data.purpose)) throw notFound('Intelligence licensing');
  if (new Date(data.expiresAt) <= new Date()) throw badRequest('The license expiry must be in the future.');
  const token = randomBytes(32).toString('base64url');
  const id = await db.transaction().execute(async trx => {
    await readRelease(data.datasetId,'commercial',trx);
    const { rows: [license] } = await sql<{id:string}>`
      INSERT INTO sv_intelligence.licenses (dataset_id,organization,terms_reference,purpose,token_digest,expires_at)
      VALUES (${data.datasetId}::uuid,${data.organization},${data.termsReference},${data.purpose},${digest(token)},${data.expiresAt}::timestamptz)
      RETURNING id
    `.execute(trx);
    await audit(trx,'license-issued',data.datasetId,auth(req).userId,license.id);
    return license.id;
  });
  res.status(201).json({ id,token });
}));
internal.delete('/licenses/:id',route(async (req,res) => {
  const id = parse(uuid,param(req,'id'));
  await db.transaction().execute(async trx => {
    const { rows: [license] } = await sql<{dataset_id:string}>`
      UPDATE sv_intelligence.licenses SET revoked_at=now() WHERE id=${id}::uuid AND revoked_at IS NULL RETURNING dataset_id
    `.execute(trx);
    if (license) await audit(trx,'license-revoked',license.dataset_id,auth(req).userId,id);
  });
  res.status(204).end();
}));

intelligenceRouter.get('/licensed/:id',rateLimit({windowMs:60_000,limit:60,standardHeaders:'draft-8',legacyHeaders:false}),
route(async (req,res) => {
  if (!permitsLicense('analytics')) throw notFound('Licensed intelligence');
  const id = parse(uuid,param(req,'id'));
  const token = req.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]{43})$/i)?.[1];
  if (!token) throw unauthorized('A dataset license is required.');
  const cells = await db.transaction().execute(async trx => {
    const { rows: [license] } = await sql<{id:string;purpose:string}>`
      SELECT id,purpose FROM sv_intelligence.licenses WHERE token_digest=${digest(token)}
      AND dataset_id=${id}::uuid AND revoked_at IS NULL AND expires_at > now() FOR UPDATE
    `.execute(trx);
    if (!license || !permitsLicense(license.purpose)) throw unauthorized('A dataset license is required.');
    const { rows: [usage] } = await sql<{total:number}>`
      SELECT count(*) AS total FROM sv_intelligence.audit WHERE license_id=${license.id}::uuid
        AND action='licensed-read' AND created_at > now()-interval '1 minute'
    `.execute(trx);
    if (usage.total >= 30) throw new HttpError(429,'Dataset request limit reached.','rate_limited');
    const rows = await readRelease(id,'commercial',trx);
    await audit(trx,'licensed-read',id,undefined,license.id);
    return rows;
  });
  res.json({ cells });
}));
