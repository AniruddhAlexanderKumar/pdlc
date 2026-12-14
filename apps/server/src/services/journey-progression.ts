import { sql } from 'kysely';
import {
  adaptiveCompletionPolicySchema,
  type AdaptiveCompletionPolicy,
  type JourneyActivityStatus,
  type JourneyReviewState,
  type JourneyTaskState,
  type JourneyWaitingOn
} from '@sv/shared';
import type { AuthContext } from '../auth/session.js';
import { type Db } from '../db/index.js';
import { badRequest, forbidden, notFound } from '../lib/http.js';

/** Acquire before any Journey or supporting evidence write for this project. */
export async function lockJourneyProject(trx: Db, workspaceId: string, projectId: string): Promise<void> {
  const project = await trx.selectFrom('projects').select('id')
    .where('workspace_id', '=', workspaceId).where('id', '=', projectId)
    .forUpdate().executeTakeFirst();
  if (!project) throw notFound('Project');
}

/** Check under the project lock before adding a prerequisite. */
export async function assertAcyclicJourneyDependency(trx: Db, projectId: string, activityId: string, prerequisiteId: string) {
  if (prerequisiteId === activityId) throw badRequest('An activity cannot depend on itself');
  const cycle = await sql`
    WITH RECURSIVE prerequisites(id) AS (
      SELECT ${prerequisiteId}::uuid
      UNION
      SELECT d.depends_on_id FROM journey_dependencies d JOIN prerequisites p ON p.id=d.activity_id
      WHERE d.project_id=${projectId}::uuid
    )
    SELECT id FROM prerequisites WHERE id=${activityId}::uuid
  `.execute(trx);
  if (cycle.rows.length) throw badRequest('This dependency would make a circular chain');
}

export async function appendJourneyRevision(trx: Db, entry: {
  projectId: string;
  activityId: string;
  actorId: string | null;
  action: string;
  detail: string;
  evidence?: unknown;
}) {
  await sql`
    INSERT INTO journey_activity_revisions (project_id, activity_id, actor_id, action, detail, snapshot)
    SELECT a.project_id, a.id, ${entry.actorId}::uuid, ${entry.action}, ${entry.detail},
      jsonb_build_object('activity', to_jsonb(a), 'evidence', ${JSON.stringify(entry.evidence ?? null)}::jsonb)
    FROM journey_activities a WHERE a.id=${entry.activityId}::uuid AND a.project_id=${entry.projectId}::uuid
  `.execute(trx);
}

export async function journeyHasAdaptiveProfile(executor: Db, projectId: string): Promise<boolean> {
  const row = await executor.selectFrom('project_journeys').select('adaptive_profile')
    .where('project_id', '=', projectId).executeTakeFirst();
  return row?.adaptive_profile != null;
}

export async function lockJourneyActivity(trx: Db, actor: AuthContext, id: string) {
  const owner = await trx.selectFrom('journey_activities as a')
    .innerJoin('projects as p', 'p.id', 'a.project_id')
    .where('a.id', '=', id).where('p.workspace_id', '=', actor.workspaceId)
    .select('a.project_id').executeTakeFirst();
  if (!owner) throw notFound('Activity');
  await lockJourneyProject(trx, actor.workspaceId, owner.project_id);
  const activity = await trx.selectFrom('journey_activities').selectAll()
    .where('id', '=', id).where('project_id', '=', owner.project_id).executeTakeFirst();
  if (!activity) throw notFound('Activity');
  return activity;
}

export function assertCanDoJourneyWork(actor: AuthContext, activity: { assignee_id: string | null }) {
  if (actor.workspaceMode !== 'team') return;
  if (!activity.assignee_id) throw forbidden('A workspace owner or admin must assign this work first');
  if (activity.assignee_id !== actor.userId) throw forbidden('Only the assigned person can do this work');
}

