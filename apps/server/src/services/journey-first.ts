import { sql } from 'kysely';
import {
  deriveJourneyView,
  adaptiveProfileSchema,
  journeyTemplate,
  type JourneyActivityKind,
  type JourneyActivityStatus,
  type IssuePriority,
  type JourneyActivity,
  type JourneyArtifact,
  type JourneyIssue,
  type JourneyActivityHistory,
  type JourneyTemplateId,
  type ProjectJourneyView,
  type JourneyReviewState
} from '@sv/shared';
import { db, type Db } from '../db/index.js';
import { badRequest, notFound } from '../lib/http.js';
import { buildJourneyProgress, listProgressEvidence } from './journey-progression.js';

/**
 * Journey-first core: creates a project's journey on demand and builds the
 * derived view the Journey workspace, AI Assistant and tests all consume.
 *
 * Every query is scoped by workspace through the project join, so a journey
 * can never leak across workspaces regardless of which route asks for it.
 */

interface ProjectRow {
  id: string;
  workspace_id: string;
  project_key: string;
  name: string;
  description: string;
}

export async function findProject(workspaceId: string, projectId: string, executor: Db = db): Promise<ProjectRow | undefined> {
  return executor
    .selectFrom('projects')
    .select(['id', 'workspace_id', 'project_key', 'name', 'description'])
    .where('id', '=', projectId)
    .where('workspace_id', '=', workspaceId)
    .executeTakeFirst();
}

export async function requireProject(workspaceId: string, projectId: string, executor: Db = db): Promise<ProjectRow> {
  const project = await findProject(workspaceId, projectId, executor);
  if (!project) throw notFound('Project');
  return project;
}

/**
 * Guarantees the project has a journey seeded from its template. Existing
 * journeys are never reseeded; an empty one (created by an interrupted first
 * open) is filled in. Safe to call on every request.
 */
export async function ensureProjectJourney(
  executor: Db,
  project: { id: string; created_by?: string | null },
  template: JourneyTemplateId,
  userId: string | null
): Promise<{ id: string; template: JourneyTemplateId }> {
  const existing = await executor
    .selectFrom('project_journeys')
    .select(['id', 'template'])
    .where('project_id', '=', project.id)
    .executeTakeFirst();
  if (existing) {
    const stageCount = await executor
      .selectFrom('journey_stages')
      .select(sql<number>`count(*)::int`.as('count'))
      .where('journey_id', '=', existing.id)
      .executeTakeFirst();
    if (Number(stageCount?.count ?? 0) > 0) return { id: existing.id, template: existing.template as JourneyTemplateId };
    await seedStages(executor, existing.id, project.id, existing.template as JourneyTemplateId);
    return { id: existing.id, template: existing.template as JourneyTemplateId };
  }

  const def = journeyTemplate(template);
  const journey = await executor
    .insertInto('project_journeys')
    .values({ project_id: project.id, template: def.id, created_by: userId })
    .returning(['id', 'template'])
    .executeTakeFirstOrThrow();
  await seedStages(executor, journey.id, project.id, def.id);
  return { id: journey.id, template: journey.template as JourneyTemplateId };
}

async function seedStages(
  executor: Db,
  journeyId: string,
  projectId: string,
  templateId: JourneyTemplateId
): Promise<void> {
  const def = journeyTemplate(templateId);
  for (const [index, stage] of def.stages.entries()) {
    const inserted = await executor
      .insertInto('journey_stages')
      .values({ journey_id: journeyId, project_id: projectId, name: stage.name, description: stage.description, position: index })
      .returning('id')
      .executeTakeFirstOrThrow();
    for (const [position, activity] of stage.activities.entries()) {
      await executor
        .insertInto('journey_activities')
        .values({
          stage_id: inserted.id,
          project_id: projectId,
          kind: activity.kind,
          title: activity.title,
          description: activity.description,
          position
        })
        .execute();
    }
  }
}

