import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { sql } from 'kysely';
import { z } from 'zod';
import {
  ISSUE_STATUSES,
  adaptiveProfileSchema,
  formatIssueKey,
  type Issue,
  type Project
} from '@sv/shared';
import { auth, requireRole } from '../auth/session.js';
import { db, type Db } from '../db/index.js';
import { badRequest, forbidden, notFound, parse, route, shortText, uuid } from '../lib/http.js';
import { param } from './util.js';
import { projectInput, issueInput } from '../lib/record-validation.js';
import { assertCanDoJourneyWork, lockJourneyProject } from '../services/journey-progression.js';
import { ensureProjectJourney } from '../services/journey-first.js';
import { activateAdaptiveJourney, consumeAdaptiveJourneyProposal, proposeAdaptiveJourney, startJourneyConversation } from '../services/adaptive-journey.js';

export const projectsRouter = Router();

const createProjectInput = projectInput.extend({
  proposalId: uuid.optional(),
  /** Stable client key guarding against duplicate submissions (refresh, double click, retry). */
  idempotencyKey: z.string().trim().min(1).max(120).optional()
});
const previewLimiter = rateLimit({
  windowMs: 60_000, limit: 12, keyGenerator: req => auth(req).userId,
  standardHeaders: 'draft-8', legacyHeaders: false,
  message: { error: 'Too many journey previews. Try again in a minute.' }
});

const issueUpdate = issueInput.partial().extend({ status: z.enum(ISSUE_STATUSES).optional() });
const issueQuery = z.object({
  q: z.string().trim().max(100).optional(),
  issueId: uuid.optional(),
  status: z.enum(ISSUE_STATUSES).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0)
});

async function findProject(dbOrTrx: Db, workspaceId: string, projectId: string) {
  return dbOrTrx
    .selectFrom('projects')
    .select(['id', 'workspace_id', 'project_key', 'name', 'description', 'created_at', 'updated_at'])
    .where('id', '=', projectId)
    .where('workspace_id', '=', workspaceId)
    .executeTakeFirst();
}

async function linkedTasks(dbOrTrx: Db, workspaceId: string, issueIds: string[]) {
  if (!issueIds.length) return new Map<string, { id: string; productId: string; productName: string }>();
  const rows = await dbOrTrx.selectFrom('voice_import_work_items as l')
    .innerJoin('tasks as t', 't.id', 'l.task_id').innerJoin('products as prod', 'prod.id', 't.product_id')
    .select(['l.issue_id', 't.id', 'prod.id as product_id', 'prod.name as product_name'])
    .where('l.workspace_id', '=', workspaceId).where('prod.workspace_id', '=', workspaceId)
    .where('l.issue_id', 'in', issueIds).execute();
  return new Map(rows.map(row => [row.issue_id, { id: row.id, productId: row.product_id, productName: row.product_name }]));
}

async function toIssue(dbOrTrx: Db, projectId: string, issueId: string): Promise<Issue> {
  const row = await dbOrTrx
    .selectFrom('issues as i')
    .innerJoin('projects as p', 'p.id', 'i.project_id')
    .select([
      'i.id',
      'i.project_id',
      'p.project_key',
      'p.workspace_id',
      'i.issue_number',
      'i.type',
      'i.status',
      'i.priority',
      'i.summary',
      'i.description',
      'i.labels',
      'i.reporter_id',
      'i.assignee_id',
      'i.stage_id',
      'i.created_at',
      'i.updated_at'
    ])
    .where('i.project_id', '=', projectId)
    .where('i.id', '=', issueId)
    .executeTakeFirst();
  if (!row) throw notFound('Issue');
  const link = (await linkedTasks(dbOrTrx, row.workspace_id, [row.id])).get(row.id);
  return {
    id: row.id,
    projectId: row.project_id,
    key: formatIssueKey(row.project_key, row.issue_number),
    type: row.type,
    status: row.status,
    priority: row.priority,
    summary: row.summary,
    description: row.description,
    labels: row.labels,
    reporterId: row.reporter_id,
    assigneeId: row.assignee_id,
    stageId: row.stage_id,
    ...(link ? { linkedTask: link } : {}),
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString()
  };
}

async function assertWorkspaceAssignee(dbOrTrx: Db, workspaceId: string, assigneeId: string | null | undefined) {
  if (!assigneeId) return;
  const membership = await dbOrTrx
    .selectFrom('memberships')
    .select('user_id')
    .where('workspace_id', '=', workspaceId)
    .where('user_id', '=', assigneeId)
    .executeTakeFirst();
  if (!membership) throw badRequest('Assignee must be a member of this workspace');
}