export function canEditJourneyDesign(actor: AuthContext, design: {
  journey_activity_id: string | null;
  assignee_id: string | null;
  owner_id: string | null;
}) {
  if (actor.workspaceMode === 'team' && design.journey_activity_id) return design.assignee_id === actor.userId;
  return design.owner_id === actor.userId || actor.role !== 'member';
}

export function journeyCompletionPolicy(value: unknown): AdaptiveCompletionPolicy | null {
  return value == null ? null : adaptiveCompletionPolicySchema.parse(value);
}

export interface JourneyEvidence {
  activity_id: string;
  id: string;
  kind: string;
  label: string;
  state: string | null;
  outcome: string | null;
  revision: number | null;
  version_id: string | null;
}

/** Return specific evidence records and revisions so checks and history use identical inputs. */
export async function listProgressEvidence(executor: Db, projectId: string): Promise<JourneyEvidence[]> {
  const { rows } = await sql<JourneyEvidence>`
    WITH project AS (SELECT id, workspace_id FROM projects WHERE id=${projectId}::uuid),
    evidence AS (
      SELECT r.activity_id, r.id, r.kind, r.label, r.data->>'state' AS state, r.data->>'outcome' AS outcome,
        NULL::int AS revision, file.id AS version_id
      FROM journey_records r JOIN project p ON p.id=r.project_id
      LEFT JOIN LATERAL (
        SELECT v.id FROM journey_file_versions v WHERE v.record_id=r.id ORDER BY v.sequence DESC LIMIT 1
      ) file ON r.kind='file'
      WHERE r.activity_id IS NOT NULL AND r.kind NOT IN ('diagram','model','sketch') AND (r.kind<>'file' OR file.id IS NOT NULL)
    ), documents AS (
      SELECT d.id, d.kind, d.title, d.head_revision, d.journey_activity_id, false AS archived FROM design_documents d
        JOIN project p ON p.id=d.project_id AND p.workspace_id=d.workspace_id
      UNION ALL
      SELECT d.id, 'sketch', d.name, d.head_revision, d.journey_activity_id, d.archived_at IS NOT NULL FROM cad_documents d
        JOIN project p ON p.id=d.project_id AND p.workspace_id=d.workspace_id
    ), links AS (
      SELECT journey_activity_id AS activity_id, id, kind, title, head_revision AS revision FROM documents
        WHERE journey_activity_id IS NOT NULL AND NOT archived
      UNION
      SELECT r.activity_id, d.id, d.kind, d.title, COALESCE((r.data->>'revision')::int,d.head_revision)
      FROM journey_records r JOIN project p ON p.id=r.project_id
        JOIN documents d ON d.id::text=r.data->>'designId' AND d.kind=r.kind
      WHERE r.activity_id IS NOT NULL AND (NOT d.archived OR r.data ? 'revision')
    )
    SELECT * FROM evidence
    UNION ALL
    SELECT l.activity_id, l.id, l.kind, l.title, NULL, NULL, l.revision, NULL
    FROM links l
      LEFT JOIN design_revisions d ON l.kind IN ('diagram','model') AND d.document_id=l.id AND d.revision=l.revision
      LEFT JOIN cad_document_revisions c ON l.kind='sketch' AND c.document_id=l.id AND c.revision=l.revision
    WHERE (l.kind='model' AND d.source IS NOT NULL AND l.revision>1)
      OR (l.kind='diagram' AND jsonb_array_length(d.source->'nodes')>0)
      OR (l.kind='diagram' AND EXISTS (
        SELECT 1 FROM journey_activities a JOIN project_journeys j ON j.project_id=a.project_id
        WHERE a.id=l.activity_id AND a.completion_policy->>'evidence'='design' AND (
          (d.source ? 'screens' AND COALESCE(j.adaptive_profile->>'category','') NOT IN ('physical','mechanical','electronics')
            AND jsonb_path_exists(d.source,'$.screens[*].elements[*] ? (@.type != "Image" || exists(@.image))'))
          OR (d.original_file IS NOT NULL AND d.source ? 'external' AND
              lower(d.source#>>'{external,file,name}') ~ CASE
                WHEN j.adaptive_profile->>'category' IN ('physical','mechanical') THEN '[.](stl|obj|glb|gltf|step|stp|iges|igs|dxf|pdf)$'
                WHEN j.adaptive_profile->>'category' IN ('software','digital') THEN '[.](png|jpe?g|pdf|svg)$'
                ELSE '[.](png|jpe?g|pdf|svg|stl|obj|glb|gltf|step|stp|iges|igs|dxf)$' END)
        )))
      OR (l.kind='sketch' AND jsonb_array_length(c.source->'entities')>0)
  `.execute(executor);
  return rows;
}

