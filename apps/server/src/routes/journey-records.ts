import { rejectEmbeddedImage, safeDownloadName } from './file-policy.js';
import { identify } from '../services/studio-artifacts.js';
import { ORIGINAL_FILE_WARNING } from '@sv/shared';
import { projectTrace, recordDesignDecision, traceInput } from '../services/project-trace.js';
import { isDeepStrictEqual } from 'node:util';
import { createHash } from 'node:crypto';
import { CURRENCIES, type JourneyPartQuote } from '@sv/shared';
import { Router, raw } from 'express';
import { sql } from 'kysely';
import { z } from 'zod';
import { auth } from '../auth/session.js';
import { db, type Db } from '../db/index.js';
import { badRequest, conflict, notFound, parse, route, shortText, uuid } from '../lib/http.js';
import { requireActivityOfProject, requireProject } from '../services/journey-first.js';
import { journeyReleaseContents, listJourneyDesigns, listJourneyRecords } from '../services/journey-records.js';
import { appendJourneyRevision, assertCanDoJourneyWork, invalidateJourneyReview, journeyCompletionPolicy, lockJourneyProject, requireJourneyAvailable, requireJourneyCompletion } from '../services/journey-progression.js';
import type { AuthContext } from '../auth/session.js';
import { assistantProjectContext } from '../services/assistant-project-context.js';
import { formatProjectBrief } from '../services/project-brief.js';
import { param } from './util.js';

export const journeyRecordsRouter = Router();
const base = '/projects/:projectId/records';
const label = shortText(200).min(1);
const details = shortText(4000);
const recordInput = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('note'), text: details.min(1) }),
  z.object({ kind: z.literal('requirement'), label, text: details.optional(), state: z.enum(['To do','In progress','Done']) }),
  z.object({ kind: z.literal('part'), label, quantity: z.number().positive().max(1e9), text: details, quote: z.object({ materialId: uuid, supplierId: uuid }).nullable().optional() }),
  z.object({ kind: z.literal('test'), label, text: details.min(1), fix: details, fixed: z.boolean(), outcome: z.enum(['passed', 'failed', 'inconclusive']).optional() }),
  z.object({ kind: z.literal('change'), label, text: details.min(1) }),
  z.object({ kind: z.enum(['research', 'budget', 'decision']), label, text: details.min(1) }),
  z.object({ kind: z.enum(['diagram','sketch','model']), designId: uuid }),
]);

journeyRecordsRouter.get(base, route(async (req, res) => {
  const actor = auth(req);
  const project = await requireProject(actor.workspaceId, parse(uuid, param(req, 'projectId')));
  res.json({ records: await listJourneyRecords(project.id), designs: await listJourneyDesigns(project.id, actor.workspaceId) });
}));

journeyRecordsRouter.get(base + '/brief', route(async (req, res) => {
  const actor = auth(req);
  const project = await requireProject(actor.workspaceId, parse(uuid, param(req, 'projectId')));
  const context = await assistantProjectContext(actor.workspaceId, project.id, undefined, undefined, actor);
  res.set('Cache-Control', 'no-store').attachment(`${project.project_key}-brief.md`).type('text/markdown')
    .send(formatProjectBrief(project, context));
}));

async function activityForEvidence(trx: Db, actor: AuthContext, projectId: string, activityId: string) {
  await lockJourneyProject(trx, actor.workspaceId, projectId);
  const activity = await requireActivityOfProject(activityId, projectId, trx);
  assertCanDoJourneyWork(actor, activity);
  if (activity.completion_policy) await requireJourneyAvailable(trx, activity, false);
  return activity;
}