/** A task's journey stage must live in the same project, or the task would escape its journey. */
async function assertStageOfProject(dbOrTrx: Db, projectId: string, stageId: string | null | undefined) {
  if (!stageId) return;
  const stage = await dbOrTrx
    .selectFrom('journey_stages')
    .select('id')
    .where('id', '=', stageId)
    .where('project_id', '=', projectId)
    .executeTakeFirst();
  if (!stage) throw badRequest('Stage must belong to this project');
}

projectsRouter.get(
  '/',
  route(async (req, res) => {
    const workspaceId = auth(req).workspaceId;
    const rows = await db
      .selectFrom('projects as p')
      .leftJoin('issues as i', 'i.project_id', 'p.id')
      .select([
        'p.id',
        'p.project_key',
        'p.name',
        'p.description',
        'p.created_at',
        'p.updated_at',
        'p.archived_at',
        sql<number>`count(i.id)::int`.as('issue_count')
      ])
      .where('p.workspace_id', '=', workspaceId)
      .groupBy(['p.id', 'p.project_key', 'p.name', 'p.description', 'p.created_at', 'p.updated_at'])
      .orderBy('p.updated_at', 'desc')
      .execute();

    const projects: Project[] = rows.map((row) => ({
      id: row.id,
      key: row.project_key,
      name: row.name,
      description: row.description,
      issueCount: Number(row.issue_count),
      createdAt: row.created_at.toISOString(),
      updatedAt: row.updated_at.toISOString(),
      archived: row.archived_at != null
    }));
    res.json(projects);
  })
);

projectsRouter.post(
  '/journey-intake',
  requireRole('owner', 'admin'),
  previewLimiter,
  route(async (req, res) => {
    const profile = parse(adaptiveProfileSchema, req.body);
    res.set('Cache-Control', 'no-store');
    res.json(await startJourneyConversation(auth(req), profile));
  })
);

projectsRouter.post(
  '/journey-preview',
  requireRole('owner', 'admin'),
  previewLimiter,
  route(async (req, res) => {
    const profile = parse(adaptiveProfileSchema, req.body);
    res.set('Cache-Control', 'no-store');
    res.status(201).json(await proposeAdaptiveJourney(auth(req), profile));
  })
);

projectsRouter.post(
  '/',
  requireRole('owner', 'admin'),
  route(async (req, res) => {
    const body = parse(createProjectInput, req.body);
    const actor = auth(req);
    const idempotencyKey = body.idempotencyKey || undefined;

    // A client-supplied, per-submission key makes project creation idempotent:
    // a duplicate (refresh, double click, retry, browser back) never creates a
    // second project. We check first, then rely on the UNIQUE index as a
    // concurrent-write backstop.
    const row = await db.transaction().execute(async (trx) => {
      if (idempotencyKey) {
        const duplicate = await trx
          .selectFrom('projects')
          .select(['id', 'project_key', 'name', 'description', 'created_at', 'updated_at'])
          .where('workspace_id', '=', actor.workspaceId)
          .where('idempotency_key', '=', idempotencyKey)
          .where('archived_at', 'is', null)
          .executeTakeFirst();
        if (duplicate) return duplicate;
      }
      const plan = body.proposalId ? await consumeAdaptiveJourneyProposal(trx, actor, body.proposalId) : null;
      let project: { id: string; project_key: string; name: string; description: string; created_at: Date; updated_at: Date };
      try {
        project = await trx
          .insertInto('projects')
          .values({
            workspace_id: actor.workspaceId,
            project_key: body.key,
            name: body.name,
            description: plan?.profile.idea ?? body.description,
            created_by: actor.userId,
            idempotency_key: idempotencyKey ?? null,
            updated_at: new Date()
          })
          .returning(['id', 'project_key', 'name', 'description', 'created_at', 'updated_at'])
          .executeTakeFirstOrThrow();
      } catch (error) {
        // Concurrent duplicate submission: surface the existing project instead of failing.
        if (idempotencyKey && (error as { code?: string })?.code === '23505') {
          const existing = await trx
            .selectFrom('projects')
            .select(['id', 'project_key', 'name', 'description', 'created_at', 'updated_at'])
            .where('workspace_id', '=', actor.workspaceId)
            .where('idempotency_key', '=', idempotencyKey)
            .executeTakeFirstOrThrow();
          return existing;
        }
        throw error;
      }
      if (plan) await activateAdaptiveJourney(trx, project.id, actor.userId, plan);
      else await ensureProjectJourney(trx, project, body.template, actor.userId);
      return project;
    });

    res.status(201).json({
      id: row.id,
      key: row.project_key,
      name: row.name,
      description: row.description,
      issueCount: 0,
      createdAt: row.created_at.toISOString(),
      updatedAt: row.updated_at.toISOString(),
      archived: false
    } satisfies Project);
  })
);