async function memberNames(workspaceId: string, executor: Db): Promise<Map<string, string>> {
  const rows = await sql<{ id: string; name: string }>`
    SELECT u.id, u.name FROM memberships m JOIN users u ON u.id = m.user_id
    WHERE m.workspace_id = ${workspaceId}::uuid`.execute(executor);
  return new Map(rows.rows.map((r) => [r.id, r.name]));
}

interface ActivityRow {
  id: string;
  stage_id: string;
  kind: JourneyActivityKind;
  title: string;
  description: string;
  status: JourneyActivityStatus;
  priority: IssuePriority;
  assignee_id: string | null;
  due_at: Date | null;
  position: number;
  blocked_reason: string;
  review_state: JourneyReviewState;
  reviewed_by: string | null;
  review_note: string;
  completed_at: Date | null;
  skipped_at: Date | null;
  skip_reason: string | null;
  completion_policy: unknown;
  created_at: Date;
  updated_at: Date;
}

async function loadArtifacts(workspaceId: string, projectId: string, executor: Db): Promise<Map<string, JourneyArtifact[]>> {
  const rows = await sql<{ id: string; title: string; kind: JourneyArtifact['type']; activity_id: string; revision: number }>`
    WITH documents AS (
      SELECT id, kind, title, head_revision, journey_activity_id FROM design_documents
        WHERE project_id=${projectId}::uuid AND workspace_id=${workspaceId}::uuid
      UNION ALL
      SELECT id, 'sketch', name, head_revision, journey_activity_id FROM cad_documents
        WHERE project_id=${projectId}::uuid AND workspace_id=${workspaceId}::uuid AND archived_at IS NULL
    )
    SELECT id, title, kind, journey_activity_id AS activity_id, head_revision AS revision FROM documents WHERE journey_activity_id IS NOT NULL
    UNION
    SELECT d.id, d.title, d.kind, r.activity_id, COALESCE((r.data->>'revision')::int,d.head_revision)
      FROM journey_records r JOIN documents d ON d.kind=r.kind AND d.id::text=r.data->>'designId'
      WHERE r.project_id=${projectId}::uuid AND r.activity_id IS NOT NULL
  `.execute(executor);
  const map = new Map<string, JourneyArtifact[]>();
  for (const row of rows.rows) {
    const artifacts = map.get(row.activity_id) ?? [];
    const query = new URLSearchParams({ project: projectId, step: row.activity_id });
    const path = row.kind === 'sketch' ? '/designs/cad/' : '/designs/';
    artifacts.push({ type: row.kind, id: row.id, title: row.title, revision: row.revision, url: `${path}${row.id}?${query}` });
    map.set(row.activity_id, artifacts);
  }
  return map;
}

/**
 * Builds the full derived journey view for a project. This is the single
 * source of truth for Journey progress, the AI Assistant's project context,
 * and every journey API response.
 */
type JourneyViewer = Pick<import('../auth/session.js').AuthContext, 'userId' | 'workspaceMode' | 'role'>;

export async function buildJourneyView(workspaceId: string, projectId: string, viewer?: JourneyViewer): Promise<ProjectJourneyView> {
  return db.transaction().setIsolationLevel('repeatable read').execute((trx) => readJourneyView(workspaceId, projectId, trx, viewer));
}

