import { Router } from 'express';
import { sql } from 'kysely';
import { z } from 'zod';
import {
  JOURNEY_ACTIVITY_KINDS,
  JOURNEY_ACTIVITY_STATUSES,
  ISSUE_PRIORITIES,
  type AdaptiveCompletionPolicy,
  type JourneyActivityKind
} from '@sv/shared';
import { auth, type AuthContext } from '../auth/session.js';
import { db } from '../db/index.js';
import { badRequest, forbidden, notFound, parse, route, shortText, uuid } from '../lib/http.js';
import {
  assertWorkspaceAssignee,
  buildJourneyView,
  ensureProjectJourney,
  loadWorkspaceMembers,
  nextActivityPosition,
  nextStagePosition,
  requireProject,
  requireStageOfProject
} from '../services/journey-first.js';
import {
  appendJourneyRevision,
  assertCanDoJourneyWork,
  invalidateJourneyReview,
  journeyCompletionPolicy,
  journeyHasAdaptiveProfile,
  lockJourneyActivity,
  lockJourneyProject,
  requireJourneyAvailable,
  requireJourneyCompletion
} from '../services/journey-progression.js';
import { param } from './util.js';

export const journeysRouter = Router();
journeysRouter.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

const stageInput = z.object({
  name: shortText(120).min(1),
  description: shortText(2000).default('')
});

const activityInput = z.object({
  stageId: uuid,
  kind: z.enum(JOURNEY_ACTIVITY_KINDS),
  title: shortText(200).min(1),
  description: shortText(4000).default(''),
  priority: z.enum(ISSUE_PRIORITIES).default('Medium'),
  assigneeId: uuid.nullable().optional(),
  dueAt: z.string().datetime({ offset: true }).nullable().optional()
});

const activityPatch = activityInput.pick({ title: true, description: true, priority: true, assigneeId: true, dueAt: true })
  .partial().extend({
    status: z.enum(JOURNEY_ACTIVITY_STATUSES).optional(),
    blockedReason: shortText(500).optional()
  });

function requireJourneyManager(actor: AuthContext) {
  if (actor.role === 'member') throw forbidden('Only workspace owners and admins can make this change');
}

const customEvidence: Record<JourneyActivityKind, AdaptiveCompletionPolicy['evidence']> = {
  requirement: 'requirement', milestone: 'note', deliverable: 'file', document: 'file',
  approval: 'decision', decision: 'decision', risk: 'note'
};

function customActivityPolicy(kind: JourneyActivityKind, description: string): AdaptiveCompletionPolicy {
  return {
    evidence: customEvidence[kind],
    reviewRequired: kind === 'approval',
    optional: kind === 'risk',
    why: 'Keeping the work with this step gives your team a record they can refer to.',
    instructions: [description.slice(0, 240).trim() || 'Save the work that shows how you completed this step.'],
    effortMinutes: 30,
    example: 'Record what you did and add the materials your team needs to check it.',
    criteria: 'Save the required work and complete any review.'
  };
}

journeysRouter.get('/projects/:projectId', route(async (req, res) => {
  const actor = auth(req);
  const projectId = parse(uuid, param(req, 'projectId'));
  const project = await requireProject(actor.workspaceId, projectId);
  // Legacy projects can predate Journey. Serialize their first open with project writes.
  const existing = await db.selectFrom('project_journeys as j').innerJoin('journey_stages as s', 's.journey_id', 'j.id')
    .select('j.id').where('j.project_id', '=', projectId).executeTakeFirst();
  if (!existing) {
    await db.transaction().execute(async (trx) => {
      await lockJourneyProject(trx, actor.workspaceId, projectId);
      await ensureProjectJourney(trx, project, 'general', actor.userId);
    });
  }
  res.json(await buildJourneyView(actor.workspaceId, projectId));
}));

journeysRouter.get('/projects/:projectId/members', route(async (req, res) => {
  const actor = auth(req);
  await requireProject(actor.workspaceId, parse(uuid, param(req, 'projectId')));
  res.json(await loadWorkspaceMembers(actor.workspaceId));
}));