const evidencePrompt: Record<AdaptiveCompletionPolicy['evidence'], string> = {
  note: 'Save a written response for this step.',
  research: 'Record your research findings or add a supporting file.',
  file: 'Upload a supporting file.',
  requirement: 'Record at least one requirement.',
  budget: 'Record your budget or cost estimate.',
  design: 'Link a design with saved work or upload a design file.',
  prototype: 'Link a prototype design or upload a file showing the prototype.',
  test: 'Record a passing test result.',
  decision: 'Save the decision and why you made it.'
};

export function missingJourneyEvidence(policy: AdaptiveCompletionPolicy | null, evidence: JourneyEvidence[]): string[] {
  if (!policy) return [];
  if (policy.studioRequired && !evidence.some(({ kind }) => ['diagram', 'sketch', 'model'].includes(kind))) {
    return ['Save a diagram, sketch or 3D model in Design Studio and link it to this task.'];
  }
  const options = policy.evidence === 'research' ? ['research', 'file']
    : policy.evidence === 'design' || policy.evidence === 'prototype' ? ['diagram', 'sketch', 'model', 'file']
    : [policy.evidence];
  const matching = evidence.filter(({ kind }) => options.includes(kind));
  if (!matching.length) return [evidencePrompt[policy.evidence]];
  if (policy.evidence === 'test' && matching.some(({ outcome }) => outcome !== 'passed')) {
    return ['Resolve failed or inconclusive tests and record passing results.'];
  }
  return [];
}

export interface JourneyProgressActivity {
  id: string;
  title: string;
  status: JourneyActivityStatus;
  review_state: JourneyReviewState;
  completion_policy: unknown;
  skipped_at: Date | null;
}

export function buildJourneyProgress(
  activities: JourneyProgressActivity[],
  dependencies: { activity_id: string; depends_on_id: string; is_required?: boolean }[],
  evidence: JourneyEvidence[]
) {
  const activitiesById = new Map(activities.map((activity) => [activity.id, activity]));
  const dependenciesById = new Map<string, (JourneyProgressActivity & { required: boolean })[]>();
  for (const dependency of dependencies) {
    const target = activitiesById.get(dependency.depends_on_id);
    if (!target) continue;
    const targets = dependenciesById.get(dependency.activity_id) ?? [];
    targets.push({ ...target, required: Boolean(dependency.is_required) });
    dependenciesById.set(dependency.activity_id, targets);
  }
  const evidenceById = new Map<string, JourneyEvidence[]>();
  for (const item of evidence) {
    const items = evidenceById.get(item.activity_id) ?? [];
    items.push(item);
    evidenceById.set(item.activity_id, items);
  }
  const details = new Map(activities.map((activity) => {
    const policy = journeyCompletionPolicy(activity.completion_policy);
    const missing = activity.skipped_at ? [] : missingJourneyEvidence(policy, evidenceById.get(activity.id) ?? []);
    const complete = activity.status === 'completed'
      && (!policy || activity.skipped_at || (!missing.length && (!policy.reviewRequired || activity.review_state === 'approved')));
    return [activity.id, { policy, missing, complete }];
  }));
  const completeById = new Map<string, boolean>();
  const checking = new Set<string>();
  function isComplete(id: string): boolean {
    if (completeById.has(id)) return completeById.get(id)!;
    // Historical clients could create cycles. A cyclic chain cannot unlock work.
    if (!details.get(id)?.complete || checking.has(id)) return false;
    checking.add(id);
    const complete = (dependenciesById.get(id) ?? []).every((dependency) => isComplete(dependency.id));
    checking.delete(id);
    completeById.set(id, complete);
    return complete;
  }
  return new Map(activities.map((activity) => {
    const detail = details.get(activity.id)!;
    const targets = (dependenciesById.get(activity.id) ?? []).sort((left, right) =>
      left.title.localeCompare(right.title) || left.id.localeCompare(right.id)
    );
    const asDependency = ({ id, title, status, required }: JourneyProgressActivity & { required: boolean }): JourneyWaitingOn => ({ id, title, status, required });
    const waitingOn = targets.filter((target) => !isComplete(target.id)).map(asDependency);
    let state: JourneyTaskState = 'available';
    // Legacy records preserve their progress when the new policy does not apply.
    if (activity.status === 'completed' && (!detail.policy || isComplete(activity.id))) state = 'completed';
    else if (waitingOn.length || activity.status === 'blocked') state = 'locked';
    else if (activity.review_state === 'changes_requested' || activity.status === 'completed') state = 'needs_revision';
    else if (activity.review_state === 'pending' || activity.status === 'in_review') state = 'in_review';
    else if (activity.status === 'in_progress') state = 'in_progress';
    return [activity.id, { ...detail, state, waitingOn, dependencies: targets.map(asDependency) }];
  }));
}