export async function readJourneyView(workspaceId: string, projectId: string, executor: Db, viewer?: JourneyViewer): Promise<ProjectJourneyView> {
  const project = await requireProject(workspaceId, projectId, executor);
  const journeyRow = await executor
    .selectFrom('project_journeys')
    .select(['id', 'name', 'template', 'adaptive_profile'])
    .where('project_id', '=', project.id)
    .executeTakeFirst();
  if (!journeyRow) throw notFound('Journey');

  const adaptiveProfile = journeyRow.adaptive_profile == null ? null : adaptiveProfileSchema.parse(journeyRow.adaptive_profile);
  const [stageRows, activityRows, issueRows, names, deps, artifacts, evidence, revisions] = await Promise.all([
    executor
      .selectFrom('journey_stages')
      .select(['id', 'name', 'description', 'position'])
      .where('journey_id', '=', journeyRow.id)
      .orderBy('position')
      .execute(),
    executor
      .selectFrom('journey_activities')
      .select([
        'id',
        'stage_id',
        'kind',
        'title',
        'description',
        'status',
        'priority',
        'assignee_id',
        'due_at',
        'position',
        'blocked_reason',
        'review_state',
        'reviewed_by',
        'review_note',
        'completed_at',
        'skipped_at',
        'skip_reason',
        'completion_policy',
        'created_at',
        'updated_at'
      ])
      .where('project_id', '=', project.id)
      .execute(),
    executor
      .selectFrom('issues as i')
      .leftJoin('users as u', 'u.id', 'i.assignee_id')
      .select(['i.id', 'i.stage_id', 'i.issue_number', 'i.summary', 'i.status', 'i.priority', 'i.assignee_id', 'u.name as assignee_name'])
      .where('i.project_id', '=', project.id)
      .where('i.stage_id', 'is not', null)
      .execute(),
    memberNames(workspaceId, executor),
    executor.selectFrom('journey_dependencies')
      .select(['activity_id', 'depends_on_id', 'is_required']).where('project_id', '=', project.id).execute(),
    loadArtifacts(workspaceId, project.id, executor),
    listProgressEvidence(executor, project.id),
    sql<{
      id: string; activity_id: string; action: string; detail: string; actor_name: string | null; created_at: Date;
    }>`
      SELECT r.id::text, r.activity_id, r.action, r.detail, u.name AS actor_name, r.created_at
      FROM journey_activity_revisions r LEFT JOIN users u ON u.id=r.actor_id
      WHERE r.project_id=${project.id}::uuid AND r.activity_id IS NOT NULL ORDER BY r.id DESC
    `.execute(executor)
  ]);
  const progress = buildJourneyProgress(activityRows, deps, evidence);
  const history = new Map<string, JourneyActivityHistory[]>();
  const comments = new Map<string, NonNullable<JourneyActivity['comments']>>();
  for (const row of revisions.rows) {
    if (row.action === 'comment') {
      const list = comments.get(row.activity_id) ?? [];
      list.push({ id: row.id, text: row.detail, authorName: row.actor_name, createdAt: row.created_at.toISOString() });
      comments.set(row.activity_id, list);
    } else {
      const list = history.get(row.activity_id) ?? [];
      list.push({ action: row.action, actorName: row.actor_name, detail: row.detail, createdAt: row.created_at.toISOString() });
      history.set(row.activity_id, list);
    }
  }

  const activities: JourneyActivity[] = activityRows.map((row) => {
    const step = progress.get(row.id)!;
    return {
      id: row.id,
      stageId: row.stage_id,
      kind: row.kind,
      title: row.title,
      description: row.description,
      status: row.status,
      priority: row.priority,
      assigneeId: row.assignee_id,
      assigneeName: row.assignee_id ? names.get(row.assignee_id) ?? null : null,
      dueAt: row.due_at ? row.due_at.toISOString() : null,
      position: row.position,
      blockedReason: row.blocked_reason,
      reviewState: row.review_state,
      reviewedByName: row.reviewed_by ? names.get(row.reviewed_by) ?? null : null,
      reviewNote: row.review_note,
      skipped: Boolean(row.skipped_at),
      skipReason: row.skip_reason,
      completionPolicy: step.policy,
      missingEvidence: step.missing,
      state: step.state,
      dependencies: step.dependencies,
      history: history.get(row.id) ?? [],
      comments: comments.get(row.id) ?? [],
      completedAt: row.completed_at ? row.completed_at.toISOString() : null,
      createdAt: row.created_at.toISOString(),
      updatedAt: row.updated_at.toISOString(),
      waitingOn: step.waitingOn,
      artifacts: artifacts.get(row.id) ?? []
    };
  });

  const issues: JourneyIssue[] = issueRows.map((row) => ({
    id: row.id,
    stageId: row.stage_id!,
    key: `${project.project_key}-${row.issue_number}`,
    summary: row.summary,
    status: row.status,
    priority: row.priority,
    assigneeId: row.assignee_id,
    assigneeName: row.assignee_name
  }));

  return deriveJourneyView({
    viewer,
    journey: { id: journeyRow.id, projectId: project.id, name: journeyRow.name, template: journeyRow.template as JourneyTemplateId, adaptiveProfile },
    stages: stageRows.map((s) => ({ id: s.id, name: s.name, description: s.description, position: s.position })),
    activities,
    issues,
    openRequirements: evidence.filter((item) => item.kind === 'requirement' && item.state !== 'Done')
      .map((item) => ({ activityId: item.activity_id, title: item.label, reason: 'Check that the product meets this requirement and record it as done.' }))
  });
}