projectsRouter.post(
  '/:projectId/archive',
  requireRole('owner', 'admin'),
  route(async (req, res) => {
    const actor = auth(req);
    const id = parse(uuid, param(req, 'projectId'));
    const project = await db
      .updateTable('projects')
      .set({ archived_at: new Date(), updated_at: new Date() })
      .where('id', '=', id)
      .where('workspace_id', '=', actor.workspaceId)
      .returning(['id', 'name', 'archived_at', 'updated_at'])
      .executeTakeFirst();
    if (!project) throw notFound('Project');
    res.json({ id: project.id, name: project.name, archived: project.archived_at != null, updatedAt: project.updated_at.toISOString() });
  })
);

projectsRouter.post(
  '/:projectId/restore',
  requireRole('owner', 'admin'),
  route(async (req, res) => {
    const actor = auth(req);
    const id = parse(uuid, param(req, 'projectId'));
    const project = await db
      .updateTable('projects')
      .set({ archived_at: null, updated_at: new Date() })
      .where('id', '=', id)
      .where('workspace_id', '=', actor.workspaceId)
      .returning(['id', 'name', 'archived_at', 'updated_at'])
      .executeTakeFirst();
    if (!project) throw notFound('Project');
    res.json({ id: project.id, name: project.name, archived: project.archived_at != null, updatedAt: project.updated_at.toISOString() });
  })
);

projectsRouter.patch(
  '/:projectId/settings',
  requireRole('owner', 'admin'),
  route(async (req, res) => {
    const actor = auth(req);
    if (actor.workspaceMode !== 'team' || actor.isDemo) throw forbidden('Project management is available to team workspace owners and admins.');
    const id = parse(uuid, param(req, 'projectId'));
    const changes = parse(z.object({ name: shortText(120).min(1), description: shortText(2000) }).strict(), req.body);
    const project = await db.updateTable('projects')
      .set({ ...changes, updated_at: new Date() })
      .where('id', '=', id).where('workspace_id', '=', actor.workspaceId)
      .returning(['id', 'name', 'description', 'updated_at']).executeTakeFirst();
    if (!project) throw notFound('Project');
    res.json({ id: project.id, name: project.name, description: project.description, updatedAt: project.updated_at.toISOString() });
  })
);

projectsRouter.get(
  '/:projectId/issues',
  route(async (req, res) => {
    const actor = auth(req);
    const projectId = parse(uuid, param(req, 'projectId'));
    const query = parse(issueQuery, req.query);
    const project = await findProject(db, actor.workspaceId, projectId);
    if (!project) throw notFound('Project');

    let rowsQuery = db
      .selectFrom('issues as i')
      .innerJoin('projects as p', 'p.id', 'i.project_id')
      .select([
        'i.id',
        'i.project_id',
        'p.project_key',
        'i.issue_number',
        'i.type',
        'i.status',
        'i.priority',
        'i.summary',
        'i.description',
        'i.labels',
        'i.reporter_id',
        'i.assignee_id',
        'i.stage_id',
        'i.created_at',
        'i.updated_at'
      ])
      .where('i.project_id', '=', projectId);
    let countQuery = db
      .selectFrom('issues as i')
      .select(sql<number>`count(*)::int`.as('total'))
      .where('i.project_id', '=', projectId);

    if (query.issueId) {
      rowsQuery = rowsQuery.where('i.id', '=', query.issueId);
      countQuery = countQuery.where('i.id', '=', query.issueId);
    }
    if (query.status) {
      rowsQuery = rowsQuery.where('i.status', '=', query.status);
      countQuery = countQuery.where('i.status', '=', query.status);
    }
    if (query.q) {
      const search = `%${query.q}%`;
      rowsQuery = rowsQuery.where((eb) => eb.or([eb('i.summary', 'ilike', search), eb('i.description', 'ilike', search)]));
      countQuery = countQuery.where((eb) => eb.or([eb('i.summary', 'ilike', search), eb('i.description', 'ilike', search)]));
    }

    const [rows, countRow] = await Promise.all([
      rowsQuery.orderBy('i.issue_number', 'desc').limit(query.limit).offset(query.offset).execute(),
      countQuery.executeTakeFirstOrThrow()
    ]);

    const links = await linkedTasks(db, actor.workspaceId, rows.map(row => row.id));
    const items: Issue[] = rows.map((row) => ({
      id: row.id,
      projectId: row.project_id,
      key: formatIssueKey(row.project_key, row.issue_number),
      type: row.type,
      status: row.status,
      priority: row.priority,
      summary: row.summary,
      description: row.description,
      labels: row.labels,
      reporterId: row.reporter_id,
      assigneeId: row.assignee_id,
      stageId: row.stage_id,
      ...(links.has(row.id) ? { linkedTask: links.get(row.id)! } : {}),
      createdAt: row.created_at.toISOString(),
      updatedAt: row.updated_at.toISOString()
    }));

    res.json({ items, total: Number(countRow.total), limit: query.limit, offset: query.offset });
  })
);