journeysRouter.post('/projects/:projectId/stages', route(async (req, res) => {
  const actor = auth(req);
  const projectId = parse(uuid, param(req, 'projectId'));
  const body = parse(stageInput, req.body);
  const stage = await db.transaction().execute(async (trx) => {
    const project = await requireProject(actor.workspaceId, projectId, trx);
    await lockJourneyProject(trx, actor.workspaceId, projectId);
    if (actor.workspaceMode === 'team' || await journeyHasAdaptiveProfile(trx, projectId)) requireJourneyManager(actor);
    const journey = await ensureProjectJourney(trx, project, 'general', actor.userId);
    return trx.insertInto('journey_stages').values({
      journey_id: journey.id, project_id: project.id, name: body.name, description: body.description,
      position: await nextStagePosition(journey.id, trx)
    }).returning(['id', 'name', 'description', 'position']).executeTakeFirstOrThrow();
  });
  res.status(201).json(stage);
}));

journeysRouter.patch('/stages/:stageId', route(async (req, res) => {
  const actor = auth(req);
  const stageId = parse(uuid, param(req, 'stageId'));
  const body = parse(stageInput.partial(), req.body);
  const stage = await db.transaction().execute(async (trx) => {
    const current = await trx.selectFrom('journey_stages as s').innerJoin('projects as p', 'p.id', 's.project_id')
      .select('s.project_id').where('s.id', '=', stageId).where('p.workspace_id', '=', actor.workspaceId).executeTakeFirst();
    if (!current) throw notFound('Stage');
    await lockJourneyProject(trx, actor.workspaceId, current.project_id);
    if (actor.workspaceMode === 'team' || await journeyHasAdaptiveProfile(trx, current.project_id)) requireJourneyManager(actor);
    return trx.updateTable('journey_stages').where('id', '=', stageId).set({
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(body.description !== undefined ? { description: body.description } : {}),
      updated_at: new Date()
    }).returning(['id', 'name', 'description', 'position']).executeTakeFirstOrThrow();
  });
  res.json(stage);
}));

journeysRouter.post('/projects/:projectId/activities', route(async (req, res) => {
  const actor = auth(req);
  const projectId = parse(uuid, param(req, 'projectId'));
  const body = parse(activityInput, req.body);
  const activity = await db.transaction().execute(async (trx) => {
    const project = await requireProject(actor.workspaceId, projectId, trx);
    await lockJourneyProject(trx, actor.workspaceId, projectId);
    const adaptive = await journeyHasAdaptiveProfile(trx, projectId);
    if (adaptive || actor.workspaceMode === 'team') requireJourneyManager(actor);
    await ensureProjectJourney(trx, project, 'general', actor.userId);
    await requireStageOfProject(body.stageId, projectId, trx);
    await assertWorkspaceAssignee(actor.workspaceId, body.assigneeId, trx);
    const result = await trx.insertInto('journey_activities').values({
      stage_id: body.stageId, project_id: projectId, kind: body.kind, title: body.title, description: body.description,
      priority: body.priority, assignee_id: body.assigneeId ?? null, due_at: body.dueAt ? new Date(body.dueAt) : null,
      position: await nextActivityPosition(body.stageId, trx), created_by: actor.userId,
      completion_policy: adaptive ? JSON.stringify(customActivityPolicy(body.kind, body.description)) : null
    }).returning('id').executeTakeFirstOrThrow();
    await appendJourneyRevision(trx, { projectId, activityId: result.id, actorId: actor.userId, action: 'created', detail: 'Created this step.' });
    return result;
  });
  res.status(201).json({ id: activity.id });
}));