async function quotedPartPrice(trx: Db, workspaceId: string, choice: { materialId: string; supplierId: string }): Promise<JourneyPartQuote> {
  const quote = await trx.selectFrom('material_quotes as q')
    .innerJoin('materials as m', 'm.id', 'q.material_id')
    .innerJoin('suppliers as s', 's.id', 'q.supplier_id')
    .innerJoin('workspaces as w', 'w.id', 'm.workspace_id')
    .where('m.workspace_id', '=', workspaceId).where('s.workspace_id', '=', workspaceId)
    .where('q.material_id', '=', choice.materialId).where('q.supplier_id', '=', choice.supplierId)
    .select(['s.name as supplierName', 'm.unit', 'q.quoted_price as unitPrice', 'q.moq as minimumOrder', 'w.currency'])
    .executeTakeFirst();
  if (!quote) throw badRequest('This supplier quote is no longer available. Choose another quote or keep the saved price.');
  return { ...choice, ...quote, currency: z.enum(CURRENCIES).parse(quote.currency) };
}

journeyRecordsRouter.post(base, route(async (req, res) => {
  const actor = auth(req);
  const projectId = parse(uuid, param(req, 'projectId'));
  const { activityId, recordId, complete } = parse(z.object({ activityId: uuid, recordId: uuid.optional(), complete: z.boolean().optional() }), req.body);
  const data = parse(recordInput, req.body);
  await db.transaction().execute(async trx => {
    const activity = await activityForEvidence(trx, actor, projectId, activityId);
    const policy = journeyCompletionPolicy(activity.completion_policy);
    if (complete && (!policy || policy.reviewRequired || policy.evidence !== data.kind
      || !['note', 'research', 'budget', 'decision'].includes(policy.evidence))) {
      throw badRequest('Save this work first and follow the completion instructions for the step.');
    }
    let name = 'label' in data ? data.label : 'Step notes';
    let payload: Record<string, unknown> = data;
    if ('designId' in data) {
      const design = (await listJourneyDesigns(projectId, actor.workspaceId, trx))
        .find(item => item.id === data.designId && item.kind === data.kind);
      if (!design) throw notFound('Design');
      name = design.id;
      payload = { ...data, revision: design.revision };
    }
    if (activity.completion_policy && data.kind === 'test' && !data.outcome) {
      throw badRequest('Record whether the test passed, failed, or is inconclusive.');
    }

    const key = recordId ? sql`id=${recordId}::uuid` : sql`label=${name}`;
    const { rows } = await sql<{ id: string; label: string; data: Record<string, unknown> }>`
      SELECT id, label, data FROM journey_records WHERE ${key}
      AND project_id=${projectId}::uuid AND activity_id=${activityId}::uuid AND kind=${data.kind}
    `.execute(trx);
    const previous = rows[0];
    if (recordId && !previous) throw notFound('Record');
    if (complete && activity.status === 'completed') {
      if (!activity.skipped_at && previous && isDeepStrictEqual(previous.data, payload)) return;
      throw conflict('This step was already closed. Reopen it before saving different work and completing it again.');
    }
    if (data.kind === 'part') {
      const { quote, ...part } = data;
      const savedQuote = quote === undefined ? previous?.data.quote
        : quote === null ? undefined : await quotedPartPrice(trx, actor.workspaceId, quote);
      payload = { ...part, ...(savedQuote ? { quote: savedQuote } : {}) };
    }
    if (data.kind === 'requirement' && previous) {
      const savedText = typeof previous.data.text === 'string' ? previous.data.text : undefined;
      if (name !== previous.label || (data.text !== undefined && data.text !== (savedText ?? ''))) {
        throw badRequest('Use Journey updates to propose a change to this requirement.');
      }
      payload = { ...data, text: savedText };
    }
    if (previous) {
      await sql`UPDATE journey_records SET label=${name}, data=${JSON.stringify(payload)}::jsonb, updated_at=now()
        WHERE id=${previous.id}::uuid`.execute(trx);
    } else {
      await sql`INSERT INTO journey_records (project_id, activity_id, kind, label, data)
        VALUES (${projectId}::uuid,${activityId}::uuid,${data.kind},${name},${JSON.stringify(payload)}::jsonb)`.execute(trx);
    }
    await invalidateJourneyReview(trx, activityId, projectId, actor.userId);
    if (activity.completion_policy) await appendJourneyRevision(trx, {
      projectId, activityId, actorId: actor.userId, action: 'evidence_saved',
      detail: `Saved ${data.kind} evidence.`, evidence: { previous: previous ?? null, saved: payload }
    });
    if (complete) {
      const evidence = await requireJourneyCompletion(trx, activity);
      const now = new Date();
      await trx.updateTable('journey_activities').where('id', '=', activityId).where('project_id', '=', projectId)
        .set({ status: 'completed', completed_at: now, updated_at: now }).execute();
      await appendJourneyRevision(trx, { projectId, activityId, actorId: actor.userId, action: 'completed', detail: 'Completed this step with saved evidence.', evidence });
    }
  });
  res.status(201).json({ ok: true });
}));

