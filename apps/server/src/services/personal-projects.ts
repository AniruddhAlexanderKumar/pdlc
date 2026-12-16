import { randomBytes } from 'node:crypto';
import { sql } from 'kysely';
import { ADAPTIVE_CATEGORY_LABELS, adaptivePlanSchema, type AdaptiveCategory, type PersonalProject, type ProjectDestination } from '@sv/shared';
import type { AuthContext } from '../auth/session.js';
import { db, type Db } from '../db/index.js';
import { badRequest, conflict, notFound } from '../lib/http.js';
import { activateAdaptiveJourney, prepareAdaptiveJourney } from './adaptive-journey.js';
import { lockJourneyProject } from './journey-progression.js';

function projectIndex(executor: Db, actor: AuthContext) {
  return executor.selectFrom('projects as p')
    .leftJoin('products as product', join => join.onRef('product.project_id', '=', 'p.id').onRef('product.workspace_id', '=', 'p.workspace_id'))
    .leftJoin('personal_project_resume as resume', join => join.onRef('resume.project_id', '=', 'p.id')
      .onRef('resume.workspace_id', '=', 'p.workspace_id').on('resume.user_id', '=', actor.userId))
    .where('p.workspace_id', '=', actor.workspaceId)
    .select(['p.id', 'p.project_key', 'p.name', 'p.description', 'p.original_idea', 'p.created_at', 'p.updated_at',
      'p.journey_source', 'p.archived_at', 'product.id as product_id', 'product.category as product_category', 'resume.destination', 'resume.step_id', 'resume.accessed_at']);
}

function toProject(row: Awaited<ReturnType<ReturnType<typeof projectIndex>['executeTakeFirstOrThrow']>>): PersonalProject {
  return {
    id: row.id,
    key: row.project_key,
    name: row.name,
    description: row.description,
    originalIdea: row.original_idea ?? row.description,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    archivedAt: row.archived_at?.toISOString() ?? null,
    productId: row.product_id,
    source: row.journey_source,
    resume: row.accessed_at && row.destination ? {
      destination: row.destination, stepId: row.step_id, accessedAt: row.accessed_at.toISOString()
    } : null
  };
}

export async function listPersonalProjects(actor: AuthContext) {
  const rows = await projectIndex(db, actor).orderBy(sql`coalesce(resume.accessed_at,p.updated_at)`, 'desc').orderBy('p.id').execute();
  return rows.map(toProject);
}

export async function readPersonalProject(actor: AuthContext, projectId: string) {
  const row = await projectIndex(db, actor).where('p.id', '=', projectId).executeTakeFirst();
  if (!row) throw notFound('Project');
  return toProject(row);
}

// Share only identical, simultaneous retries in this worker. PostgreSQL still arbitrates all writes.
const pendingPlans = new Map<string, ReturnType<typeof prepareAdaptiveJourney>>();
function planOnce(actor: AuthContext, requestId: string, idea: string, selection?: AdaptiveCategory) {
  const key = JSON.stringify([actor.workspaceId, actor.userId, requestId, idea, selection]);
  const running = pendingPlans.get(key);
  if (running) return running;
  const plan = prepareAdaptiveJourney(actor, { idea, category: selection }).finally(() => pendingPlans.delete(key));
  pendingPlans.set(key, plan);
  return plan;
}