/** Compact journey context for the AI Assistant — no per-activity detail. */
export async function journeyContextForProject(workspaceId: string, projectId: string) {
  try {
    const view = await buildJourneyView(workspaceId, projectId);
    return {
      template: view.journey.templateLabel,
      percent: view.summary.percent,
      stages: view.stages.map((s) => ({ name: s.name, state: s.state, percent: s.percent })),
      nextAction: view.summary.nextAction
        ? { stage: view.summary.nextAction.stageName, title: view.summary.nextAction.title, kind: view.summary.nextAction.kind }
        : null,
      blockers: view.stages.flatMap((s) => s.activities.filter((a) => a.status === 'blocked').map((a) => `${s.name}: ${a.title}`)),
      pendingApprovals: view.stages
        .flatMap((s) => s.activities.filter((a) => a.reviewState === 'pending').map((a) => `${s.name}: ${a.title}`)),
      upcomingMilestones: view.summary.upcomingMilestones.map((m) => ({ title: m.title, dueAt: m.dueAt }))
    };
  } catch {
    return null;
  }
}

export async function loadWorkspaceMembers(workspaceId: string) {
  const rows = await sql<{ id: string; name: string }>`
    SELECT u.id, u.name FROM memberships m JOIN users u ON u.id = m.user_id
    WHERE m.workspace_id = ${workspaceId}::uuid ORDER BY u.name`.execute(db);
  return rows.rows;
}

export async function requireStageOfProject(stageId: string, projectId: string, executor: Db = db): Promise<{ id: string; position: number; name: string }> {
  const stage = await executor
    .selectFrom('journey_stages')
    .select(['id', 'position', 'name'])
    .where('id', '=', stageId)
    .where('project_id', '=', projectId)
    .executeTakeFirst();
  if (!stage) throw notFound('Stage');
  return stage;
}

export async function requireActivityOfProject(activityId: string, projectId: string, executor: Db = db) {
  const activity = await executor
    .selectFrom('journey_activities')
    .selectAll()
    .where('id', '=', activityId)
    .where('project_id', '=', projectId)
    .executeTakeFirst();
  if (!activity) throw notFound('Activity');
  return activity;
}

export async function assertWorkspaceAssignee(workspaceId: string, assigneeId: string | null | undefined, executor: Db = db) {
  if (!assigneeId) return;
  const membership = await executor
    .selectFrom('memberships')
    .select('user_id')
    .where('workspace_id', '=', workspaceId)
    .where('user_id', '=', assigneeId)
    .executeTakeFirst();
  if (!membership) throw badRequest('Assignee must be a member of this workspace');
}

export async function nextStagePosition(journeyId: string, executor: Db = db): Promise<number> {
  const row = await executor
    .selectFrom('journey_stages')
    .select(sql<number>`coalesce(max(position), -1) + 1`.as('next'))
    .where('journey_id', '=', journeyId)
    .executeTakeFirst();
  return Number(row?.next ?? 0);
}

export async function nextActivityPosition(stageId: string, executor: Db = db): Promise<number> {
  const row = await executor
    .selectFrom('journey_activities')
    .select(sql<number>`coalesce(max(position), -1) + 1`.as('next'))
    .where('stage_id', '=', stageId)
    .executeTakeFirst();
  return Number(row?.next ?? 0);
}