journeysRouter.patch('/activities/:activityId', route(async (req, res) => {
  const actor = auth(req);
  const activityId = parse(uuid, param(req, 'activityId'));
  const body = parse(activityPatch, req.body);
  const updated = await db.transaction().execute(async (trx) => {
    const activity = await lockJourneyActivity(trx, actor, activityId);
    const projectId = activity.project_id;
    const policy = journeyCompletionPolicy(activity.completion_policy);
    if (body.status !== undefined || body.blockedReason !== undefined) {
      assertCanDoJourneyWork(actor, activity);
      if (body.assigneeId !== undefined) assertCanDoJourneyWork(actor, { assignee_id: body.assigneeId });
    } else if (actor.workspaceMode === 'team' && actor.role === 'member') {
      throw forbidden('Only workspace owners and admins can configure team steps');
    }
    if (body.assigneeId !== undefined) {
      if (policy || actor.workspaceMode === 'team') requireJourneyManager(actor);
      await assertWorkspaceAssignee(actor.workspaceId, body.assigneeId, trx);
    }
    const blockedReason = body.blockedReason ?? activity.blocked_reason;
    if ((body.status ?? activity.status) === 'blocked' && !blockedReason.trim()) {
      throw badRequest('Say what is blocking this step so your team knows what to fix');
    }
    if (policy && body.status === 'in_review') throw badRequest('Use Ask for approval to submit this step for review');
    let evidence;
    if (body.status === 'completed' && (activity.status !== 'completed' || policy)) {
      evidence = await requireJourneyCompletion(trx, activity);
    }
    if (policy && body.status === 'in_progress' && activity.status === 'not_started') {
      await requireJourneyAvailable(trx, activity, false);
    }

    const now = new Date();
    const completed = body.status === 'completed' && activity.status !== 'completed';
    const reopened = body.status !== undefined && body.status !== 'completed' && activity.status === 'completed';
    const resetsReview = policy?.reviewRequired && body.status !== undefined && body.status !== 'completed'
      && ['pending', 'approved'].includes(activity.review_state);
    const result = await trx.updateTable('journey_activities').where('id', '=', activityId).set({
      ...(body.title !== undefined ? { title: body.title } : {}),
      ...(body.description !== undefined ? { description: body.description } : {}),
      ...(body.status !== undefined ? { status: body.status } : {}),
      ...(body.priority !== undefined ? { priority: body.priority } : {}),
      ...(body.assigneeId !== undefined ? { assignee_id: body.assigneeId } : {}),
      ...(body.dueAt !== undefined ? { due_at: body.dueAt ? new Date(body.dueAt) : null } : {}),
      ...(body.blockedReason !== undefined ? { blocked_reason: body.blockedReason } : {}),
      ...(body.status !== undefined && body.status !== 'blocked' ? { blocked_reason: '' } : {}),
      ...(completed ? { completed_at: now } : {}),
      ...(reopened ? { completed_at: null, skipped_at: null, skip_reason: null } : {}),
      ...(resetsReview ? { review_state: 'changes_requested', reviewed_at: null, reviewed_by: null } : {}),
      updated_at: now
    }).returning('id').executeTakeFirstOrThrow();
    await appendJourneyRevision(trx, {
      projectId, activityId, actorId: actor.userId,
      action: completed ? 'completed' : reopened ? 'reopened' : 'updated',
      detail: completed ? 'Completed this step.' : reopened ? 'Reopened work on this step.' : 'Updated step details.',
      evidence
    });
    return result;
  });
  res.json({ id: updated.id });
}));

journeysRouter.delete('/activities/:activityId', route(async (req, res) => {
  const actor = auth(req);
  const activityId = parse(uuid, param(req, 'activityId'));
  await db.transaction().execute(async (trx) => {
    const activity = await lockJourneyActivity(trx, actor, activityId);
    const projectId = activity.project_id;
    if (actor.workspaceMode === 'team' || await journeyHasAdaptiveProfile(trx, projectId)) {
      requireJourneyManager(actor);
      const saved = await sql<{ exists: boolean }>`
        SELECT EXISTS(
          SELECT 1 FROM journey_records WHERE activity_id=${activityId}::uuid
          UNION ALL SELECT 1 FROM design_documents WHERE journey_activity_id=${activityId}::uuid
          UNION ALL SELECT 1 FROM cad_documents WHERE journey_activity_id=${activityId}::uuid
          UNION ALL SELECT 1 FROM journey_activity_revisions WHERE activity_id=${activityId}::uuid
            AND action IN ('completed','skipped','comment','review_approved')
        ) AS exists`.execute(trx);
      if (activity.adaptive_key || activity.status === 'completed' || saved.rows[0].exists) {
        throw badRequest('This step is part of the approved plan or has saved work. Revise it or mark it not applicable when allowed.');
      }
    }
    await appendJourneyRevision(trx, { projectId, activityId, actorId: actor.userId, action: 'removed', detail: 'Removed this step.' });
    await trx.deleteFrom('journey_activities').where('id', '=', activityId).execute();
  });
  res.status(204).end();
}));