export async function requireJourneyAvailable(
  trx: Db,
  activity: JourneyProgressActivity & { project_id: string; blocked_reason: string },
  needsEvidence: boolean
) {
  if (activity.status === 'blocked') throw badRequest(activity.blocked_reason || 'Clear the blocker first');
  const [activities, dependencies, evidence] = await Promise.all([
    trx.selectFrom('journey_activities')
      .select(['id', 'title', 'status', 'review_state', 'completion_policy', 'skipped_at'])
      .where('project_id', '=', activity.project_id).execute(),
    trx.selectFrom('journey_dependencies').select(['activity_id', 'depends_on_id', 'is_required'])
      .where('project_id', '=', activity.project_id).execute(),
    listProgressEvidence(trx, activity.project_id)
  ]);
  const progress = buildJourneyProgress(activities, dependencies, evidence).get(activity.id);
  const waiting = progress?.waitingOn[0];
  if (waiting) throw badRequest(`Finish "${waiting.title}" first`);
  if (needsEvidence && progress?.missing.length) throw badRequest(progress.missing[0]);
  return evidence.filter((item) => item.activity_id === activity.id);
}

export async function requireJourneyCompletion(
  trx: Db,
  activity: Parameters<typeof requireJourneyAvailable>[1] & { kind: string }
) {
  const policy = journeyCompletionPolicy(activity.completion_policy);
  if ((activity.kind === 'approval' || policy?.reviewRequired) && activity.review_state !== 'approved') {
    throw badRequest('Ask for approval and record the decision to finish this step');
  }
  return requireJourneyAvailable(trx, activity, Boolean(policy));
}

/** Record edits during a review make the previous review stale. Keep the prior review in the ledger. */
export async function invalidateJourneyReview(trx: Db, activityId: string, projectId: string, actorId: string) {
  const activity = await trx.selectFrom('journey_activities').select(['completion_policy', 'review_state'])
    .where('id', '=', activityId).where('project_id', '=', projectId).executeTakeFirst();
  if (!activity || !journeyCompletionPolicy(activity.completion_policy)?.reviewRequired
    || !['pending', 'approved'].includes(activity.review_state)) return;
  await trx.updateTable('journey_activities').where('id', '=', activityId)
    .set({
      status: 'in_progress', completed_at: null, review_state: 'changes_requested',
      review_note: 'The supporting work changed. Ask for a fresh review.',
      reviewed_at: null, reviewed_by: null, updated_at: new Date()
    }).execute();
  await appendJourneyRevision(trx, { projectId, activityId, actorId, action: 'review_reset', detail: 'Supporting work changed during or after review.' });
}