projectsRouter.post(
  '/:projectId/issues',
  route(async (req, res) => {
    const actor = auth(req);
    const projectId = parse(uuid, param(req, 'projectId'));
    const body = parse(issueInput, req.body);
    const issueId = await db.transaction().execute(async (trx) => {
      const project = await trx
        .selectFrom('projects')
        .select(['id', 'workspace_id', 'project_key', 'next_issue_number'])
        .where('id', '=', projectId)
        .where('workspace_id', '=', actor.workspaceId)
        .forUpdate()
        .executeTakeFirst();
      if (!project) throw notFound('Project');
      await assertWorkspaceAssignee(trx, actor.workspaceId, body.assigneeId);
      await assertStageOfProject(trx, projectId, body.stageId);
      if (actor.workspaceMode === 'team' && body.stageId && actor.role === 'member') {
        throw forbidden('Only workspace owners and admins can assign work to a Journey stage');
      }
      const issue = await trx
        .insertInto('issues')
        .values({
          project_id: projectId,
          issue_number: project.next_issue_number,
          type: body.type,
          priority: body.priority,
          summary: body.summary,
          description: body.description,
          labels: body.labels,
          reporter_id: actor.userId,
          assignee_id: body.assigneeId ?? null,
          stage_id: body.stageId ?? null,
          updated_at: new Date()
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      await trx
        .updateTable('projects')
        .set({ next_issue_number: project.next_issue_number + 1, updated_at: new Date() })
        .where('id', '=', projectId)
        .execute();
      return issue.id;
    });

    res.status(201).json(await toIssue(db, projectId, issueId));
  })
);

projectsRouter.patch(
  '/:projectId/issues/:issueId',
  route(async (req, res) => {
    const actor = auth(req);
    const projectId = parse(uuid, param(req, 'projectId'));
    const issueId = parse(uuid, param(req, 'issueId'));
    const body = parse(issueUpdate, req.body);
    await db.transaction().execute(async trx => {
      await lockJourneyProject(trx, actor.workspaceId, projectId);
      const issue = await trx.selectFrom('issues').select(['assignee_id', 'stage_id'])
        .where('id', '=', issueId).where('project_id', '=', projectId).executeTakeFirst();
      if (!issue) throw notFound('Issue');
      if (actor.workspaceMode === 'team' && (issue.stage_id || body.stageId)) {
        if (actor.role === 'member' && (body.assigneeId !== undefined || body.stageId !== undefined)) {
          throw forbidden('Only workspace owners and admins can manage Journey assignments');
        }
        if (body.status !== undefined) {
          assertCanDoJourneyWork(actor, issue);
          if (body.assigneeId !== undefined) assertCanDoJourneyWork(actor, { assignee_id: body.assigneeId });
        }
      }
      await assertWorkspaceAssignee(trx, actor.workspaceId, body.assigneeId);
      await assertStageOfProject(trx, projectId, body.stageId);

      const updates = {
        ...(body.type !== undefined ? { type: body.type } : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
        ...(body.priority !== undefined ? { priority: body.priority } : {}),
        ...(body.summary !== undefined ? { summary: body.summary } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(body.labels !== undefined ? { labels: body.labels } : {}),
        ...(body.assigneeId !== undefined ? { assignee_id: body.assigneeId } : {}),
        ...(body.stageId !== undefined ? { stage_id: body.stageId } : {})
      };
      const updated = await trx
        .updateTable('issues')
        .set({ ...updates, updated_at: new Date() })
        .where('id', '=', issueId)
        .where('project_id', '=', projectId)
        .returning('id')
        .executeTakeFirst();
      if (!updated) throw notFound('Issue');
    });
    res.json(await toIssue(db, projectId, issueId));
  })
);