journeysRouter.post('/activities/:activityId/review', route(async (req, res) => {
  const actor = auth(req);
  const activityId = parse(uuid, param(req, 'activityId'));
  const { action, note } = parse(z.object({
    action: z.enum(['request', 'approve', 'changes']), note: shortText(1000).default('')
  }), req.body);
  const reviewState = await db.transaction().execute(async (trx) => {
    const activity = await lockJourneyActivity(trx, actor, activityId);
    const projectId = activity.project_id;
    const policy = journeyCompletionPolicy(activity.completion_policy);
    const team = actor.workspaceMode === 'team';
    if ((policy || team) && action !== 'request') requireJourneyManager(actor);
    if (action === 'request') assertCanDoJourneyWork(actor, activity);
    if (team && !activity.assignee_id) throw forbidden('Assign this step before recording a review');
    if (policy && !policy.reviewRequired) throw badRequest('This step does not require approval');
    if (action === 'approve' || (policy && action === 'changes')) {
      if (activity.review_state !== 'pending') throw badRequest('Ask for approval before recording a decision');
    }
    if (action === 'request' && ['pending', 'approved'].includes(activity.review_state)) {
      throw badRequest(activity.review_state === 'pending' ? 'This step is already waiting for review' : 'This step is already approved');
    }
    if (action === 'changes' && policy && !note) throw badRequest('Describe what needs to change');
    const evidence = action === 'changes' ? undefined : await requireJourneyAvailable(trx, activity, Boolean(policy));
    const now = new Date();
    const next = action === 'request' ? 'pending' : action === 'approve' ? 'approved' : 'changes_requested';
    const updates = action === 'request' ? {
      reviewed_by: null, reviewed_at: null,
      ...(policy ? { status: 'in_review' as const, completed_at: null } : {})
    } : {
      reviewed_by: actor.userId, reviewed_at: now,
      ...(action === 'approve' && (activity.kind === 'approval' || policy?.reviewRequired)
        ? team ? { status: 'in_progress' as const } : { status: 'completed' as const, completed_at: now } : {}),
      ...(action === 'changes' && (policy || activity.status === 'completed')
        ? { status: 'in_progress' as const, completed_at: null, skipped_at: null, skip_reason: null } : {})
    };
    await trx.updateTable('journey_activities').where('id', '=', activityId)
      .set({ ...updates, review_state: next, review_note: note, updated_at: now }).execute();
    await appendJourneyRevision(trx, {
      projectId, activityId, actorId: actor.userId,
      action: `review_${next}`,
      detail: note || (next === 'pending' ? 'Requested a review.' : next === 'approved' ? 'Approved this step.' : 'Requested changes.'),
      evidence
    });
    return next;
  });
  res.json({ id: activityId, reviewState });
}));