export async function initializePersonalProject(actor: AuthContext, requestId: string, idea: string, selection?: AdaptiveCategory) {
  const previous = (executor: Db) => projectIndex(executor, actor).where('p.created_by', '=', actor.userId)
    .where('p.initialization_key', '=', requestId).executeTakeFirst();
  const replay = (row: NonNullable<Awaited<ReturnType<typeof previous>>>) => {
    if (selection && row.product_category !== ADAPTIVE_CATEGORY_LABELS[selection]) throw conflict('This request already used a different product type.');
    if (row.original_idea !== idea) throw conflict('This creation request already belongs to a different idea.');
    return toProject(row);
  };
  const existing = await previous(db);
  if (existing) return replay(existing);

  // The existing generator chooses the safety checkpoints and validates the plan before any write.
  const draft = await planOnce(actor, requestId, idea, selection);
  const category = ADAPTIVE_CATEGORY_LABELS[draft.plan.profile.category];
  const plan = adaptivePlanSchema.parse({
    ...draft.plan,
    profile: {
      ...draft.plan.profile,
      objective: draft.plan.profile.objective ?? draft.plan.stages[0]?.activities[0]?.description.slice(0, 240),
      provenance: { ...draft.plan.profile.provenance!, objective: draft.plan.profile.provenance?.objective === 'explicit' ? 'explicit' : 'inferred' },
      statedRequirements: draft.plan.profile.statedRequirements?.length ? draft.plan.profile.statedRequirements
        : idea.split(/[.!?;\n]+(?=\s|$)/).map(text => text.trim())
          .filter(text => text.length <= 300 && /\b(?:must|needs?|should|requires?|under|within|tracks?|reminds?|at least|up to)\b/i.test(text)).slice(0, 8),
      assumptions: selection ? draft.plan.profile.assumptions : [`Product category to confirm: ${category}.`, ...(draft.plan.profile.assumptions ?? []).slice(0, 5)]
    }
  });

  return db.transaction().execute(async trx => {
    await sql`SELECT pg_advisory_xact_lock(hashtextextended(${`personal-project:${actor.workspaceId}:${actor.userId}:${requestId}`}, 0))`.execute(trx);
    const committed = await previous(trx);
    if (committed) return replay(committed);
    const project = await trx.insertInto('projects').values({
      workspace_id: actor.workspaceId, project_key: `P${randomBytes(4).toString('hex').toUpperCase()}`,
      name: plan.name, description: idea, original_idea: idea, journey_source: draft.source,
      initialization_key: requestId, created_by: actor.userId, updated_at: new Date()
    }).returning('id').executeTakeFirstOrThrow();
    await activateAdaptiveJourney(trx, project.id, actor.userId, plan);
    const product = await trx.insertInto('products').values({
      workspace_id: actor.workspaceId, project_id: project.id, name: plan.name, category,
      description: idea, stage: 'Idea', target_price: null, created_by: actor.userId, updated_at: new Date()
    }).returning('id').executeTakeFirstOrThrow();
    await trx.insertInto('stage_history').values({
      product_id: product.id, from_stage: null, to_stage: 'Idea', user_id: actor.userId
    }).execute();
    return toProject(await projectIndex(trx, actor).where('p.id', '=', project.id).executeTakeFirstOrThrow());
  });
}

export async function updatePersonalProject(actor: AuthContext, projectId: string, changes: { name?: string; description?: string; archived?: boolean }) {
  await db.transaction().execute(async trx => {
    await lockJourneyProject(trx, actor.workspaceId, projectId);
    const now = new Date();
    await trx.updateTable('projects').where('id', '=', projectId).where('workspace_id', '=', actor.workspaceId)
      .set(eb => ({
        updated_at: now,
        ...(changes.name === undefined ? {} : { name: changes.name }),
        ...(changes.description === undefined ? {} : { description: changes.description, original_idea: eb.fn.coalesce('original_idea', 'description') }),
        ...(changes.archived === undefined ? {} : { archived_at: changes.archived ? now : null })
      })).execute();
    if (changes.name !== undefined || changes.description !== undefined) {
      await trx.updateTable('products').where('workspace_id', '=', actor.workspaceId).where('project_id', '=', projectId)
        .set({ name: changes.name, description: changes.description, updated_at: now }).execute();
    }
  });
  return readPersonalProject(actor, projectId);
}

export async function rememberPersonalProject(actor: AuthContext, projectId: string, destination: ProjectDestination, stepId: string | null) {
  await db.transaction().execute(async trx => {
    await lockJourneyProject(trx, actor.workspaceId, projectId);
    if (stepId) {
      const step = await trx.selectFrom('journey_activities').select('id').where('project_id', '=', projectId).where('id', '=', stepId).executeTakeFirst();
      if (!step) throw badRequest('That step belongs to another project or is no longer available.');
    }
    const values = { destination, step_id: stepId, accessed_at: new Date() };
    await trx.insertInto('personal_project_resume')
      .values({ workspace_id: actor.workspaceId, project_id: projectId, user_id: actor.userId, ...values })
      .onConflict(oc => oc.columns(['user_id', 'project_id']).doUpdateSet(values)).execute();
  });
}