journeyRecordsRouter.get(base + '/release-preview', route(async (req, res) => {
  const actor = auth(req);
  const project = await requireProject(actor.workspaceId, parse(uuid, param(req, 'projectId')));
  const snapshot = await journeyReleaseContents(project.id, actor.workspaceId);
  res.json({ ...snapshot, designs: snapshot.designs.map(({ source, ...design }) => design), token: stableSnapshot(snapshot) });
}));

journeyRecordsRouter.post(base + '/release', route(async (req, res) => {
  const actor = auth(req);
  const project = await requireProject(actor.workspaceId, parse(uuid, param(req, 'projectId')));
  const body = parse(z.object({ activityId: uuid, label, snapshot: z.string().length(64) }), req.body);
  await db.transaction().execute(async trx => {
    const activity = await activityForEvidence(trx, actor, project.id, body.activityId);
    if (activity.kind !== 'milestone') throw badRequest('Choose a release milestone');
    const waiting = await trx.selectFrom('journey_dependencies as d')
      .innerJoin('journey_activities as a', 'a.id', 'd.depends_on_id')
      .where('d.activity_id', '=', activity.id).where('a.status', '!=', 'completed')
      .select('a.title').executeTakeFirst();
    if (activity.status === 'blocked') throw badRequest('Clear the blocker before saving a release');
    if (waiting) throw badRequest(`Finish "${waiting.title}" before saving the release`);
    const pending = await trx.selectFrom('journey_activities as a')
      .innerJoin('journey_stages as s', 's.id', 'a.stage_id')
      .where('a.project_id', '=', project.id).where('a.kind', '=', 'approval')
      .where('a.status', '!=', 'completed')
      .where('s.position', '<=', db.selectFrom('journey_stages').select('position').where('id', '=', activity.stage_id))
      .select('a.id').executeTakeFirst();
    if (pending) throw badRequest('Complete the required reviews before saving a release');
    const snapshot = await journeyReleaseContents(project.id, actor.workspaceId, trx);
    if (!snapshot.records.length && !snapshot.designs.length) throw badRequest('Add a design, file, part, or test before saving a release');
    if (body.snapshot !== stableSnapshot(snapshot)) throw badRequest('Project work changed. Review the updated release before saving.');
    const inserted = await sql`
      INSERT INTO journey_records (project_id, activity_id, kind, label, data)
      VALUES (${project.id}::uuid,${activity.id}::uuid,'release',${body.label},${JSON.stringify(snapshot)}::jsonb)
      ON CONFLICT DO NOTHING RETURNING id
    `.execute(trx);
    if (!inserted.rows.length) throw badRequest('A release with that name already exists on this step');
    await invalidateJourneyReview(trx, activity.id, project.id, actor.userId);
  });
  res.status(201).json({ ok: true });
}));

function stableSnapshot(snapshot: unknown) {
  // The snapshot comes from JSONB, whose key order is consistent across reads.
  return createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');
}