journeysRouter.post('/activities/:activityId/dependencies', route(async (req, res) => {
  const actor = auth(req);
  const activityId = parse(uuid, param(req, 'activityId'));
  const { dependsOnId } = parse(z.object({ dependsOnId: uuid }), req.body);
  if (dependsOnId === activityId) throw badRequest('An activity cannot depend on itself');
  await db.transaction().execute(async (trx) => {
    const activity = await lockJourneyActivity(trx, actor, activityId);
    if (activity.completion_policy || actor.workspaceMode === 'team') requireJourneyManager(actor);
    const target = await trx.selectFrom('journey_activities').select('title')
      .where('id', '=', dependsOnId).where('project_id', '=', activity.project_id).executeTakeFirst();
    if (!target) throw notFound('Activity to depend on');
    const cycle = await sql`
      WITH RECURSIVE prerequisites(id) AS (
        SELECT ${dependsOnId}::uuid
        UNION
        SELECT d.depends_on_id FROM journey_dependencies d JOIN prerequisites p ON p.id=d.activity_id
        WHERE d.project_id=${activity.project_id}::uuid
      )
      SELECT id FROM prerequisites WHERE id=${activityId}::uuid
    `.execute(trx);
    if (cycle.rows.length) throw badRequest('This dependency would make a circular chain');
    const inserted = await trx.insertInto('journey_dependencies')
      .values({ project_id: activity.project_id, activity_id: activityId, depends_on_id: dependsOnId, created_by: actor.userId })
      .onConflict((oc) => oc.columns(['activity_id', 'depends_on_id']).doNothing()).returning('id').executeTakeFirst();
    if (inserted) await appendJourneyRevision(trx, {
      projectId: activity.project_id, activityId, actorId: actor.userId,
      action: 'dependency_added', detail: `Added prerequisite: ${target.title}.`
    });
  });
  res.status(201).json({ ok: true });
}));

journeysRouter.delete('/activities/:activityId/dependencies/:depId', route(async (req, res) => {
  const actor = auth(req);
  const activityId = parse(uuid, param(req, 'activityId'));
  const dependsOnId = parse(uuid, param(req, 'depId'));
  await db.transaction().execute(async (trx) => {
    const activity = await lockJourneyActivity(trx, actor, activityId);
    if (activity.completion_policy || actor.workspaceMode === 'team') requireJourneyManager(actor);
    const dependency = await trx.selectFrom('journey_dependencies as d')
      .innerJoin('journey_activities as a', 'a.id', 'd.depends_on_id')
      .select(['d.id', 'd.is_required', 'a.title'])
      .where('d.activity_id', '=', activityId).where('d.depends_on_id', '=', dependsOnId).executeTakeFirst();
    if (!dependency) return;
    if (dependency.is_required) throw badRequest('This prerequisite belongs to the approved Journey');
    await trx.deleteFrom('journey_dependencies').where('id', '=', dependency.id).execute();
    await appendJourneyRevision(trx, {
      projectId: activity.project_id, activityId, actorId: actor.userId,
      action: 'dependency_removed', detail: `Removed prerequisite: ${dependency.title}.`
    });
  });
  res.status(204).end();
}));

const artifactInput = z.object({ artifactType: z.enum(['diagram', 'sketch', 'model']), artifactId: uuid });

journeysRouter.post('/activities/:activityId/link', route(async (req, res) => {
  const actor = auth(req);
  const activityId = parse(uuid, param(req, 'activityId'));
  const body = parse(artifactInput, req.body);
  await db.transaction().execute(async (trx) => {
    const activity = await lockJourneyActivity(trx, actor, activityId);
    assertCanDoJourneyWork(actor, activity);
    const sketch = body.artifactType === 'sketch';
    const table = sketch ? 'cad_documents' : 'design_documents';
    const typeFilter = sketch ? sql`AND archived_at IS NULL` : sql`AND kind=${body.artifactType}`;
    const updated = await sql<{ id: string; head_revision: number }>`
      UPDATE ${sql.table(table)}
      SET journey_activity_id=${activityId}::uuid, project_id=${activity.project_id}::uuid, updated_at=now()
      WHERE id=${body.artifactId}::uuid AND workspace_id=${actor.workspaceId}::uuid ${typeFilter}
        AND (project_id IS NULL OR project_id=${activity.project_id}::uuid)
        AND (journey_activity_id IS NULL OR journey_activity_id=${activityId}::uuid)
        AND (owner_id=${actor.userId}::uuid OR ${actor.role !== 'member'})
      RETURNING id, head_revision`.execute(trx);
    if (!updated.rows.length) throw notFound('Design');
    await invalidateJourneyReview(trx, activityId, activity.project_id, actor.userId);
    await appendJourneyRevision(trx, {
      projectId: activity.project_id, activityId, actorId: actor.userId, action: 'design_linked',
      detail: 'Linked a Design Studio artifact.', evidence: updated.rows[0]
    });
  });
  res.status(201).json({ ok: true });
}));

journeysRouter.post('/activities/:activityId/unlink', route(async (req, res) => {
  const actor = auth(req);
  const activityId = parse(uuid, param(req, 'activityId'));
  const body = parse(artifactInput, req.body);
  await db.transaction().execute(async (trx) => {
    const activity = await lockJourneyActivity(trx, actor, activityId);
    assertCanDoJourneyWork(actor, activity);
    const table = body.artifactType === 'sketch' ? 'cad_documents' : 'design_documents';
    const typeFilter = body.artifactType === 'sketch' ? sql`` : sql`AND kind=${body.artifactType}`;
    const updated = await sql<{ id: string; head_revision: number }>`
      UPDATE ${sql.table(table)} SET journey_activity_id=NULL, updated_at=now()
      WHERE id=${body.artifactId}::uuid AND workspace_id=${actor.workspaceId}::uuid ${typeFilter}
        AND journey_activity_id=${activityId}::uuid
        AND (owner_id=${actor.userId}::uuid OR ${actor.role !== 'member'})
      RETURNING id, head_revision`.execute(trx);
    if (updated.rows.length) {
      await invalidateJourneyReview(trx, activityId, activity.project_id, actor.userId);
      await appendJourneyRevision(trx, {
        projectId: activity.project_id, activityId, actorId: actor.userId, action: 'design_unlinked',
        detail: 'Unlinked a Design Studio artifact.', evidence: updated.rows[0]
      });
    }
  });
  res.status(204).end();
}));

journeysRouter.post('/activities/:activityId/skip', route(async (req, res) => {
  const actor = auth(req);
  const activityId = parse(uuid, param(req, 'activityId'));
  const { reason } = parse(z.object({ reason: shortText(1000).default('') }), req.body ?? {});
  await db.transaction().execute(async (trx) => {
    const activity = await lockJourneyActivity(trx, actor, activityId);
    const policy = journeyCompletionPolicy(activity.completion_policy);
    assertCanDoJourneyWork(actor, activity);
    const legacyOptional = activity.kind === 'risk'
      && ['Log technical feasibility risks', 'Log integration and security risks'].includes(activity.title);
    if (!(policy?.optional ?? legacyOptional)) throw badRequest('This step is required');
    if (policy && !reason) throw badRequest('Explain why this step does not apply');
    if (['completed', 'in_review'].includes(activity.status) || activity.review_state === 'pending') {
      throw badRequest('Only unfinished steps that are outside review can be marked not applicable');
    }
    await requireJourneyAvailable(trx, activity, false);
    const now = new Date();
    await trx.updateTable('journey_activities').where('id', '=', activityId)
      .set({ status: 'completed', skipped_at: now, skip_reason: reason || null, completed_at: now, updated_at: now }).execute();
    await appendJourneyRevision(trx, {
      projectId: activity.project_id, activityId, actorId: actor.userId, action: 'skipped',
      detail: reason || 'Skipped this optional step.'
    });
  });
  res.status(204).end();
}));

journeysRouter.post('/activities/:activityId/comments', route(async (req, res) => {
  const actor = auth(req);
  const activityId = parse(uuid, param(req, 'activityId'));
  const { text } = parse(z.object({ text: shortText(2000).min(1) }), req.body);
  await db.transaction().execute(async (trx) => {
    const activity = await lockJourneyActivity(trx, actor, activityId);
    await appendJourneyRevision(trx, {
      projectId: activity.project_id, activityId, actorId: actor.userId, action: 'comment', detail: text
    });
  });
  res.status(201).json({ ok: true });
}));