journeyRecordsRouter.post(base + '/files/:activityId', raw({ type: 'application/octet-stream', limit: '10mb', inflate: false }), route(async (req, res) => {
  const actor = auth(req);
  const project = await requireProject(actor.workspaceId, parse(uuid, param(req, 'projectId')));
  const activityId = parse(uuid, param(req, 'activityId'));
  const query = parse(z.object({ filename: label, recordId: uuid.optional() }), req.query);
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw badRequest('Choose a non-empty file');
  // Same allowlist and structure checks as Design Studio originals: supported
  // formats only, executables and HTML rejected, SHA-256 recorded.
  const identified = identify(query.filename, req.body);
  let fileId = '';
  await db.transaction().execute(async trx => {
    const activity = await activityForEvidence(trx, actor, project.id, activityId);
    const record = query.recordId
      ? await sql<{ id: string }>`SELECT id FROM journey_records WHERE id=${query.recordId}::uuid
          AND project_id=${project.id}::uuid AND activity_id=${activity.id}::uuid AND kind='file' FOR UPDATE`.execute(trx)
      : await sql<{ id: string }>`INSERT INTO journey_records (project_id,activity_id,kind,label)
          VALUES (${project.id}::uuid,${activity.id}::uuid,'file',${query.filename})
          ON CONFLICT (activity_id,kind,label) DO UPDATE SET updated_at=now() RETURNING id`.execute(trx);
    if (!record.rows[0]) throw notFound('File');
    const saved = await sql<{ id: string }>`INSERT INTO journey_file_versions (record_id,filename,bytes,sha256)
      VALUES (${record.rows[0].id}::uuid,${query.filename},${req.body},${identified.sha256}) RETURNING id`.execute(trx);
    fileId = saved.rows[0].id;
    await invalidateJourneyReview(trx, activity.id, project.id, actor.userId);
    if (activity.completion_policy) await appendJourneyRevision(trx, {
      projectId: project.id, activityId, actorId: actor.userId, action: 'evidence_saved',
      detail: `Uploaded ${query.filename}.`, evidence: { versionId: saved.rows[0].id }
    });
  });
  res.status(201).json({ ok: true, file: { id: fileId, name: identified.name, bytes: identified.bytes, sha256: identified.sha256, scanStatus: 'unscanned', warning: ORIGINAL_FILE_WARNING } });
}));

journeyRecordsRouter.get(base + '/files/:versionId', route(async (req, res) => {
  const actor = auth(req);
  const project = await requireProject(actor.workspaceId, parse(uuid, param(req, 'projectId')));
  const versionId = parse(uuid, param(req, 'versionId'));
  const result = await sql<{ bytes: Buffer; filename: string }>`
    SELECT v.bytes, v.filename FROM journey_file_versions v JOIN journey_records r ON r.id=v.record_id
    WHERE v.id=${versionId}::uuid AND r.project_id=${project.id}::uuid
  `.execute(db);
  const file = result.rows[0];
  if (!file) throw notFound('File version');
  res.set({'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',
      'Content-Security-Policy':"default-src 'none'; sandbox",'X-File-Scan-Status':'unscanned',
      'X-File-Warning':ORIGINAL_FILE_WARNING})
    .attachment(safeDownloadName(file.filename)).type('application/octet-stream').send(file.bytes);
}));

journeyRecordsRouter.get(base + '/release/:recordId', route(async (req, res) => {
  const actor = auth(req);
  const project = await requireProject(actor.workspaceId, parse(uuid, param(req, 'projectId')));
  const id = parse(uuid, param(req, 'recordId'));
  const result = await sql<{data: unknown}>`SELECT data FROM journey_records
    WHERE project_id=${project.id}::uuid AND id=${id}::uuid AND kind='release'`.execute(db);
  if (!result.rows.length) throw notFound('Release');
  rejectEmbeddedImage(result.rows[0].data);
  res.attachment('release.json').json(result.rows[0].data);
}));

journeyRecordsRouter.get(base + '/trace', route(async (req, res) => {
  const actor = auth(req);
  const id = parse(uuid, param(req, 'projectId'));
  res.set('Cache-Control', 'no-store').json(await db.transaction().setIsolationLevel('repeatable read')
    .execute(trx => projectTrace(trx, actor.workspaceId, id)));
}));

journeyRecordsRouter.post(base + '/trace', route(async (req, res) => {
  res.json(await recordDesignDecision(auth(req), parse(uuid, param(req, 'projectId')), parse(traceInput, req.body)));
}));
